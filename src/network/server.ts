import { WebSocketServer, WebSocket } from 'ws';
import { Room } from '../game/room.js';
import type { ClientMessage, ServerMessage } from './protocol.js';
import type { AddressInfo } from 'node:net';
import { localIp } from '../utils/network.js';

function send(ws: WebSocket, message: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
export class RoomWebSocketServer {
  readonly wss: WebSocketServer;
  readonly clients = new Map<WebSocket, string>();
  readonly ready: Promise<number>;
  constructor(
    readonly room: Room,
    port = 0,
  ) {
    this.wss = new WebSocketServer({ port });
    this.ready = new Promise(resolve =>
      this.wss.once('listening', () => resolve((this.wss.address() as AddressInfo).port)),
    );
    this.wss.on('connection', ws => {
      ws.on('message', data => this.handle(ws, String(data)));
      ws.on('close', () => {
        const id = this.clients.get(ws);
        if (id) this.room.disconnect(id);
        this.clients.delete(ws);
      });
    });
    room.on('change', () => this.broadcast());
  }
  get port() {
    return (this.wss.address() as AddressInfo).port;
  }
  close() {
    for (const client of this.wss.clients) client.terminate();
    this.wss.close();
  }
  private handle(ws: WebSocket, raw: string) {
    try {
      const m = JSON.parse(raw) as ClientMessage;
      const id = this.clients.get(ws);
      if (m.type === 'get_room_info') {
        send(ws, {
          type: 'room_info',
          room: { ...this.room.info(), ip: localIp(), port: this.port },
        });
        return;
      }
      if (m.type === 'join_room') {
        if (m.password !== this.room.password) throw new Error('连接密码错误');
        const playerId = this.room.addPlayer(m.name, this.room.state.players.length === 0);
        this.clients.set(ws, playerId);
        send(ws, { type: 'connected', playerId });
        this.broadcast();
        return;
      }
      if (!id) throw new Error('尚未加入房间');
      if (m.type === 'ready') this.room.setReady(id);
      else if (m.type === 'landlord_choice') this.room.chooseLandlord(id, m.choice);
      else if (m.type === 'select_cards') this.room.updateSelection(id, m.cardIds);
      else if (m.type === 'play_cards') this.room.play(id, m.cardIds);
      else if (m.type === 'pass') this.room.pass(id);
      else if (m.type === 'send_chat') this.room.sendChat(id, m.text);
      else if (m.type === 'pause_game') this.room.pauseGame(id);
      else if (m.type === 'resume_game') this.room.requestResume(id);
      else if (m.type === 'cancel_auto') this.room.cancelAuto(id);
      else if (m.type === 'leave_room') {
        this.clients.delete(ws);
        this.room.leave(id);
        ws.close();
      } else if (m.type === 'ping') send(ws, { type: 'pong', serverTime: Date.now() });
    } catch (e) {
      send(ws, { type: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }
  private broadcast() {
    for (const [ws, id] of this.clients) {
      send(ws, { type: 'room_state', state: this.room.publicState(id) });
      if (this.room.state.roundResult)
        send(ws, { type: 'round_result', result: this.room.state.roundResult });
      if (this.room.state.ranking)
        send(ws, { type: 'final_ranking', ranking: this.room.state.ranking });
    }
  }
}
