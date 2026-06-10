import type {BidChoice, LandlordBidState} from './types.js';

export function createBidState(playerIds: string[], firstPlayerId: string): LandlordBidState {
  return {players: playerIds.map(playerId => ({playerId,count:0,active:true,actedOnce:false})), currentPlayerId:firstPlayerId};
}

export function bidPrompt(state: LandlordBidState) {
  return state.players.some(p=>p.count>0) ? 'rob_or_no_rob' as const : 'call_or_no_call' as const;
}

export function applyBidChoice(state: LandlordBidState, playerId: string, choice: BidChoice, multiplier = 1) {
  if (state.currentPlayerId !== playerId) throw new Error('尚未轮到该玩家');
  const players = state.players.map(p=>({...p}));
  const current = players.find(p=>p.playerId===playerId)!;
  const positive = choice === 'call' || choice === 'rob';
  if (positive) current.count += 1;
  else current.active = false;
  current.actedOnce = true;
  if (choice === 'rob') multiplier *= 2;
  if (current.count >= 2) return {state:{players,currentPlayerId:playerId}, multiplier, landlordPlayerId:playerId, rob:choice==='rob'};
  if (players.every(p=>p.actedOnce)) {
    const called = players.filter(p=>p.count===1);
    if (called.length === 0) return {state:{players,currentPlayerId:playerId}, multiplier, redeal:true, rob:choice==='rob'};
    if (called.length === 1) return {state:{players,currentPlayerId:playerId}, multiplier, landlordPlayerId:called[0]!.playerId, rob:choice==='rob'};
    const active = players.filter(p=>p.active);
    if (active.length === 1 && active[0]!.count > 0) return {state:{players,currentPlayerId:active[0]!.playerId}, multiplier, landlordPlayerId:active[0]!.playerId, rob:choice==='rob'};
  }
  const index = players.findIndex(p=>p.playerId===playerId);
  let next = index;
  do next = (next + 1) % players.length; while (!players[next]!.active);
  return {state:{players,currentPlayerId:players[next]!.playerId}, multiplier, rob:choice==='rob'};
}
