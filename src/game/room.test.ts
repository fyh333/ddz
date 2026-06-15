import { describe, expect, test, vi } from 'vitest';
import { Room } from './room.js';
import { createBidState } from './landlord.js';
import { makeCards } from './deck.js';
import { RANK_VALUE, sortCards } from './deck.js';
import { identifyCombo } from './rules.js';

function lobby() {
  const r = new Room('A', 3, 99, 'room', '123456');
  const a = r.addPlayer('A', true, 'a');
  const b = r.addPlayer('B', false, 'b');
  const c = r.addPlayer('C', false, 'c');
  return { r, a, b, c };
}
describe('authoritative room', () => {
  test('reveals dealt cards from high to low every 200ms and starts bidding only after the animation', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.setReady(a);
    r.setReady(b);
    expect(r.state.phase).toBe('lobby');
    r.setReady(c);
    expect(r.state.phase).toBe('dealing');
    expect(r.state.deadlineAt).toBeUndefined();
    expect(r.publicState(a).hand).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(r.publicState(a).hand).toHaveLength(1);
    vi.advanceTimersByTime(3_200);
    const visible = r.publicState(a).hand;
    expect(visible).toHaveLength(17);
    expect(visible.map(card => RANK_VALUE[card.rank])).toEqual(
      [...visible].map(card => RANK_VALUE[card.rank]).sort((x, y) => y - x),
    );
    expect(r.state.phase).toBe('dealing');
    expect(r.state.deadlineAt).toBeUndefined();
    vi.advanceTimersByTime(200);
    expect(r.state.phase).toBe('landlord_bidding');
    expect(r.state.deadlineAt).toBeDefined();
    expect('hands' in r.publicState(a)).toBe(false);
    vi.useRealTimers();
  });
  test('can randomize table seats independent of join order', () => {
    const { r, a, b, c } = lobby();
    r.assignSeats([c, a, b]);
    expect(r.state.players.map(p => [p.id, p.seatIndex])).toEqual([
      [a, 1],
      [b, 2],
      [c, 0],
    ]);
  });
  test('keeps table seats fixed after the first round starts', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.assignSeats([c, a, b]);
    const fixedSeats = r.state.players.map(p => [p.id, p.seatIndex]);
    r.state.currentRound = 1;
    for (let i = 0; i < 10; i++) {
      r.startRound();
      expect(r.state.players.map(p => [p.id, p.seatIndex])).toEqual(fixedSeats);
      r.state.currentRound = 1;
    }
    vi.useRealTimers();
  });
  test('stores chat messages briefly and rate limits each player', () => {
    vi.useFakeTimers();
    const { r, a, b } = lobby();
    r.sendChat(a, '123456789012345678901234567890xxx');
    expect(r.publicState(b).chatMessages[a]?.text).toBe('123456789012345678901234567890');
    expect(() => r.sendChat(a, 'too soon')).toThrow('消息发送太频繁');
    vi.advanceTimersByTime(3_999);
    expect(r.state.chatMessages[a]?.text).toBeTruthy();
    vi.advanceTimersByTime(1);
    expect(r.state.chatMessages[a]).toBeUndefined();
    vi.advanceTimersByTime(2_000);
    r.sendChat(a, 'again');
    expect(r.state.chatMessages[a]?.text).toBe('again');
    vi.useRealTimers();
  });
  test('validates turn, removes cards, and clears after two passes', () => {
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = a;
    r.state.hands = { a: makeCards(['3', '4']), b: makeCards(['5']), c: makeCards(['6']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    r.play(a, [r.state.hands[a]![0]!.id]);
    expect(() => r.play(c, [r.state.hands[c]![0]!.id])).toThrow();
    r.pass(b);
    r.pass(c);
    expect(r.state.lastPlay).toBeUndefined();
    expect(r.state.currentTurnPlayerId).toBe(a);
  });
  test('rejects unknown and duplicated card ids from clients', () => {
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.currentTurnPlayerId = a;
    r.state.hands = { a: makeCards(['3']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    expect(() => r.play(a, ['unknown'])).toThrow('手牌中不存在');
    expect(() => r.play(a, [r.state.hands[a]![0]!.id, r.state.hands[a]![0]!.id])).toThrow('重复');
  });
  test('pauses active game on disconnect', () => {
    const { r, a, b } = lobby();
    r.state.phase = 'playing';
    r.state.deadlineAt = Date.now() + 1000;
    r.disconnect(b);
    expect(r.state.phase).toBe('paused');
    expect(r.state.deadlineAt).toBeUndefined();
    expect(r.state.players.find(p => p.id === b)?.isConnected).toBe(false);
    r.disconnect(a);
  });
  test('terminates active game when a player leaves intentionally', () => {
    const { r, b } = lobby();
    r.state.phase = 'playing';
    r.state.deadlineAt = Date.now() + 1000;
    r.leave(b);
    expect(r.state.phase).toBe('terminated');
    expect(r.state.message).toBe('B已离开，游戏终止');
    expect(r.state.deadlineAt).toBeUndefined();
    expect(r.state.currentTurnPlayerId).toBeUndefined();
    expect(r.state.playerActions).toEqual({});
  });
  test('adds landlord cards and doubles only once when bottom contains both jokers', () => {
    const { r, a, b, c } = lobby();
    r.state.phase = 'landlord_bidding';
    r.state.hands = { a: makeCards(['3']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.landlordCards = makeCards(['SJ', 'BJ', 'A']);
    r.state.bidState = createBidState([a, b, c], a);
    r.state.currentTurnPlayerId = a;
    r.chooseLandlord(a, 'call');
    r.chooseLandlord(b, 'no_rob');
    r.chooseLandlord(c, 'no_rob');
    expect(r.state.landlordPlayerId).toBe(a);
    expect(r.state.hands[a]).toHaveLength(4);
    expect(r.state.landlordHighlightCardIds).toEqual(r.state.landlordCards.map(card => card.id));
    expect(r.state.landlordHighlightUntil! - Date.now()).toBe(1000);
    expect(r.state.roundMultiplier).toBe(2);
    expect(r.state.multiplierEvents.map(x => x.type)).toEqual(['joker_in_landlord_cards']);
  });
  test('second positive landlord bid immediately determines landlord', () => {
    const { r, a, b, c } = lobby();
    r.state.phase = 'landlord_bidding';
    r.state.hands = { a: makeCards(['3']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.landlordCards = makeCards(['6', '7', '8']);
    r.state.bidState = createBidState([a, b, c], a);
    r.state.currentTurnPlayerId = a;
    r.chooseLandlord(a, 'call');
    r.chooseLandlord(b, 'rob');
    r.chooseLandlord(c, 'rob');
    r.chooseLandlord(a, 'rob');
    expect(r.state.phase).toBe('playing');
    expect(r.state.landlordPlayerId).toBe(a);
    expect(r.state.roundMultiplier).toBe(8);
    expect(r.state.multiplierEvents.map(x => x.type)).toEqual([
      'rob_landlord',
      'rob_landlord',
      'rob_landlord',
    ]);
  });
  test('all players declining landlord enters redeal and resets bidding before dealing again', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.state.currentRound = 1;
    r.startRound();
    vi.advanceTimersByTime(3_600);
    const roundNumber = r.state.currentRound;
    const firstBidState = r.state.bidState;
    const first = r.state.currentTurnPlayerId!;
    r.chooseLandlord(first, 'no_call');
    r.chooseLandlord(r.state.currentTurnPlayerId!, 'no_call');
    r.chooseLandlord(r.state.currentTurnPlayerId!, 'no_call');
    expect(r.state.phase).toBe('dealing');
    expect(r.state.message).toBeUndefined();
    expect(r.state.bidState).toBeUndefined();
    expect(r.state.currentTurnPlayerId).toBeUndefined();
    expect(r.publicState(a).hand).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(r.publicState(a).hand).toHaveLength(1);
    vi.advanceTimersByTime(3_400);
    expect(r.state.phase).toBe('landlord_bidding');
    expect(r.state.currentRound).toBe(roundNumber);
    expect(r.state.bidState).not.toBe(firstBidState);
    expect(r.state.bidState?.bidHistory).toEqual([]);
    expect([a, b, c]).toContain(r.state.currentTurnPlayerId);
    expect(Object.values(r.state.hands).every(hand => hand.length === 17)).toBe(true);
    vi.useRealTimers();
  });
  test('records bomb plus spring and settles a landlord win', () => {
    const { r, a, b, c } = lobby();
    r.state.totalRounds = 3;
    r.state.currentRound = 1;
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = a;
    r.state.hands = {
      a: makeCards(['3', '3', '3', '3']),
      b: makeCards(['4']),
      c: makeCards(['5']),
    };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    r.play(
      a,
      r.state.hands[a]!.map(x => x.id),
    );
    expect(r.state.multiplierEvents.map(x => x.type)).toEqual(['bomb', 'spring']);
    expect(r.state.players.find(p => p.id === a)?.score).toBe(180);
    expect(r.state.roundResult?.landlordWins).toBe(true);
  });
  test('records anti spring when farmers win after landlords only play', () => {
    const { r, a, b, c } = lobby();
    r.state.totalRounds = 3;
    r.state.currentRound = 1;
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = b;
    r.state.hands = { a: makeCards(['9']), b: makeCards(['3']), c: makeCards(['5']) };
    r.state.successfulPlayCount = { a: 1, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 1, b: 0, c: 0 };
    r.play(b, [r.state.hands[b]![0]!.id]);
    expect(r.state.multiplierEvents.map(x => x.type)).toEqual(['anti_spring']);
    expect(r.state.players.find(p => p.id === a)?.score).toBe(60);
    expect(r.state.roundResult?.landlordWins).toBe(false);
  });
  test('can complete an entire authoritative round and produce final ranking', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.state.currentRound = 2;
    r.setReady(a);
    r.setReady(b);
    r.setReady(c);
    vi.advanceTimersByTime(3_600);
    const first = r.state.currentTurnPlayerId!;
    r.chooseLandlord(first, 'call');
    while (r.state.phase === 'landlord_bidding')
      r.chooseLandlord(r.state.currentTurnPlayerId!, 'no_rob');
    for (let moves = 0; r.state.phase === 'playing' && moves < 500; moves++) {
      const id = r.state.currentTurnPlayerId!;
      const ascending = sortCards(r.state.hands[id]!, false);
      const last = r.state.lastPlay;
      if (!last) {
        r.play(id, [ascending[0]!.id]);
        continue;
      }
      const higher = ascending.find(
        card => RANK_VALUE[card.rank] > RANK_VALUE[last.cards[0]!.rank],
      );
      if (higher) r.play(id, [higher.id]);
      else r.pass(id);
    }
    expect(r.state.phase).toBe('game_finished');
    expect(r.state.ranking).toHaveLength(3);
    expect(r.state.ranking?.map(x => x.score).reduce((a, b) => a + b, 0)).toBe(300);
    vi.useRealTimers();
  });
  test('non-final round reveals final play, then waits for all players to ready again before next round', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.state.currentRound = 1;
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = a;
    r.state.hands = { a: makeCards(['3']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    r.play(a, [r.state.hands[a]![0]!.id]);
    expect(r.state.phase).toBe('round_reveal');
    expect(r.state.playerActions[a]?.type).toBe('play');
    expect(r.state.playerActions[b]?.type).toBe('remaining_cards');
    expect(r.state.playerActions[c]?.type).toBe('remaining_cards');
    expect(r.state.roundResult?.scoreChanges[a]).toBeGreaterThan(0);
    expect(r.state.players.map(p => p.isReady)).toEqual([false, false, false]);
    expect(() => r.setReady(a)).toThrow('当前不能准备');
    vi.advanceTimersByTime(3_000);
    expect(r.state.phase).toBe('round_ready');
    r.setReady(a);
    r.setReady(b);
    expect(r.state.phase).toBe('round_ready');
    r.setReady(c);
    expect(r.state.phase).toBe('dealing');
    vi.advanceTimersByTime(3_599);
    expect(r.state.phase).toBe('dealing');
    vi.advanceTimersByTime(1);
    expect(r.state.phase).toBe('landlord_bidding');
    expect(r.state.currentRound).toBe(2);
    vi.useRealTimers();
  });
  test('timeout uses selected legal cards only when active play is required', () => {
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = a;
    r.state.hands = { a: makeCards(['3', '4']), b: makeCards(['5']), c: makeCards(['6']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    r.updateSelection(a, [r.state.hands[a]![1]!.id]);
    r.handleTimeoutForCurrentTurn();
    expect(r.state.lastPlay?.cards.map(card => card.rank)).toEqual(['4']);
  });
  test('timeout enters auto play and uses selected legal cards before passing', () => {
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = a;
    r.state.hands = { a: makeCards(['3', '9']), b: makeCards(['5', '6']), c: makeCards(['7']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    r.play(a, [r.state.hands[a]![0]!.id]);
    expect(r.state.currentTurnPlayerId).toBe(b);
    r.updateSelection(b, [r.state.hands[b]![1]!.id]);
    r.handleTimeoutForCurrentTurn();
    expect(r.state.players.find(p => p.id === b)?.isAuto).toBe(true);
    expect(r.state.lastPlay?.playerId).toBe(b);
    expect(r.state.lastPlay?.cards.map(card => card.rank)).toEqual(['6']);
  });
  test('timeout without a selection plays the smallest legal single, regardless of splitting', () => {
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = b;
    r.state.hands = {
      a: makeCards(['3']),
      b: makeCards(['2', 'K', 'Q', 'J', 'J', '10', '10', '10', '9', '8', '8', '6', '5', '4']),
      c: makeCards(['7']),
    };
    r.state.lastPlay = {
      playerId: a,
      cards: makeCards(['10']),
      combo: identifyCombo(makeCards(['10']))!,
    };
    r.state.successfulPlayCount = { a: 1, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 1, b: 0, c: 0 };
    r.handleTimeoutForCurrentTurn();
    expect(r.state.lastPlay?.playerId).toBe(b);
    expect(r.state.lastPlay?.cards.map(card => card.rank)).toEqual(['J']);
  });
  test('auto play waits briefly, skips when unable to beat, and can be cancelled', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = a;
    r.state.hands = { a: makeCards(['3', 'A']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    r.state.players.find(p => p.id === b)!.isAuto = true;
    r.play(a, [r.state.hands[a]![1]!.id]);
    expect(r.state.currentTurnPlayerId).toBe(b);
    vi.advanceTimersByTime(1_999);
    expect(r.state.playerActions[b]?.type).toBe('timer');
    vi.advanceTimersByTime(2_001);
    expect(r.state.playerActions[b]?.type).toBe('pass');
    r.cancelAuto(b);
    expect(r.state.players.find(p => p.id === b)?.isAuto).toBe(false);
    vi.useRealTimers();
  });
  test('player pause hides hands, resumes through all-player ready, and preserves turn', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = b;
    r.state.deadlineAt = Date.now() + 20_000;
    r.state.hands = { a: makeCards(['3']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    r.state.playerActions[b] = { type: 'timer', deadlineAt: r.state.deadlineAt };
    vi.advanceTimersByTime(7_000);
    r.pauseGame(b);
    expect(r.state.phase).toBe('paused');
    expect(r.state.pausePlayerId).toBe(b);
    expect(r.state.playerActions[b]?.type).not.toBe('timer');
    expect(r.publicState(b).hand[0]?.rank).toBe('HIDDEN');
    r.requestResume(b);
    expect(r.state.phase).toBe('resume_ready');
    expect(r.state.players.find(p => p.id === b)?.isReady).toBe(true);
    r.setReady(a);
    r.setReady(c);
    expect(r.state.phase).toBe('playing');
    expect(r.state.currentTurnPlayerId).toBe(b);
    expect(r.state.deadlineAt! - Date.now()).toBe(13_000);
    expect(r.publicState(b).hand[0]?.rank).toBe('4');
    vi.useRealTimers();
  });
  test('resume ready starts immediately when all players ready within five seconds', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = b;
    r.state.deadlineAt = Date.now() + 20_000;
    r.state.hands = { a: makeCards(['3']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    vi.advanceTimersByTime(7_000);
    r.pauseGame(b);
    r.requestResume(b);
    vi.advanceTimersByTime(4_999);
    r.setReady(a);
    r.setReady(c);
    expect(r.state.phase).toBe('playing');
    expect(r.state.deadlineAt! - Date.now()).toBe(13_000);
    vi.useRealTimers();
  });
  test('resume ready delays five seconds when readiness takes too long and extends current timer by up to ten seconds', () => {
    vi.useFakeTimers();
    const { r, a, b, c } = lobby();
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = b;
    r.state.deadlineAt = Date.now() + 25_000;
    r.state.hands = { a: makeCards(['3']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    vi.advanceTimersByTime(5_000);
    r.pauseGame(b);
    r.requestResume(b);
    vi.advanceTimersByTime(5_001);
    r.setReady(a);
    r.setReady(c);
    expect(r.state.phase).toBe('resume_ready');
    expect(r.state.resumeCountdownDeadlineAt! - Date.now()).toBe(5_000);
    vi.advanceTimersByTime(4_999);
    expect(r.state.phase).toBe('resume_ready');
    vi.advanceTimersByTime(1);
    expect(r.state.phase).toBe('playing');
    expect(r.state.deadlineAt! - Date.now()).toBe(30_000);
    vi.useRealTimers();
  });
  test('round reveal marks an auto player even when they made the final play', () => {
    const { r, a, b, c } = lobby();
    r.state.currentRound = 1;
    r.state.phase = 'playing';
    r.state.landlordPlayerId = a;
    r.state.currentTurnPlayerId = a;
    r.state.players.find(p => p.id === a)!.isAuto = true;
    r.state.hands = { a: makeCards(['3']), b: makeCards(['4']), c: makeCards(['5']) };
    r.state.successfulPlayCount = { a: 0, b: 0, c: 0 };
    r.state.cardsPlayedCount = { a: 0, b: 0, c: 0 };
    r.play(a, [r.state.hands[a]![0]!.id]);
    expect(r.state.phase).toBe('round_reveal');
    expect(r.state.playerActions[a]?.text).toBe('托管中，暂时无法准备');
  });
});
