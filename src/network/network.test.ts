import { afterEach, describe, expect, test } from 'vitest';
import { Room } from '../game/room.js';
import { RoomWebSocketServer } from './server.js';
import { RoomClient } from './client.js';
import type { ServerMessage } from './protocol.js';

const closes: Array<() => void> = [];
afterEach(() => {
  while (closes.length) closes.pop()!();
});
function waitFor(client: RoomClient, type: ServerMessage['type']) {
  return new Promise<ServerMessage>(resolve => {
    const fn = (m: ServerMessage) => {
      if (m.type === type) {
        client.off('message', fn);
        resolve(m);
      }
    };
    client.on('message', fn);
  });
}
function waitForGame(client: RoomClient) {
  return new Promise<ServerMessage>(resolve => {
    const fn = (m: ServerMessage) => {
      if (m.type === 'room_state' && m.state.phase === 'landlord_bidding') {
        client.off('message', fn);
        resolve(m);
      }
    };
    client.on('message', fn);
  });
}
describe('websocket room', () => {
  test('joins players and sends only each clients own hand', async () => {
    const room = new Room('A', 3, 99, 'room', '123456');
    const server = new RoomWebSocketServer(room);
    closes.push(() => server.close());
    const port = await server.ready;
    const clients = await Promise.all(
      ['A', 'B', 'C'].map(async name => {
        const c = new RoomClient();
        closes.push(() => c.close());
        await c.connect(`ws://127.0.0.1:${port}`);
        const connected = waitFor(c, 'connected');
        c.send({ type: 'join_room', password: '123456', name });
        await connected;
        return c;
      }),
    );
    const game = waitForGame(clients[0]!);
    for (const c of clients) c.send({ type: 'ready' });
    const message = await game;
    expect(message.type).toBe('room_state');
    if (message.type === 'room_state') {
      expect(message.state.hand).toHaveLength(17);
      expect('hands' in message.state).toBe(false);
      expect(message.state.landlordCards).toEqual([]);
    }
  });
});
