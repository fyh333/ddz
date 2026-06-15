export const INITIAL_SCORE = 100;
export const BASE_SCORE = 10;
export const TURN_SECONDS = 30;

export type Suit = 'spade' | 'heart' | 'club' | 'diamond' | 'joker';
export type Rank =
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K'
  | 'A'
  | '2'
  | 'SJ'
  | 'BJ'
  | 'HIDDEN';
export interface Card {
  id: string;
  rank: Rank;
  suit: Suit;
}
export type ComboType =
  | 'single'
  | 'pair'
  | 'triple'
  | 'triple_single'
  | 'triple_pair'
  | 'straight'
  | 'pairs'
  | 'plane'
  | 'plane_singles'
  | 'plane_pairs'
  | 'four_two'
  | 'bomb'
  | 'rocket';
export interface Combo {
  type: ComboType;
  mainRank: Rank;
  length: number;
  cards: Card[];
}
export type MultiplierEventType =
  | 'rob_landlord'
  | 'joker_in_landlord_cards'
  | 'bomb'
  | 'rocket'
  | 'spring'
  | 'anti_spring';
export interface MultiplierEvent {
  type: MultiplierEventType;
  playerId?: string;
  multiplierAfter: number;
  createdAt: number;
}
export interface Player {
  id: string;
  name: string;
  seatIndex: 0 | 1 | 2;
  score: number;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  isAuto?: boolean;
  pauseChancesLeft?: number;
}
export interface LandlordBidState {
  candidatePlayerId?: string;
  activePlayerIds: string[];
  responseQueue: string[];
  firstBidderPlayerId: string;
  currentTurnPlayerId: string;
  hasAnyPositiveBid: boolean;
  allPlayerIds: string[];
  counts: Record<string, number>;
  bidHistory: Array<{ playerId: string; choice: BidChoice }>;
}
export type BidChoice = 'call' | 'no_call' | 'rob' | 'no_rob';
export type PlayerActionType =
  | 'bid'
  | 'play'
  | 'pass'
  | 'timer'
  | 'remaining_cards'
  | 'ready'
  | 'text';
export interface PlayerAction {
  type: PlayerActionType;
  bidChoice?: BidChoice;
  combo?: Combo;
  cards?: Card[];
  deadlineAt?: number;
  text?: string;
}
export interface Ranking {
  playerId: string;
  name: string;
  score: number;
  rank: number;
}
