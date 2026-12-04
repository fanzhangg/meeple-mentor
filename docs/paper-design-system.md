# 纸张设计系统

互动教学会让玩家在网页里真的打几手牌、摆几块板块。模拟桌面上的每个配件都建立在同一种基础表面上：**纸张**（`paper`）。

本系统借用 Material Design 1 的纸张隐喻，把纸抽象为界面层，而不是复刻真实纸板。纸张只有**形状**、**表面颜色**和**高度**，不描述材质、纹理或厚度。卡牌、板块长什么样属于各游戏的应用逻辑，由游戏传入正反面内容和颜色。

样式在 `public/paper.css`，生成与动效在 `public/paper.js`。示例页为 `/design/paper.html`，展示高度、形状、状态、动效、调试台和一个四人吃墩试玩。

## 原则

1. **纸是唯一的表面。** 配件、面板和弹出层都由纸张组成，彼此不会穿透。
2. **高度表达层级。** 越高的纸越接近玩家。静置、悬停、按下、选中、拖动依次升高。
3. **动效回应操作。** 每张可操作的纸都对悬停和点击给出反馈。动画只改变 `transform` 和 `opacity`。

## 形状 `data-shape`

预设按常见配件比例给出，单位为 `--paper-unit`（默认 2px）。在牌桌容器上调整 `--paper-unit` 即可整体缩放。

| 值 | 尺寸（单位） | 圆角 | 用途 |
| --- | --- | --- | --- |
| `card` | 63 × 88 | 3 | 卡牌（默认） |
| `card-mini` | 44 × 63 | 2.5 | 小卡 |
| `tile` | 40 × 40 | 1.5 | 方形板块 |
| `hex` / `hex-flat` | 43.3 × 50 / 50 × 43.3 | 遮罩圆角 | 尖顶、平顶六角格 |
| `token` | 24 × 24 | 圆形 | 指示物 |
| `sheet` | 148 × 210 | 0 | 纸张、玩家辅助卡 |
| `board` | 300 × 200 | 1 | 版图 |
| `custom` | 自定 | 遮罩 | 传入 `mask`，可选预模糊的 `shadowMask` |

`--paper-w`、`--paper-h`、`--paper-radius` 可以覆盖任何预设。

## 高度 `data-elevation`

六级高度沿用 Material Design 1 的 z-depth，每级阴影由主光源（偏移较大、较清晰）和环境光（贴近、较柔和）两层组成。

| 级别 | 建议用途 |
| --- | --- |
| z0 | 与桌面齐平，如版图 |
| z1 | 静置的卡牌和配件（默认） |
| z2 | 手牌、出到桌面的牌 |
| z3 | 浮起的面板 |
| z4 | 对话框 |
| z5 | 正在拖动的配件 |

纸张被按下或选中时，从静置高度再升两级（最高 z5）。

## 状态

| 状态 | 触发方式 | 表现 |
| --- | --- | --- |
| 悬停 | 指针悬停（仅支持悬停的设备） | 上浮 1px，抬升阴影淡入一半 |
| 按下 | `:active` 或指针按住时的 `data-pressed` | 上浮 2px，抬升阴影完全显示，水波纹从指针处扩散 |
| 选中 | `aria-pressed="true"` 或 `aria-selected="true"` | 上浮 12px，2px 蓝色内描边 |
| 键盘焦点 | `:focus-visible` | 3px 蓝色外描边；回车和空格从中心扩散水波纹 |
| 拖动 | `data-dragging`（`makeDraggable` 自动设置） | 升到 z5，置于最上层，跟随指针 |
| 不可用 | `disabled` 或 `aria-disabled="true"` | 不响应悬停和按下，表面叠一层半透明深色 |

可操作的纸张使用 `<button class="paper">`（`interactive: true`）。只做展示的纸加 `role="img"` 与 `aria-label`，装饰性的牌背加 `aria-hidden="true"`。使用 `aria-disabled` 时，调用方仍须阻止操作。

示例页用 `data-state` 固定展示各状态，正式页面不要使用它。

## 动效

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--paper-ease` | `cubic-bezier(.4, 0, .2, 1)` | 标准缓动，状态切换 |
| `--paper-ease-out` | `cubic-bezier(0, 0, .2, 1)` | 减速，升起、进入、水波纹 |
| `--paper-ease-in` | `cubic-bezier(.4, 0, 1, 1)` | 加速，离开 |
| `--paper-fast` | 120ms | 悬停 |
| `--paper-base` | 200ms | 按下、选中 |
| `--paper-slow` | 300ms | 翻面 |
| `--paper-ripple-time` | 450ms | 水波纹扩散 |

翻面由 `flipPaper()` 完成：先横向收窄到 0，切换 `data-side`，再展开，总时长 300ms。系统开启“减少动态效果”时，只切换状态，不播放位移、水波纹和翻面动画。

## 性能

性能是本系统的设计约束。

- 状态变化只改变 `transform`、`translate`、`scale` 和 `opacity`，浏览器可以直接合成，不需要重绘。
- 阴影预先画在两个伪元素上：`::before` 为静置阴影，`::after` 为抬升阴影。状态切换只淡入淡出 `::after`，从不对 `box-shadow` 做动画。
- 六角格和异形纸张由遮罩裁形，遮罩会裁掉 `box-shadow`，因此阴影层使用同形状的预模糊 SVG 遮罩。它只栅格化一次，之后只移动和淡入淡出。
- 不使用 CSS `filter`、`backdrop-filter` 或 `mix-blend-mode`。第一版纸板组件给每个配件叠了 9 层 `drop-shadow` 来画厚度，整页滚动明显卡顿。
- 水波纹和按下状态由 `initPaper()` 在根节点上用一个委托监听器处理，不给每张纸单独绑定事件。

`scripts/paper.test.js` 会检查样式中没有滤镜、混合模式、材质或纹理，也没有对 `box-shadow` 或尺寸做过渡。

## 用法

```html
<link rel="stylesheet" href="/paper.css">

<button class="paper" type="button" data-shape="card" data-elevation="2" aria-label="出 ♠A">
  <span class="paper__face paper__front"><!-- 正面内容 --></span>
</button>
```

```js
import {createPaper, flipPaper, initPaper} from '/paper.js';

initPaper(document);   // 水波纹与按下反馈，每页调用一次

const card = createPaper({
  shape: 'card', elevation: 2, color: '#fff',
  front: frontNode, back: backNode, side: 'back',
  interactive: true, label: '出 ♠A'
});
await flipPaper(card, 'front');

const token = createPaper({shape: 'token', color: '#d8aa3a', draggable: {onDrop: (el, offset) => {}}});
```

`front`/`back` 接受 DOM 节点或文字（按文本插入，不解析 HTML）。`back: false` 表示单面纸张。形状名称错误、高度超出 0–5 或尺寸为负时会直接抛错。

## 待定

- 整副 52 张同时在屏幕上的手机实测尚未做。
- 六角格的焦点描边仍是矩形。
- 拖放只提供位移和高度变化，吸附到格子、放置判定属于游戏逻辑。

## 检查

新增形状或高度时，同时更新 `paper.js` 中的名称列表与 CSS 选择器；测试会检查二者一致。视觉检查 320/390/768/1280px、每种状态、翻面、拖动和键盘焦点。动效改动需要在 CPU 降速下滚动和悬停，确认帧时间仍在 16ms 左右。
