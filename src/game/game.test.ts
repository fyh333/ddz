import { describe, expect, test } from 'vitest';
import { createDeck, deal, makeCards } from './deck.js';
import { compareCombos, findSmallestPlay, identifyCombo, validatePlay } from './rules.js';
import { applyBidChoice, createBidState } from './landlord.js';
import { applyMultiplier, settleRound, finalRanking } from './scoring.js';

describe('deck', () => {
  test('creates 54 unique cards and deals 17 each plus 3', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(54);
    expect(new Set(deck.map(card => card.id)).size).toBe(54);
    const result = deal(deck);
    expect(result.hands.map(hand => hand.length)).toEqual([17, 17, 17]);
    expect(result.landlordCards).toHaveLength(3);
  });
});

describe('combinations', () => {
  const combo = (ranks: Parameters<typeof makeCards>[0]) => identifyCombo(makeCards(ranks));
  test.each([
    [['3'], 'single'],
    [['4', '4'], 'pair'],
    [['5', '5', '5'], 'triple'],
    [['6', '6', '6', '7'], 'triple_single'],
    [['7', '7', '7', '8', '8'], 'triple_pair'],
    [['3', '4', '5', '6', '7'], 'straight'],
    [['3', '3', '4', '4', '5', '5'], 'pairs'],
    [['3', '3', '3', '4', '4', '4'], 'plane'],
    [['3', '3', '3', '4', '4', '4', '7', '8'], 'plane_singles'],
    [['3', '3', '3', '4', '4', '4', '7', '7', '8', '8'], 'plane_pairs'],
    [['9', '9', '9', '9', '3', '4'], 'four_two'],
    [['9', '9', '9', '9', '3', '3', '4', '4'], 'four_two'],
    [['10', '10', '10', '10'], 'bomb'],
    [['SJ', 'BJ'], 'rocket'],
  ] as const)('recognizes %j as %s', (cards, type) => expect(combo([...cards])?.type).toBe(type));

  test('compares same types and bomb/rocket overrides', () => {
    expect(compareCombos(combo(['4'])!, combo(['3'])!)).toBe(true);
    expect(compareCombos(combo(['6', '6', '6', '6'])!, combo(['A'])!)).toBe(true);
    expect(compareCombos(combo(['SJ', 'BJ'])!, combo(['2', '2', '2', '2'])!)).toBe(true);
    expect(
      compareCombos(combo(['3', '4', '5', '6', '7', '8'])!, combo(['4', '5', '6', '7', '8'])!),
    ).toBe(false);
  });
  test('rejects a malicious request that repeats one physical card', () => {
    const hand = makeCards(['3', '4']);
    expect(validatePlay(hand, [hand[0]!, hand[0]!]).ok).toBe(false);
  });
  test('finds smallest automatic response for sequence combos and four-two', () => {
    expect(
      findSmallestPlay(
        makeCards(['4', '4', '5', '5', '6', '6', '9']),
        identifyCombo(makeCards(['3', '3', '4', '4', '5', '5']))!,
      ).map(c => c.rank),
    ).toEqual(['4', '4', '5', '5', '6', '6']);
    expect(
      findSmallestPlay(
        makeCards(['4', '4', '4', '5', '5', '5', '9', '8']),
        identifyCombo(makeCards(['3', '3', '3', '4', '4', '4', '7', '8']))!,
      ).map(c => c.rank),
    ).toEqual(['4', '4', '4', '5', '5', '5', '8', '9']);
    expect(
      findSmallestPlay(
        makeCards(['6', '6', '6', '6', '3', '4', '9']),
        identifyCombo(makeCards(['5', '5', '5', '5', '3', '4']))!,
      ).map(c => c.rank),
    ).toEqual(['6', '6', '6', '6', '3', '4']);
  });
});

describe('bidding and scoring', () => {
  test('resolves one caller and doubles each rob', () => {
    let state = createBidState(['a', 'b', 'c'], 'a');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'a', 'call'));
    expect(multiplier).toBe(1);
    ({ state, multiplier } = applyBidChoice(state, 'b', 'rob', multiplier));
    expect(multiplier).toBe(2);
    ({ state } = applyBidChoice(state, 'c', 'no_rob'));
    const result = applyBidChoice(state, 'a', 'no_rob', multiplier);
    expect(result.landlordPlayerId).toBe('b');
    expect(result.multiplier).toBe(2);
  });

  test('all no-call requests redeal', () => {
    let state = createBidState(['a', 'b', 'c'], 'a');
    ({ state } = applyBidChoice(state, 'a', 'no_call'));
    ({ state } = applyBidChoice(state, 'b', 'no_call'));
    expect(applyBidChoice(state, 'c', 'no_call').redeal).toBe(true);
  });

  test('candidate+queue: 1 call, 2 rob, 3 no_rob, 1 no_rob => 2 is landlord', () => {
    let state = createBidState(['a', 'b', 'c'], 'a');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'a', 'call'));
    ({ state, multiplier } = applyBidChoice(state, 'b', 'rob', multiplier));
    expect(multiplier).toBe(2);
    ({ state } = applyBidChoice(state, 'c', 'no_rob'));
    expect(applyBidChoice(state, 'a', 'no_rob').landlordPlayerId).toBe('b');
  });

  test('records multiplier events, spring, scoring and ranking', () => {
    let multiplier = 1;
    let events: ReturnType<typeof applyMultiplier>['events'] = [];
    ({ multiplier, events } = applyMultiplier(multiplier, events, 'rob_landlord', 'a', 1));
    ({ multiplier, events } = applyMultiplier(multiplier, events, 'spring', 'a', 2));
    expect(multiplier).toBe(4);
    expect(settleRound(['a', 'b', 'c'], { a: 100, b: 100, c: 100 }, 'a', true, multiplier)).toEqual(
      { a: 180, b: 60, c: 60 },
    );
    expect(
      finalRanking([
        { id: 'a', name: 'A', score: 80 },
        { id: 'b', name: 'B', score: 120 },
        { id: 'c', name: 'C', score: 120 },
      ]).map(x => x.playerId),
    ).toEqual(['b', 'c', 'a']);
  });
});
