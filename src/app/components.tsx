import React from 'react';
import {Box,Text} from 'ink';
import stringWidth from 'string-width';
import type {Card,Player} from '../game/types.js';

export const cardLabel=(card:Card)=>card.rank==='BJ'?'D':card.rank==='SJ'?'X':card.rank;
export function Timer({deadlineAt}:{deadlineAt?:number}){const [now,setNow]=React.useState(Date.now());React.useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(t)},[]);if(!deadlineAt)return null;const seconds=Math.max(0,Math.ceil((deadlineAt-now)/1000));const blocks='█'.repeat(Math.ceil(seconds/8)).padEnd(5,'░');return <Text color={seconds<=5?'red':'yellow'}>[{blocks}] {seconds}s</Text>}
export function PlayerPanel({player,count,active,deadlineAt,landlord}:{player?:Player;count?:number;active?:boolean;deadlineAt?:number;landlord?:boolean}){
  if(!player)return <Box width={22}><Text dimColor>等待玩家加入</Text></Box>;
  return <Box flexDirection="column" width={22} borderStyle="round" borderColor={active?'yellow':'gray'} paddingX={1}>
    <Text bold>{landlord?'地主 ':'农民 '}{player.name}{player.isHost?' [房主]':''}</Text><Text>剩余：{count??'-'}　分数：{player.score}</Text><Text>{player.isConnected?(player.isReady?'已准备':'未准备'):'已断线'}</Text>{active?<Timer deadlineAt={deadlineAt}/>:null}
  </Box>
}
export function Hand({cards,cursor,selected}:{cards:Card[];cursor:number;selected:Set<string>}){
  return <Box justifyContent="center" flexWrap="wrap">{cards.map((card,index)=><Text key={card.id} backgroundColor={selected.has(card.id)?'blue':index===cursor?'gray':undefined} bold={index===cursor}>{` ${cardLabel(card).padEnd(Math.max(2,3-stringWidth(cardLabel(card))))} `}</Text>)}</Box>
}
export function ConfirmDialog({title,index=1}:{title:string;index?:number}){return <Box flexDirection="column" borderStyle="double" borderColor="yellow" paddingX={2} alignItems="center"><Text bold>{title}</Text><Box gap={3}><Text inverse={index===0}> 确认离开 </Text><Text inverse={index===1}> 取消 </Text></Box><Text dimColor>← → 选择，Enter 确认</Text></Box>}
