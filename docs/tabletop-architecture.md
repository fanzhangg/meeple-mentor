# 桌游对局架构（tabletop）

目标：任何一款桌游只写一个「规则模块」，就能在浏览器里和电脑玩、也能和朋友在线玩；以后教学层和 AI 座位都接在同一套协议上。Mü（`/play/mu/`）是第一款接入的游戏。

## 分层

```
public/play/<id>/game.js      规则模块：纯数据，浏览器和 Node 通用
public/tabletop/random.js     可复现的随机数（mulberry32）
public/tabletop/match.js      Match：一张桌子（状态、座位、随机数、着法记录、机器人）
public/tabletop/connection.js 连接：本地 Match 或服务器上的 Match，接口相同
public/tabletop/stage.js      舞台：按顺序播放帧、节奏钩子、纸张位移（基于 paper.js）
public/play/<id>/table.js     牌桌页面：只把帧画成纸张，把操作发回连接
server/matches.js             在线对局 API：内存里的 Match + SSE
```

页面不持有游戏状态。它收到的每一帧（frame）都是某个座位能看到的全部内容；它发出的只是着法（move）。

## 规则模块约定

`public/play/<id>/game.js` 默认导出：

| 字段 | 说明 |
| --- | --- |
| `id`, `title` | id 只能是小写字母、数字、`-` |
| `seats: {min, max}` | 座位数范围 |
| `setup({seats, random, options}) → state` | 开局 |
| `actors(state) → [seat]` | 现在等谁行动（可以多人，例如 Mü 计分后大家各自点「下一手」） |
| `apply(state, seat, move, {random})` | 直接修改 state；不合法就 throw |
| `view(state, seat) → view` | 该座位看到的内容，隐藏别人的手牌；`seat === null` 是旁观者 |
| `bot(view, seat, {random, memory}) → move` | 机器人只读 view；`memory` 是该座位的私有记忆 |
| `result?(state) → null \| {…}` | 结束时返回结果 |

state、move、view 都必须是纯 JSON。所有随机都来自传入的 `random`，所以「种子 + 着法列表」可以逐字节重放。

## Match

- `new Match(game, {id, seats: [{kind: 'human'|'bot', name}], seed, options, botDelay = 700, moves = []})`
- 每一步在 state 的 `structuredClone` 上执行，随机数从保存的状态重建；成功才提交 state 和随机数状态，所以非法着法不会改变牌桌，也不会消耗随机数。每次提交 `seq + 1`。
- `frame(seat)` → `{id, game, seq, you, seats, actors, view, result}`
- `subscribe(seat, fn)`（立即回调一次）、`join(seat)`、`submit(seat, move, {seq})`、`close()`、`record()`、`Match.replay(game, record)`
- 错误：`MatchError(code)`，code 为 `turn | stale | illegal | seat | closed`。`seq` 不是当前值 → `stale`。
- 所有人类座位都入座前，谁都不能走，机器人也不动。
- 机器人：轮到机器人座位时等 `botDelay` 毫秒再走；`botDelay = 0` 同步连续走（上限 10 万步，测试用）。机器人用独立随机数（`seed ^ 0x9e3779b9`），不影响游戏随机数。

## 连接

`connection.js` 提供两种连接，接口相同：`{seat, kind, subscribe(fn), onStatus(fn), send(move, {seq}) → Promise, close()}`。

- `localConnection(game, {seats, seed, seat})`：Match 跑在页面里。GitHub Pages（只部署静态 `public/`）上也能和电脑玩。
- `remoteConnection({id, token, seat})`：`fetch` + `readSse` 跟随服务器上的对局，断线指数退避重连。
- `createRemoteMatch()` / `joinRemoteMatch(id)`：创建、入座。座位 token 存在 `sessionStorage`（键 `tabletop:<id>`），刷新页面仍是原座位。

## 舞台

- `createStage({render, pace})`：帧严格按顺序播放。`pace(frame, previous)` 是异步钩子，可以先画中间状态再等待。Mü 用它把打完的一墩在桌上停 1.3 秒、标出赢家，再收到赢家的牌堆；新发牌后也停一下。
- `reconcile(root, update, {enter})`：先量每个 `[data-entity]` 的位置，执行 `update()`，再让还在的纸张从旧位置 `travelPaper` 过来；新出现的交给 `enter`（例如从对手的牌堆飞出并 `flipPaper` 翻面）。

## 在线 API

| 请求 | 说明 |
| --- | --- |
| `POST /api/matches {game, seats: ['human'\|'bot', …], options}` | 创建；创建者自动坐第一个人类座位 → `{id, game, title, seats, open, seat, token}` |
| `GET /api/matches/:id` | 概况（不含 token） |
| `POST /api/matches/:id/join {seat?}` | 入座，默认第一个空位 → `{seat, token, …}`；坐满 409 |
| `GET /api/matches/:id/events` | SSE，`event: frame`；`Authorization: Bearer <token>` 决定座位，不带就是旁观；每 15 秒心跳 |
| `POST /api/matches/:id/moves {move, seq}` | 需要 token → `{seq}` |

错误码：没有/错误 token 401；`stale`、`turn`、`seat` 409；`illegal` 400；对局不存在 404；对局已关 410；对局数满 503。token 是 `randomBytes(24)` 的 base64url，只走 `Authorization` 头，不进 URL。邀请链接是 `/play/mu/?match=<id>`，只含对局 id。

## Mü 的接入

- 一局 Mü = 多手牌：`{handNo, totals, ready, redeals, hands, over, dealer, hand}`；`hand` 是 `engine.js` 的一手牌。`options.hands` 设定打几手（默认一直打）。
- 着法：`reveal {ids}`、`pass`（没人亮牌时由发牌人重新发牌）、`trump {trump}`、`partner {seat}`、`play {id}`、`ready`（计分后；四人都 ready 才发下一手）。
- 页面默认本地对三个电脑；「邀请朋友」选 1–3 位朋友，其余座位是电脑，创建在线对局并显示邀请链接。连不上服务器时提示在线对局需要服务器。

## 限制

- 对局只存在内存里，单进程（Render 免费版单实例）。服务器重启、重新部署或免费实例休眠都会结束所有对局，页面会提示并可改为和电脑玩。
- 最多 500 个对局；3 小时没人连接也没人操作的对局会被清理。
- 有人类座位没人坐时整桌等待（机器人也不走）。中途离开的玩家不会被机器人接管，只能等他回来（同一标签页刷新可回到原座位；换浏览器则拿不回座位）。
- 没有账号；拿到 token 就代表那个座位。
- 服务器的机器人每步等约 700 毫秒；页面按自己的节奏播放帧，所以收墩时会短暂落后于服务器。
