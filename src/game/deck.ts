import { randomInt } from 'node:crypto';
import type { Card, Rank, Suit } from './types.js';

export const RANKS: Exclude<Rank, 'HIDDEN'>[] = [
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
  '2',
  'SJ',
  'BJ',
];
export const RANK_VALUE = {
  ...Object.fromEntries(RANKS.map((rank, index) => [rank, index])),
  HIDDEN: -1,
} as Record<Rank, number>;
const SUITS: Suit[] = ['spade', 'heart', 'club', 'diamond'];

export function createDeck(): Card[] {
  const cards: Card[] = [];
  for (const rank of RANKS.slice(0, 13)) {
    for (const suit of SUITS) cards.push({ id: `${suit}-${rank}`, rank, suit });
  }
  cards.push(
    { id: 'joker-SJ', rank: 'SJ', suit: 'joker' },
    { id: 'joker-BJ', rank: 'BJ', suit: 'joker' },
  );
  return cards;
}

export function shuffle<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

export function sortCards(cards: readonly Card[], descending = true): Card[] {
  return [...cards].sort(
    (a, b) => (RANK_VALUE[a.rank] - RANK_VALUE[b.rank]) * (descending ? -1 : 1),
  );
}

export function deal(deck = shuffle(createDeck())) {
  if (deck.length !== 54) throw new Error('牌组必须为 54 张');
  return {
    hands: [
      sortCards(deck.slice(0, 17)),
      sortCards(deck.slice(17, 34)),
      sortCards(deck.slice(34, 51)),
    ],
    landlordCards: sortCards(deck.slice(51)),
  };
}

export function makeCards(ranks: Rank[]): Card[] {
  const used: Record<string, number> = {};
  return ranks.map(rank => {
    const n = (used[rank] = (used[rank] ?? 0) + 1);
    return {
      id: `test-${rank}-${n}`,
      rank,
      suit: rank === 'SJ' || rank === 'BJ' ? 'joker' : SUITS[(n - 1) % 4]!,
    };
  });
}
