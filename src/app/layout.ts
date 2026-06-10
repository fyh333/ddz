import type {Player} from '../game/types.js';

export function tableSeats(players:Player[],playerId:string){
  const ordered=[...players].sort((a,b)=>a.seatIndex-b.seatIndex);
  const selfIndex=ordered.findIndex(player=>player.id===playerId);
  if(selfIndex<0)throw new Error('当前玩家不在房间中');
  return {
    self:ordered[selfIndex]!,
    right:ordered[(selfIndex+1)%ordered.length],
    left:ordered[(selfIndex+ordered.length-1)%ordered.length]
  };
}
