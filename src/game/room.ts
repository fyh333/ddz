import { EventEmitter } from 'node:events';
import { randomInt } from 'node:crypto';
import { createDeck, deal, shuffle, sortCards } from './deck.js';
import { applyBidChoice, bidPrompt, createBidState } from './landlord.js';
import { applyMultiplier, finalRanking, settleRound } from './scoring.js';
import { validatePlay, findSmallestPlay } from './rules.js';
import { BASE_SCORE, INITIAL_SCORE, TURN_SECONDS } from './types.js';
import type {
  BidChoice,
  Card,
  Combo,
  LandlordBidState,
  MultiplierEvent,
  Player,
  PlayerAction,
  Ranking,
} from './types.js';

export type GamePhase =
  | 'lobby'
  | 'landlord_bidding'
  | 'playing'
  | 'round_reveal'
  | 'round_ready'
  | 'dealing'
  | 'game_finished'
  | 'paused'
  | 'resume_ready'
  | 'terminated';
export interface LastPlay {
  playerId: string;
  cards: Card[];
  combo: Combo;
}
export interface RoundResult {
  winnerIds: string[];
  landlordWins: boolean;
  multiplier: number;
  scoreChanges: Record<string, number>;
  scores: Record<string, number>;
}
export interface ChatMessage {
  playerId: string;
  text: string;
  expiresAt: number;
}
export interface RoomState {
  roomId: string;
  hostName: string;
  password: string;
  totalRounds: 3 | 6 | 9;
  currentRound: number;
  phase: GamePhase;
  players: Player[];
  hands: Record<string, Card[]>;
  landlordCards: Card[];
  landlordPlayerId?: string;
  dealingVisibleCount?: number;
  landlordHighlightCardIds?: string[];
  landlordHighlightUntil?: number;
  bidState?: LandlordBidState;
  currentTurnPlayerId?: string;
  deadlineAt?: number;
  lastPlay?: LastPlay;
  consecutivePassCount: number;
  roundMultiplier: number;
  multiplierEvents: MultiplierEvent[];
  successfulPlayCount: Record<string, number>;
  cardsPlayedCount: Record<string, number>;
  roundResult?: RoundResult;
  ranking?: Ranking[];
  pausedFrom?: Exclude<GamePhase, 'paused'>;
  pausePlayerId?: string;
  pausePlayerName?: string;
  remainingTurnMs?: number;
  resumeReadyStartedAt?: number;
  resumeCountdownDeadlineAt?: number;
  message?: string;
  playerActions: Record<string, PlayerAction>;
  chatMessages: Record<string, ChatMessage>;
}
export interface PublicRoomState extends Omit<RoomState, 'password' | 'hands' | 'bidState'> {
  hand: Card[];
  handCounts: Record<string, number>;
  bidState?: LandlordBidState;
}

export class Room extends EventEmitter {
  state: RoomState;
  private timer?: NodeJS.Timeout;
  private autoTimer?: NodeJS.Timeout;
  private revealTimer?: NodeJS.Timeout;
  private dealTimer?: NodeJS.Timeout;
  private resumeTimer?: NodeJS.Timeout;
  private chatTimers = new Map<string, NodeJS.Timeout>();
  private lastChatAt: Record<string, number> = {};
  private seatsAssigned = false;
  private selectedCardIds: Record<string, string[]> = {};
  constructor(
    hostName: string,
    totalRounds: 3 | 6 | 9,
    readonly turnSeconds = TURN_SECONDS,
    roomId: string = crypto.randomUUID(),
    readonly password: string = String(randomInt(100000, 1000000)),
  ) {
    super();
    this.state = {
      roomId,
      hostName,
      password,
      totalRounds,
      currentRound: 0,
      phase: 'lobby',
      players: [],
      hands: {},
      landlordCards: [],
      consecutivePassCount: 0,
      roundMultiplier: 1,
      multiplierEvents: [],
      successfulPlayCount: {},
      cardsPlayedCount: {},
      playerActions: {},
      chatMessages: {},
    };
  }
  info() {
    return {
      roomId: this.state.roomId,
      hostName: this.state.hostName,
      totalRounds: this.state.totalRounds,
      currentPlayers: this.state.players.length,
      maxPlayers: 3,
      initialScore: INITIAL_SCORE,
      baseScore: BASE_SCORE,
      baseMultiplier: 1,
      joinable: this.state.phase === 'lobby' && this.state.players.length < 3,
    };
  }
  addPlayer(name: string, isHost = false, id: string = crypto.randomUUID()) {
    name = name.trim();
    if (!name) throw new Error('玩家名称不能为空');
    if (this.state.phase !== 'lobby') throw new Error('游戏已经开始');
    if (this.state.players.length >= 3) throw new Error('房间已满');
    if (this.state.players.some(p => p.name === name)) throw new Error('玩家名称不能重复');
    const seatIndex = this.state.players.length as 0 | 1 | 2;
    this.state.players.push({
      id,
      name,
      seatIndex,
      score: INITIAL_SCORE,
      isHost,
      isReady: false,
      isConnected: true,
      isAuto: false,
      pauseChancesLeft: 3,
    });
    this.broadcast();
    return id;
  }
  setReady(playerId: string) {
    if (!['lobby', 'round_ready', 'resume_ready'].includes(this.state.phase))
      throw new Error('当前不能准备');
    const p = this.player(playerId);
    if (this.state.phase === 'round_ready' && p.isAuto) throw new Error('托管中暂时无法准备');
    p.isReady = !p.isReady;
    if (this.state.phase === 'round_ready' && p.isReady)
      this.state.playerActions[playerId] = { type: 'ready' };
    this.broadcast();
    if (this.state.players.length === 3 && this.state.players.every(x => x.isReady)) {
      if (this.state.phase === 'resume_ready') this.handleAllResumeReady();
      else this.beginDealing();
    }
  }
  private beginDealing() {
    this.clearTimer();
    this.clearDealTimer();
    this.startRound();
  }
  assignSeats(order: string[]) {
    if (order.length !== this.state.players.length || new Set(order).size !== order.length)
      throw new Error('座位顺序不合法');
    for (const player of this.state.players) {
      const seatIndex = order.indexOf(player.id);
      if (seatIndex < 0) throw new Error('座位顺序不合法');
      player.seatIndex = seatIndex as 0 | 1 | 2;
    }
    this.seatsAssigned = true;
  }
  startRound() {
    this.clearTimer();
    this.clearAutoTimer();
    this.clearRevealTimer();
    this.clearDealTimer();
    this.clearResumeTimer();
    const ids = this.state.players.map(p => p.id);
    const dealt = deal(shuffle(createDeck()));
    if (!this.seatsAssigned) this.assignSeats(shuffle(ids));
    this.selectedCardIds = {};
    this.state.currentRound++;
    this.state.phase = 'dealing';
    this.state.hands = Object.fromEntries(ids.map((id, i) => [id, sortCards(dealt.hands[i]!)]));
    this.state.landlordCards = dealt.landlordCards;
    this.state.landlordPlayerId = undefined;
    this.state.lastPlay = undefined;
    this.state.consecutivePassCount = 0;
    this.state.roundMultiplier = 1;
    this.state.multiplierEvents = [];
    this.state.successfulPlayCount = Object.fromEntries(ids.map(id => [id, 0]));
    this.state.cardsPlayedCount = Object.fromEntries(ids.map(id => [id, 0]));
    this.state.roundResult = undefined;
    this.state.message = undefined;
    this.state.playerActions = {};
    this.state.bidState = undefined;
    this.state.currentTurnPlayerId = undefined;
    this.state.deadlineAt = undefined;
    this.state.dealingVisibleCount = 0;
    this.state.landlordHighlightCardIds = undefined;
    this.state.landlordHighlightUntil = undefined;
    for (const p of this.state.players) p.isReady = false;
    this.broadcast();
    this.scheduleNextDealtCard();
  }
  updateSelection(playerId: string, cardIds: string[]) {
    this.player(playerId);
    const handIds = new Set((this.state.hands[playerId] ?? []).map(card => card.id));
    this.selectedCardIds[playerId] = [...new Set(cardIds)].filter(id => handIds.has(id));
  }
  sendChat(playerId: string, text: string) {
    this.player(playerId);
    const now = Date.now();
    if (now - (this.lastChatAt[playerId] ?? 0) < 6000) throw new Error('消息发送太频繁');
    const clean = Array.from(text.trim()).slice(0, 30).join('');
    if (!clean) throw new Error('消息不能为空');
    this.lastChatAt[playerId] = now;
    const oldTimer = this.chatTimers.get(playerId);
    if (oldTimer) clearTimeout(oldTimer);
    this.state.chatMessages[playerId] = { playerId, text: clean, expiresAt: now + 4000 };
    this.chatTimers.set(
      playerId,
      setTimeout(() => {
        delete this.state.chatMessages[playerId];
        this.chatTimers.delete(playerId);
        this.broadcast();
      }, 4000),
    );
    this.broadcast();
  }
  chooseLandlord(playerId: string, choice: BidChoice) {
    if (this.state.phase !== 'landlord_bidding' || !this.state.bidState)
      throw new Error('当前不是叫地主阶段');
    const expected = bidPrompt(this.state.bidState);
    if (expected === 'call_or_no_call' && !['call', 'no_call'].includes(choice))
      throw new Error('当前应选择叫地主或不叫');
    if (expected === 'rob_or_no_rob' && !['rob', 'no_rob'].includes(choice))
      throw new Error('当前应选择抢地主或不抢');
    // Record bid action for this player
    this.state.playerActions[playerId] = { type: 'bid', bidChoice: choice };
    // Track bid history
    this.state.bidState.bidHistory = [...this.state.bidState.bidHistory, { playerId, choice }];
    const result = applyBidChoice(
      this.state.bidState,
      playerId,
      choice,
      this.state.roundMultiplier,
    );
    this.state.bidState = result.state;
    if (choice === 'rob') this.multiply('rob_landlord', playerId);
    if (result.redeal) {
      this.beginRedeal();
      return;
    }
    if (result.landlordPlayerId) {
      this.makeLandlord(result.landlordPlayerId);
      return;
    }
    this.state.currentTurnPlayerId = result.state.currentTurnPlayerId;
    this.setDeadline();
    this.broadcast();
  }
  play(playerId: string, cardIds: string[]) {
    this.assertTurn(playerId, 'playing');
    const hand = this.state.hands[playerId]!;
    const chosen = cardIds
      .map(id => hand.find(c => c.id === id))
      .filter((x): x is Card => Boolean(x));
    if (chosen.length !== cardIds.length) throw new Error('手牌中不存在所选牌');
    const previous =
      this.state.lastPlay?.playerId === playerId ? undefined : this.state.lastPlay?.combo;
    const result = validatePlay(hand, chosen, previous);
    if (!result.ok) throw new Error(result.message);
    const ids = new Set(chosen.map(c => c.id));
    this.state.hands[playerId] = hand.filter(c => !ids.has(c.id));
    this.state.lastPlay = { playerId, cards: chosen, combo: result.combo };
    this.selectedCardIds[playerId] = [];
    this.state.playerActions[playerId] = { type: 'play', combo: result.combo, cards: chosen };
    this.state.successfulPlayCount[playerId]++;
    this.state.cardsPlayedCount[playerId] += chosen.length;
    this.state.consecutivePassCount = 0;
    if (result.combo.type === 'bomb') this.multiply('bomb', playerId);
    if (result.combo.type === 'rocket') this.multiply('rocket', playerId);
    if (this.state.hands[playerId]!.length === 0) {
      this.finishRound(playerId, { playerId, cards: chosen, combo: result.combo });
      return;
    }
    this.nextTurn();
    this.broadcast();
  }
  pass(playerId: string) {
    this.assertTurn(playerId, 'playing');
    if (!this.state.lastPlay || this.state.lastPlay.playerId === playerId)
      throw new Error('当前不能不出');
    this.state.playerActions[playerId] = { type: 'pass' };
    this.state.consecutivePassCount++;
    if (this.state.consecutivePassCount >= 2) {
      const leader = this.state.lastPlay.playerId;
      this.state.lastPlay = undefined;
      this.state.consecutivePassCount = 0;
      this.state.currentTurnPlayerId = leader;
      this.setDeadline();
    } else this.nextTurn();
    this.broadcast();
  }
  disconnect(playerId: string) {
    const p = this.state.players.find(x => x.id === playerId);
    if (!p) return;
    if (this.state.phase === 'terminated') {
      p.isConnected = false;
      this.broadcast();
      return;
    }
    if (this.state.phase === 'lobby') {
      this.state.players = this.state.players.filter(x => x.id !== playerId);
      this.state.players.forEach((x, i) => (x.seatIndex = i as 0 | 1 | 2));
      this.seatsAssigned = false;
    } else {
      p.isConnected = false;
      this.state.pausedFrom = this.state.phase as Exclude<GamePhase, 'paused'>;
      this.state.phase = 'paused';
      this.state.message = `${p.name}已断线，游戏暂停`;
      this.state.deadlineAt = undefined;
      if (
        this.state.currentTurnPlayerId &&
        this.state.playerActions[this.state.currentTurnPlayerId]?.type === 'timer'
      )
        this.state.playerActions[this.state.currentTurnPlayerId] = { type: 'text', text: '暂停中' };
      this.clearTimer();
      this.clearAutoTimer();
      this.clearDealTimer();
    }
    this.broadcast();
  }
  leave(playerId: string) {
    const p = this.state.players.find(x => x.id === playerId);
    if (!p) return;
    if (this.state.phase === 'terminated') {
      p.isConnected = false;
      this.broadcast();
      return;
    }
    if (this.state.phase === 'lobby') {
      this.state.players = this.state.players.filter(x => x.id !== playerId);
      this.state.players.forEach((x, i) => (x.seatIndex = i as 0 | 1 | 2));
      this.seatsAssigned = false;
    } else {
      p.isConnected = false;
      this.state.pausedFrom = this.state.phase as Exclude<GamePhase, 'paused' | 'terminated'>;
      this.state.phase = 'terminated';
      this.state.message = `${p.name}已离开，游戏终止`;
      this.state.deadlineAt = undefined;
      this.state.currentTurnPlayerId = undefined;
      this.state.playerActions = {};
      this.clearTimer();
      this.clearDealTimer();
    }
    this.broadcast();
  }
  publicState(playerId: string): PublicRoomState {
    const { password: _password, hands, bidState, ...state } = this.state;
    const hideHand = this.state.phase === 'paused' || this.state.phase === 'resume_ready';
    const visibleCount =
      this.state.phase === 'dealing' ? (this.state.dealingVisibleCount ?? 0) : undefined;
    const visibleHand =
      visibleCount === undefined
        ? (hands[playerId] ?? [])
        : (hands[playerId] ?? []).slice(0, visibleCount);
    const hand = hideHand
      ? visibleHand.map((card, index) => ({
          id: `hidden-${index}-${card.id}`,
          rank: 'HIDDEN' as const,
          suit: 'spade' as const,
        }))
      : visibleHand;
    return {
      ...state,
      landlordCards: this.state.landlordPlayerId ? state.landlordCards : [],
      bidState: bidState ? { ...bidState } : undefined,
      hand,
      handCounts: Object.fromEntries(
        this.state.players.map(p => [p.id, visibleCount ?? hands[p.id]?.length ?? 0]),
      ),
    };
  }
  pauseGame(playerId: string) {
    const p = this.player(playerId);
    if (!['landlord_bidding', 'playing'].includes(this.state.phase))
      throw new Error('当前不能暂停');
    if ((p.pauseChancesLeft ?? 0) <= 0) throw new Error('暂停次数已用完');
    p.pauseChancesLeft = (p.pauseChancesLeft ?? 0) - 1;
    this.state.remainingTurnMs = this.state.deadlineAt
      ? Math.max(1, this.state.deadlineAt - Date.now())
      : undefined;
    this.state.pausedFrom = this.state.phase as Exclude<GamePhase, 'paused'>;
    this.state.pausePlayerId = playerId;
    this.state.pausePlayerName = p.name;
    this.state.phase = 'paused';
    this.state.deadlineAt = undefined;
    if (
      this.state.currentTurnPlayerId &&
      this.state.playerActions[this.state.currentTurnPlayerId]?.type === 'timer'
    )
      this.state.playerActions[this.state.currentTurnPlayerId] = { type: 'text', text: '暂停中' };
    this.clearTimer();
    this.clearAutoTimer();
    this.broadcast();
  }
  requestResume(playerId: string) {
    if (this.state.phase !== 'paused') throw new Error('当前未暂停');
    if (this.state.pausePlayerId !== playerId) throw new Error('只有暂停发起者可以恢复游戏');
    this.state.phase = 'resume_ready';
    this.state.message = '游戏暂停已恢复，请准备以继续游戏。';
    this.state.resumeReadyStartedAt = Date.now();
    this.state.resumeCountdownDeadlineAt = undefined;
    for (const p of this.state.players) p.isReady = p.id === playerId;
    this.broadcast();
  }
  cancelAuto(playerId: string) {
    const p = this.player(playerId);
    p.isAuto = false;
    this.broadcast();
  }
  private makeLandlord(id: string) {
    this.state.landlordPlayerId = id;
    this.state.landlordHighlightCardIds = this.state.landlordCards.map(card => card.id);
    this.state.landlordHighlightUntil = Date.now() + 1000;
    this.state.hands[id] = sortCards([...this.state.hands[id]!, ...this.state.landlordCards]);
    if (this.state.landlordCards.some(c => c.rank === 'SJ' || c.rank === 'BJ'))
      this.multiply('joker_in_landlord_cards', id);
    this.state.phase = 'playing';
    this.state.bidState = undefined;
    this.state.playerActions = {};
    this.state.currentTurnPlayerId = id;
    this.setDeadline();
    this.broadcast();
  }
  private beginRedeal() {
    this.clearTimer();
    this.clearAutoTimer();
    this.clearDealTimer();
    this.state.currentRound--;
    this.state.phase = 'dealing';
    this.state.message = undefined;
    this.state.hands = Object.fromEntries(this.state.players.map(player => [player.id, []]));
    this.state.landlordCards = [];
    this.state.landlordPlayerId = undefined;
    this.state.bidState = undefined;
    this.state.currentTurnPlayerId = undefined;
    this.state.deadlineAt = undefined;
    this.state.lastPlay = undefined;
    this.state.consecutivePassCount = 0;
    this.state.roundMultiplier = 1;
    this.state.multiplierEvents = [];
    this.state.successfulPlayCount = {};
    this.state.cardsPlayedCount = {};
    this.state.playerActions = {};
    this.state.dealingVisibleCount = 0;
    this.state.landlordHighlightCardIds = undefined;
    this.state.landlordHighlightUntil = undefined;
    this.startRound();
  }
  private finishRound(winnerId: string, finalPlay?: LastPlay) {
    this.clearTimer();
    const landlordId = this.state.landlordPlayerId!;
    const landlordWins = winnerId === landlordId;
    const farmers = this.state.players.filter(p => p.id !== landlordId).map(p => p.id);
    if (landlordWins && farmers.every(id => this.state.cardsPlayedCount[id] === 0))
      this.multiply('spring', landlordId);
    if (!landlordWins && this.state.successfulPlayCount[landlordId] === 1)
      this.multiply('anti_spring', winnerId);
    const before = Object.fromEntries(this.state.players.map(p => [p.id, p.score]));
    const scores = settleRound(
      this.state.players.map(p => p.id),
      before,
      landlordId,
      landlordWins,
      this.state.roundMultiplier,
    );
    for (const p of this.state.players) p.score = scores[p.id]!;
    this.state.roundResult = {
      winnerIds: landlordWins ? [landlordId] : farmers,
      landlordWins,
      multiplier: this.state.roundMultiplier,
      scoreChanges: Object.fromEntries(
        this.state.players.map(p => [p.id, scores[p.id]! - before[p.id]!]),
      ),
      scores,
    };
    this.state.currentTurnPlayerId = undefined;
    this.state.deadlineAt = undefined;
    this.selectedCardIds = {};
    if (finalPlay) this.state.lastPlay = finalPlay;
    this.state.playerActions = Object.fromEntries(
      this.state.players.map(p => {
        if (finalPlay && p.id === finalPlay.playerId)
          return [
            p.id,
            {
              type: 'play',
              combo: finalPlay.combo,
              cards: finalPlay.cards,
              text: p.isAuto ? '托管中，暂时无法准备' : undefined,
            } satisfies PlayerAction,
          ];
        const cards = this.state.hands[p.id] ?? [];
        return [
          p.id,
          {
            type: 'remaining_cards',
            cards,
            text: p.isAuto ? '托管中，暂时无法准备' : undefined,
          } satisfies PlayerAction,
        ];
      }),
    );
    if (this.state.currentRound >= this.state.totalRounds) {
      this.state.phase = 'game_finished';
      this.state.ranking = finalRanking(this.state.players);
    } else {
      this.state.phase = 'round_reveal';
      for (const p of this.state.players) p.isReady = false;
      this.clearRevealTimer();
      this.revealTimer = setTimeout(() => this.enterRoundReady(), 3000);
    }
    this.broadcast();
  }
  private multiply(type: MultiplierEvent['type'], playerId?: string) {
    const r = applyMultiplier(
      this.state.roundMultiplier,
      this.state.multiplierEvents,
      type,
      playerId,
    );
    this.state.roundMultiplier = r.multiplier;
    this.state.multiplierEvents = r.events;
  }
  private enterRoundReady() {
    if (this.state.phase !== 'round_reveal') return;
    this.state.phase = 'round_ready';
    this.state.message = '按回车准备';
    this.broadcast();
  }
  private handleAllResumeReady() {
    if (Date.now() - (this.state.resumeReadyStartedAt ?? Date.now()) <= 5000) {
      this.resumePlaying(false);
      return;
    }
    if (this.state.resumeCountdownDeadlineAt) return;
    this.state.resumeCountdownDeadlineAt = Date.now() + 5000;
    this.state.message = '游戏将在5秒钟后继续，请及时回到牌桌。';
    this.broadcast();
    this.clearResumeTimer();
    this.resumeTimer = setTimeout(() => this.resumePlaying(true), 5000);
  }
  private resumePlaying(addTime: boolean) {
    if (!this.state.pausedFrom) throw new Error('暂停前状态丢失');
    this.state.phase = this.state.pausedFrom;
    this.state.pausedFrom = undefined;
    this.state.pausePlayerId = undefined;
    this.state.pausePlayerName = undefined;
    this.state.message = undefined;
    this.state.resumeReadyStartedAt = undefined;
    this.state.resumeCountdownDeadlineAt = undefined;
    for (const p of this.state.players) p.isReady = false;
    const duration = Math.min(
      this.turnSeconds * 1000,
      (this.state.remainingTurnMs ?? this.turnSeconds * 1000) + (addTime ? 10000 : 0),
    );
    this.setDeadline(duration);
    this.state.remainingTurnMs = undefined;
    this.broadcast();
  }
  private orderedPlayerIds() {
    return [...this.state.players].sort((a, b) => a.seatIndex - b.seatIndex).map(p => p.id);
  }
  private scheduleNextDealtCard() {
    this.clearDealTimer();
    this.dealTimer = setTimeout(() => {
      if (this.state.phase !== 'dealing') return;
      if ((this.state.dealingVisibleCount ?? 0) < 17) {
        this.state.dealingVisibleCount = (this.state.dealingVisibleCount ?? 0) + 1;
        this.broadcast();
        this.scheduleNextDealtCard();
        return;
      }
      const turnIds = this.orderedPlayerIds();
      const first = turnIds[randomInt(turnIds.length)]!;
      this.state.phase = 'landlord_bidding';
      this.state.dealingVisibleCount = undefined;
      this.state.bidState = createBidState(turnIds, first);
      this.state.currentTurnPlayerId = first;
      this.setDeadline();
      this.broadcast();
    }, 200);
  }
  private nextTurn() {
    const ids = this.orderedPlayerIds();
    this.state.currentTurnPlayerId = ids[(ids.indexOf(this.state.currentTurnPlayerId!) + 1) % 3];
    this.setDeadline();
  }
  private setDeadline(durationMs = this.turnSeconds * 1000) {
    this.clearTimer();
    this.clearAutoTimer();
    this.state.deadlineAt = Date.now() + durationMs;
    const id = this.state.currentTurnPlayerId!;
    if (id) this.state.playerActions[id] = { type: 'timer', deadlineAt: this.state.deadlineAt };
    const player = this.state.players.find(p => p.id === id);
    if (player?.isAuto && this.state.phase === 'playing')
      this.autoTimer = setTimeout(() => this.performAutoAction(id, false), randomInt(2000, 4001));
    else this.timer = setTimeout(() => this.timeout(), durationMs + 20);
  }
  handleTimeoutForCurrentTurn() {
    this.timeout();
  }
  private timeout() {
    try {
      const id = this.state.currentTurnPlayerId!;
      const p = this.player(id);
      p.isAuto = true;
      if (this.state.phase === 'landlord_bidding')
        this.chooseLandlord(
          id,
          bidPrompt(this.state.bidState!) === 'call_or_no_call' ? 'no_call' : 'no_rob',
        );
      else if (this.state.phase === 'playing') this.performAutoAction(id, true);
    } catch (e) {
      this.state.message = String(e);
      this.broadcast();
    }
  }
  private performAutoAction(id: string, fromTimeout: boolean) {
    if (this.state.phase !== 'playing' || this.state.currentTurnPlayerId !== id) return;
    const hand = this.state.hands[id]!;
    const previous = this.state.lastPlay?.playerId === id ? undefined : this.state.lastPlay?.combo;
    const selectedIds = this.selectedCardIds[id] ?? [];
    const selected = selectedIds
      .map(cardId => hand.find(card => card.id === cardId))
      .filter((card): card is Card => Boolean(card));
    const selectedResult = selected.length ? validatePlay(hand, selected, previous) : undefined;
    if (selectedResult?.ok) {
      this.play(
        id,
        selected.map(card => card.id),
      );
      return;
    }
    const cards = findSmallestPlay(hand, previous, { allowBombAgainstNonBomb: false });
    if (cards.length > 0) {
      this.play(
        id,
        cards.map(c => c.id),
      );
      return;
    }
    if (previous) {
      this.pass(id);
      return;
    }
    const fallback = findSmallestPlay(hand, undefined);
    if (fallback.length > 0)
      this.play(
        id,
        fallback.map(c => c.id),
      );
    if (fromTimeout) this.broadcast();
  }
  private assertTurn(id: string, phase: GamePhase) {
    if (this.state.phase !== phase) throw new Error('当前阶段不能执行该操作');
    if (this.state.currentTurnPlayerId !== id) throw new Error('尚未轮到该玩家');
  }
  private player(id: string) {
    const p = this.state.players.find(x => x.id === id);
    if (!p) throw new Error('玩家不存在');
    return p;
  }
  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
  private clearAutoTimer() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = undefined;
  }
  private clearRevealTimer() {
    if (this.revealTimer) clearTimeout(this.revealTimer);
    this.revealTimer = undefined;
  }
  private clearDealTimer() {
    if (this.dealTimer) clearTimeout(this.dealTimer);
    this.dealTimer = undefined;
  }
  private clearResumeTimer() {
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = undefined;
  }
  private broadcast() {
    this.emit('change');
  }
}
