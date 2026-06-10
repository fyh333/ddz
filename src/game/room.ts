import {EventEmitter} from 'node:events';
import {randomInt} from 'node:crypto';
import {createDeck, deal, shuffle, sortCards} from './deck.js';
import {applyBidChoice, bidPrompt, createBidState} from './landlord.js';
import {applyMultiplier, finalRanking, settleRound} from './scoring.js';
import {identifyCombo, validatePlay, findSmallestPlay} from './rules.js';
import {BASE_SCORE, INITIAL_SCORE, TURN_SECONDS} from './types.js';
import type {BidChoice, Card, Combo, LandlordBidState, MultiplierEvent, Player, PlayerAction, Ranking} from './types.js';

export type GamePhase = 'lobby'|'landlord_bidding'|'playing'|'round_finished'|'game_finished'|'paused'|'terminated';
export interface LastPlay {playerId:string; cards:Card[]; combo:Combo}
export interface RoundResult {winnerIds:string[]; landlordWins:boolean; multiplier:number; scoreChanges:Record<string,number>; scores:Record<string,number>}
export interface RoomState {
  roomId:string; hostName:string; password:string; totalRounds:3|6|9; currentRound:number; phase:GamePhase;
  players:Player[]; hands:Record<string,Card[]>; landlordCards:Card[]; landlordPlayerId?:string;
  bidState?:LandlordBidState; currentTurnPlayerId?:string; deadlineAt?:number; lastPlay?:LastPlay;
  consecutivePassCount:number; roundMultiplier:number; multiplierEvents:MultiplierEvent[];
  successfulPlayCount:Record<string,number>; cardsPlayedCount:Record<string,number>; roundResult?:RoundResult; ranking?:Ranking[];
  pausedFrom?:Exclude<GamePhase,'paused'>; message?:string; playerActions:Record<string,PlayerAction>;
}
export interface PublicRoomState extends Omit<RoomState,'password'|'hands'|'bidState'> {
  hand:Card[]; handCounts:Record<string,number>; bidState?:LandlordBidState;
}

export class Room extends EventEmitter {
  state: RoomState;
  private timer?: NodeJS.Timeout;
  private selectedCardIds: Record<string,string[]> = {};
  constructor(hostName:string, totalRounds:3|6|9, readonly turnSeconds=TURN_SECONDS, roomId:string=crypto.randomUUID(), readonly password:string=String(randomInt(100000,1000000))) {
    super();
    this.state={roomId,hostName,password,totalRounds,currentRound:0,phase:'lobby',players:[],hands:{},landlordCards:[],consecutivePassCount:0,roundMultiplier:1,multiplierEvents:[],successfulPlayCount:{},cardsPlayedCount:{},playerActions:{}};
  }
  info() { return {roomId:this.state.roomId,hostName:this.state.hostName,totalRounds:this.state.totalRounds,currentPlayers:this.state.players.length,maxPlayers:3,initialScore:INITIAL_SCORE,baseScore:BASE_SCORE,baseMultiplier:1,joinable:this.state.phase==='lobby'&&this.state.players.length<3}; }
  addPlayer(name:string, isHost=false, id:string=crypto.randomUUID()) {
    name=name.trim(); if(!name) throw new Error('玩家名称不能为空');
    if(this.state.phase!=='lobby') throw new Error('游戏已经开始');
    if(this.state.players.length>=3) throw new Error('房间已满');
    if(this.state.players.some(p=>p.name===name)) throw new Error('玩家名称不能重复');
    const seatIndex=this.state.players.length as 0|1|2;
    this.state.players.push({id,name,seatIndex,score:INITIAL_SCORE,isHost,isReady:false,isConnected:true}); this.broadcast(); return id;
  }
  setReady(playerId:string) { if(!['lobby','round_finished'].includes(this.state.phase))throw new Error('当前不能准备'); const p=this.player(playerId); p.isReady=!p.isReady; this.broadcast(); if(this.state.players.length===3&&this.state.players.every(x=>x.isReady)) this.startRound(); }
  startRound() {
    this.clearTimer(); const ids=this.state.players.map(p=>p.id); const dealt=deal(shuffle(createDeck()));
    this.selectedCardIds={}; this.state.currentRound++; this.state.phase='landlord_bidding'; this.state.hands=Object.fromEntries(ids.map((id,i)=>[id,dealt.hands[i]!]));
    this.state.landlordCards=dealt.landlordCards; this.state.landlordPlayerId=undefined; this.state.lastPlay=undefined; this.state.consecutivePassCount=0;
    this.state.roundMultiplier=1; this.state.multiplierEvents=[]; this.state.successfulPlayCount=Object.fromEntries(ids.map(id=>[id,0])); this.state.cardsPlayedCount=Object.fromEntries(ids.map(id=>[id,0]));
    this.state.roundResult=undefined; this.state.playerActions={}; const first=ids[randomInt(ids.length)]!; this.state.bidState=createBidState(ids,first); this.state.currentTurnPlayerId=first; this.setDeadline(); this.broadcast();
  }
  updateSelection(playerId:string, cardIds:string[]) {
    this.player(playerId);
    const handIds=new Set((this.state.hands[playerId]??[]).map(card=>card.id));
    this.selectedCardIds[playerId]=[...new Set(cardIds)].filter(id=>handIds.has(id));
  }
  chooseLandlord(playerId:string, choice:BidChoice) {
    if(this.state.phase!=='landlord_bidding'||!this.state.bidState) throw new Error('当前不是叫地主阶段');
    const expected=bidPrompt(this.state.bidState); if(expected==='call_or_no_call'&&!['call','no_call'].includes(choice)) throw new Error('当前应选择叫地主或不叫');
    if(expected==='rob_or_no_rob'&&!['rob','no_rob'].includes(choice)) throw new Error('当前应选择抢地主或不抢');
    // Record bid action for this player
    this.state.playerActions[playerId]={type:'bid',bidChoice:choice};
    // Track bid history
    this.state.bidState.bidHistory=[...this.state.bidState.bidHistory,{playerId,choice}];
    const result=applyBidChoice(this.state.bidState,playerId,choice,this.state.roundMultiplier); this.state.bidState=result.state;
    if(choice==='rob') this.multiply('rob_landlord',playerId);
    if(result.redeal) { this.state.currentRound--; this.startRound(); return; }
    if(result.landlordPlayerId) { this.makeLandlord(result.landlordPlayerId); return; }
    this.state.currentTurnPlayerId=result.state.currentTurnPlayerId; this.setDeadline(); this.broadcast();
  }
  play(playerId:string, cardIds:string[]) {
    this.assertTurn(playerId,'playing'); const hand=this.state.hands[playerId]!; const chosen=cardIds.map(id=>hand.find(c=>c.id===id)).filter((x):x is Card=>Boolean(x));
    if(chosen.length!==cardIds.length)throw new Error('手牌中不存在所选牌');
    const previous=this.state.lastPlay?.playerId===playerId?undefined:this.state.lastPlay?.combo; const result=validatePlay(hand,chosen,previous);
    if(!result.ok) throw new Error(result.message);
    const ids=new Set(chosen.map(c=>c.id)); this.state.hands[playerId]=hand.filter(c=>!ids.has(c.id)); this.state.lastPlay={playerId,cards:chosen,combo:result.combo};
    this.selectedCardIds[playerId]=[];
    this.state.playerActions[playerId]={type:'play',combo:result.combo,cards:chosen};
    this.state.successfulPlayCount[playerId]++; this.state.cardsPlayedCount[playerId]+=chosen.length; this.state.consecutivePassCount=0;
    if(result.combo.type==='bomb') this.multiply('bomb',playerId); if(result.combo.type==='rocket') this.multiply('rocket',playerId);
    if(this.state.hands[playerId]!.length===0) { this.finishRound(playerId); return; }
    this.nextTurn(); this.broadcast();
  }
  pass(playerId:string) {
    this.assertTurn(playerId,'playing'); if(!this.state.lastPlay||this.state.lastPlay.playerId===playerId) throw new Error('当前不能不出');
    this.state.playerActions[playerId]={type:'pass'};
    this.state.consecutivePassCount++; if(this.state.consecutivePassCount>=2) { const leader=this.state.lastPlay.playerId; this.state.lastPlay=undefined; this.state.consecutivePassCount=0; this.state.currentTurnPlayerId=leader; this.setDeadline(); } else this.nextTurn();
    this.broadcast();
  }
  disconnect(playerId:string) {
    const p=this.state.players.find(x=>x.id===playerId); if(!p)return;
    if(this.state.phase==='terminated'){p.isConnected=false;this.broadcast();return;}
    if(this.state.phase==='lobby'){this.state.players=this.state.players.filter(x=>x.id!==playerId);this.state.players.forEach((x,i)=>x.seatIndex=i as 0|1|2);}
    else {p.isConnected=false;this.state.pausedFrom=this.state.phase as Exclude<GamePhase,'paused'>;this.state.phase='paused';this.state.message=`${p.name}已断线，游戏暂停`;this.state.deadlineAt=undefined;this.clearTimer();}
    this.broadcast();
  }
  leave(playerId:string) {
    const p=this.state.players.find(x=>x.id===playerId); if(!p)return;
    if(this.state.phase==='terminated'){p.isConnected=false;this.broadcast();return;}
    if(this.state.phase==='lobby'){this.state.players=this.state.players.filter(x=>x.id!==playerId);this.state.players.forEach((x,i)=>x.seatIndex=i as 0|1|2);}
    else {p.isConnected=false;this.state.pausedFrom=this.state.phase as Exclude<GamePhase,'paused'|'terminated'>;this.state.phase='terminated';this.state.message=`${p.name}已离开，游戏终止`;this.state.deadlineAt=undefined;this.state.currentTurnPlayerId=undefined;this.state.playerActions={};this.clearTimer();}
    this.broadcast();
  }
  publicState(playerId:string):PublicRoomState {
    const {password:_password,hands,bidState,...state}=this.state;
    return {...state,landlordCards:this.state.landlordPlayerId?state.landlordCards:[],bidState:bidState?{...bidState}:undefined,hand:hands[playerId]??[],handCounts:Object.fromEntries(this.state.players.map(p=>[p.id,hands[p.id]?.length??0]))};
  }
  private makeLandlord(id:string) {
    this.state.landlordPlayerId=id; this.state.hands[id]=sortCards([...this.state.hands[id]!,...this.state.landlordCards]);
    if(this.state.landlordCards.some(c=>c.rank==='SJ'||c.rank==='BJ')) this.multiply('joker_in_landlord_cards',id);
    this.state.phase='playing';this.state.bidState=undefined;this.state.playerActions={};this.state.currentTurnPlayerId=id;this.setDeadline();this.broadcast();
  }
  private finishRound(winnerId:string) {
    this.clearTimer(); const landlordId=this.state.landlordPlayerId!; const landlordWins=winnerId===landlordId; const farmers=this.state.players.filter(p=>p.id!==landlordId).map(p=>p.id);
    if(landlordWins&&farmers.every(id=>this.state.cardsPlayedCount[id]===0))this.multiply('spring',landlordId);
    if(!landlordWins&&this.state.successfulPlayCount[landlordId]===1)this.multiply('anti_spring',winnerId);
    const before=Object.fromEntries(this.state.players.map(p=>[p.id,p.score])); const scores=settleRound(this.state.players.map(p=>p.id),before,landlordId,landlordWins,this.state.roundMultiplier);
    for(const p of this.state.players)p.score=scores[p.id]!;
    this.state.roundResult={winnerIds:landlordWins?[landlordId]:farmers,landlordWins,multiplier:this.state.roundMultiplier,scoreChanges:Object.fromEntries(this.state.players.map(p=>[p.id,scores[p.id]!-before[p.id]!])),scores};
    this.state.currentTurnPlayerId=undefined;this.state.deadlineAt=undefined;this.state.playerActions={};this.selectedCardIds={};
    if(this.state.currentRound>=this.state.totalRounds){this.state.phase='game_finished';this.state.ranking=finalRanking(this.state.players);}
    else {this.state.phase='round_finished';for(const p of this.state.players)p.isReady=false;}
    this.broadcast();
  }
  private multiply(type:MultiplierEvent['type'],playerId?:string){const r=applyMultiplier(this.state.roundMultiplier,this.state.multiplierEvents,type,playerId);this.state.roundMultiplier=r.multiplier;this.state.multiplierEvents=r.events;}
  private nextTurn(){const ids=this.state.players.map(p=>p.id);this.state.currentTurnPlayerId=ids[(ids.indexOf(this.state.currentTurnPlayerId!)+1)%3];this.setDeadline();}
  private setDeadline(){this.clearTimer();this.state.deadlineAt=Date.now()+this.turnSeconds*1000;const id=this.state.currentTurnPlayerId!;if(id)this.state.playerActions[id]={type:'timer',deadlineAt:this.state.deadlineAt};this.timer=setTimeout(()=>this.timeout(),this.turnSeconds*1000+20);}
  handleTimeoutForCurrentTurn(){this.timeout();}
  private timeout(){try{const id=this.state.currentTurnPlayerId!;if(this.state.phase==='landlord_bidding')this.chooseLandlord(id,bidPrompt(this.state.bidState!)==='call_or_no_call'?'no_call':'no_rob');else if(this.state.phase==='playing'){const canPass=!!this.state.lastPlay&&this.state.lastPlay.playerId!==id;if(canPass){this.pass(id);return;}const hand=this.state.hands[id]!;const selectedIds=this.selectedCardIds[id]??[];const selected=selectedIds.map(cardId=>hand.find(card=>card.id===cardId)).filter((card):card is Card=>Boolean(card));const selectedResult=selected.length?validatePlay(hand,selected,undefined):undefined;if(selectedResult?.ok){this.play(id,selected.map(card=>card.id));return;}const cards=findSmallestPlay(hand,undefined);if(cards.length>0)this.play(id,cards.map(c=>c.id));}}catch(e){this.state.message=String(e);this.broadcast();}}
  private assertTurn(id:string,phase:GamePhase){if(this.state.phase!==phase)throw new Error('当前阶段不能执行该操作');if(this.state.currentTurnPlayerId!==id)throw new Error('尚未轮到该玩家');}
  private player(id:string){const p=this.state.players.find(x=>x.id===id);if(!p)throw new Error('玩家不存在');return p;}
  private clearTimer(){if(this.timer)clearTimeout(this.timer);this.timer=undefined;}
  private broadcast(){this.emit('change');}
}
