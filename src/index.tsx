#!/usr/bin/env node
import React from 'react';
import {render} from 'ink';
import {App} from './app/App.js';

process.stdout.write('\u001B[?1049h\u001B[2J\u001B[H');
try{
  const instance=render(<App/>);
  await instance.waitUntilExit();
}finally{
  process.stdout.write('\u001B[?1049l');
}
