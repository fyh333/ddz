import { describe, expect, test } from 'vitest';
import { mainMenuItems, roomSearchEnabled } from './options.js';

describe('room search startup option', () => {
  test('keeps UDP room search disabled by default', () => {
    expect(roomSearchEnabled(['node', 'ddz'])).toBe(false);
    expect(mainMenuItems(false)).not.toContain('搜索局域网房间');
  });

  test('enables room search only with the explicit flag', () => {
    expect(roomSearchEnabled(['node', 'ddz', '--room-search'])).toBe(true);
    expect(roomSearchEnabled(['node', 'ddz', '--room-search=true'])).toBe(false);
    expect(mainMenuItems(true)).toContain('搜索局域网房间');
  });
});
