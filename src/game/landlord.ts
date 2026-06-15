import type { BidChoice, LandlordBidState } from './types.js';

export function createBidState(playerIds: string[], firstPlayerId: string): LandlordBidState {
  return {
    candidatePlayerId: undefined,
    activePlayerIds: [...playerIds],
    responseQueue: [],
    firstBidderPlayerId: firstPlayerId,
    currentTurnPlayerId: firstPlayerId,
    hasAnyPositiveBid: false,
    allPlayerIds: [...playerIds],
    counts: Object.fromEntries(playerIds.map(id => [id, 0])),
    bidHistory: [],
  };
}

export function bidPrompt(state: LandlordBidState) {
  return state.candidatePlayerId ? ('rob_or_no_rob' as const) : ('call_or_no_call' as const);
}

export function applyBidChoice(
  state: LandlordBidState,
  playerId: string,
  choice: BidChoice,
  multiplier = 1,
): {
  state: LandlordBidState;
  multiplier: number;
  landlordPlayerId?: string;
  redeal?: boolean;
} {
  if (state.currentTurnPlayerId !== playerId) throw new Error('尚未轮到该玩家');
  const positive = choice === 'call' || choice === 'rob';
  const newState: LandlordBidState = {
    candidatePlayerId: state.candidatePlayerId,
    activePlayerIds: [...state.activePlayerIds],
    responseQueue: [...state.responseQueue],
    firstBidderPlayerId: state.firstBidderPlayerId,
    currentTurnPlayerId: state.currentTurnPlayerId,
    hasAnyPositiveBid: state.hasAnyPositiveBid || positive,
    allPlayerIds: [...state.allPlayerIds],
    counts: { ...state.counts },
    bidHistory: [...state.bidHistory],
  };
  if (positive) {
    newState.counts[playerId] = (newState.counts[playerId] ?? 0) + 1;
  }

  if (!newState.candidatePlayerId) {
    // No candidate yet — "叫地主" / "不叫" phase
    if (choice === 'no_call') {
      newState.activePlayerIds = newState.activePlayerIds.filter(id => id !== playerId);
      if (newState.activePlayerIds.length === 0 && !newState.hasAnyPositiveBid) {
        return { state: newState, multiplier, redeal: true };
      }
      if (newState.activePlayerIds.length > 0) {
        const order = seatOrderAfter(playerId, newState.allPlayerIds);
        const next = order.find(id => newState.activePlayerIds.includes(id));
        if (next) newState.currentTurnPlayerId = next;
      }
    } else if (choice === 'call') {
      newState.candidatePlayerId = playerId;
      newState.hasAnyPositiveBid = true;
      if (newState.counts[playerId]! >= 2) {
        return { state: newState, multiplier, landlordPlayerId: playerId };
      }
      const order = seatOrderAfter(playerId, newState.allPlayerIds);
      newState.responseQueue = order.filter(
        id => newState.activePlayerIds.includes(id) && id !== playerId,
      );
      if (newState.responseQueue.length === 0) {
        return { state: newState, multiplier, landlordPlayerId: playerId };
      }
      newState.currentTurnPlayerId = newState.responseQueue[0]!;
    }
  } else {
    // Already have a candidate — "抢地主" / "不抢" phase
    if (choice === 'no_rob') {
      newState.activePlayerIds = newState.activePlayerIds.filter(id => id !== playerId);
      newState.responseQueue = newState.responseQueue.filter(id => id !== playerId);
      if (newState.responseQueue.length === 0) {
        return { state: newState, multiplier, landlordPlayerId: newState.candidatePlayerId };
      }
      newState.currentTurnPlayerId = newState.responseQueue[0]!;
    } else if (choice === 'rob') {
      newState.candidatePlayerId = playerId;
      newState.hasAnyPositiveBid = true;
      multiplier *= 2;
      if (newState.counts[playerId]! >= 2) {
        return { state: newState, multiplier, landlordPlayerId: playerId };
      }
      const order = seatOrderAfter(playerId, newState.allPlayerIds);
      newState.responseQueue = order.filter(
        id => newState.activePlayerIds.includes(id) && id !== playerId,
      );
      if (newState.responseQueue.length === 0) {
        return { state: newState, multiplier, landlordPlayerId: playerId };
      }
      newState.currentTurnPlayerId = newState.responseQueue[0]!;
    }
  }

  return { state: newState, multiplier };
}

function seatOrderAfter(playerId: string, allPlayerIds: string[]): string[] {
  // Returns all players in seat order starting from the one after playerId
  const idx = allPlayerIds.indexOf(playerId);
  if (idx === -1) return [...allPlayerIds];
  // Rotate so playerId is at position idx, then take everyone after it
  const result: string[] = [];
  for (let i = 1; i < allPlayerIds.length; i++) {
    result.push(allPlayerIds[(idx + i) % allPlayerIds.length]!);
  }
  return result;
}
