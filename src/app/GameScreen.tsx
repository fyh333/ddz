import React from 'react';
import {Box,Text,useInput,useStdout} from 'ink';
import type {PublicRoomState} from '../game/room.js';
import type {ClientMessage} from '../network/protocol.js';
import {AlertDialog,ConfirmDialog,Hand,PlayerPanel,PlayerActionDisplay,cardLabel} from './components.js';
import {tableSeats} from './layout.js';
const TABLE_MAX_WIDTH=150;
const PLAYER_PANEL_WIDTH=28;
const ACTION_SIDE_WIDTH=28;
const ACTION_OUTWARD_OFFSET=5;

export function GameScreen({state,playerId,send,leave,error}:{state:PublicRoomState;playerId:string;send:(m:ClientMessage)=>void;leave:()=>void;error?:string}){
  const{stdout}=useStdout();const termWidth=stdout?.columns??80;
  const tableWidth=Math.min(termWidth-2,TABLE_MAX_WIDTH);
  const [cursor,setCursor]=React.useState(0);const [selected,setSelected]=React.useState(new Set<string>());const [choice,setChoice]=React.useState(0);const [confirmLeave,setConfirmLeave]=React.useState(false);const [leaveChoice,setLeaveChoice]=React.useState(1);const lastEnter=React.useRef(0);
  const {self:me,left,right}=tableSeats(state.players,playerId);const myTurn=state.currentTurnPlayerId===playerId;const actionPhase=state.phase==='playing'||state.phase==='landlord_bidding';
  React.useEffect(()=>setSelected(old=>new Set([...old].filter(id=>state.hand.some(card=>card.id===id)))),[state.hand]);
  React.useEffect(()=>{if(state.phase==='playing')send({type:'select_cards',cardIds:[...selected]});},[selected,state.phase]);
  const play=()=>{if(!myTurn||state.phase!=='playing')return;send({type:'play_cards',cardIds:[...selected]});};
  useInput((input,key)=>{
    if(state.phase==='terminated'){if(key.return||key.escape||input.toLowerCase()==='q')leave();return}
    if(confirmLeave){if(input.toLowerCase()==='j')setLeaveChoice(x=>1-x);if(input.toLowerCase()==='k')setLeaveChoice(x=>1-x);if(key.escape||input.toLowerCase()==='q')setConfirmLeave(false);if(key.return){if(leaveChoice===0)leave();else setConfirmLeave(false)}return}
    if(input.toLowerCase()==='q'||key.escape){setLeaveChoice(1);setConfirmLeave(true);return}
    if(state.phase==='landlord_bidding'&&myTurn){if(input.toLowerCase()==='j'||key.leftArrow)setChoice(x=>1-x);if(input.toLowerCase()==='k'||key.rightArrow)setChoice(x=>1-x);if(key.return){const hasCandidate=!!state.bidState?.candidatePlayerId;send({type:'landlord_choice',choice:choice===0?(hasCandidate?'rob':'call'):(hasCandidate?'no_rob':'no_call')});}return}
    if(state.phase!=='playing')return;
    if(input.toLowerCase()==='j')setCursor(x=>Math.max(0,x-1));
    if(input.toLowerCase()==='k')setCursor(x=>Math.min(state.hand.length-1,x+1));
    if(input.toLowerCase()==='f'){const id=state.hand[cursor]?.id;if(id)setSelected(old=>{const n=new Set(old);n.has(id)?n.delete(id):n.add(id);return n;});}
    if(input.toLowerCase()==='p'&&myTurn)send({type:'pass'});
    if(key.return){const now=Date.now();if(now-lastEnter.current<450)play();lastEnter.current=now;}
  });
  const hasCandidate=!!state.bidState?.candidatePlayerId;const bidButtons=hasCandidate?['抢地主','不抢']:['叫地主','不叫'];

  const leftAction=state.playerActions[left!.id];
  const rightAction=state.playerActions[right!.id];
  const meAction=state.playerActions[playerId];
  const actionSideWidth=Math.max(0,ACTION_SIDE_WIDTH-ACTION_OUTWARD_OFFSET);
  const actionCenterGap=ACTION_OUTWARD_OFFSET*2;
  const actionSlotWidth=Math.max(12,Math.floor((tableWidth-actionSideWidth*2-actionCenterGap)/2));
  const handAreaWidth=Math.max(1,tableWidth-PLAYER_PANEL_WIDTH*2);
  const actionHint=state.phase==='landlord_bidding'?'J：左移  K：右移，Enter：确认，q：离开':state.phase==='playing'?'J：左移  K：右移，双击Enter：出牌，p：不出，q：离开':state.phase==='terminated'?'Enter：确认':'q：离开';

  return <Box flexDirection="column" flexGrow={1} justifyContent="space-between">
    <Box justifyContent="center"><Text bold>底牌：{state.landlordPlayerId?state.landlordCards.map(cardLabel).join(' '):'□ □ □'}　 第 {state.currentRound}/{state.totalRounds} 局</Text></Box>
    <Box justifyContent="center">
      <Box width={tableWidth} justifyContent="space-between">
        <SeatBlock player={left} count={state.handCounts[left!.id]} active={actionPhase&&state.currentTurnPlayerId===left!.id} deadlineAt={state.deadlineAt} landlord={state.landlordPlayerId===left!.id}/>
        <SeatBlock player={right} count={state.handCounts[right!.id]} active={actionPhase&&state.currentTurnPlayerId===right!.id} deadlineAt={state.deadlineAt} landlord={state.landlordPlayerId===right!.id}/>
      </Box>
    </Box>
    <Box justifyContent="center">
      <Box width={tableWidth} justifyContent="space-between">
        <Spacer width={actionSideWidth}/>
        <Box width={actionSlotWidth} justifyContent="center"><PlayerActionDisplay action={leftAction}/></Box>
        <Spacer width={actionCenterGap}/>
        <Box width={actionSlotWidth} justifyContent="center"><PlayerActionDisplay action={rightAction}/></Box>
        <Spacer width={actionSideWidth}/>
      </Box>
    </Box>
    <Box minHeight={5} flexDirection="column" alignItems="center" justifyContent="center">{state.message?<Text color="red">{state.message}</Text>:null}{error?<Text color="red">{error}</Text>:null}</Box>
    {state.phase==='terminated'?<Box justifyContent="center"><AlertDialog title={state.message??'有玩家已离开，游戏终止'} hint="Enter：确认回到主页"/></Box>:null}
    {confirmLeave?<Box justifyContent="center"><ConfirmDialog title="确定离开当前房间？" index={leaveChoice}/></Box>:null}
    <Box justifyContent="center">
      <Box width={tableWidth} flexDirection="column">
        <Box justifyContent="center"><PlayerActionDisplay action={meAction}/></Box>
        <Box alignItems="flex-end">
          <Box width={PLAYER_PANEL_WIDTH}><PlayerPanel player={me} count={state.hand.length} active={actionPhase&&myTurn} deadlineAt={state.deadlineAt} landlord={state.landlordPlayerId===playerId} width={PLAYER_PANEL_WIDTH}/></Box>
          <Box width={handAreaWidth} justifyContent="center"><Hand cards={state.hand} cursor={cursor} selected={selected}/></Box>
          <Spacer width={PLAYER_PANEL_WIDTH}/>
        </Box>
      </Box>
    </Box>
    {state.phase==='landlord_bidding'&&myTurn?<Box justifyContent="center" gap={3}>{bidButtons.map((x,i)=><Text key={x} inverse={choice===i}>{` ${x} `}</Text>)}</Box>:null}
    {state.phase==='paused'?<Text color="red" bold>玩家已断线，游戏暂停</Text>:null}
    {state.phase==='round_finished'&&state.roundResult?<Text color="green">本局结束，3 秒后开始下一局。倍率 {state.roundResult.multiplier}。</Text>:null}
    {state.phase==='game_finished'?<Box flexDirection="column"><Text bold color="green">最终排名</Text>{state.ranking?.map(x=><Text key={x.playerId}>{x.rank}. {x.name}　{x.score} 分</Text>)}</Box>:null}
    <Box justifyContent="space-between"><Text>{actionHint}</Text><Text bold>底分 10　{state.roundMultiplier}倍　本局分 {10*state.roundMultiplier}</Text></Box>
  </Box>
}

function SeatBlock({player,count,active,deadlineAt,landlord}:{player:ReturnType<typeof tableSeats>['left'];count?:number;active:boolean;deadlineAt?:number;landlord:boolean}){
  return <Box flexDirection="column">
    <PlayerPanel player={player} count={count} active={active} deadlineAt={deadlineAt} landlord={landlord} width={PLAYER_PANEL_WIDTH}/>
  </Box>;
}

function Spacer({width}:{width:number}){
  return <Box width={width}><Text> </Text></Box>;
}
