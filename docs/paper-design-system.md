# 纸张设计系统

互动教学会让玩家在网页里真的打几手牌、摆几块板块。模拟桌面上的每个配件都建立在同一种基础表面上：**纸张**（`paper`）。

桌游的纸是有弹性的：手指按下去会微微弯曲，松开会弹回；拿起时轻轻卷一下，落到桌上会弹一下，翻面时会弯折。这套系统把**弹性**作为动效语言：每次状态变化都由弹簧驱动，略微越过目标再停稳，而不是生硬地停下。

纸张本身是抽象的，只有**形状**、**表面颜色**和**离桌面的高度**，不描述材质、纹理或厚度。卡牌、板块长什么样属于各游戏的应用逻辑。

样式在 `public/paper.css`，生成与动效在 `public/paper.js`。示例页为 `/design/paper.html`，可以在三种手感之间切换对比。

## 弹簧

弹簧由刚度（stiffness）和阻尼（damping）描述，质量为 1。`springEasing()` 按阻尼振动公式采样，生成 CSS `linear()` 缓动和对应时长。CSS 中的三种预设由它生成，测试会检查两者一致。

| 手感 | 刚度 / 阻尼 | 时长 | 回弹 | 适合 |
| --- | --- | --- | --- | --- |
| 柔软 `soft` | 150 / 20 | 约 660ms | 约 1% | 厚纸板、版图 |
| 弹跳 `bouncy`（默认） | 320 / 15 | 约 830ms | 约 23% | 扑克牌 |
| 干脆 `snappy` | 700 / 40 | 约 300ms | 约 3% | 频繁操作 |

在任意祖先元素上设置 `data-paper-spring="soft|bouncy|snappy"` 即可切换整桌的手感；也可以把 `springEasing()` 的结果写入 `--paper-spring` 和 `--paper-spring-time`，使用自定义弹簧。

## 动作

| 动作 | 触发 | 纸怎么动 | 缓动 |
| --- | --- | --- | --- |
| 悬停 | 指针悬停（仅支持悬停的设备） | 抬起 3px，朝指针一侧倾斜最多 5°，高光随之移动 | 弹簧 |
| 按下 | 指针按住、回车、空格 | 指针处压下去，整张缩小到 96.5% | 90ms 短促缓动 |
| 松开 | 松开指针 | 弹回原形，略微越过再停稳 | 弹簧 |
| 选中 | `aria-pressed` / `aria-selected` | 举起 12px，蓝色内描边 | 弹簧 |
| 拿起 | `makeDraggable()` | 先卷一下（横向拉长、纵向收窄）再展平，举到最高并放大 4% | 320ms 减速 |
| 落下 | 拖动结束、`landPaper()` | 从高处落下，接触桌面时压扁再弹回 | 弹簧 |
| 翻面 | `flipPaper()` | 立起时向一侧弯折，翻过去后弹平 | 150ms 加速 + 弹簧 |
| 移动 | `travelPaper()` | 从原来的位置弹到新位置，途中改变大小；离场时减速飞走并淡出 | 弹簧 / 380ms |
| 标记 | `data-mark` | 原地不动，出现金色内描边（如当前最大的牌） | — |
| 不可用 | `disabled` / `aria-disabled` | 不响应，表面叠一层半透明深色 | — |

倾斜幅度由 `--paper-tilt-max` 控制。版图和纸张这类大面积纸只倾斜 1–1.5°，显得更厚重。系统开启“减少动态效果”时，只切换状态，不倾斜、不压缩、不回弹。

## 形状 `data-shape`

预设按常见配件比例给出，单位为 `--paper-unit`（默认 2px）。

| 值 | 尺寸（单位） | 用途 |
| --- | --- | --- |
| `card` | 63 × 88 | 卡牌（默认） |
| `card-mini` | 44 × 63 | 小卡 |
| `tile` | 40 × 40 | 方形板块 |
| `hex` / `hex-flat` | 43.3 × 50 / 50 × 43.3 | 尖顶、平顶六角格 |
| `token` | 24 × 24 | 圆形指示物 |
| `sheet` | 148 × 210 | 纸张、玩家辅助卡 |
| `board` | 300 × 200 | 版图 |
| `chip` | 随文字 × 22（至少 44px 高） | 文字操作，如“过”“下一手”；主操作用 `color: 'var(--paper-accent)'` 加白色 ink |
| `custom` | 自定 | 传入 `mask`，可选预模糊的 `shadowMask` |

## 纸上的文字

纸面上印的文字也属于系统，这样牌、指示牌和按钮用同一套字体：

| 元素 | 用途 |
| --- | --- |
| `paperLabel(title, caption)` | 居中的标题加一行小字，生成 `.paper__label`，用在板块、指示物和牌堆上（如“15 / 手牌”） |
| `.paper__badge` | 印在纸面上的小圆标，如牌上的“主”“副”将牌标记 |
| `--paper-font` / `--paper-font-numeral` | 文字和数字的字体；数字单独用一种字体，一眼能读出数值 |

字号都按 `--paper-unit` 缩放，纸变大变小时文字跟着变。

## 高度 `data-elevation`

| 值 | 含义 |
| --- | --- |
| 0 | 平放，没有阴影，如版图 |
| 1 | 放在桌上（默认） |
| 2 | 手牌 |
| 3 | 被拿起 |

## 性能

性能是本系统的设计约束。

- 状态变化只改变 `transform`、`translate`、`scale` 和 `opacity`，浏览器直接合成，不需要重绘。弹簧写成 `linear()` 缓动，由浏览器执行，不需要每帧运行 JavaScript。
- 阴影预先画在两个伪元素上，状态切换只淡入淡出，从不对 `box-shadow` 做动画。六角格和异形纸张的阴影使用同形状的预模糊 SVG 遮罩，只栅格化一次。
- 指针位置由 `initPaper()` 在根节点上用委托监听器记录，每帧最多更新一次，只更新指针下的那张纸。
- 不使用 CSS `filter`、`backdrop-filter` 或 `mix-blend-mode`。第一版纸板组件用 9 层 `drop-shadow` 画厚度，整页滚动明显卡顿。

`scripts/paper.test.js` 会检查样式中没有滤镜、混合模式、材质或纹理，也没有对阴影或尺寸做过渡。

## 用法

```js
import {createPaper, flipPaper, landPaper, initPaper} from '/paper.js';

initPaper(document);   // 悬停倾斜与按下回弹，每页调用一次

const card = createPaper({shape: 'card', elevation: 2, front, back, interactive: true, label: '出 ♠A'});
trick.append(card);
await landPaper(card);          // 落到桌上弹一下
await flipPaper(card, 'front'); // 弯折着翻面

createPaper({shape: 'token', color: '#d8aa3a', draggable: {onDrop: (el, offset) => {}}});
```

### 移动 `travelPaper()`

纸张从一处换到另一处（手牌出到桌上、亮到展示区、赢下的牌收走）时，先把它放到新位置的 DOM 里，再把旧位置的方框传给 `travelPaper`。它会从旧位置弹到新位置，并在途中缩放到新尺寸。只动 `translate`、`scale` 和 `opacity`。

```js
const from = card.getBoundingClientRect();   // 换位置前量一下
trick.append(card);                           // 换位置
travelPaper(card, {from});                    // 弹过去

travelPaper(card, {to: pile.getBoundingClientRect(), fade: true}); // 飞走并淡出，之后自行移除
travelPaper(card, {from: deck, delay: i * 35});                    // 发牌时依次飞出
```

重新渲染整桌时，可以先按 id 记下每张纸的方框，渲染后对同一张纸调用 `travelPaper`，所有变动的纸都会弹到新位置。动画被暂停时（例如页面在后台）`finished` 可能迟迟不结束，游戏流程不要无限等待它。

`front`/`back` 接受 DOM 节点或文字（按文本插入，不解析 HTML）。可操作的纸张是 `<button>`；只做展示的纸加 `role="img"` 与 `aria-label`。示例页用 `data-state` 固定展示各状态，正式页面不要使用。

## 实例

`/play/mu/` 用这套系统做了一个可以完整打完的 Mü 四人局（默认你和三个简单的电脑玩家，也可以邀请朋友在线玩；对局层见 `docs/tabletop-architecture.md`）。页面里的卡牌、指示物、将牌标记、选项和计分表全部是纸张；页面只决定纸上画什么、放在哪里。做这个页面时系统新增了 `travelPaper()`、`data-mark`、`chip` 形状、`paperLabel()` 和 `.paper__badge`。

游戏自己的外观是页面的“皮肤”，不进系统：Mü 的牌面（彩色牌底、两侧米白面板、两角描边数字、分值圆点）、指示牌和将牌筹码由页面自己的 CSS 和 `public/play/mu/art.js` 画在纸的正面。牌面内部用容器单位（`cqw`/`cqh`）排版，同一张牌面放大缩小都不变形。

页面只有牌桌，按重要程度排：你的手牌和紧贴在上面的操作栏（现在能做什么）最显眼，其次是中间这一墩，再次是其他座位（轮到谁，谁的座位就亮起来），本手设定（皇冠、盾牌、将牌）是一排不抢眼的小牌。玩家能点的东西都是纸，所以牌、选项和按钮的手感一致。首页的 Mü 卡片直接进这个页面。

## 待定

- 默认手感（目前为弹跳）。
- 整副 52 张同时在屏幕上的手机实测尚未做。
- 六角格的焦点描边仍是矩形。

## 检查

新增形状、高度或弹簧时，同时更新 `paper.js` 与 CSS；测试会检查二者一致。动效改动需要在 CPU 降速下滚动和悬停，确认帧时间仍在 16ms 左右。
