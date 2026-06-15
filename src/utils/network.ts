import os from 'node:os';
export function localIp() {
  for (const list of Object.values(os.networkInterfaces()))
    for (const item of list ?? [])
      if (item.family === 'IPv4' && !item.internal) return item.address;
  return '127.0.0.1';
}
