import { BASE_SCORE } from './types.js';
import type { MultiplierEvent, MultiplierEventType, Ranking } from './types.js';

export function applyMultiplier(
  multiplier: number,
  events: MultiplierEvent[],
  type: MultiplierEventType,
  playerId?: string,
  createdAt = Date.now(),
) {
  const next = multiplier * 2;
  return {
    multiplier: next,
    events: [...events, { type, playerId, multiplierAfter: next, createdAt }],
  };
}
export function settleRound(
  playerIds: string[],
  scores: Record<string, number>,
  landlordId: string,
  landlordWins: boolean,
  multiplier: number,
) {
  const result = { ...scores };
  const roundScore = BASE_SCORE * multiplier;
  for (const id of playerIds)
    result[id] +=
      id === landlordId
        ? (landlordWins ? 2 : -2) * roundScore
        : (landlordWins ? -1 : 1) * roundScore;
  return result;
}
export function finalRanking(
  players: Array<{ id: string; name: string; score: number }>,
): Ranking[] {
  return [...players]
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map((p, i) => ({ playerId: p.id, name: p.name, score: p.score, rank: i + 1 }));
}
