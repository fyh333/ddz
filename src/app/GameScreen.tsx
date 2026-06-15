import React from 'react';
import { Box, Text, useInput, useStdout } from 'ink';
import stringWidth from 'string-width';
import type { PublicRoomState } from '../game/room.js';
import type { ClientMessage } from '../network/protocol.js';
import {
  AlertDialog,
  ConfirmDialog,
  Hand,
  PlayerPanel,
  PlayerActionDisplay,
  PlayerReadyStatusDisplay,
  cardLabel,
} from './components.js';
import { commandInputParts, commandSlotWidth, tableSeats } from './layout.js';
import { findSmallestPlay } from '../game/rules.js';
import { nextHintSelection } from '../game/hint.js';
const TABLE_MAX_WIDTH = 150;
const PLAYER_PANEL_WIDTH = 28;
const SCORE_DELTA_WIDTH = 8;
const ACTION_SIDE_WIDTH = 28;
const ACTION_OUTWARD_OFFSET = 8;
const COMMAND_RIGHT_OFFSET = 3;
const COMMAND_PANEL_HEIGHT = 10;
const SIDE_ACTION_DOWN_ROWS = 2;
const TABLE_NOTICE_DOWN_ROWS = 4;
const SELF_ACTION_DOWN_ROWS = 3;
const SCORE_DELTA_DOWN_ROWS = 1;
const HAND_UP_ROWS = 1;
type SlashMode = 'command' | 'chat' | 'message';
const SLASH_ACTIONS = [
  { label: '暂停游戏', command: '/pause', kind: 'pause' },
  { label: '离开牌桌', command: '/quit', kind: 'quit' },
  { label: '聊天', command: '/chat', kind: 'chat' },
  { label: '快捷消息', command: '/message', kind: 'message' },
] as const;
const QUICK_MESSAGES = [
  '得得得得得得得得得得得得！',
  '诶！搞快点，搞快点！',
  '这谁顶得住呀！',
  '顶不住，也得顶！',
  '17张牌你能秒我？？',
  '心态崩了呀',
  '我能怎么办，我也很绝望啊。',
  '你丫的这牌也打得忒 ↗ 好 ↘ 咧↗ ～',
  '快点吧，等得我花儿都谢了...',
];

export function GameScreen({
  state,
  playerId,
  send,
  leave,
  error,
  ctrlCWarning = false,
}: {
  state: PublicRoomState;
  playerId: string;
  send: (m: ClientMessage) => void;
  leave: () => void;
  error?: string;
  ctrlCWarning?: boolean;
}) {
  const { stdout } = useStdout();
  const termWidth = stdout?.columns ?? 80;
  const tableWidth = Math.min(termWidth - 2, TABLE_MAX_WIDTH);
  const [cursor, setCursor] = React.useState(0);
  const [selected, setSelected] = React.useState(new Set<string>());
  const [choice, setChoice] = React.useState(0);
  const [confirmLeave, setConfirmLeave] = React.useState(false);
  const [leaveChoice, setLeaveChoice] = React.useState(1);
  const [slashOpen, setSlashOpen] = React.useState(false);
  const [slashMode, setSlashMode] = React.useState<SlashMode>('command');
  const [slashQuery, setSlashQuery] = React.useState('');
  const [slashCursor, setSlashCursor] = React.useState(0);
  const [slashIndex, setSlashIndex] = React.useState(0);
  const [chatDraft, setChatDraft] = React.useState('');
  const [chatCursor, setChatCursor] = React.useState(0);
  const [quickIndex, setQuickIndex] = React.useState(0);
  const [noticeQueue, setNoticeQueue] = React.useState<{ id: number; text: string }[]>([]);
  const [activeNotice, setActiveNotice] = React.useState<string>();
  const noticeId = React.useRef(0);
  const activeNoticeDuration = React.useRef(3000);
  const lastEnter = React.useRef(0);
  const sendRef = React.useRef(send);
  const { self: me, left, right } = tableSeats(state.players, playerId);
  const myTurn = state.currentTurnPlayerId === playerId;
  const actionPhase = state.phase === 'playing' || state.phase === 'landlord_bidding';
  const selfAuto = !!me?.isAuto;
  React.useEffect(() => {
    sendRef.current = send;
  }, [send]);
  React.useEffect(
    () =>
      setSelected(old => new Set([...old].filter(id => state.hand.some(card => card.id === id)))),
    [state.hand],
  );
  React.useEffect(() => {
    if (state.phase === 'playing')
      sendRef.current({ type: 'select_cards', cardIds: [...selected] });
  }, [selected, state.phase]);
  const play = () => {
    if (!myTurn || state.phase !== 'playing') return;
    send({ type: 'play_cards', cardIds: [...selected] });
  };
  const moveCursor = (delta: number) =>
    setCursor(x =>
      state.hand.length === 0 ? 0 : Math.min(state.hand.length - 1, Math.max(0, x + delta)),
    );
  const slashItems = SLASH_ACTIONS.filter(item =>
    `${item.label} ${item.command}`.toLowerCase().includes(slashQuery.toLowerCase()),
  );
  React.useEffect(
    () => setSlashIndex(i => Math.min(i, Math.max(0, slashItems.length - 1))),
    [slashItems.length],
  );
  const closeSlash = () => {
    setSlashOpen(false);
    setSlashMode('command');
    setSlashQuery('');
    setSlashCursor(0);
    setSlashIndex(0);
    setChatDraft('');
    setChatCursor(0);
    setQuickIndex(0);
  };
  const runSlashAction = () => {
    const item = slashItems[Math.min(slashIndex, Math.max(0, slashItems.length - 1))];
    if (!item) return;
    if (item.kind === 'chat') {
      setSlashMode('chat');
      setChatDraft('');
      setChatCursor(0);
      return;
    }
    if (item.kind === 'message') {
      setSlashMode('message');
      setQuickIndex(0);
      return;
    }
    if (item.kind === 'pause') send({ type: 'pause_game' });
    if (item.kind === 'quit') {
      setLeaveChoice(1);
      setConfirmLeave(true);
    }
    closeSlash();
  };
  const sendChat = (text: string) => {
    const clean = Array.from(text.trim()).slice(0, 30).join('');
    if (!clean) return;
    send({ type: 'send_chat', text: clean });
    closeSlash();
  };
  React.useEffect(() => {
    if (!error) return;
    setNoticeQueue(queue => [...queue, { id: ++noticeId.current, text: error }]);
  }, [error]);
  React.useEffect(() => {
    if (error) return;
    setNoticeQueue([]);
    setActiveNotice(undefined);
  }, [error]);
  React.useEffect(() => {
    if (activeNotice || noticeQueue.length === 0) return;
    const [next, ...rest] = noticeQueue;
    activeNoticeDuration.current = rest.length > 0 ? 1000 : 3000;
    setNoticeQueue(rest);
    setActiveNotice(next!.text);
  }, [activeNotice, noticeQueue]);
  React.useEffect(() => {
    if (!activeNotice) return;
    const timer = setTimeout(() => setActiveNotice(undefined), activeNoticeDuration.current);
    return () => clearTimeout(timer);
  }, [activeNotice]);
  useInput((input, key) => {
    const lower = input.toLowerCase();
    const leftKey = lower === 'j' || key.leftArrow || key.upArrow;
    const rightKey = lower === 'k' || key.rightArrow || key.downArrow;
    if (slashOpen) {
      const isBackspace = key.backspace || input === '\u007f' || input === '\b';
      if (key.escape) {
        if (slashMode === 'command') closeSlash();
        else setSlashMode('command');
        return;
      }
      if (slashMode === 'chat') {
        if (key.return) {
          sendChat(chatDraft);
          return;
        }
        if (key.leftArrow) {
          setChatCursor(x => Math.max(0, x - 1));
          return;
        }
        if (key.rightArrow) {
          setChatCursor(x => Math.min(Array.from(chatDraft).length, x + 1));
          return;
        }
        if (isBackspace || (key.delete && chatCursor >= Array.from(chatDraft).length)) {
          setChatDraft(q => removeAt(q, chatCursor - 1));
          setChatCursor(x => Math.max(0, x - 1));
          return;
        }
        if (key.delete) {
          setChatDraft(q => removeAt(q, chatCursor));
          return;
        }
        if (input) {
          setChatDraft(q => insertLimited(q, input, chatCursor, 30));
          setChatCursor(x => Math.min(30, x + Array.from(input).length));
          return;
        }
        return;
      }
      if (slashMode === 'message') {
        if (key.return) {
          sendChat(QUICK_MESSAGES[quickIndex]!);
          return;
        }
        if (key.upArrow) {
          setQuickIndex(x => Math.max(0, x - 1));
          return;
        }
        if (key.downArrow) {
          setQuickIndex(x => Math.min(QUICK_MESSAGES.length - 1, x + 1));
          return;
        }
        return;
      }
      if (key.return) {
        runSlashAction();
        return;
      }
      if (key.upArrow) {
        setSlashIndex(x => Math.max(0, x - 1));
        return;
      }
      if (key.downArrow) {
        setSlashIndex(x => Math.min(Math.max(0, slashItems.length - 1), x + 1));
        return;
      }
      if (key.leftArrow) {
        setSlashCursor(x => Math.max(0, x - 1));
        return;
      }
      if (key.rightArrow) {
        setSlashCursor(x => Math.min(slashQuery.length, x + 1));
        return;
      }
      if (isBackspace) {
        setSlashQuery(q =>
          slashCursor > 0 ? q.slice(0, slashCursor - 1) + q.slice(slashCursor) : q,
        );
        setSlashCursor(x => Math.max(0, x - 1));
        setSlashIndex(0);
        return;
      }
      if (key.delete && slashCursor >= slashQuery.length) {
        setSlashQuery(q =>
          slashCursor > 0 ? q.slice(0, slashCursor - 1) + q.slice(slashCursor) : q,
        );
        setSlashCursor(x => Math.max(0, x - 1));
        setSlashIndex(0);
        return;
      }
      if (key.delete) {
        setSlashQuery(q => q.slice(0, slashCursor) + q.slice(slashCursor + 1));
        setSlashIndex(0);
        return;
      }
      if (input && input !== '/') {
        setSlashQuery(q => q.slice(0, slashCursor) + input + q.slice(slashCursor));
        setSlashCursor(x => x + Array.from(input).length);
        setSlashIndex(0);
        return;
      }
      return;
    }
    if (state.phase === 'terminated') {
      if (key.return || key.escape) leave();
      return;
    }
    if (confirmLeave) {
      if (leftKey || rightKey) setLeaveChoice(x => 1 - x);
      if (key.escape) setConfirmLeave(false);
      if (key.return) {
        if (leaveChoice === 0) leave();
        else setConfirmLeave(false);
      }
      return;
    }
    if (input.toLowerCase() === 'e' && selfAuto) {
      send({ type: 'cancel_auto' });
      return;
    }
    if (input === '/') {
      setSlashOpen(true);
      setSlashMode('command');
      setSlashQuery('');
      setSlashCursor(0);
      setSlashIndex(0);
      setChatDraft('');
      setChatCursor(0);
      setQuickIndex(0);
      return;
    }
    if (state.phase === 'round_ready' && key.return) {
      send({ type: 'ready' });
      return;
    }
    if (state.phase === 'resume_ready' && key.return) {
      send({ type: 'ready' });
      return;
    }
    if (state.phase === 'paused') {
      if (state.pausePlayerId === playerId && key.return) {
        const now = Date.now();
        if (now - lastEnter.current < 450) send({ type: 'resume_game' });
        lastEnter.current = now;
      }
      return;
    }
    if (state.phase === 'landlord_bidding' && myTurn) {
      if (leftKey) setChoice(0);
      if (rightKey) setChoice(1);
      if (key.return) {
        const hasCandidate = !!state.bidState?.candidatePlayerId;
        send({
          type: 'landlord_choice',
          choice:
            choice === 0 ? (hasCandidate ? 'rob' : 'call') : hasCandidate ? 'no_rob' : 'no_call',
        });
      }
      return;
    }
    if (state.phase === 'landlord_bidding' && !myTurn) {
      if (leftKey) moveCursor(-1);
      if (rightKey) moveCursor(1);
      return;
    }
    if (state.phase !== 'playing') return;
    if (leftKey) moveCursor(-1);
    if (rightKey) moveCursor(1);
    if (lower === 'f') {
      const id = state.hand[cursor]?.id;
      if (id)
        setSelected(old => {
          const n = new Set(old);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        });
    }
    if (lower === 'g') setSelected(new Set());
    if (lower === 'h' && myTurn) {
      const previous = state.lastPlay?.playerId === playerId ? undefined : state.lastPlay?.combo;
      setSelected(new Set(nextHintSelection(state.hand, previous, selected)));
    }
    if (lower === 'p' && myTurn) send({ type: 'pass' });
    if (key.return) {
      const now = Date.now();
      if (now - lastEnter.current < 450) play();
      lastEnter.current = now;
    }
  });
  const hasCandidate = !!state.bidState?.candidatePlayerId;
  const bidButtons = hasCandidate ? ['抢地主', '不抢'] : ['叫地主', '不叫'];
  const readyPhase = state.phase === 'round_ready' || state.phase === 'resume_ready';

  const leftAction = state.playerActions[left!.id];
  const rightAction = state.playerActions[right!.id];
  const meAction = state.playerActions[playerId];
  const actionSideWidth = Math.max(0, ACTION_SIDE_WIDTH - ACTION_OUTWARD_OFFSET);
  const actionCenterGap = ACTION_OUTWARD_OFFSET * 2;
  const actionSlotWidth = Math.max(
    12,
    Math.floor((tableWidth - actionSideWidth * 2 - actionCenterGap) / 2),
  );
  const commandWidth = commandSlotWidth(tableWidth);
  const handAreaWidth = Math.max(
    1,
    tableWidth - PLAYER_PANEL_WIDTH - SCORE_DELTA_WIDTH - commandWidth - COMMAND_RIGHT_OFFSET,
  );
  const scoreChanges = state.roundResult?.scoreChanges ?? {};
  const cannotBeat =
    state.phase === 'playing' &&
    myTurn &&
    state.lastPlay &&
    state.lastPlay.playerId !== playerId &&
    findSmallestPlay(state.hand, state.lastPlay.combo).length === 0;
  const hasModal =
    state.phase === 'paused' || (selfAuto && ['playing', 'landlord_bidding'].includes(state.phase));
  const tableNotice =
    activeNotice ??
    (state.phase !== 'round_ready' && state.phase !== 'dealing' && state.phase !== 'resume_ready'
      ? state.message
      : undefined);
  const actionHint = slashOpen
    ? ''
    : state.phase === 'playing'
      ? `${selfAuto ? 'E取消托管 ' : ''}JK左右移动 F选牌 G取消选牌 H提示 双击Enter出牌 P跳过 /命令`
      : state.phase === 'landlord_bidding'
        ? `${selfAuto ? 'E取消托管 ' : ''}JK左右移动${myTurn ? ' Enter确认' : ''} /命令`
        : state.phase === 'round_ready'
          ? selfAuto
            ? 'E取消托管 /命令'
            : 'Enter准备 /命令'
          : state.phase === 'resume_ready'
            ? `${selfAuto ? 'E取消托管 ' : ''}Enter准备 /命令`
            : ['round_reveal', 'dealing', 'game_finished'].includes(state.phase)
              ? '/命令'
              : '';

  return (
    <Box flexDirection="column" flexGrow={1} justifyContent="space-between">
      <Box justifyContent="center">
        <Text bold>
          底牌：{state.landlordPlayerId ? state.landlordCards.map(cardLabel).join(' ') : '□ □ □'}　
          第 {state.currentRound}/{state.totalRounds} 局
        </Text>
      </Box>
      <Box justifyContent="center">
        <Box width={tableWidth} justifyContent="space-between">
          <Box alignItems="flex-start">
            <Box flexDirection="column">
              <SeatBlock
                player={left}
                count={state.handCounts[left!.id]}
                active={actionPhase && state.currentTurnPlayerId === left!.id}
                deadlineAt={state.deadlineAt}
                landlord={state.landlordPlayerId === left!.id}
                showReady={false}
              />
              <ChatArea text={state.chatMessages[left!.id]?.text} width={PLAYER_PANEL_WIDTH} />
            </Box>
            <PlayerRelativeScoreDelta value={scoreChanges[left!.id]} />
          </Box>
          <Box alignItems="flex-start">
            <PlayerRelativeScoreDelta value={scoreChanges[right!.id]} />
            <Box flexDirection="column">
              <SeatBlock
                player={right}
                count={state.handCounts[right!.id]}
                active={actionPhase && state.currentTurnPlayerId === right!.id}
                deadlineAt={state.deadlineAt}
                landlord={state.landlordPlayerId === right!.id}
                showReady={false}
              />
              <ChatArea text={state.chatMessages[right!.id]?.text} width={PLAYER_PANEL_WIDTH} />
            </Box>
          </Box>
        </Box>
      </Box>
      <VerticalOffset rows={SIDE_ACTION_DOWN_ROWS} justifyContent="center">
        <Box width={tableWidth} justifyContent="space-between">
          <Spacer width={actionSideWidth} />
          <Box width={actionSlotWidth} justifyContent="center">
            {readyPhase ? (
              <PlayerReadyStatusDisplay player={left} />
            ) : (
              <PlayerActionDisplay action={leftAction} />
            )}
          </Box>
          <Spacer width={actionCenterGap} />
          <Box width={actionSlotWidth} justifyContent="center">
            {readyPhase ? (
              <PlayerReadyStatusDisplay player={right} />
            ) : (
              <PlayerActionDisplay action={rightAction} />
            )}
          </Box>
          <Spacer width={actionSideWidth} />
        </Box>
      </VerticalOffset>
      <VerticalOffset
        rows={TABLE_NOTICE_DOWN_ROWS}
        minHeight={5}
        flexDirection="column"
        alignItems="center"
        justifyContent="center"
      >
        {state.phase === 'round_ready' ? (
          <Text bold>{selfAuto ? '按 E 取消托管后准备' : '按回车准备'}</Text>
        ) : null}
        {state.phase === 'paused' ? <PauseDialog state={state} playerId={playerId} /> : null}
        {state.phase === 'resume_ready' ? <ResumeReadyCenter state={state} /> : null}
        {!hasModal && cannotBeat ? (
          <Text color="yellow" bold>
            没有牌能大得过对方
          </Text>
        ) : null}
        {selfAuto && ['playing', 'landlord_bidding'].includes(state.phase) ? (
          <AlertDialog
            title="已进入托管状态，系统将在轮到你时自动出牌或跳过，按E取消托管"
            hint=""
          />
        ) : null}
        {!hasModal && !cannotBeat && tableNotice ? <Text color="red">{tableNotice}</Text> : null}
      </VerticalOffset>
      {state.phase === 'terminated' ? (
        <Box justifyContent="center">
          <AlertDialog
            title={state.message ?? '有玩家已离开，游戏终止'}
            hint="Enter：确认回到主页"
          />
        </Box>
      ) : null}
      {confirmLeave ? (
        <Box justifyContent="center">
          <ConfirmDialog title="确定离开当前房间？" index={leaveChoice} />
        </Box>
      ) : null}
      <Box justifyContent="center">
        <Box width={tableWidth} flexDirection="column">
          <VerticalOffset
            rows={SELF_ACTION_DOWN_ROWS}
            height={5}
            justifyContent="center"
            alignItems="flex-end"
          >
            <Box flexDirection="column" alignItems="center">
              {readyPhase ? (
                <PlayerReadyStatusDisplay player={me} />
              ) : (
                <PlayerActionDisplay action={meAction} />
              )}
              {state.phase === 'landlord_bidding' && myTurn ? (
                <Box gap={3} marginTop={1}>
                  {bidButtons.map((x, i) => (
                    <Text key={x} inverse={choice === i}>{` ${x} `}</Text>
                  ))}
                </Box>
              ) : null}
            </Box>
          </VerticalOffset>
          <Box alignItems="flex-end">
            <Box width={PLAYER_PANEL_WIDTH + SCORE_DELTA_WIDTH} flexDirection="column">
              <ChatArea text={state.chatMessages[playerId]?.text} width={PLAYER_PANEL_WIDTH} />
              <Box alignItems="flex-start">
                <PlayerPanel
                  player={me}
                  count={state.hand.length}
                  active={actionPhase && myTurn}
                  deadlineAt={state.deadlineAt}
                  landlord={state.landlordPlayerId === playerId}
                  width={PLAYER_PANEL_WIDTH}
                  showReady={false}
                />
                <PlayerRelativeScoreDelta value={scoreChanges[playerId]} />
              </Box>
            </Box>
            <Box width={handAreaWidth} justifyContent="center" marginBottom={HAND_UP_ROWS}>
              <Hand
                cards={state.hand}
                cursor={cursor}
                selected={selected}
                highlightedCardIds={state.landlordHighlightCardIds}
                highlightUntil={state.landlordHighlightUntil}
              />
            </Box>
            <CommandPanel
              open={slashOpen}
              width={commandWidth}
              mode={slashMode}
              items={slashItems}
              index={slashIndex}
              query={slashQuery}
              cursor={slashCursor}
              chatDraft={chatDraft}
              chatCursor={chatCursor}
              quickMessages={QUICK_MESSAGES}
              quickIndex={quickIndex}
            />
            <Spacer width={COMMAND_RIGHT_OFFSET} />
          </Box>
        </Box>
      </Box>
      {state.phase === 'game_finished' ? (
        <Box flexDirection="column">
          <Text bold color="green">
            最终排名
          </Text>
          {state.ranking?.map(x => (
            <Text key={x.playerId}>
              {x.rank}. {x.name}　{x.score} 分
            </Text>
          ))}
        </Box>
      ) : null}
      <Box justifyContent="space-between">
        <Text>{ctrlCWarning ? '再次按下ctrl c退出游戏' : actionHint}</Text>
        <Text bold>
          底分 10　{state.roundMultiplier}倍　本局分 {10 * state.roundMultiplier}
        </Text>
      </Box>
    </Box>
  );
}

function CommandPanel({
  open,
  width,
  mode,
  items,
  index,
  query,
  cursor,
  chatDraft,
  chatCursor,
  quickMessages,
  quickIndex,
}: {
  open: boolean;
  width: number;
  mode: SlashMode;
  items: (typeof SLASH_ACTIONS)[number][];
  index: number;
  query: string;
  cursor: number;
  chatDraft: string;
  chatCursor: number;
  quickMessages: string[];
  quickIndex: number;
}) {
  const line = '─'.repeat(width);
  const commandInput = commandInputParts(query, cursor, width);
  const chatInput = inputParts(chatDraft, chatCursor, width);
  const quickWindow = visibleWindow(
    quickMessages,
    quickIndex,
    Math.max(1, COMMAND_PANEL_HEIGHT - 3),
  );
  return (
    <Box
      width={width}
      height={COMMAND_PANEL_HEIGHT}
      flexDirection="column"
      justifyContent="flex-end"
    >
      {open && mode === 'command' ? (
        <>
          <Box flexDirection="column">
            {items.length ? (
              items.slice(0, Math.max(1, COMMAND_PANEL_HEIGHT - 3)).map((item, i) => (
                <Text key={item.command} dimColor color={i === index ? 'blue' : undefined}>
                  {clipText(`${item.command.padEnd(10)}${item.label}`, width)}
                </Text>
              ))
            ) : (
              <Text dimColor>没有匹配操作</Text>
            )}
          </Box>
          <Text dimColor>{line}</Text>
          <Box width={width}>
            <Text dimColor>{commandInput.before}</Text>
            <Text inverse>{commandInput.cursor}</Text>
            <Text dimColor>{commandInput.after}</Text>
          </Box>
          <Text dimColor>{line}</Text>
        </>
      ) : null}
      {open && mode === 'chat' ? (
        <>
          <Text dimColor>{line}</Text>
          {chatDraft ? (
            <Box width={width}>
              <Text>{chatInput.before}</Text>
              <Text inverse>{chatInput.cursor}</Text>
              <Text>{chatInput.after}</Text>
            </Box>
          ) : (
            <Text dimColor>{clipText('输入消息，esc返回，enter发送。', width)}</Text>
          )}
          <Text dimColor>{line}</Text>
        </>
      ) : null}
      {open && mode === 'message' ? (
        <>
          <Box flexDirection="column">
            {quickWindow.items.map(({ text, actualIndex }) => (
              <Text key={text} dimColor color={actualIndex === quickIndex ? 'blue' : undefined}>
                {clipText(text, width)}
              </Text>
            ))}
          </Box>
          <Text dimColor>{line}</Text>
          <Text dimColor>{clipText('按esc返回', width)}</Text>
          <Text dimColor>{line}</Text>
        </>
      ) : null}
    </Box>
  );
}

function ChatArea({ text, width }: { text?: string; width: number }) {
  const contentWidth = Math.max(1, width - 1);
  const lines = text ? wrapText(text, contentWidth, 4) : [];
  if (lines.length === 0) return null;
  return (
    <Box width={width} flexDirection="column">
      {lines.map((line, index) => (
        <Text key={`${line}-${index}`}>{` ${padText(line, contentWidth)}`}</Text>
      ))}
    </Box>
  );
}

function removeAt(text: string, index: number) {
  const chars = Array.from(text);
  if (index < 0 || index >= chars.length) return text;
  chars.splice(index, 1);
  return chars.join('');
}

function insertLimited(text: string, input: string, cursor: number, limit: number) {
  const chars = Array.from(text);
  const insert = Array.from(input);
  chars.splice(cursor, 0, ...insert);
  return chars.slice(0, limit).join('');
}

function inputParts(query: string, cursor: number, width: number) {
  const cells = Array.from(query);
  const cursorIndex = Math.max(0, Math.min(cells.length, cursor));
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
    after: padText(after, safeWidth - stringWidth(before) - stringWidth(cursorChar)),
  };
}

function visibleWindow(items: string[], index: number, size: number) {
  const start = Math.min(
    Math.max(0, index - Math.floor(size / 2)),
    Math.max(0, items.length - size),
  );
  return {
    start,
    items: items.slice(start, start + size).map((text, i) => ({ text, actualIndex: start + i })),
  };
}

function clipText(text: string, width: number) {
  let out = '';
  for (const char of Array.from(text)) {
    if (stringWidth(out) + stringWidth(char) > width) break;
    out += char;
  }
  return padText(out, width);
}

function wrapText(text: string, width: number, maxLines: number) {
  const lines: string[] = [];
  let current = '';
  for (const char of Array.from(text)) {
    if (stringWidth(current) + stringWidth(char) > width) {
      lines.push(current);
      current = '';
      if (lines.length >= maxLines) break;
    }
    current += char;
  }
  if (lines.length < maxLines && current) lines.push(current);
  return lines.slice(0, maxLines);
}

function padText(text: string, width: number) {
  return `${text}${' '.repeat(Math.max(0, width - stringWidth(text)))}`;
}

function ResumeReadyCenter({ state }: { state: PublicRoomState }) {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  if (state.resumeCountdownDeadlineAt) {
    const seconds = Math.max(0, Math.ceil((state.resumeCountdownDeadlineAt - now) / 1000));
    return <Text bold>牌局将在{seconds}秒之后恢复......</Text>;
  }
  return <Text bold>游戏暂停已恢复，请准备以继续游戏。</Text>;
}

function SeatBlock({
  player,
  count,
  active,
  deadlineAt,
  landlord,
  showReady,
}: {
  player: ReturnType<typeof tableSeats>['left'];
  count?: number;
  active: boolean;
  deadlineAt?: number;
  landlord: boolean;
  showReady: boolean;
}) {
  return (
    <Box flexDirection="column">
      <PlayerPanel
        player={player}
        count={count}
        active={active}
        deadlineAt={deadlineAt}
        landlord={landlord}
        width={PLAYER_PANEL_WIDTH}
        showReady={showReady}
      />
    </Box>
  );
}

function ScoreDelta({ value }: { value?: number }) {
  if (!value)
    return (
      <Box width={SCORE_DELTA_WIDTH}>
        <Text> </Text>
      </Box>
    );
  return (
    <Box width={SCORE_DELTA_WIDTH} justifyContent="center">
      <Text color={value > 0 ? 'green' : 'red'} bold>
        {value > 0 ? `+${value}` : String(value)}
      </Text>
    </Box>
  );
}

function PlayerRelativeScoreDelta({ value }: { value?: number }) {
  return (
    <Box flexDirection="column">
      <SpacerRows count={SCORE_DELTA_DOWN_ROWS} />
      <ScoreDelta value={value} />
    </Box>
  );
}

function SpacerRows({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <Text key={index}> </Text>
      ))}
    </>
  );
}

function Spacer({ width }: { width: number }) {
  return (
    <Box width={width}>
      <Text> </Text>
    </Box>
  );
}

function VerticalOffset({
  rows,
  children,
  ...props
}: { rows: number; children: React.ReactNode } & React.ComponentProps<typeof Box>) {
  return (
    <Box marginTop={rows} marginBottom={-rows} {...props}>
      {children}
    </Box>
  );
}

function PauseDialog({ state, playerId }: { state: PublicRoomState; playerId: string }) {
  const owner = state.players.find(p => p.id === state.pausePlayerId);
  if (state.pausePlayerId === playerId)
    return (
      <AlertDialog
        title={`牌局已被暂停，你还有 ${owner?.pauseChancesLeft ?? 0} 次暂停机会。`}
        hint="双击回车恢复游戏"
      />
    );
  return <AlertDialog title={`游戏已被 ${state.pausePlayerName ?? '玩家'} 暂停。`} hint="" />;
}
