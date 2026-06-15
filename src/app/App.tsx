import React from 'react';
import { Box, Text, useApp, useInput, useStdout } from 'ink';
import TextInput from 'ink-text-input';
import { Room } from '../game/room.js';
import { RoomWebSocketServer } from '../network/server.js';
import { RoomClient } from '../network/client.js';
import { discoverRooms, startDiscoveryResponder } from '../network/discovery.js';
import type { RoomInfo, ServerMessage } from '../network/protocol.js';
import type { PublicRoomState } from '../game/room.js';
import { localIp } from '../utils/network.js';
import { checkNotificationPermission, notify } from '../utils/notifications.js';
import { GameScreen } from './GameScreen.js';
import { ConfirmDialog } from './components.js';
import { mainMenuItems } from './options.js';

type Screen =
  | 'menu'
  | 'host_name'
  | 'host_rounds'
  | 'search'
  | 'manual_ip'
  | 'manual_port'
  | 'password'
  | 'join_name'
  | 'lobby'
  | 'game';
const MIN_COLUMNS = 140;
const MIN_ROWS = 33;
const MENU_HINT = 'JK左右移动 I上移 M下移 Enter确认';
export function App({ roomSearchEnabled = false }: { roomSearchEnabled?: boolean }) {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const [terminal, setTerminal] = React.useState(() => ({
    columns: stdout.columns ?? MIN_COLUMNS,
    rows: stdout.rows ?? MIN_ROWS,
  }));
  const [screen, setScreen] = React.useState<Screen>('menu');
  const [index, setIndex] = React.useState(0);
  const [value, setValue] = React.useState('');
  const [error, setError] = React.useState('');
  const [ip, setIp] = React.useState('127.0.0.1');
  const [port, setPort] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [roomInfo, setRoomInfo] = React.useState<RoomInfo>();
  const [rooms, setRooms] = React.useState<RoomInfo[]>([]);
  const [searchStatus, setSearchStatus] = React.useState<'idle' | 'searching' | 'done'>('idle');
  const [client, setClient] = React.useState<RoomClient>();
  const [server, setServer] = React.useState<RoomWebSocketServer>();
  const [state, setState] = React.useState<PublicRoomState>();
  const [confirmLobbyLeave, setConfirmLobbyLeave] = React.useState(false);
  const [leaveChoice, setLeaveChoice] = React.useState(1);
  const [notificationDenied, setNotificationDenied] = React.useState(false);
  const [ctrlCWarning, setCtrlCWarning] = React.useState(false);
  const clientRef = React.useRef<RoomClient | undefined>(undefined);
  const serverRef = React.useRef<RoomWebSocketServer | undefined>(undefined);
  const stopDiscoveryRef = React.useRef<(() => void) | undefined>(undefined);
  const ctrlCDeadlineRef = React.useRef(0);
  const ctrlCTimerRef = React.useRef<NodeJS.Timeout | undefined>(undefined);
  const previousStateRef = React.useRef<PublicRoomState | undefined>(undefined);
  const readyDebounceRef = React.useRef(
    new Map<string, { initial: boolean; name: string; timer: NodeJS.Timeout }>(),
  );
  const menu = mainMenuItems(roomSearchEnabled);
  const rounds = [3, 6, 9] as const;
  const shutdownRoom = React.useCallback(() => {
    const activeClient = clientRef.current;
    activeClient?.removeAllListeners();
    try {
      if (activeClient?.playerId) activeClient.send({ type: 'leave_room' });
    } catch {}
    activeClient?.close();
    serverRef.current?.close();
    stopDiscoveryRef.current?.();
    clientRef.current = undefined;
    serverRef.current = undefined;
    stopDiscoveryRef.current = undefined;
  }, []);
  const goHome = React.useCallback(() => {
    shutdownRoom();
    setClient(undefined);
    setServer(undefined);
    setState(undefined);
    setRoomInfo(undefined);
    setError('');
    setValue('');
    setIndex(0);
    setRooms([]);
    setSearchStatus('idle');
    setConfirmLobbyLeave(false);
    setScreen('menu');
  }, [shutdownRoom]);
  const handleCtrlC = React.useCallback(() => {
    const now = Date.now();
    if (now < ctrlCDeadlineRef.current) {
      shutdownRoom();
      exit();
      return;
    }
    ctrlCDeadlineRef.current = now + 2000;
    setCtrlCWarning(true);
    if (ctrlCTimerRef.current) clearTimeout(ctrlCTimerRef.current);
    ctrlCTimerRef.current = setTimeout(() => setCtrlCWarning(false), 2000);
  }, [exit, shutdownRoom]);
  React.useEffect(() => {
    checkNotificationPermission()
      .then(permission => setNotificationDenied(permission === 'denied'))
      .catch(() => setNotificationDenied(true));
  }, []);
  React.useEffect(() => {
    process.on('SIGINT', handleCtrlC);
    return () => {
      process.off('SIGINT', handleCtrlC);
    };
  }, [handleCtrlC]);
  React.useEffect(() => {
    const resize = () =>
      setTerminal({ columns: stdout.columns ?? MIN_COLUMNS, rows: stdout.rows ?? MIN_ROWS });
    const readyDebounces = readyDebounceRef.current;
    stdout.on('resize', resize);
    return () => {
      stdout.off('resize', resize);
      shutdownRoom();
      if (ctrlCTimerRef.current) clearTimeout(ctrlCTimerRef.current);
      for (const item of readyDebounces.values()) clearTimeout(item.timer);
    };
  }, [stdout, shutdownRoom]);
  React.useEffect(() => {
    const prev = previousStateRef.current;
    previousStateRef.current = state;
    if (!state) return;
    if (state.phase === 'resume_ready' && prev?.phase === 'paused')
      notify('DDZ', '游戏暂停已恢复，请准备以继续游戏。');
    if (
      state.phase === 'resume_ready' &&
      state.resumeCountdownDeadlineAt &&
      !prev?.resumeCountdownDeadlineAt
    )
      notify('DDZ', '游戏将在5秒钟后继续，请及时回到牌桌。');
    if (state.phase !== 'lobby' || state.currentRound !== 0) {
      for (const item of readyDebounceRef.current.values()) clearTimeout(item.timer);
      readyDebounceRef.current.clear();
      return;
    }
    if (!prev) return;
    const previousPlayers = new Map(prev.players.map(p => [p.id, p]));
    for (const player of state.players) {
      const old = previousPlayers.get(player.id);
      if (!old) {
        notify('DDZ', `${player.name}加入房间`);
        continue;
      }
      if (old.isReady !== player.isReady)
        scheduleReadyNotification(player.id, player.name, old.isReady);
    }
  }, [state]);
  const scheduleReadyNotification = (playerId: string, name: string, initial: boolean) => {
    const existing = readyDebounceRef.current.get(playerId);
    if (existing) return;
    const timer = setTimeout(() => {
      const item = readyDebounceRef.current.get(playerId);
      readyDebounceRef.current.delete(playerId);
      const latest = previousStateRef.current?.players.find(p => p.id === playerId);
      if (!latest || !item || latest.isReady === item.initial) return;
      notify('DDZ', latest.isReady ? `${item.name}已准备` : `${item.name}取消准备`);
    }, 1000);
    readyDebounceRef.current.set(playerId, { initial, name, timer });
  };
  const attach = (c: RoomClient) => {
    c.on('message', (m: ServerMessage) => {
      if (m.type === 'room_info') setRoomInfo(m.room);
      if (m.type === 'room_state') {
        setError('');
        setState(m.state);
        setScreen(m.state.phase === 'lobby' ? 'lobby' : 'game');
      }
      if (m.type === 'error') {
        setError(m.message);
        if (m.message === '连接密码错误') {
          setValue('');
          setScreen('password');
        }
      }
    });
    clientRef.current = c;
    setClient(c);
  };
  const connect = async (host: string, p: number) => {
    const c = new RoomClient();
    attach(c);
    await c.connect(`ws://${host}:${p}`);
    c.send({ type: 'get_room_info' });
    return c;
  };
  const runSearch = React.useCallback(async () => {
    if (!roomSearchEnabled || searchStatus === 'searching') return;
    setRooms([]);
    setIndex(0);
    setSearchStatus('searching');
    try {
      setRooms(await discoverRooms());
    } finally {
      setSearchStatus('done');
    }
  }, [roomSearchEnabled, searchStatus]);
  useInput((input, key) => {
    const lower = input.toLowerCase();
    if (key.ctrl && lower === 'c') {
      handleCtrlC();
      return;
    }
    const left = lower === 'j' || key.leftArrow;
    const right = lower === 'k' || key.rightArrow;
    const up = lower === 'i' || key.upArrow;
    const down = lower === 'm' || key.downArrow;
    if (['host_name', 'manual_ip', 'manual_port', 'password', 'join_name', 'game'].includes(screen))
      return;
    if (screen === 'lobby' && confirmLobbyLeave) {
      if (left || right || up || down) setLeaveChoice(x => 1 - x);
      if (key.escape || lower === 'q') setConfirmLobbyLeave(false);
      if (key.return) {
        if (leaveChoice === 0) goHome();
        else setConfirmLobbyLeave(false);
      }
      return;
    }
    if ((lower === 'q' || key.escape) && screen !== 'menu') {
      if (screen === 'lobby') {
        setLeaveChoice(1);
        setConfirmLobbyLeave(true);
      } else goHome();
      return;
    }
    if (up || left) setIndex(i => Math.max(0, i - 1));
    if (down || right) setIndex(i => i + 1);
    if (key.return) {
      if (screen === 'menu') {
        const selected = menu[index % menu.length];
        if (selected === '创建房间') {
          setValue('');
          setScreen('host_name');
        } else if (selected === '搜索局域网房间') {
          setScreen('search');
          void runSearch();
        } else if (selected === '手动加入房间') {
          setScreen('manual_ip');
          setValue(ip);
        } else exit();
      } else if (screen === 'host_rounds') host(rounds[index % 3]);
      else if (screen === 'search' && searchStatus === 'done') {
        const selectedIndex = index % (rooms.length + 1);
        if (selectedIndex === rooms.length) void runSearch();
        else {
          const r = rooms[selectedIndex]!;
          setRoomInfo(r);
          setIp(r.ip);
          setPort(String(r.port));
          setValue('');
          setScreen('password');
        }
      } else if (screen === 'lobby') client?.send({ type: 'ready' });
    }
  });
  const host = async (totalRounds: 3 | 6 | 9) => {
    const name = value.trim();
    const room = new Room(name, totalRounds);
    const s = new RoomWebSocketServer(room);
    serverRef.current = s;
    setServer(s);
    const p = await s.ready;
    if (roomSearchEnabled) {
      const stop = startDiscoveryResponder(() => ({ ...room.info(), ip: localIp(), port: p }));
      stopDiscoveryRef.current = stop;
    }
    const c = await connect('127.0.0.1', p);
    c.send({ type: 'join_room', password: room.password, name });
    setRoomInfo({ ...room.info(), ip: localIp(), port: p });
  };
  const join = async (name: string) => {
    try {
      setError('');
      const c = client ?? (await connect(ip, Number(port)));
      c.send({ type: 'join_room', password, name });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const frame = (content: React.ReactNode, hint: React.ReactNode = MENU_HINT) => (
    <Box width={terminal.columns} minHeight={terminal.rows} flexDirection="column" paddingX={1}>
      <Box flexGrow={1} flexDirection="column">
        {content}
      </Box>
      {screen === 'menu' && notificationDenied ? (
        <Text color="yellow">
          你没有授权通知权限，牌局暂停恢复、玩家进入房间等情况可能无法及时获知。
        </Text>
      ) : null}
      {hint ? <Text>{ctrlCWarning ? '再次按下ctrl c退出游戏' : hint}</Text> : null}
    </Box>
  );
  if (terminal.columns < MIN_COLUMNS || terminal.rows < MIN_ROWS)
    return frame(
      <Box flexGrow={1} justifyContent="center" alignItems="center">
        <Text>窗口太小，请放大终端窗口（至少 140 x 33）</Text>
      </Box>,
      null,
    );
  if (screen === 'game' && state && client?.playerId)
    return frame(
      <GameScreen
        state={state}
        playerId={client.playerId}
        error={error}
        ctrlCWarning={ctrlCWarning}
        send={m => {
          setError('');
          client.send(m);
        }}
        leave={goHome}
      />,
      null,
    );
  if (screen === 'host_name')
    return frame(
      <Form
        title="创建房间\n请输入你的名字"
        value={value}
        setValue={setValue}
        onBack={goHome}
        submit={v => {
          if (v.trim()) {
            setValue(v.trim());
            setIndex(0);
            setScreen('host_rounds');
          }
        }}
      />,
      null,
    );
  if (screen === 'manual_ip')
    return frame(
      <Form
        title="手动加入：IP 地址"
        value={value}
        setValue={setValue}
        onBack={goHome}
        submit={v => {
          setIp(v);
          setValue('');
          setScreen('manual_port');
        }}
      />,
      null,
    );
  if (screen === 'manual_port')
    return frame(
      <Form
        title="手动加入：端口"
        value={value}
        setValue={setValue}
        onBack={goHome}
        error={error}
        submit={async v => {
          setPort(v);
          setValue('');
          try {
            await connect(ip, Number(v));
            setScreen('password');
          } catch (e) {
            setError(`连接失败：${String(e)}`);
          }
        }}
      />,
      null,
    );
  if (screen === 'password')
    return frame(
      <Form
        title={`房间：${roomInfo?.hostName ?? '-'}，玩家 ${roomInfo?.currentPlayers ?? '-'}/3，总局数 ${roomInfo?.totalRounds ?? '-'}。请输入连接密码`}
        value={value}
        setValue={setValue}
        mask
        error={error}
        onBack={goHome}
        submit={v => {
          setError('');
          setPassword(v.trim());
          setValue('');
          setScreen('join_name');
        }}
      />,
      null,
    );
  if (screen === 'join_name')
    return frame(
      <Form
        title={`房间：${roomInfo?.hostName ?? '-'}，初始分 100，底分 10，基础倍率 1，总局数 ${roomInfo?.totalRounds ?? '-'}\n请输入你的名字`}
        value={value}
        setValue={setValue}
        submit={join}
        error={error}
        onBack={goHome}
      />,
      null,
    );
  if (screen === 'lobby' && state)
    return frame(
      <Box flexGrow={1} flexDirection="column" justifyContent="center" alignItems="center">
        <Box flexDirection="column">
          <Text bold>房间等待中</Text>
          <Text>
            房间：{state.hostName} 的房间　地址：{roomInfo?.ip}:{roomInfo?.port}　密码：
            {server?.room.password ?? '******'}
          </Text>
          <Text>初始分数：100　底分：10　基础倍率：1　总局数：{state.totalRounds}</Text>
          <Text> </Text>
          {state.players.map((p, i) => (
            <Text key={p.id}>
              {i + 1}. {p.name}　{p.isReady ? '已准备' : '未准备'}
              {p.id === client?.playerId ? '　← 我' : ''}
            </Text>
          ))}
          <Text> </Text>
          <Text>Enter切换准备 Q/Esc离开</Text>
        </Box>
        {confirmLobbyLeave ? (
          <ConfirmDialog title="确定离开当前房间？" index={leaveChoice} />
        ) : null}
      </Box>,
      null,
    );
  if (screen === 'host_rounds')
    return frame(
      <List title="选择总局数" values={rounds.map(x => `${x} 局`)} index={index} back />,
      null,
    );
  if (screen === 'search')
    return frame(<SearchList rooms={rooms} index={index} status={searchStatus} />, null);
  return frame(
    <Box flexGrow={1} flexDirection="column" justifyContent="center" alignItems="center">
      <List title="DDZ" values={menu} index={index} />
    </Box>,
  );
}
function Form({
  title,
  value,
  setValue,
  submit,
  onBack,
  mask = false,
  error,
}: {
  title: string;
  value: string;
  setValue: (v: string) => void;
  submit: (v: string) => void;
  onBack: () => void;
  mask?: boolean;
  error?: string;
}) {
  useInput((_input, key) => {
    if (key.escape) onBack();
  });
  return (
    <Box flexGrow={1} flexDirection="column" justifyContent="center" alignItems="center">
      <Box flexDirection="column" width={80}>
        {title.split(/\\n|\n/).map(line => (
          <Text key={line} bold>
            {line}
          </Text>
        ))}
        <TextInput
          value={value}
          onChange={setValue}
          onSubmit={submit}
          mask={mask ? '*' : undefined}
        />
        {error ? <Text color="red">{error}</Text> : null}
        <Text dimColor>Enter确认 Esc返回主页</Text>
      </Box>
    </Box>
  );
}
function List({
  title,
  values,
  index,
  back = false,
}: {
  title: string;
  values: string[];
  index: number;
  back?: boolean;
}) {
  return (
    <Box flexGrow={1} flexDirection="column" justifyContent="center" alignItems="center">
      <Box flexDirection="column" width={60}>
        <Text bold>{title}</Text>
        {values.map((x, i) => (
          <Text
            key={`${x}-${i}`}
            inverse={i === index % values.length}
          >{` ${i === index % values.length ? '›' : ' '} ${x} `}</Text>
        ))}
        {back ? <Text dimColor>J/K/I/M选择 Enter确认 Q/Esc返回主页</Text> : null}
      </Box>
    </Box>
  );
}
function SearchList({
  rooms,
  index,
  status,
}: {
  rooms: RoomInfo[];
  index: number;
  status: 'idle' | 'searching' | 'done';
}) {
  const values = [
    ...rooms.map(
      r => `${r.hostName}　${r.ip}:${r.port}　${r.currentPlayers}/3　总局数 ${r.totalRounds}`,
    ),
    ...(status === 'done' ? ['重新搜索'] : []),
  ];
  return (
    <Box flexGrow={1} flexDirection="column" justifyContent="center" alignItems="center">
      <Box flexDirection="column" width={80}>
        <Text bold>局域网房间</Text>
        {status === 'searching' ? (
          <Text dimColor>搜索中......</Text>
        ) : (
          values.map((value, i) => (
            <Text
              key={`${value}-${i}`}
              inverse={i === index % values.length}
            >{` ${i === index % values.length ? '›' : ' '} ${value} `}</Text>
          ))
        )}
        <Text dimColor>Q/Esc返回主页</Text>
      </Box>
    </Box>
  );
}
