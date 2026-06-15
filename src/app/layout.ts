import type { Player } from '../game/types.js';
import stringWidth from 'string-width';

export function tableSeats(players: Player[], playerId: string) {
  const ordered = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const selfIndex = ordered.findIndex(player => player.id === playerId);
  if (selfIndex < 0) throw new Error('当前玩家不在房间中');
  return {
    self: ordered[selfIndex]!,
    right: ordered[(selfIndex + 1) % ordered.length],
    left: ordered[(selfIndex + ordered.length - 1) % ordered.length],
  };
}

export function commandSlotWidth(tableWidth: number) {
  return Math.min(36, Math.max(30, Math.floor(tableWidth * 0.3)));
}

export function commandInputParts(query: string, cursor: number, width: number) {
  const cells = Array.from(`/${query}`);
  const cursorIndex = Math.max(1, Math.min(cells.length, 1 + cursor));
  const renderCells = [...cells, ' '];
  const safeWidth = Math.max(1, width);
  let start = Math.max(0, cursorIndex - safeWidth + 1);
  if (start + safeWidth > renderCells.length) start = Math.max(0, renderCells.length - safeWidth);
  const visible = renderCells.slice(start, start + safeWidth);
  const cursorInView = cursorIndex - start;
  const before = visible.slice(0, cursorInView).join('');
  const cursorChar = visible[cursorInView] ?? ' ';
  const after = visible.slice(cursorInView + 1).join('');
  return {
    before,
    cursor: cursorChar,
    after: padVisible(after, safeWidth - stringWidth(before) - stringWidth(cursorChar)),
  };
}

function padVisible(text: string, width: number) {
  return `${text}${' '.repeat(Math.max(0, width - stringWidth(text)))}`;
}
