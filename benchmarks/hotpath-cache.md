# 快照摘要热路径：写时复制后的实测边界

[返回基准说明](./README.md) · [热路径原始数据](./hotpath-cache-benchmark.json) · [冷路径原始数据](./hotpath-cold-benchmark.json)

本次只改 Windows 真实轮询经常走的 `summarize(state, image)`：同一棵可访问性树会连续读到多次，`snapshotId`、时间或焦点元数据却可能变化。候选版在进程内保留**有界的树摘要**，并只缓存由完整帧材料计算的摘要；随后又把每次全量复制的元素 Map 改成**惰性写时复制视图**。它不是网络缓存，不跨进程，不写盘，也不缓存输入、坐标或点击。

## 同一份输入，前后实测

基线是冻结在 `36a08b8` 的 `src/observation/surface.js`、`src/observation/windows.js`、`src/observation/controls.js`。两边均在 Node.js v24.24.0、Windows 11 上运行；同一进程交替 A/B，每次采样前强制 GC，`performance.now()` 计时。热路径输入为 1,200 行、95,828 字符的合成 UIA 树，51 轮 × 每轮 100 次。

| 环节 | 基线中位数 | 候选中位数 | 中位数耗时变化 | 样本最小值之比 |
| --- | ---: | ---: | ---: | ---: |
| `summarize`，原始 UIA 树，重复读取同一完整状态 | 1,862,680 ns | **1,943 ns** | **−99.90%** | **1,321.23×** |
| `summarize`，已经归一化的 AX 树，同上 | 1,571,185 ns | **1,900 ns** | **−99.88%** | **1,141.72×** |
| `normalizeTree`，原始 UIA 树（未修改，对照） | 586,980 ns | 585,029 ns | −0.33% | 0.99× |
| `normalizeTree`，AX 树（未修改，对照） | 423,807 ns | 430,478 ns | +1.57% | 0.99× |

表的完整样本、最小值、四分位数和配对比值在[热路径 JSON](./hotpath-cache-benchmark.json)。JSON v2 把**中位数变化**和**样本最小值之比**分成两个明确字段；此前两者共用一个含混的倍率字段，这次一并纠正。`normalizeTree` 的源码没有改变，约 1–2% 的双向摆动属本机噪声，也提醒我们不要把这里的纳秒数或约 1,300 倍当作精确常数或端到端结果。它只描述**重复状态下的摘要函数吞吐**，不含输入派发、模型规划、屏幕捕获或整轮对话。

冷路径输入为 800 行的新合成 UIA 树，每棵只读一次，31 轮 × 每轮 12 次；另外一组保持树不变、但每次改变焦点元数据。

| 形态 | 基线中位数 | 候选中位数 | 怎么读 |
| --- | ---: | ---: | --- |
| 每次都是新树，树缓存未命中 | 981,317 ns | 944,908 ns | 本次中位数少 3.71%，但最小值之比仅 1.00×且样本离散很大；**方向不稳定，不能声称有收益或必然后退** |
| 树命中，但每次焦点/帧元数据都不同 | 799,333 ns | 150,800 ns | 候选中位耗时 −81.13%（最小值之比 23.48×）；仍需计算新帧摘要并创建公开视图 |

原始数据和完整分布见[冷路径 JSON](./hotpath-cold-benchmark.json)。因此结论有条件：**连续重复的树明显更快；每屏都全新时没有测到稳定收益。** 冷未命中在同日复跑中曾落在候选慢约 8–9% 到略快一侧，且本次基线样本最小值比中位数低约 23%；不把这种量级的差值写成稳定退化率或加速。没有以全量轮询或端到端实测证明总体一定更快。

## 不变量与隐私边界

- 最多保留 8 份完整树摘要，另有 1 个等待第二次出现的原始树键；单棵树超过 2,000,000 字符不进入缓存。进入后采用 LRU，每棵树最多保留 32 个帧摘要。
- 只有安全树可进入：原始文本含 `Password`、常见安全字段标记（含 UIA `PasswordBox`、AX 安全输入框、中文“密码框”）时完全绕过。标记可能过度保守，但不能把安全字段原文作为键留下。
- 每次调用返回新的 `elements` 写时复制视图；调用者修改它、修改返回的 `tree` 或清空它，都不能毒化下一次结果。普通 `get/has/size/set/delete/clear/forEach/keys/values/entries/展开/for…of` 已由测试覆盖。`forEach` 开始时物化一次并用原生 Map 遍历，所以回调中的追加、待访问项更新或删除、已访问项删除都按原生规则生效且不污染别的视图。它继承 `Map`，但为了省掉全量填充，**原生内部槽在首次写入前为空**；绕过重写方法的 `Map.prototype.get.call(view)`、依赖内部槽的 `util.deepStrictEqual`、`structuredClone(view)` 等不等于正常接口，本仓库消费者不使用这些形式。首次写入前取得的 `keys/values/entries/for…of` 迭代器保持它当时看到的快照。若外部消费者需要内部槽完全填充的原生 Map，请用 `new Map(result.elements)` 显式转换（会重新付出复制成本），或关闭优化。
- 帧摘要仍等于原始算法对 `[appHandle, windowId, focusedWindowId, bounds, truncated, hasUnreadableElements, visibleTree, imageId]` 的 SHA-256 前 24 个十六进制字符；焦点、边界、截断、不可读标志或一次性截图 ID 改变都会换帧。`snapshotId`、`at`、`time` 每次照常更新。
- 缓存不包含输入值、动作回执或授权。命中/未命中不会绕过动作前的安全检查；它只复用树派生结果与纯函数摘要。
- 进程内内存可回收，不承诺“零留存”：安全树的规范化内容可在缓存生命周期内保留，最多 8+1 份；安全字段树不进入。对内存留存有更严要求时，应禁用该缓存或重启进程，不能把本页读成匿名化保证。

实现见 [surface.js](../src/observation/surface.js)，回归见测试源码 `test/observation/windows.test.js`：首次与重复一致、写时复制视图隔离（读写、迭代、clear 后复用与确定性）、每种帧材料变化、容量上界、LRU 淘汰、原始 `PasswordBox` 明文不进缓存。

## 复现

从仓库根目录：

```powershell
$base = 'D:\个人项目\缓存\dsh-skydive-36a08b8'
New-Item -ItemType Directory -Force $base | Out-Null
git archive 36a08b8 src/controls.js src/surface.js src/windows.js | tar -x -C $base
node --expose-gc benchmarks/hotpath-bench.mjs "$base/src" (Resolve-Path src/observation).Path benchmarks/hotpath-cache-benchmark.json
node --expose-gc benchmarks/hotpath-cold-bench.mjs "$base/src" (Resolve-Path src/observation).Path benchmarks/hotpath-cold-benchmark.json
```

脚本需要 Node.js 22+ 和 `--expose-gc`；只使用合成树，不访问桌面、不输入、不联网。两次运行前后请保持同一台机器和电源模式。示例把临时源码放在 D 盘缓存目录；该目录只在复现时创建，不是项目运行依赖。
