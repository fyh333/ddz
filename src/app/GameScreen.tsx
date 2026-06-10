import React from 'react';
import {Box,Text,useInput} from 'ink';
import type {PublicRoomState} from '../game/room.js';
import type {ClientMessage} from '../network/protocol.js';
import {ConfirmDialog,Hand,PlayerPanel,cardLabel} from './components.js';
import {tableSeats} from './layout.js';

export function GameScreen({state,playerId,send,leave,error}:{state:PublicRoomState;playerId:string;send:(m:ClientMessage)=>void;leave:()=>void;error?:string}){
  const [cursor,setCursor]=React.useState(0);const [selected,setSelected]=React.useState(new Set<string>());const [choice,setChoice]=React.useState(0);const [confirmLeave,setConfirmLeave]=React.useState(false);const [leaveChoice,setLeaveChoice]=React.useState(1);const lastEnter=React.useRef(0);
  const {self:me,left,right}=tableSeats(state.players,playerId);const myTurn=state.currentTurnPlayerId===playerId;const actionPhase=state.phase==='playing'||state.phase==='landlord_bidding';
  React.useEffect(()=>setSelected(old=>new Set([...old].filter(id=>state.hand.some(card=>card.id===id)))),[state.hand]);
  const play=()=>{if(!myTurn||state.phase!=='playing')return;send({type:'play_cards',cardIds:[...selected]});};
  useInput((input,key)=>{
    if(confirmLeave){if(key.leftArrow||key.rightArrow)setLeaveChoice(x=>1-x);if(key.escape||input.toLowerCase()==='q')setConfirmLeave(false);if(key.return){if(leaveChoice===0)leave();else setConfirmLeave(false)}return}
    if(input.toLowerCase()==='q'||key.escape){setLeaveChoice(1);setConfirmLeave(true);return}
    if(state.phase==='landlord_bidding'&&myTurn){if(key.leftArrow||key.rightArrow)setChoice(x=>1-x);if(key.return){const rob=state.bidState?.players.some(p=>p.count>0);send({type:'landlord_choice',choice:choice===0?(rob?'rob':'call'):(rob?'no_rob':'no_call')});}return}
    if(state.phase!=='playing')return;
    if(key.leftArrow)setCursor(x=>Math.max(0,x-1));if(key.rightArrow)setCursor(x=>Math.min(state.hand.length-1,x+1));
    if(input.toLowerCase()==='v'){const id=state.hand[cursor]?.id;if(id)setSelected(old=>{const n=new Set(old);n.has(id)?n.delete(id):n.add(id);return n;});}
    if(input.toLowerCase()==='p'&&myTurn)send({type:'pass'});
    if(key.return){const now=Date.now();if(now-lastEnter.current<450)play();lastEnter.current=now;}
  });
  const bidRob=state.bidState?.players.some(p=>p.count>0);const bidButtons=bidRob?['抢地主','不抢']:['叫地主','不叫'];
  return <Box flexDirection="column" flexGrow={1} justifyContent="space-between">
    <Box justifyContent="center"><Text bold>底牌：{state.landlordPlayerId?state.landlordCards.map(cardLabel).join(' '):'□ □ □'}　 第 {state.currentRound}/{state.totalRounds} 局</Text></Box>
    <Box justifyContent="space-between"><PlayerPanel player={left} count={state.handCounts[left!.id]} active={actionPhase&&state.currentTurnPlayerId===left!.id} deadlineAt={state.deadlineAt} landlord={state.landlordPlayerId===left!.id}/><Box flexDirection="column" alignItems="center"><Text dimColor>上一手</Text><Text bold>{state.lastPlay?`${state.players.find(p=>p.id===state.lastPlay!.playerId)?.name}: ${state.lastPlay.cards.map(cardLabel).join(' ')}`:'自由出牌'}</Text>{state.message?<Text color="red">{state.message}</Text>:null}{error?<Text color="red">{error}</Text>:null}</Box><PlayerPanel player={right} count={state.handCounts[right!.id]} active={actionPhase&&state.currentTurnPlayerId===right!.id} deadlineAt={state.deadlineAt} landlord={state.landlordPlayerId===right!.id}/></Box>
    {confirmLeave?<Box justifyContent="center"><ConfirmDialog title="确定离开当前房间？" index={leaveChoice}/></Box>:null}
    <Box flexDirection="column" alignItems="center"><PlayerPanel player={me} count={state.hand.length} active={actionPhase&&myTurn} deadlineAt={state.deadlineAt} landlord={state.landlordPlayerId===playerId}/><Box width="100%" justifyContent="center"><Hand cards={state.hand} cursor={cursor} selected={selected}/></Box></Box>
    {state.phase==='landlord_bidding'&&myTurn?<Box justifyContent="center" gap={3}>{bidButtons.map((x,i)=><Text key={x} inverse={choice===i}>{` ${x} `}</Text>)}</Box>:null}
    {state.phase==='paused'?<Text color="red" bold>玩家已断线，游戏暂停</Text>:null}
    {state.phase==='round_finished'&&state.roundResult?<Text color="green">本局结束，3 秒后开始下一局。倍率 {state.roundResult.multiplier}。</Text>:null}
    {state.phase==='game_finished'?<Box flexDirection="column"><Text bold color="green">最终排名</Text>{state.ranking?.map(x=><Text key={x.playerId}>{x.rank}. {x.name}　{x.score} 分</Text>)}</Box>:null}
    <Box justifyContent="space-between"><Text>← → 移动，v 选中，双击 Enter 出牌，p 不出，q 离开</Text><Text bold>底分 10　{state.roundMultiplier}倍　本局分 {10*state.roundMultiplier}</Text></Box>
  </Box>
}
