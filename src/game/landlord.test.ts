import { describe, expect, test } from 'vitest';
import { applyBidChoice, createBidState, bidPrompt } from './landlord.js';

describe('landlord bidding (candidate+queue state machine)', () => {
  // Example 1: 1不叫, 2叫, 3抢, 2不抢 => 3是地主
  test('1 no_call, 2 call, 3 rob, 2 no_rob => 3 is landlord', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'p1', 'no_call'));
    expect(state.activePlayerIds).toEqual(['p2', 'p3']);
    expect(state.candidatePlayerId).toBeUndefined();
    ({ state, multiplier } = applyBidChoice(state, 'p2', 'call', multiplier));
    expect(state.candidatePlayerId).toBe('p2');
    expect(state.responseQueue).toEqual(['p3']);
    expect(multiplier).toBe(1); // 叫地主不加倍
    ({ state, multiplier } = applyBidChoice(state, 'p3', 'rob', multiplier));
    expect(state.candidatePlayerId).toBe('p3');
    expect(state.responseQueue).toEqual(['p2']);
    expect(multiplier).toBe(2); // 抢地主加倍
    const result = applyBidChoice(state, 'p2', 'no_rob', multiplier);
    expect(result.landlordPlayerId).toBe('p3');
    expect(result.state.responseQueue).toEqual([]);
  });

  // Example 2: 1叫, 2不抢, 3不抢 => 1是地主
  test('1 call, 2 no_rob, 3 no_rob => 1 is landlord', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    const multiplier = 1;
    ({ state } = applyBidChoice(state, 'p1', 'call'));
    expect(state.candidatePlayerId).toBe('p1');
    ({ state } = applyBidChoice(state, 'p2', 'no_rob'));
    expect(state.responseQueue).toEqual(['p3']);
    const result = applyBidChoice(state, 'p3', 'no_rob');
    expect(result.landlordPlayerId).toBe('p1');
  });

  // Example 3: 1叫, 2抢, 3不抢, 1不抢 => 2是地主
  test('1 call, 2 rob, 3 no_rob, 1 no_rob => 2 is landlord', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'p1', 'call'));
    ({ state, multiplier } = applyBidChoice(state, 'p2', 'rob', multiplier));
    expect(state.candidatePlayerId).toBe('p2');
    expect(multiplier).toBe(2);
    ({ state } = applyBidChoice(state, 'p3', 'no_rob'));
    expect(state.responseQueue).toEqual(['p1']);
    const result = applyBidChoice(state, 'p1', 'no_rob', multiplier);
    expect(result.landlordPlayerId).toBe('p2');
  });

  // Example 4: 1叫, 2抢, 3抢, 1不抢, 2不抢 => 3是地主
  test('1 call, 2 rob, 3 rob, 1 no_rob, 2 no_rob => 3 is landlord', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'p1', 'call'));
    ({ state, multiplier } = applyBidChoice(state, 'p2', 'rob', multiplier));
    expect(multiplier).toBe(2);
    ({ state, multiplier } = applyBidChoice(state, 'p3', 'rob', multiplier));
    expect(state.candidatePlayerId).toBe('p3');
    expect(state.responseQueue).toEqual(['p1', 'p2']);
    expect(multiplier).toBe(4);
    ({ state } = applyBidChoice(state, 'p1', 'no_rob'));
    expect(state.responseQueue).toEqual(['p2']);
    const result = applyBidChoice(state, 'p2', 'no_rob', multiplier);
    expect(result.landlordPlayerId).toBe('p3');
  });

  // Example 5: 1不叫, 2不叫, 3不叫 => 重新发牌
  test('1 no_call, 2 no_call, 3 no_call => redeal', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    ({ state } = applyBidChoice(state, 'p1', 'no_call'));
    ({ state } = applyBidChoice(state, 'p2', 'no_call'));
    const result = applyBidChoice(state, 'p3', 'no_call');
    expect(result.redeal).toBe(true);
  });

  // Example 6: 1不叫, 2叫, 3不抢 => 2是地主
  test('1 no_call, 2 call, 3 no_rob => 2 is landlord', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    ({ state } = applyBidChoice(state, 'p1', 'no_call'));
    ({ state } = applyBidChoice(state, 'p2', 'call'));
    expect(state.responseQueue).toEqual(['p3']);
    const result = applyBidChoice(state, 'p3', 'no_rob');
    expect(result.landlordPlayerId).toBe('p2');
  });

  test('each rob doubles multiplier, call does not', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'p1', 'call'));
    expect(multiplier).toBe(1);
    ({ state, multiplier } = applyBidChoice(state, 'p2', 'rob', multiplier));
    expect(multiplier).toBe(2);
    ({ state, multiplier } = applyBidChoice(state, 'p3', 'rob', multiplier));
    expect(multiplier).toBe(4);
  });

  test('player becomes landlord immediately when positive bid count reaches two after call then rob', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'p1', 'call', multiplier));
    ({ state, multiplier } = applyBidChoice(state, 'p2', 'rob', multiplier));
    ({ state, multiplier } = applyBidChoice(state, 'p3', 'rob', multiplier));
    const result = applyBidChoice(state, 'p1', 'rob', multiplier);
    expect(result.landlordPlayerId).toBe('p1');
    expect(result.multiplier).toBe(8);
    expect(result.state.counts.p1).toBe(2);
  });

  test('player becomes landlord immediately when rob count reaches two', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'p1', 'call', multiplier));
    ({ state, multiplier } = applyBidChoice(state, 'p2', 'rob', multiplier));
    ({ state, multiplier } = applyBidChoice(state, 'p3', 'rob', multiplier));
    ({ state } = applyBidChoice(state, 'p1', 'no_rob', multiplier));
    const result = applyBidChoice(state, 'p2', 'rob', multiplier);
    expect(result.landlordPlayerId).toBe('p2');
    expect(result.multiplier).toBe(8);
    expect(result.state.counts.p2).toBe(2);
  });

  test('no_call and no_rob do not double multiplier', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    let multiplier = 1;
    ({ state } = applyBidChoice(state, 'p1', 'call'));
    ({ state, multiplier } = applyBidChoice(state, 'p2', 'no_rob', multiplier));
    expect(multiplier).toBe(1);
  });

  test('players who no_call/no_rob do not enter responseQueue', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    ({ state } = applyBidChoice(state, 'p1', 'no_call'));
    // p1 is removed from active
    expect(state.activePlayerIds).not.toContain('p1');
    ({ state } = applyBidChoice(state, 'p2', 'call'));
    // Only p3 should be in responseQueue (p1 already gone)
    expect(state.responseQueue).toEqual(['p3']);
  });

  test('bidPrompt returns call_or_no_call when no candidate', () => {
    const state = createBidState(['p1', 'p2', 'p3'], 'p1');
    expect(bidPrompt(state)).toBe('call_or_no_call');
  });

  test('bidPrompt returns rob_or_no_rob when candidate exists', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    ({ state } = applyBidChoice(state, 'p1', 'call'));
    expect(bidPrompt(state)).toBe('rob_or_no_rob');
  });

  test('caller becomes landlord immediately if alone', () => {
    let state = createBidState(['p1', 'p2', 'p3'], 'p1');
    ({ state } = applyBidChoice(state, 'p1', 'no_call'));
    ({ state } = applyBidChoice(state, 'p2', 'no_call'));
    // Only p3 left
    const result = applyBidChoice(state, 'p3', 'call');
    expect(result.landlordPlayerId).toBe('p3');
  });
});
