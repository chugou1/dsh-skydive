# 可选路径工具：让鼠标绕着障碍走

**什么时候才需要看这页？** 普通“从这里移到那里、停稳、点击”不用来这里，直接看 [接入守拙鼠标](./usage.md)。只有当鼠标需要**避开目标、连续穿过多个位置、绕圈或走 S 形**时，再从下面挑工具。

**先弄清三个单位：** 位置用画面逻辑坐标，向右是 `+X`，向下是 `+Y`；时间用秒；`via[i].at` 是**相对这一动作起步**的秒数，不是视频绝对时间。逐帧渲染时仍然用 `tSec = frame / fps` 取姿态。

也可以[只复用鼠标外观](./usage.md#只复用鼠标外观)，自己编排位置和朝向；如果不确定该用哪个工具，先用普通 `cursorMove`，不要为了“炫技”加路径。

## 连续转向

`cursorMove` 传入 `via`、`heading` 等路线参数时会选 `route`，需要 `size` 或 `viewport`。下例穿过第一个点时距起步 0.32 秒，第二个点仅控制形状。

```js
import { cursorMove, linkCursorMoves } from './cursor/index.js'

const style = { motion: 'route', size: 110, curve: 'strike' }
const pass = { x: 730, y: 490 }
const first = cursorMove({
  ...style, duration: 0.9, from: { x: 1230, y: 550 }, to: pass,
  via: [{ x: 1040, y: 520, at: 0.32 }, { x: 860, y: 510 }],
  carry: [0.25, 0.65],
})
const second = cursorMove({
  ...style, start: 0.9, duration: 0.8, from: pass, to: { x: 470, y: 730 },
  carry: [0.8, 0],
})
const motion = linkCursorMoves([first, second], { blendSec: 0.12 })
```

- `via[i].at` 是相对起步的秒数，在动作内逐个递增。`move.contacts` 给出对应的绝对时刻。逐点计时可用 `timing: 'keyframes'`，此时省略 `curve` 和 `carry`。
- `carry` 调整起止速度。`linkCursorMoves` 连接至少两段时刻、热点、尺寸相接的 `route`。`blendSec` 是交接前后各自的过渡秒数，过渡区间不能重叠或覆盖定时途经点。平滑转弯可能绕过交接点，精确命中可用 `via[i].at`。
- `heading: 'travel'` 让箭头跟随路径切线。可用 `fromTiltDeg`、`toTiltDeg` 指定两端姿态，用 `turnSec` 调整切换时长。此模式与 `maxTiltDeg` 互斥。

**第一次用最容易错的三件事：** ① 忘了给 `size` / `viewport`；② `via[1].at` 不比 `via[0].at` 大；③ 两段 `linkCursorMoves` 的交接点、时刻不一致。先对照示例，再改目标坐标。

## 其他路径

| 调用 | 用途 |
| --- | --- |
| `cursorMove({ from, to, size, motion: 'flight' })` | 沿弧线转向和缩放，指定 `curve` 可以自行选择缓动 |
| `cursorMove({ from, to, size, path: 's' })` | 平滑经过两道弯，`arc` 控制起伏和方向 |
| `cursorFigureEight({ origin, span, start })` | 绕两个环回到起点，`span` 是重心横向跨度 |

用 `move(tSec)` 取热点和姿态，用 `move.centerAt(tSec)` 取重心。
