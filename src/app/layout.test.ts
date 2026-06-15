import { describe, expect, test } from 'vitest';
import {
  LANDLORD_COLOR,
  cardLabel,
  formatActionPlay,
  formatPlayCards,
  handCardCell,
  handMarkerCell,
  playerActionText,
  playerPanelBorderColor,
  readyStatusText,
  playerTitle,
} from './components.js';
import { commandInputParts, commandSlotWidth, tableSeats } from './layout.js';
import { TURN_SECONDS } from '../game/types.js';
import type { Combo, Player } from '../game/types.js';
import { makeCards } from '../game/deck.js';

const players: Player[] = [
  {
    id: 'fyh',
    name: 'fyh',
    seatIndex: 0,
    score: 100,
    isHost: true,
    isReady: true,
    isConnected: true,
  },
  {
    id: 'p2',
    name: 'p2',
    seatIndex: 1,
    score: 100,
    isHost: false,
    isReady: true,
    isConnected: true,
  },
  {
    id: 'p3',
    name: 'p3',
    seatIndex: 2,
    score: 100,
    isHost: false,
    isReady: true,
    isConnected: true,
  },
];

describe('table layout', () => {
  test('keeps the next counter-clockwise player on the right for every viewer', () => {
    expect(tableSeats(players, 'fyh')).toMatchObject({
      self: { id: 'fyh' },
      right: { id: 'p2' },
      left: { id: 'p3' },
    });
    expect(tableSeats(players, 'p2')).toMatchObject({
      self: { id: 'p2' },
      right: { id: 'p3' },
      left: { id: 'fyh' },
    });
    expect(tableSeats(players, 'p3')).toMatchObject({
      self: { id: 'p3' },
      right: { id: 'fyh' },
      left: { id: 'p2' },
    });
  });

  test('uses D and X for jokers', () => {
    expect(cardLabel({ id: 'bj', rank: 'BJ', suit: 'joker' })).toBe('D');
    expect(cardLabel({ id: 'sj', rank: 'SJ', suit: 'joker' })).toBe('X');
  });

  test('uses card label width plus one for hand cells', () => {
    expect(handCardCell({ id: 'a', rank: 'A', suit: 'spade' })).toBe('A ');
    expect(handCardCell({ id: '10', rank: '10', suit: 'spade' })).toBe('10 ');
    expect(handMarkerCell({ id: 'a', rank: 'A', suit: 'spade' }, true)).toBe('^ ');
    expect(handMarkerCell({ id: '10', rank: '10', suit: 'spade' }, true)).toBe('^  ');
  });

  test('uses a 30 second turn deadline', () => expect(TURN_SECONDS).toBe(30));

  test('does not label players as farmers before landlord is known', () => {
    expect(playerTitle(players[0]!, false)).toBe('fyh');
    expect(playerTitle(players[0]!, true)).toBe('fyh [地主]');
    expect(playerTitle(players[1]!, false)).toBe('p2');
  });

  test('uses stable player panel border colors by role and low card count', () => {
    expect(playerPanelBorderColor({ count: 12, landlord: false })).toBe('gray');
    expect(playerPanelBorderColor({ count: 12, landlord: true })).toBe(LANDLORD_COLOR);
    expect(playerPanelBorderColor({ count: 2, landlord: false })).toBe('red');
    expect(playerPanelBorderColor({ count: 1, landlord: true })).toBe('red');
  });

  test('formats per-player plays with combo labels', () => {
    const singleCards = makeCards(['3']);
    const single: Combo = { type: 'single', mainRank: '3', length: 1, cards: singleCards };
    expect(formatActionPlay(single, singleCards)).toBe('3');
    const pairCards = makeCards(['3', '3']);
    const pair: Combo = { type: 'pair', mainRank: '3', length: 2, cards: pairCards };
    expect(formatActionPlay(pair, pairCards)).toBe('对3：3 3');
    const rocketCards = makeCards(['SJ', 'BJ']);
    const rocket: Combo = { type: 'rocket', mainRank: 'BJ', length: 2, cards: rocketCards };
    expect(formatActionPlay(rocket, rocketCards)).toBe('王炸：D X');
    expect(formatPlayCards(makeCards(['3', '2', 'A']))).toBe('2 A 3');
  });

  test('formats action text without seat prefixes', () => {
    const cards = makeCards(['4', '4', '4', '3', '3']);
    const combo: Combo = { type: 'triple_pair', mainRank: '4', length: 5, cards };
    expect(playerActionText({ type: 'play', cards, combo })).toBe('三带一对：4 4 4 3 3');
    expect(playerActionText({ type: 'pass' })).toBe('不出');
    expect(playerActionText({ type: 'bid', bidChoice: 'rob' })).toBe('抢地主');
    expect(playerActionText()).toBe('等待');
  });

  test('formats ready status for action areas', () => {
    expect(readyStatusText({ ...players[0]!, isReady: false })).toBe('未准备');
    expect(readyStatusText({ ...players[0]!, isReady: true })).toBe('已准备');
    expect(readyStatusText({ ...players[0]!, isAuto: true })).toBe('托管中');
    expect(readyStatusText({ ...players[0]!, isConnected: false })).toBe('已断线');
  });

  test('reserves a stable command slot inside the table', () => {
    expect(commandSlotWidth(100)).toBe(30);
    expect(commandSlotWidth(120)).toBe(36);
    expect(commandSlotWidth(153)).toBe(36);
  });

  test('keeps slash command input to a single visible line around the cursor', () => {
    const end = commandInputParts('abcdefghijklmnop', 16, 10);
    expect(`${end.before}${end.cursor}${end.after}`).toHaveLength(10);
    expect(`${end.before}${end.cursor}${end.after}`).toBe('hijklmnop ');
    const middle = commandInputParts('abcdefghijklmnop', 5, 10);
    expect(`${middle.before}${middle.cursor}${middle.after}`).toHaveLength(10);
    expect(middle.cursor).toBe('f');
  });
});
