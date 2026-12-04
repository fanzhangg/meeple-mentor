# 纸板组件设计系统

互动教学会让玩家在网页里真的打几手牌、摆几块板块。卡牌、板块、六角格、指示物、纸张和版图本质上都是一块印刷过的纸板，因此模拟系统的第一个基础组件是 `piece`（纸板配件）。

样式在 `public/cardboard.css`，生成与翻面逻辑在 `public/cardboard.js`。示例页为 `/design/cardboard.html`，包含形状、厚度、材质纹理、调试台和一个四人吃墩试玩。

## 三个维度

组件只描述纸板本身：**形状**、**材质**、**表面纹理**。正反面图案由各游戏提供，组件不定义牌面排版。

### 单位

所有尺寸和厚度都使用真实毫米，乘以 `--piece-mm`（每毫米对应的屏幕像素，默认 2px）。在牌桌容器上调整 `--piece-mm` 即可整体缩放，卡牌与板块始终保持真实比例。

### 形状 `data-shape`

| 值 | 尺寸（mm） | 用途 |
| --- | --- | --- |
| `card` | 63 × 88，圆角 3 | 标准扑克尺寸卡牌（默认） |
| `card-mini` | 44 × 63，圆角 2.5 | 小卡 |
| `tile` | 40 × 40，圆角 1.5 | 方形板块 |
| `hex` | 43.3 × 50 | 尖顶六角格，遮罩带圆角 |
| `hex-flat` | 50 × 43.3 | 平顶六角格 |
| `token` | 直径 24 | 圆形指示物 |
| `sheet` | 148 × 210 | 纸张（A5），如计分纸、玩家辅助卡 |
| `board` | 300 × 200，圆角 1 | 版图 |
| `custom` | 自定 | 设置 `--piece-w`、`--piece-h` 和 `--piece-mask`（任意 SVG/PNG 透明遮罩） |

任何形状都可以用 `--piece-w`、`--piece-h`、`--piece-radius` 覆盖尺寸。

### 材质 `data-material`

材质决定厚度、印刷底色、切边三色（覆膜层、芯层、底边）和默认纹理。

| 值 | 厚度 | 切边 | 默认纹理 |
| --- | --- | --- | --- |
| `paper` | 0.1 mm | 米白 | `matte` |
| `card` | 0.35 mm | 白色 | `linen` |
| `cardboard` | 2 mm | 白色覆膜 + 灰色纸板芯 | `matte` |
| `board` | 2.5 mm | 黑色包边 | `linen` |

厚度可用 `--piece-thickness`（毫米）单独调整。

### 纹理 `data-texture`

`smooth` 覆膜光面、`linen` 亚麻压纹、`matte` 哑光颗粒、`kraft` 牛皮纸纤维。纹理是半透明的深色纹路，直接叠加在印刷图案之上，效果接近 multiply，但不使用混合模式（混合模式会让每张牌面单独占一个离屏图层）。`--piece-texture-strength`（0–1）控制强度。

版图可加 `data-fold="half"` 或 `"quarter"` 显示折痕。

## 实现要点

- **厚度**：配件下方有两层与轮廓相同的伪元素：一层按厚度向下平移作为切边（芯层颜色，底部 1px 深色），一层作为桌面投影。正面顶部 1px 为覆膜颜色。厚度按整像素取整，最少 1px。
- **性能**：不使用 CSS `filter`。最初版本用 9 层叠加的 `drop-shadow` 绘制切边，滚动和悬停时每张配件都要重新栅格化，整页明显卡顿。现在切边和投影都是普通背景与 `box-shadow`，抬起只改变 `transform`。不可出状态用纹理层叠加一层颜色，而不是 `filter`。新增效果时同样避免 `filter`、`backdrop-filter` 和动画中的模糊。
- **光源**：固定在左上。正面有一层柔和高光，桌面投影向下。
- **形状**：圆角矩形用 `border-radius`；六角格和异形用 `mask`，切边阴影作用在外层，因此跟随遮罩。
- **翻面**：`flipPiece()` 先把配件横向压缩到 0，切换 `data-side`，再展开，总时长 280ms。减少动态效果设置下直接切换。没有使用 3D 旋转，因为 `filter` 会压平 3D 变换。

## 用法

```html
<link rel="stylesheet" href="/cardboard.css">

<div class="piece" data-shape="hex" data-material="cardboard">
  <span class="piece__face piece__front"><!-- 正面图案 --></span>
</div>
```

```js
import {createPiece, flipPiece} from '/cardboard.js';

const card = createPiece({
  shape: 'card', material: 'card',
  front: frontNode, back: backNode,
  side: 'back', interactive: true, label: '出 ♠A'
});
await flipPiece(card, 'front');
```

`front`/`back` 接受 DOM 节点或文字（按文本插入，不解析 HTML）。`back: false` 表示单面配件。参数名错误或尺寸为负会直接抛错。

## 交互状态

可操作的配件使用 `<button class="piece">`（`interactive: true`）。

- 悬停：抬起 2mm，投影变大变柔。只在支持悬停的设备上生效。
- 按下：抬起 0.6mm。
- 选中：`aria-pressed="true"` 或 `aria-selected="true"`，抬起 4mm 并显示蓝色内描边。
- 不可出：`aria-disabled="true"` 或原生 `disabled`，降低饱和度和亮度。使用 `aria-disabled` 时调用方仍须阻止操作。
- 键盘焦点：3px 蓝色外描边。
- 纯展示的牌加 `role="img"` 与 `aria-label`，装饰性的牌背加 `aria-hidden="true"`。

## 待定

- 平顶六角格的切边由整体平移生成，左右尖角处会有约 0.3 倍厚度的细小缺口；厚度较大时可能看得出。
- 整副 52 张同时在屏幕上的手机实测尚未做。
- 六角格的焦点描边仍是矩形。
- 光源与视角固定，尚未支持旋转或倾斜的配件。

## 检查

新增形状或材质时，同时更新 `cardboard.js` 中的名称列表与 CSS 选择器；`scripts/cardboard.test.js` 会检查二者一致。视觉检查 320/390/768/1280px、厚度 0.1–5mm、正反面翻转和键盘焦点。
