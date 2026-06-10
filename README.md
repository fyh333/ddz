# 局域网斗地主 TUI

Node.js + TypeScript + Ink 实现的三人局域网斗地主。房主进程同时运行权威 WebSocket
服务端和玩家客户端，UDP 广播用于房间搜索。

```bash
pnpm install
pnpm build
pnpm dev
```

游戏中使用 `j` 左移、`k` 右移、`f` 选中牌，快速双击 `Enter` 出牌，`p`
不出，`q` 打开离开确认。大小王显示为 `D` 和 `X`。

终端至少需要 `100 x 28`。程序使用终端备用屏幕全屏显示，退出后恢复原内容。防火墙需要
允许 Node.js 的 TCP 与 UDP 局域网通信。
