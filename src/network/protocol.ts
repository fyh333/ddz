import type { BidChoice } from '../game/types.js';
import type { PublicRoomState, RoundResult } from '../game/room.js';
import type { Ranking } from '../game/types.js';

export type ClientMessage =
  | { type: 'get_room_info'; password?: string }
  | { type: 'join_room'; password: string; name: string }
  | { type: 'ready' }
  | { type: 'landlord_choice'; choice: BidChoice }
  | { type: 'select_cards'; cardIds: string[] }
  | { type: 'play_cards'; cardIds: string[] }
  | { type: 'pass' }
  | { type: 'send_chat'; text: string }
  | { type: 'pause_game' }
  | { type: 'resume_game' }
  | { type: 'cancel_auto' }
  | { type: 'leave_room' }
  | { type: 'ping'; clientTime: number };
export type ServerMessage =
  | { type: 'connected'; playerId: string }
  | { type: 'room_info'; room: RoomInfo }
  | { type: 'room_state'; state: PublicRoomState }
  | { type: 'round_result'; result: RoundResult }
  | { type: 'final_ranking'; ranking: Ranking[] }
  | { type: 'error'; message: string }
  | { type: 'pong'; serverTime: number };
export interface RoomInfo {
  roomId: string;
  hostName: string;
  ip: string;
  port: number;
  totalRounds: 3 | 6 | 9;
  currentPlayers: number;
  maxPlayers: number;
  initialScore: number;
  baseScore: number;
  baseMultiplier: number;
  joinable: boolean;
}
export const DISCOVERY_PORT = 32124;
export const DISCOVER_REQUEST = 'DDZ_DISCOVER_REQUEST';
