import dgram from 'node:dgram';
import { DISCOVERY_PORT, DISCOVER_REQUEST } from './protocol.js';
import type { RoomInfo } from './protocol.js';

export function startDiscoveryResponder(info: () => RoomInfo) {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  socket.on('message', (msg, rinfo) => {
    if (String(msg) === DISCOVER_REQUEST) {
      socket.send(JSON.stringify(info()), rinfo.port, rinfo.address);
    }
  });
  socket.bind(DISCOVERY_PORT, () => socket.setBroadcast(true));
  return () => socket.close();
}
export async function discoverRooms(timeoutMs = 1200): Promise<RoomInfo[]> {
  const socket = dgram.createSocket('udp4');
  const rooms = new Map<string, RoomInfo>();
  socket.on('message', (msg, rinfo) => {
    try {
      const room = JSON.parse(String(msg)) as RoomInfo;
      room.ip = rinfo.address;
      rooms.set(room.roomId, room);
    } catch {}
  });
  await new Promise<void>(resolve =>
    socket.bind(0, () => {
      socket.setBroadcast(true);
      socket.send(DISCOVER_REQUEST, DISCOVERY_PORT, '255.255.255.255');
      setTimeout(resolve, timeoutMs);
    }),
  );
  socket.close();
  return [...rooms.values()];
}
