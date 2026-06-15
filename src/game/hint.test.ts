import { describe, expect, test } from 'vitest';
import { makeCards } from './deck.js';
import { hintCandidates, nextHintSelection } from './hint.js';
import { identifyCombo } from './rules.js';

describe('play hints', () => {
  test('prefers the smallest non-split single for free play', () => {
    const hand = makeCards(['3', '3', '4', '5', '5', '5']);
    expect(hintCandidates(hand)[0]?.map(card => card.rank)).toEqual(['4']);
  });

  test('orders same-type non-splits, splits, bombs, then rocket', () => {
    const hand = makeCards(['4', '5', '5', '6', '6', '6', '7', '7', '7', '7', 'SJ', 'BJ']);
    const previous = identifyCombo(makeCards(['3']))!;
    expect(hintCandidates(hand, previous).map(cards => cards.map(card => card.rank))).toEqual([
      ['4'],
      ['5'],
      ['6'],
      ['7'],
      ['SJ'],
      ['BJ'],
      ['7', '7', '7', '7'],
      ['SJ', 'BJ'],
    ]);
  });

  test('only repeated ranks and rocket count as split cards', () => {
    const hand = makeCards([
      'BJ',
      'SJ',
      '2',
      'K',
      'Q',
      'J',
      'J',
      '10',
      '10',
      '10',
      '9',
      '8',
      '8',
      '6',
      '5',
      '4',
    ]);
    const previous = identifyCombo(makeCards(['10']))!;
    expect(hintCandidates(hand, previous)[0]?.map(card => card.rank)).toEqual(['Q']);
  });

  test('does not count a card as split merely because it belongs to a straight', () => {
    const hand = makeCards(['3', '4', '5', '6', '7', '8']);
    const previous = identifyCombo(makeCards(['3']))!;
    expect(hintCandidates(hand, previous)[0]?.map(card => card.rank)).toEqual(['4']);
  });

  test('an intact pair from connected pairs is not split', () => {
    const hand = makeCards(['4', '4', '5', '5', '6', '6']);
    const previous = identifyCombo(makeCards(['3', '3']))!;
    expect(hintCandidates(hand, previous)[0]?.map(card => card.rank)).toEqual(['4', '4']);
  });

  test('an intact triple from a plane is not split', () => {
    const hand = makeCards(['6', '6', '6', '7', '7', '7']);
    const previous = identifyCombo(makeCards(['5', '5', '5']))!;
    expect(hintCandidates(hand, previous)[0]?.map(card => card.rank)).toEqual(['6', '6', '6']);
  });

  test('pairs taken from connected triples are still split cards', () => {
    const hand = makeCards(['7', '7', '7', '6', '6', '6', '5', '4']);
    const previous = identifyCombo(makeCards(['3', '3']))!;
    expect(hintCandidates(hand, previous).map(cards => cards.map(card => card.rank))).toEqual([
      ['6', '6'],
      ['7', '7'],
    ]);
  });

  test('only suggests larger bombs and rocket against a bomb', () => {
    const hand = makeCards(['4', '4', '4', '4', '6', '6', '6', '6', 'SJ', 'BJ']);
    const previous = identifyCombo(makeCards(['5', '5', '5', '5']))!;
    expect(hintCandidates(hand, previous).map(cards => cards.map(card => card.rank))).toEqual([
      ['6', '6', '6', '6'],
      ['SJ', 'BJ'],
    ]);
  });

  test('cycles from the current candidate and resets invalid selections', () => {
    const hand = makeCards(['4', '5', '6']);
    const previous = identifyCombo(makeCards(['3']))!;
    const first = nextHintSelection(hand, previous, []);
    const second = nextHintSelection(hand, previous, first);
    expect(first).toEqual([hand[0]!.id]);
    expect(second).toEqual([hand[1]!.id]);
    expect(nextHintSelection(hand, previous, ['invalid'])).toEqual(first);
  });

  test('treats equivalent physical cards as the same candidate when cycling', () => {
    const hand = makeCards(['4', '4', '5', '5', '6']);
    const previous = identifyCombo(makeCards(['3']))!;
    expect(nextHintSelection(hand, previous, [hand[1]!.id])).toEqual([hand[2]!.id]);
  });

  test('has no candidates against a rocket', () => {
    const hand = makeCards(['3', '3', '3', '3', 'SJ', 'BJ']);
    const previous = identifyCombo(makeCards(['SJ', 'BJ']))!;
    expect(hintCandidates(hand, previous)).toEqual([]);
  });
});
