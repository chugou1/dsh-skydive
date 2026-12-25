# 快照摘要热路径：本次候选的实测边界

[返回基准说明](../BENCHMARK.md) · [热路径原始数据](hotpath-cache-benchmark.json) · [冷路径原始数据](hotpath-cold-benchmark.json)

本次只改 Windows 真实轮询经常走的 `summarize(state, image)`：同一棵可访问性树会连续读到多次，`snapshotId`、时间或焦点元数据却可能变化。候选版在进程内保留**有界的树摘要**，并只缓存由完整帧材料计算的摘要。它不是网络缓存，不跨进程，不写盘，也不缓存输入、坐标或点击。

## 同一份输入，前后实测

基线是冻结在 `36a08b8` 的 `src/surface.js`、`src/windows.js`、`src/controls.js`。两边均在 Node.js v24.24.0、Windows 11 上运行；同一进程交替 A/B，每次采样前强制 GC，`performance.now()` 计时。热路径输入为 1,200 行、95,828 字符的合成 UIA 树，51 轮 × 每轮 100 次。

| 环节 | 基线中位数 | 候选中位数 | 中位数耗时变化 | 样本最小值之比 |
| --- | ---: | ---: | ---: | ---: |
| `summarize`，原始 UIA 树，重复读取同一完整状态 | 1,829,290 ns | **52,486 ns** | **−97.13%** | **37.34×** |
| `summarize`，已经归一化的 AX 树，同上 | 1,609,004 ns | **52,791 ns** | **−96.72%** | **31.23×** |
| `normalizeTree`，原始 UIA 树（未修改，对照） | 583,768 ns | 578,145 ns | −0.96% | 1.03× |
| `normalizeTree`，AX 树（未修改，对照） | 435,266 ns | 424,553 ns | −2.46% | 1.01× |

表的完整样本、最小值、四分位数和配对比值在[热路径 JSON](hotpath-cache-benchmark.json)。`normalizeTree` 的源码没有改变，约 1–3% 的摆动属本机噪声，也提醒我们不要把几毫秒的差当作精确常数。37 倍是**重复状态下的摘要函数吞吐比**，不是整个工具、模型对话或点击操作的端到端加速，更不是“快 100 倍”。

冷路径输入为 800 行的新合成 UIA 树，每棵只读一次，31 轮 × 每轮 12 次；另外一组保持树不变、但每次改变焦点元数据。

| 形态 | 基线中位数 | 候选中位数 | 怎么读 |
| --- | ---: | ---: | --- |
| 每次都是新树，树缓存未命中 | 738,217 ns | 786,667 ns | 约多 6.6%（4.2%–6.6%，随样本）；有一次性检查与准入成本 |
| 树命中，但每次焦点/帧元数据都不同 | 730,258 ns | 170,992 ns | 中位耗时 −76.58%；仍需计算新帧摘要并复制公开的 Map |

原始数据和完整分布见[冷路径 JSON](hotpath-cold-benchmark.json)。因此结论有条件：**连续重复的树明显更快；每屏都全新时没有收益，单项摘要还略慢。** 没有以全量轮询或端到端实测证明总体一定更快。

## 不变量与隐私边界

- 最多保留 8 份完整树摘要，另有 1 个等待第二次出现的原始树键；单棵树超过 2,000,000 字符不进入缓存。进入后采用 LRU，每棵树最多保留 32 个帧摘要。
- 只有安全树可进入：原始文本含 `Password`、常见安全字段标记（含 UIA `PasswordBox`、AX 安全输入框、中文“密码框”）时完全绕过。标记可能过度保守，但不能把安全字段原文作为键留下。
- 每次调用返回新的 `elements` Map；调用者修改它、修改返回的 `tree` 或清空它，都不能毒化下一次结果。缓存结构不通过返回值暴露。
- 帧摘要仍等于原始算法对 `[appHandle, windowId, focusedWindowId, bounds, truncated, hasUnreadableElements, visibleTree, imageId]` 的 SHA-256 前 24 个十六进制字符；焦点、边界、截断、不可读标志或一次性截图 ID 改变都会换帧。`snapshotId`、`at`、`time` 每次照常更新。
- 缓存不包含输入值、动作回执或授权。命中/未命中不会绕过动作前的安全检查；它只复用树派生结果与纯函数摘要。
- 进程内内存可回收，不承诺“零留存”：安全树的规范化内容可在缓存生命周期内保留，最多 8+1 份；安全字段树不进入。对内存留存有更严要求时，应禁用该缓存或重启进程，不能把本页读成匿名化保证。

实现见 [surface.js](../src/surface.js)，回归见测试源码 `test/windows.test.js`：首次与重复一致、公开 Map 隔离、每种帧材料变化、容量上界、LRU 淘汰、原始 `PasswordBox` 明文不进缓存。

## 复现

从仓库根目录：

```powershell
$base = 'D:\个人项目\缓存\dsh-skydive-36a08b8'
New-Item -ItemType Directory -Force $base | Out-Null
git archive 36a08b8 src/controls.js src/surface.js src/windows.js | tar -x -C $base
node --expose-gc docs/hotpath-bench.mjs "$base/src" (Resolve-Path src).Path docs/hotpath-cache-benchmark.json
node --expose-gc docs/hotpath-cold-bench.mjs "$base/src" (Resolve-Path src).Path docs/hotpath-cold-benchmark.json
```

脚本需要 Node.js 22+ 和 `--expose-gc`；只使用合成树，不访问桌面、不输入、不联网。两次运行前后请保持同一台机器和电源模式。示例把临时源码放在 D 盘缓存目录；该目录只在复现时创建，不是项目运行依赖。
