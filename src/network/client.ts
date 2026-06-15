import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type { ClientMessage, ServerMessage } from './protocol.js';
export class RoomClient extends EventEmitter {
  ws?: WebSocket;
  playerId?: string;
  async connect(url: string) {
    return new Promise<void>((resolve, reject) => {
      const ws = (this.ws = new WebSocket(url));
      ws.once('open', () => resolve());
      ws.once('error', reject);
      ws.on('message', d => {
        const m = JSON.parse(String(d)) as ServerMessage;
        if (m.type === 'connected') this.playerId = m.playerId;
        this.emit('message', m);
      });
      ws.on('close', () => this.emit('close'));
    });
  }
  send(message: ClientMessage) {
    if (this.ws?.readyState !== WebSocket.OPEN) throw new Error('尚未连接服务器');
    this.ws.send(JSON.stringify(message));
  }
  close() {
    this.ws?.close();
  }
}
