import React from 'react';
import {Box,Text} from 'ink';
import stringWidth from 'string-width';
import type {Card,Combo,PlayerAction,BidChoice} from '../game/types.js';
import type {Player} from '../game/types.js';
import {sortCards} from '../game/deck.js';

export const cardLabel=(card:Card)=>card.rank==='BJ'?'D':card.rank==='SJ'?'X':card.rank;
export const cardDisplay=(card:Card)=>card.rank==='BJ'?'D':card.rank==='SJ'?'X':card.rank==='10'?'10':card.rank;

export function playerTitle(player:Player, landlord=false){
  return `${player.name}${player.isHost?' [房主]':''}${landlord?' [地主]':''}`;
}

export function comboLabel(combo:Combo):string{
  const labels:Record<Combo['type'],string>={single:'单',pair:'对',triple:'三张',triple_single:'三带一',triple_pair:'三带二',straight:'顺子',pairs:'连对',plane:'飞机',plane_singles:'飞机',plane_pairs:'飞机',four_two:'四带二',bomb:'炸弹',rocket:'王炸'};
  const main=cardDisplay({id:'',rank:combo.mainRank,suit:'spade'});
  if(!['single','pair','triple'].includes(combo.type))return labels[combo.type];
  return `${labels[combo.type]}${main}`;
}

export function formatPlayCards(cards:Card[]):string{
  return sortCards(cards).map(cardDisplay).join(' ');
}

export const bidChoiceLabel=(choice:BidChoice):string=>{
  const m:Record<BidChoice,string>={call:'叫地主',no_call:'不叫',rob:'抢地主',no_rob:'不抢'};
  return m[choice];
};

export function formatActionPlay(combo:Combo,cards:Card[]){
  if(combo.type==='single')return formatPlayCards(cards);
  return `${comboLabel(combo)}：${formatPlayCards(cards)}`;
}

export function handCardCell(card:Card){
  const label=cardLabel(card);
  const targetWidth=stringWidth(label)+1;
  return label.padEnd(label.length+Math.max(1,targetWidth-stringWidth(label)));
}

export function playerActionText(action?:PlayerAction){
  if(!action)return '等待';
  if(action.type==='bid')return bidChoiceLabel(action.bidChoice!);
  if(action.type==='play')return formatActionPlay(action.combo!,action.cards!);
  if(action.type==='pass')return '不出';
  return '';
}

export function Timer({deadlineAt}:{deadlineAt?:number}){const [now,setNow]=React.useState(Date.now());React.useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(t)},[]);if(!deadlineAt)return null;const seconds=Math.max(0,Math.ceil((deadlineAt-now)/1000));const blocks='█'.repeat(Math.ceil(seconds/8)).padEnd(5,'░');return <Text color={seconds<=5?'red':'yellow'}>[{blocks}] {seconds}s</Text>}

export function PlayerPanel({player,count,active,deadlineAt,landlord,width=28}:{player?:Player;count?:number;active?:boolean;deadlineAt?:number;landlord?:boolean;width?:number|string}){
  if(!player)return <Box width={width}><Text dimColor>等待玩家加入</Text></Box>;
  return <Box flexDirection="column" width={width} borderStyle="round" borderColor={active?'yellow':'gray'} paddingX={1}>
    <Text bold>{playerTitle(player,landlord)}</Text><Text>剩余：{count??'-'}　分数：{player.score}</Text><Text>{player.isConnected?(player.isReady?'已准备':'未准备'):'已断线'}</Text>
  </Box>
}

export function PlayerActionDisplay({action}:{action?:PlayerAction}){
  if(action?.type==='timer') return <Timer deadlineAt={action.deadlineAt}/>;
  const text=playerActionText(action);
  if(!action) return <Text dimColor>{text}</Text>;
  if(action.type==='play') return <Text bold>{text}</Text>;
  return <Text>{text}</Text>;
}

export function Hand({cards,cursor,selected}:{cards:Card[];cursor:number;selected:Set<string>}){
  return <Box justifyContent="center" flexWrap="wrap">{cards.map((card,index)=><Text key={card.id} backgroundColor={selected.has(card.id)?'blue':index===cursor?'gray':undefined} color={selected.has(card.id)?'white':undefined} bold={index===cursor}>{handCardCell(card)}</Text>)}</Box>
}

export function ConfirmDialog({title,index=1}:{title:string;index?:number}){return <Box flexDirection="column" borderStyle="double" borderColor="yellow" paddingX={2} alignItems="center"><Text bold>{title}</Text><Box gap={3}><Text inverse={index===0}> 确认离开 </Text><Text inverse={index===1}> 取消 </Text></Box><Text dimColor>J：左移  K：右移，Enter：确认</Text></Box>}

export function AlertDialog({title,hint='Enter：确认'}:{title:string;hint?:string}){return <Box flexDirection="column" borderStyle="double" borderColor="yellow" paddingX={2} alignItems="center"><Text bold>{title}</Text><Text dimColor>{hint}</Text></Box>}
