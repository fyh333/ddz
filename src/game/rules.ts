import { RANK_VALUE } from './deck.js';
import type { Card, Combo, Rank } from './types.js';

function groups(cards: Card[]) {
  const map = new Map<Rank, Card[]>();
  for (const card of cards) map.set(card.rank, [...(map.get(card.rank) ?? []), card]);
  return [...map.entries()].sort((a, b) => RANK_VALUE[a[0]] - RANK_VALUE[b[0]]);
}
function consecutive(ranks: Rank[]) {
  return ranks.every((rank, i) => i === 0 || RANK_VALUE[rank] === RANK_VALUE[ranks[i - 1]!] + 1);
}
function combo(type: Combo['type'], mainRank: Rank, cards: Card[]): Combo {
  return { type, mainRank, length: cards.length, cards };
}

export function identifyCombo(input: Card[]): Combo | undefined {
  const cards = [...input];
  const gs = groups(cards);
  const counts = gs.map(([, c]) => c.length);
  const byCount = (n: number) => gs.filter(([, c]) => c.length === n).map(([r]) => r);
  if (cards.length === 1) return combo('single', cards[0]!.rank, cards);
  if (
    cards.length === 2 &&
    gs.length === 2 &&
    gs.some(([r]) => r === 'SJ') &&
    gs.some(([r]) => r === 'BJ')
  )
    return combo('rocket', 'BJ', cards);
  if (gs.length === 1 && cards.length === 2) return combo('pair', gs[0]![0], cards);
  if (gs.length === 1 && cards.length === 3) return combo('triple', gs[0]![0], cards);
  if (gs.length === 1 && cards.length === 4) return combo('bomb', gs[0]![0], cards);
  if (cards.length === 4 && counts.includes(3))
    return combo('triple_single', byCount(3)[0]!, cards);
  if (cards.length === 5 && counts.includes(3) && counts.includes(2))
    return combo('triple_pair', byCount(3)[0]!, cards);
  const allRanks = gs.map(([r]) => r);
  if (
    cards.length >= 5 &&
    gs.length === cards.length &&
    !allRanks.some(r => ['2', 'SJ', 'BJ'].includes(r)) &&
    consecutive(allRanks)
  )
    return combo('straight', allRanks.at(-1)!, cards);
  if (
    cards.length >= 6 &&
    cards.length % 2 === 0 &&
    counts.every(n => n === 2) &&
    !allRanks.some(r => ['2', 'SJ', 'BJ'].includes(r)) &&
    consecutive(allRanks)
  )
    return combo('pairs', allRanks.at(-1)!, cards);
  const triples = byCount(3).filter(r => !['2', 'SJ', 'BJ'].includes(r));
  if (triples.length >= 2 && consecutive(triples)) {
    const otherCounts = gs.filter(([r]) => !triples.includes(r)).map(([, c]) => c.length);
    if (otherCounts.length === 0) return combo('plane', triples.at(-1)!, cards);
    if (
      cards.length === triples.length * 4 &&
      otherCounts.reduce((a, b) => a + b, 0) === triples.length
    )
      return combo('plane_singles', triples.at(-1)!, cards);
    if (
      cards.length === triples.length * 5 &&
      otherCounts.length === triples.length &&
      otherCounts.every(n => n === 2)
    )
      return combo('plane_pairs', triples.at(-1)!, cards);
  }
  if ((cards.length === 6 || cards.length === 8) && counts.includes(4)) {
    const wings = gs.filter(([, c]) => c.length !== 4).map(([, c]) => c.length);
    if (cards.length === 6 || (wings.length === 2 && wings.every(n => n === 2)))
      return combo('four_two', byCount(4)[0]!, cards);
  }
  return undefined;
}

export function compareCombos(next: Combo, previous: Combo): boolean {
  if (next.type === 'rocket') return previous.type !== 'rocket';
  if (previous.type === 'rocket') return false;
  if (next.type === 'bomb' && previous.type !== 'bomb') return true;
  if (next.type !== previous.type || next.length !== previous.length) return false;
  return RANK_VALUE[next.mainRank] > RANK_VALUE[previous.mainRank];
}

export function validatePlay(hand: Card[], cards: Card[], previous?: Combo) {
  if (!cards.length) return { ok: false, message: '请选择要出的牌' } as const;
  if (new Set(cards.map(c => c.id)).size !== cards.length)
    return { ok: false, message: '不能重复提交同一张牌' } as const;
  const ids = new Set(hand.map(c => c.id));
  if (cards.some(c => !ids.has(c.id))) return { ok: false, message: '手牌中不存在所选牌' } as const;
  const value = identifyCombo(cards);
  if (!value) return { ok: false, message: '牌型不合法' } as const;
  if (previous && !compareCombos(value, previous))
    return { ok: false, message: '无法压过上一手' } as const;
  return { ok: true, combo: value } as const;
}

export function findSmallestPlay(
  hand: Card[],
  previous?: Combo,
  options: { allowBombAgainstNonBomb?: boolean } = {},
): Card[] {
  const allowBombAgainstNonBomb = options.allowBombAgainstNonBomb ?? true;
  const sorted = [...hand].sort((a, b) => RANK_VALUE[a.rank] - RANK_VALUE[b.rank]);
  const gs = groups(sorted);
  const sequenceRanks = (count: number, length: number) => {
    const ranks = gs
      .filter(([rank, cards]) => !['2', 'SJ', 'BJ'].includes(rank) && cards.length >= count)
      .map(([rank]) => rank);
    for (let start = 0; start + length <= ranks.length; start++) {
      const window = ranks.slice(start, start + length);
      if (consecutive(window) && RANK_VALUE[window.at(-1)!] > RANK_VALUE[previous!.mainRank])
        return window;
    }
    return undefined;
  };
  const takeRanks = (ranks: Rank[], count: number) =>
    ranks.flatMap(rank => gs.find(([r]) => r === rank)![1].slice(0, count));
  const smallestSingles = (exclude: Rank[], count: number) =>
    sorted.filter(card => !exclude.includes(card.rank)).slice(0, count);
  const smallestPairs = (exclude: Rank[], count: number) =>
    gs
      .filter(([rank, cards]) => !exclude.includes(rank) && cards.length >= 2)
      .slice(0, count)
      .flatMap(([, cards]) => cards.slice(0, 2));
  // Try all possible combinations, starting from smallest
  // For free play (no previous): try single card first
  if (!previous) {
    // Just play the smallest single
    return [sorted[0]!];
  }
  // Must beat previous combo — try smallest valid play
  // Same type, same length, higher rank
  if (previous.type === 'single') {
    const higher = sorted.find(c => RANK_VALUE[c.rank] > RANK_VALUE[previous.mainRank]);
    if (higher) return [higher];
  }
  if (previous.type === 'pair') {
    for (const [rank, cards] of gs) {
      if (cards.length >= 2 && RANK_VALUE[rank] > RANK_VALUE[previous.mainRank])
        return cards.slice(0, 2);
    }
  }
  if (previous.type === 'triple') {
    for (const [rank, cards] of gs) {
      if (cards.length >= 3 && RANK_VALUE[rank] > RANK_VALUE[previous.mainRank])
        return cards.slice(0, 3);
    }
  }
  if (previous.type === 'triple_single') {
    for (const [rank, cards] of gs) {
      if (cards.length >= 3 && RANK_VALUE[rank] > RANK_VALUE[previous.mainRank]) {
        const triple = cards.slice(0, 3);
        const kicker = sorted.find(c => !triple.some(t => t.id === c.id));
        if (kicker) return [...triple, kicker];
      }
    }
  }
  if (previous.type === 'triple_pair') {
    for (const [rank, cards] of gs) {
      if (cards.length >= 3 && RANK_VALUE[rank] > RANK_VALUE[previous.mainRank]) {
        const triple = cards.slice(0, 3);
        const pairGs = gs.filter(([r, c]) => r !== rank && c.length >= 2);
        if (pairGs.length > 0) return [...triple, ...pairGs[0][1].slice(0, 2)];
      }
    }
  }
  if (previous.type === 'straight') {
    const ranks = sequenceRanks(1, previous.length);
    if (ranks) return takeRanks(ranks, 1);
  }
  if (previous.type === 'pairs') {
    const ranks = sequenceRanks(2, previous.length / 2);
    if (ranks) return takeRanks(ranks, 2);
  }
  if (['plane', 'plane_singles', 'plane_pairs'].includes(previous.type)) {
    const tripleCount =
      previous.type === 'plane'
        ? previous.length / 3
        : previous.type === 'plane_singles'
          ? previous.length / 4
          : previous.length / 5;
    const ranks = sequenceRanks(3, tripleCount);
    if (ranks) {
      const triples = takeRanks(ranks, 3);
      if (previous.type === 'plane') return triples;
      if (previous.type === 'plane_singles') {
        const wings = smallestSingles(ranks, tripleCount);
        if (wings.length === tripleCount) return [...triples, ...wings];
      }
      if (previous.type === 'plane_pairs') {
        const wings = smallestPairs(ranks, tripleCount);
        if (wings.length === tripleCount * 2) return [...triples, ...wings];
      }
    }
  }
  if (previous.type === 'four_two') {
    for (const [rank, cards] of gs) {
      if (cards.length >= 4 && RANK_VALUE[rank] > RANK_VALUE[previous.mainRank]) {
        const bomb = cards.slice(0, 4);
        if (previous.length === 6) {
          const wings = smallestSingles([rank], 2);
          if (wings.length === 2) return [...bomb, ...wings];
        } else {
          const wings = smallestPairs([rank], 2);
          if (wings.length === 4) return [...bomb, ...wings];
        }
      }
    }
  }
  // Bomb: try smallest bomb that beats previous
  if (previous.type === 'bomb') {
    for (const [rank, cards] of gs) {
      if (cards.length === 4 && RANK_VALUE[rank] > RANK_VALUE[previous.mainRank]) return cards;
    }
  }
  // If previous is not a bomb/rocket, try any bomb
  if (allowBombAgainstNonBomb && previous.type !== 'bomb' && previous.type !== 'rocket') {
    for (const [, cards] of gs) {
      if (cards.length === 4) return cards;
    }
  }
  // Rocket
  const sj = sorted.find(c => c.rank === 'SJ');
  const bj = sorted.find(c => c.rank === 'BJ');
  if (
    (allowBombAgainstNonBomb || previous.type === 'bomb') &&
    sj &&
    bj &&
    previous.type !== 'rocket'
  )
    return [sj, bj];
  // Fallback: no valid play found — caller should pass
  return [];
}
