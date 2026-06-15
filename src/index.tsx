#!/usr/bin/env node
import React from 'react';
import { render } from 'ink';
import { App } from './app/App.js';
import { roomSearchEnabled } from './app/options.js';

process.stdout.write('\u001B[?1049h\u001B[2J\u001B[H');
void main();

async function main() {
  try {
    const instance = render(<App roomSearchEnabled={roomSearchEnabled(process.argv)} />, {
      exitOnCtrlC: false,
    });
    await instance.waitUntilExit();
  } finally {
    process.stdout.write('\u001B[?1049l');
  }
}
