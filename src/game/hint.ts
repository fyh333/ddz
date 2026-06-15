import { RANK_VALUE } from './deck.js';
import { validatePlay } from './rules.js';
import type { Card, Combo, Rank } from './types.js';

type RankGroup = { rank: Rank; cards: Card[] };
type HintCandidate = { cards: Card[]; combo: Combo; split: boolean };

export function hintCandidates(hand: Card[], previous?: Combo): Card[][] {
  const groups = rankGroups(hand);
  if (!previous)
    return groups
      .filter(group => group.cards.length > 0)
      .map(group => [group.cards[0]!])
      .sort(
        (a, b) =>
          Number(candidateSplit(hand, a)) - Number(candidateSplit(hand, b)) ||
          RANK_VALUE[a[0]!.rank] - RANK_VALUE[b[0]!.rank],
      );
  if (previous.type === 'rocket') return [];
  const same = generateSameType(groups, previous);
  const bombs = groups.filter(group => group.cards.length === 4).map(group => group.cards);
  const rocket = rocketCards(groups);
  const all = [...same, ...bombs, ...(rocket ? [rocket] : [])];
  const unique = new Map<string, HintCandidate>();
  for (const cards of all) {
    const result = validatePlay(hand, cards, previous);
    if (!result.ok) continue;
    const key = cards
      .map(card => card.id)
      .sort()
      .join('|');
    unique.set(key, { cards, combo: result.combo, split: candidateSplit(hand, cards) });
  }
  return [...unique.values()]
    .sort(
      (a, b) =>
        category(a, previous) - category(b, previous) ||
        RANK_VALUE[a.combo.mainRank] - RANK_VALUE[b.combo.mainRank] ||
        cardKey(a.cards).localeCompare(cardKey(b.cards)),
    )
    .map(candidate => candidate.cards);
}

export function nextHintSelection(
  hand: Card[],
  previous: Combo | undefined,
  selectedIds: Iterable<string>,
): string[] {
  const candidates = hintCandidates(hand, previous);
  if (candidates.length === 0) return [];
  const selected = [...selectedIds]
    .map(id => hand.find(card => card.id === id))
    .filter((card): card is Card => !!card);
  const selectedKey = rankKey(selected);
  const index = selected.length
    ? [...candidates].findIndex(cards => rankKey(cards) === selectedKey)
    : -1;
  return candidates[(index + 1) % candidates.length]!.map(card => card.id);
}

function generateSameType(groups: RankGroup[], previous: Combo): Card[][] {
  const higher = (group: RankGroup) => RANK_VALUE[group.rank] > RANK_VALUE[previous.mainRank];
  if (previous.type === 'single')
    return groups.filter(higher).map(group => group.cards.slice(0, 1));
  if (previous.type === 'pair')
    return groups
      .filter(group => higher(group) && group.cards.length >= 2)
      .map(group => group.cards.slice(0, 2));
  if (previous.type === 'triple')
    return groups
      .filter(group => higher(group) && group.cards.length >= 3)
      .map(group => group.cards.slice(0, 3));
  if (previous.type === 'triple_single')
    return groups
      .filter(group => higher(group) && group.cards.length >= 3)
      .flatMap(group =>
        chooseCards(
          groups.filter(other => other.rank !== group.rank).flatMap(other => other.cards),
          1,
        ).map(wings => [...group.cards.slice(0, 3), ...wings]),
      );
  if (previous.type === 'triple_pair')
    return groups
      .filter(group => higher(group) && group.cards.length >= 3)
      .flatMap(group =>
        groups
          .filter(other => other.rank !== group.rank && other.cards.length >= 2)
          .map(pair => [...group.cards.slice(0, 3), ...pair.cards.slice(0, 2)]),
      );
  if (previous.type === 'straight')
    return sequenceCandidates(groups, 1, previous.length, previous.mainRank);
  if (previous.type === 'pairs')
    return sequenceCandidates(groups, 2, previous.length / 2, previous.mainRank);
  if (['plane', 'plane_singles', 'plane_pairs'].includes(previous.type)) {
    const tripleCount =
      previous.type === 'plane'
        ? previous.length / 3
        : previous.type === 'plane_singles'
          ? previous.length / 4
          : previous.length / 5;
    return sequenceRankGroups(groups, 3, tripleCount, previous.mainRank).flatMap(sequence => {
      const triples = sequence.flatMap(group => group.cards.slice(0, 3));
      const others = groups.filter(group => !sequence.some(item => item.rank === group.rank));
      if (previous.type === 'plane') return [triples];
      if (previous.type === 'plane_singles')
        return chooseCards(
          others.flatMap(group => group.cards),
          tripleCount,
        ).map(wings => [...triples, ...wings]);
      return chooseItems(
        others.filter(group => group.cards.length >= 2),
        tripleCount,
      ).map(pairs => [...triples, ...pairs.flatMap(group => group.cards.slice(0, 2))]);
    });
  }
  if (previous.type === 'four_two')
    return groups
      .filter(group => higher(group) && group.cards.length === 4)
      .flatMap(group => {
        const others = groups.filter(other => other.rank !== group.rank);
        if (previous.length === 6)
          return chooseCards(
            others.flatMap(other => other.cards),
            2,
          ).map(wings => [...group.cards, ...wings]);
        return chooseItems(
          others.filter(other => other.cards.length >= 2),
          2,
        ).map(pairs => [...group.cards, ...pairs.flatMap(pair => pair.cards.slice(0, 2))]);
      });
  if (previous.type === 'bomb')
    return groups
      .filter(group => higher(group) && group.cards.length === 4)
      .map(group => group.cards);
  return [];
}

function category(candidate: HintCandidate, previous: Combo) {
  if (candidate.combo.type === 'rocket') return 3;
  if (candidate.combo.type === 'bomb' && previous.type !== 'bomb') return 2;
  return candidate.split ? 1 : 0;
}

function candidateSplit(hand: Card[], cards: Card[]) {
  const handGroups = rankGroups(hand);
  const selected = rankGroups(cards);
  const hasRocket =
    handGroups.some(group => group.rank === 'SJ') && handGroups.some(group => group.rank === 'BJ');
  return selected.some(group => {
    const total = handGroups.find(item => item.rank === group.rank)?.cards.length ?? 0;
    const count = group.cards.length;
    if (count === 1) return total >= 2 || (hasRocket && ['SJ', 'BJ'].includes(group.rank));
    if (count === 2) return total >= 3;
    if (count === 3) return total === 4;
    return false;
  });
}

function sequenceCandidates(groups: RankGroup[], count: number, length: number, mainRank: Rank) {
  return sequenceRankGroups(groups, count, length, mainRank).map(sequence =>
    sequence.flatMap(group => group.cards.slice(0, count)),
  );
}

function sequenceRankGroups(groups: RankGroup[], count: number, length: number, mainRank?: Rank) {
  const eligible = groups.filter(
    group => group.cards.length >= count && !['2', 'SJ', 'BJ', 'HIDDEN'].includes(group.rank),
  );
  const result: RankGroup[][] = [];
  for (let start = 0; start + length <= eligible.length; start++) {
    const sequence = eligible.slice(start, start + length);
    if (
      sequence.every(
        (group, index) =>
          index === 0 || RANK_VALUE[group.rank] === RANK_VALUE[sequence[index - 1]!.rank] + 1,
      ) &&
      (!mainRank || RANK_VALUE[sequence.at(-1)!.rank] > RANK_VALUE[mainRank])
    )
      result.push(sequence);
  }
  return result;
}

function rankGroups(cards: Card[]): RankGroup[] {
  const map = new Map<Rank, Card[]>();
  for (const card of cards) map.set(card.rank, [...(map.get(card.rank) ?? []), card]);
  return [...map.entries()]
    .map(([rank, items]) => ({ rank, cards: items }))
    .sort((a, b) => RANK_VALUE[a.rank] - RANK_VALUE[b.rank]);
}

function rocketCards(groups: RankGroup[]) {
  const small = groups.find(group => group.rank === 'SJ')?.cards[0];
  const big = groups.find(group => group.rank === 'BJ')?.cards[0];
  return small && big ? [small, big] : undefined;
}

function chooseCards(cards: Card[], count: number) {
  const result: Card[][] = [];
  choose(cards, count, 0, [], result);
  return dedupeByRanks(result);
}

function chooseItems<T>(items: T[], count: number) {
  const result: T[][] = [];
  choose(items, count, 0, [], result);
  return result;
}

function choose<T>(items: T[], count: number, start: number, current: T[], result: T[][]) {
  if (current.length === count) {
    result.push([...current]);
    return;
  }
  for (let index = start; index < items.length; index++)
    choose(items, count, index + 1, [...current, items[index]!], result);
}

function dedupeByRanks(candidates: Card[][]) {
  const unique = new Map<string, Card[]>();
  for (const cards of candidates)
    unique.set(
      cards
        .map(card => card.rank)
        .sort((a, b) => RANK_VALUE[a] - RANK_VALUE[b])
        .join('|'),
      cards,
    );
  return [...unique.values()];
}

function cardKey(cards: Card[]) {
  return cards
    .map(card => `${RANK_VALUE[card.rank]}:${card.id}`)
    .sort()
    .join('|');
}

function rankKey(cards: Card[]) {
  return cards
    .map(card => card.rank)
    .sort((a, b) => RANK_VALUE[a] - RANK_VALUE[b])
    .join('|');
}
