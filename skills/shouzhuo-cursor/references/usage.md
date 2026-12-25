# 接入守拙鼠标

**这页是操作手册：想给动画加“假鼠标”，照着对应的小节复制、改坐标即可。** 先不用全部读完：

- 只做普通“移动 → 点击 → 离开”：看[移动、点击和离场](#移动、点击和离场)。
- 要拖动卡片、文件或滑块：看[抓手与悬挂拖拽](#抓手与悬挂拖拽)。
- 只想让鼠标后面跟个名字：看[跟随名牌](#跟随名牌)。
- 已经会写动画，只想借鼠标外形：看[只复用鼠标外观](#只复用鼠标外观)。
- 用 SVG / React / Remotion 或 Three.js：看对应小节。

**开始前先记住四件事：**

1. 代码里的 `./cursor/index.js` 指复制到你项目里的鼠标模块；先按 [SKILL.md](../SKILL.md) 的“接入工程”把它放好。
2. 坐标都是**画面逻辑坐标**：向右 `+X`，向下 `+Y`。不要把屏幕像素、CSS 缩放后的坐标混进来。
3. 时间单位是**秒**。视频里一帧的时间是 `frame / fps`；渲染第 `tSec` 秒时，用同一个 `tSec` 去采样鼠标。
4. 布局或时序变了，就重新创建动作对象（`cursorMove` 等），不要拿旧对象硬套。

示例各自独立，`./cursor/index.js` 指复制到项目里的模块。位置用画面逻辑坐标，向右为正 X，向下为正 Y。时间以秒为单位，视频中用 `tSec = frame / fps`。布局或时序改变时创建轨迹，每帧按项目时钟取样。

## 移动、点击和离场

标注文字时，可以移到关键词旁停住。演示操作时，把 `to` 放在按钮的点击位置，让按钮和箭尖同时按下。下例从右侧入画，点击后移到下一处。

```js
import { cursorMove, drawCursor, evalClickScale } from './cursor/index.js'

const viewport = { width: 1440, height: 1080 }
const target = { x: 805, y: 580 }
const enter = cursorMove({
  viewport, from: { x: 1600, y: 685 }, to: target, arc: -0.15,
})
const clickSec = enter.sfx.at_sec + enter.sfx.duration_sec
const nextSec = clickSec + 4 / 30
const next = cursorMove({
  viewport, from: target, to: { x: 1120, y: 660 }, start: nextSec,
})

export function render(ctx, tSec, drawButton) {
  drawButton(ctx, {
    pressed: tSec >= clickSec && tSec < nextSec,
    scale: evalClickScale(tSec - clickSec),
  })
  const pose = tSec < nextSec ? enter(tSec) : next(tSec)
  drawCursor(ctx, { ...pose, tSec, clickSec })
}
```

普通两点移动默认用 `classic`，包含微弧、缓动和动态倾角。传入 `viewport` 时，画外入场默认用 `approach`，画内起步默认用 `strike`。省略画幅时默认用 `approach`。也可以直接指定 `curve`。

| 动作 | `curve` | 默认时长 |
| --- | --- | ---: |
| 快速入画，靠近目标时刹停 | `approach` | 0.48 秒 |
| 从静止起步，移到下一处并停稳 | `strike` | 0.56 秒 |
| 加速离场，终点放在画外 | `exit` | 0.36 秒 |

- `start` 是起步时刻，默认 0。用 `duration` 调整移动时长。约定好点击时间后，也可从它倒推起步时刻。
- `arc` 默认 0.16，改符号可换弧线方向。精细短移可试 `arc: 0, maxTiltDeg: 12`。默认弧度下，横向移动 400 像素时偏离直线最远 32 像素。
- `clickSec` 只控制按压反馈。光标在 `4 / 30` 秒内缩至约 82% 再复原。示例让箭尖在这段时间停在目标上。悬停时省略 `clickSec` 和按钮反馈。
- `move.sfx` 提供起步时刻、时长、方向和 25 个速度样本，便于对齐音效。

## 抓手与悬挂拖拽

先把箭尖移到物体的抓取点，再切成手掌。下例把卡片向右拖，稍停后向上拖，最后切回箭头。整段只抓一次，手指先动，掌根跟随。卡片随加减速轻摆，转向时保留余摆。

```js
import { cursorMove, dragSwing, drawCursor } from './cursor/index.js'

const viewport = { width: 960, height: 720 }
const from = { x: 260, y: 310 }
const reach = cursorMove({ viewport, from: { x: 110, y: 510 }, to: from })
const at = reach.sfx.at_sec + reach.sfx.duration_sec
const drag = dragSwing({
  from, via: [{ x: 740, y: 310, hold: 0.08 }], to: { x: 740, y: 160 },
  pin: { x: 0, y: -90 }, at, duration: 1.4,
})

export function drawDrag(ctx, tSec, drawCardAtOrigin) {
  const { x, y, tiltDeg, body, released } = drag.sample(tSec)
  ctx.save()
  ctx.translate(body.x, body.y)
  ctx.rotate(body.angle)
  drawCardAtOrigin(ctx)
  ctx.restore()
  const pose = tSec < at ? reach(tSec) : { x, y, tiltDeg }
  const kind = tSec >= at && !released ? 'grab' : 'arrow'
  drawCursor(ctx, { ...pose, kind, size: 86 })
}
```

- `from`、`via`、`to` 都是抓手接触点。卡片以自身中心为原点绘制，`pin` 是从中心到抓取点的偏移。示例在中心上方 90 个逻辑像素处抓住卡片。
- `duration` 是每段的移动时长。单段拖动省略 `via`。经过每个换向点时可用 `hold` 指定停留秒数。到 `drag.end` 才松手，`released` 变为 `true`。
- `tilt` 控制手掌倾角上限，单位为度。`swing` 和 `settle` 控制物体后摆与回摆，单位为弧度。拖动滑块等固定在轨道上的控件时，可以直接用抓手位置更新滑块，沿轨道移动可设 `arc: 0`。

## 跟随名牌

默认蓝色名牌显示 `Cursor`。用户想改名时，把文字传给当前鼠标的 `label`，保留其他鼠标的名字。让 `poseAt(tSec)` 返回整条时间线上的位置。先画水平名牌，再画鼠标。

```js
import { CURSOR_THEMES, drawCursor, evaluateLaggedTagAnchor } from './cursor/index.js'

export function drawWithTag(ctx, poseAt, tSec, drawLabel, label = CURSOR_THEMES.shouzhuo.label) {
  const size = 100
  const anchor = evaluateLaggedTagAnchor(poseAt, tSec)
  drawLabel(ctx, anchor.x + 0.52 * size, anchor.y + 0.54 * size, label)
  drawCursor(ctx, { ...poseAt(tSec), size })
}
```

`drawLabel` 是项目的名牌绘制函数。设置字体后用 `ctx.measureText(label).width` 加上左右留白计算宽度，检查移动到画面边缘时文字仍完整可见。

## 只复用鼠标外观

已有精心编排的运动，或镜头需要自定义表演时，可以直接传入位置、角度和缩放。下面沿项目自己绘制的 SVG 路径取点。路径与画布共用逻辑坐标，`poseAt` 由镜头提供，返回路径进度（0 到 1）、倾角和缩放。

```js
import { drawCursor } from './cursor/index.js'

export function makePointer(path, poseAt) {
  const length = path.getTotalLength()
  return (ctx, tSec) => {
    const { progress, tiltDeg = 0, scale = 1 } = poseAt(tSec)
    const { x, y } = path.getPointAtLength(progress * length)
    drawCursor(ctx, { x, y, tiltDeg, scale, size: 100 })
  }
}
```

如果项目已有每帧的热点坐标，直接调用 `drawCursor(ctx, { x, y, size, tiltDeg, scale })` 即可。默认箭头朝左上，Canvas 中顺时针旋转为正。SVG 使用同一组参数调用 `cursorSvg`。

## SVG、React 与 Remotion

`cursorSvg` 返回外层变换和两条路径的属性。下面的组件放在现有的 `<svg viewBox="0 0 960 720">` 中。Remotion 用当前帧除以项目帧率得到 `tSec`。

```jsx
import { cursorMove, cursorSvg } from './cursor/index.js'

const move = cursorMove({
  viewport: { width: 960, height: 720 }, size: 80,
  from: { x: 1050, y: 530 }, to: { x: 530, y: 310 },
})
export function Pointer({ tSec }) {
  const { transform, outer, inner } = cursorSvg({
    ...move(tSec), tSec, clickSec: move.sfx.duration_sec,
  })
  return (
    <g transform={transform} pointerEvents="none">
      <path {...outer} />
      <path {...inner} />
    </g>
  )
}
```

- `size` 是完整 SVG 画框的边长，优先于 `height`。传 `viewport` 创建轨迹时，默认尺寸为逻辑高度的 9.21%。独立绘制时也可传 `height`，配合 `macro: true` 使用 14.95% 的近景尺寸。Canvas 有像素密度缩放时，显式传逻辑尺寸。
- 默认是白描边的守拙蓝色箭头。可选主题有 `shouzhuo`、`claude`、`github`、`deepseek`。抓手用 `kind: 'grab'`，也支持 `'hand'`。Canvas 可用 `shadow: false` 关掉阴影。
- 直接用 SVG 文件时，512 × 512 画框中的箭头热点是 `(122, 70)`，抓手热点是 `(256, 300)`。围绕各自热点旋转、缩放，最终把热点移到目标上。参数见 [cursor-spec.json](../assets/cursor/cursor-spec.json)。

## Three.js

把世界坐标投影到与画面等大的透明 Canvas 或 SVG 层。相机移动时，每帧更新相机矩阵后重新投影。

```js
import { drawCursor } from './cursor/index.js'

export function drawAtPoint(ctx, point, camera, width, height) {
  const ndc = point.clone().project(camera)
  const x = (ndc.x + 1) * width / 2
  const y = (1 - ndc.y) * height / 2
  drawCursor(ctx, { x, y, height })
}
```

若用 Y 向上的独立平面，Z 轴旋转弧度为 `-tiltDeg * Math.PI / 180`。

需要连续转向时，见[路径工具](./paths.md)。
