import React from 'react';
import { Box, Text } from 'ink';
import stringWidth from 'string-width';
import type { Card, Combo, PlayerAction, BidChoice } from '../game/types.js';
import type { Player } from '../game/types.js';
import { sortCards } from '../game/deck.js';
import { RANK_VALUE } from '../game/deck.js';

export const LANDLORD_COLOR = 'yellowBright';

export const cardLabel = (card: Card) =>
  card.rank === 'HIDDEN' ? '□' : card.rank === 'BJ' ? 'D' : card.rank === 'SJ' ? 'X' : card.rank;
export const cardDisplay = (card: Card) =>
  card.rank === 'HIDDEN'
    ? '□'
    : card.rank === 'BJ'
      ? 'D'
      : card.rank === 'SJ'
        ? 'X'
        : card.rank === '10'
          ? '10'
          : card.rank;

export function playerTitle(player: Player, landlord = false) {
  return `${player.name}${landlord ? ' [地主]' : ''}`;
}

export function comboLabel(combo: Combo): string {
  const labels: Record<Combo['type'], string> = {
    single: '单',
    pair: '对',
    triple: '三张',
    triple_single: '三带一',
    triple_pair: '三带一对',
    straight: '顺子',
    pairs: '连对',
    plane: '飞机',
    plane_singles: '飞机',
    plane_pairs: '飞机',
    four_two: '四带二',
    bomb: '炸弹',
    rocket: '王炸',
  };
  const main = cardDisplay({ id: '', rank: combo.mainRank, suit: 'spade' });
  if (!['single', 'pair', 'triple'].includes(combo.type)) return labels[combo.type];
  return `${labels[combo.type]}${main}`;
}

export function formatPlayCards(cards: Card[]): string {
  return sortCards(cards).map(cardDisplay).join(' ');
}

function groupCards(cards: Card[]) {
  const map = new Map<string, Card[]>();
  for (const card of cards) map.set(card.rank, [...(map.get(card.rank) ?? []), card]);
  return [...map.entries()].sort(
    (a, b) => RANK_VALUE[b[0] as Card['rank']] - RANK_VALUE[a[0] as Card['rank']],
  );
}

export function orderPlayCards(combo: Combo, cards: Card[]): Card[] {
  const groups = groupCards(cards);
  if (['triple_single', 'triple_pair'].includes(combo.type)) {
    const main = groups.find(([, v]) => v.length === 3)?.[1] ?? [];
    const rest = groups.filter(([, v]) => v !== main).flatMap(([, v]) => v);
    return [...main, ...rest];
  }
  if (combo.type === 'four_two') {
    const main = groups.find(([, v]) => v.length === 4)?.[1] ?? [];
    const rest = groups.filter(([, v]) => v !== main).flatMap(([, v]) => v);
    return [...main, ...rest];
  }
  if (['plane', 'plane_singles', 'plane_pairs'].includes(combo.type)) {
    const triples = groups.filter(([, v]) => v.length === 3).flatMap(([, v]) => v);
    const rest = groups.filter(([, v]) => v.length !== 3).flatMap(([, v]) => v);
    return [...triples, ...rest];
  }
  return sortCards(cards);
}

export const bidChoiceLabel = (choice: BidChoice): string => {
  const m: Record<BidChoice, string> = {
    call: '叫地主',
    no_call: '不叫',
    rob: '抢地主',
    no_rob: '不抢',
  };
  return m[choice];
};

export function formatActionPlay(combo: Combo, cards: Card[]) {
  if (combo.type === 'single') {
    const card = cards[0];
    if (card?.rank === 'BJ') return `大王：${cardDisplay(card)}`;
    if (card?.rank === 'SJ') return `小王：${cardDisplay(card)}`;
    return formatPlayCards(cards);
  }
  return `${comboLabel(combo)}：${orderPlayCards(combo, cards).map(cardDisplay).join(' ')}`;
}

export function handCardCell(card: Card) {
  const label = cardLabel(card);
  const targetWidth = stringWidth(label) + 1;
  return label.padEnd(label.length + Math.max(1, targetWidth - stringWidth(label)));
}

export function handMarkerCell(card: Card, marked: boolean) {
  const width = stringWidth(handCardCell(card));
  return marked ? '^'.padEnd(width) : ''.padEnd(width);
}

export function playerPanelBorderColor({
  count,
  landlord,
}: {
  count?: number;
  landlord?: boolean;
}) {
  if (typeof count === 'number' && count > 0 && count <= 2) return 'red';
  if (landlord) return LANDLORD_COLOR;
  return 'gray';
}

export function playerActionText(action?: PlayerAction) {
  if (!action) return '等待';
  if (action.type === 'bid') return bidChoiceLabel(action.bidChoice!);
  if (action.type === 'play')
    return `${formatActionPlay(action.combo!, action.cards!)}${action.text ? `\n（${action.text}）` : ''}`;
  if (action.type === 'remaining_cards')
    return `剩余手牌：${formatPlayCards(action.cards ?? [])}${action.text ? `\n（${action.text}）` : ''}`;
  if (action.type === 'ready') return '准备';
  if (action.type === 'text') return action.text ?? '';
  if (action.type === 'pass') return '不出';
  return '';
}

export function readyStatusText(player?: Player) {
  if (!player) return '等待玩家加入';
  if (!player.isConnected) return '已断线';
  if (player.isAuto) return '托管中';
  return player.isReady ? '已准备' : '未准备';
}

export function Timer({ deadlineAt }: { deadlineAt?: number }) {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  if (!deadlineAt) return null;
  const seconds = Math.max(0, Math.ceil((deadlineAt - now) / 1000));
  const blocks = '█'
    .repeat(Math.ceil(seconds / 3))
    .padEnd(10, '░')
    .slice(0, 10);
  return (
    <Text color={seconds <= 5 ? 'red' : 'yellow'}>
      [{blocks}] {seconds}s
    </Text>
  );
}

export function PlayerPanel({
  player,
  count,
  active: _active,
  landlord,
  width = 28,
  showReady = true,
}: {
  player?: Player;
  count?: number;
  active?: boolean;
  deadlineAt?: number;
  landlord?: boolean;
  width?: number | string;
  showReady?: boolean;
}) {
  if (!player)
    return (
      <Box width={width}>
        <Text dimColor>等待玩家加入</Text>
      </Box>
    );
  const lowCount = typeof count === 'number' && count > 0 && count <= 2;
  return (
    <Box
      flexDirection="column"
      width={width}
      borderStyle="round"
      borderColor={playerPanelBorderColor({ count, landlord })}
      paddingX={1}
    >
      <Text bold>
        {player.name}
        {landlord ? <Text color={LANDLORD_COLOR}> [地主]</Text> : null}
      </Text>
      <Text color={lowCount ? 'red' : undefined} bold={lowCount}>
        剩余：{count ?? '-'}
        {lowCount ? ' !' : ''}
      </Text>
      <Text>分数：{player.score}</Text>
      {player.isAuto ? (
        <Text color="red" bold>
          托管中
        </Text>
      ) : showReady ? (
        <Text>{player.isConnected ? (player.isReady ? '已准备' : '未准备') : '已断线'}</Text>
      ) : null}
    </Box>
  );
}

export function PlayerActionDisplay({ action }: { action?: PlayerAction }) {
  if (action?.type === 'timer') return <Timer deadlineAt={action.deadlineAt} />;
  const text = playerActionText(action);
  if (!action) return <Text dimColor>{text}</Text>;
  if (action.type === 'play') return <Text bold>{text}</Text>;
  return <Text>{text}</Text>;
}

export function PlayerReadyStatusDisplay({ player }: { player?: Player }) {
  const text = readyStatusText(player);
  if (!player) return <Text dimColor>{text}</Text>;
  if (!player.isConnected || player.isAuto)
    return (
      <Text color="red" bold>
        {text}
      </Text>
    );
  return <Text>{text}</Text>;
}

export function Hand({
  cards,
  cursor,
  selected,
  highlightedCardIds = [],
  highlightUntil,
}: {
  cards: Card[];
  cursor: number;
  selected: Set<string>;
  highlightedCardIds?: string[];
  highlightUntil?: number;
}) {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    if (!highlightUntil || highlightUntil <= Date.now()) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 100);
    const timeout = setTimeout(
      () => {
        clearInterval(interval);
        setNow(Date.now());
      },
      Math.max(1, highlightUntil - Date.now()),
    );
    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [highlightUntil]);
  const highlighted = new Set(highlightUntil && highlightUntil > now ? highlightedCardIds : []);
  return (
    <Box flexDirection="column" alignItems="center">
      <Box>
        {cards.map((card, index) => {
          const isCursor = index === cursor;
          const isSelected = selected.has(card.id);
          const isHighlighted = highlighted.has(card.id);
          return (
            <Text
              key={card.id}
              inverse={isCursor}
              backgroundColor={
                !isCursor && isSelected ? 'blue' : !isCursor && isHighlighted ? 'cyan' : undefined
              }
              color={!isCursor && isSelected ? 'white' : undefined}
              dimColor={!isCursor && !isSelected && isHighlighted}
              bold={isCursor}
            >
              {handCardCell(card)}
            </Text>
          );
        })}
      </Box>
      <Box>
        {cards.map(card => (
          <Text key={`${card.id}-marker`}>{handMarkerCell(card, selected.has(card.id))}</Text>
        ))}
      </Box>
    </Box>
  );
}

export function ConfirmDialog({ title, index = 1 }: { title: string; index?: number }) {
  return (
    <Box
      flexDirection="column"
      borderStyle="double"
      borderColor="yellow"
      paddingX={2}
      alignItems="center"
    >
      <Text bold>{title}</Text>
      <Box gap={3}>
        <Text inverse={index === 0}> 确认离开 </Text>
        <Text inverse={index === 1}> 取消 </Text>
      </Box>
      <Text dimColor>JK左右移动 Enter确认</Text>
    </Box>
  );
}

export function AlertDialog({ title, hint = 'Enter：确认' }: { title: string; hint?: string }) {
  return (
    <Box
      flexDirection="column"
      borderStyle="double"
      borderColor="yellow"
      paddingX={2}
      alignItems="center"
    >
      <Text bold>{title}</Text>
      <Text dimColor>{hint}</Text>
    </Box>
  );
}
