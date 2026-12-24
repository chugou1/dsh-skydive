# 不变量、证明与反例：为什么它不会“偷偷多点一下”

[返回首页](../README.md) · [Windows 实测](../BENCHMARK.md) · [测试目录](https://github.com/qq123443/dsh-skydive/tree/main/test)

> **这页是给想验证“它凭什么”的人看的。** 如果你只是第一次使用，可以先看[安装](installation.md)和[操作示例](usage.md)，回头再来。
> 这里说的“不变量”就是：**不管发生什么异常，代码都不应该违反的一条规矩**。我们不只说“我保证”，还把天真实现会踩的坑写成测试，全部能重跑。

本文主要证明 0.4.0 快路径与 0.5.0 延迟验证的边界；后面的版本只是增加功能或修补，不扩大这两个保证。具体来说：

- 0.5.1：AX 外壳提示、最小化诊断、输入回执后缀——由回归测试钉住，不改变下面的前置条件。
- 0.5.0 的 `task` 延迟验证和 0.4.0 的 `act` 快路径共用同一套证明。
- 0.6.0：PTC 终态历史、显式窗口激活、Windows 快捷键白名单、attempted/dispatched 的区分——由新增的回归测试覆盖，**不扩大**延迟验证的保证。
- 0.6.1：流式光标只在当前有屏幕操作调用时显示——由客户端测试覆盖，不影响电脑操作。
- 0.7.0：皮肤只在流式光标新出现时选一次；六张内嵌 WebP 的完整性与选择逻辑有测试，同样不影响操作指针与延迟验证。

> 这些都只证明**插件自己的代码**；它不证明 Windows、UI Automation 或 DSH 宿主永远遵守契约。PTC 的同一轮 guard 与改名映射只在同一个 `flow` 实例内生效，换实例不保留。

## 1. 先看“准入条件”：什么情况下才会走快速路径

**先记住两个名字：**

- `inlineEligible(args)`（在 `src/inline.js`）：决定一条 `act` 能不能在宿主程序里直接跑。
- `batchEdits`（在 `src/run.js`）：决定某一步能不能“先不逐条读，等会儿一起验”。

### `inlineEligible` 必须同时满足

1. `op === "act"`；
2. `mode === "background"`；
3. 有 `windowId`；
4. 没有 `vision`、`screenOnly` 或 `query`；
5. `parsePlan(args.plan)` 能解析，而且每一步只能是 `find / menu / fill / check / uncheck / save / wait / expect / done / refresh`；
6. 没有逐项确认的 `receipt`；
7. 步骤里的 `name`、`text`、`key` 都不命中 `src/surface.js` 里的 `costly` 高风险词表。

`inline.js` 的内联驱动和 `dsh.js` 的普通 `cua_flow` 驱动会把 `deferEdits` 设为 `true`。但真正要启用“延迟验证”，还得 `run.js` 的 `batchEdits` 也成立：**没有显式 `until`**，并且存在静态 `steps` 或 `op === "task"`。其它读操作和交互仍按原来的路径。

**反例：规划器能不能偷偷加风险？**
不能。例如：

- 把 `fill` 的字段名写成 `Delete`、内容写 `submit now`；
- 想用 `invoke`、`click`、`paste`、逐项确认的 `receipt`；

这些都会在派发第一个输入前被拒绝进入内联路径。**但注意：** 高风险词表只覆盖写明的几个词，它不是万能权限系统；需要确认的操作要继续走 DSH 的审批。

## 2. 延迟验证的安全核心

先定义一个集合 **D**：已经派发、但还没在**最新读取**里验证过的 `postcondition`。要保证的规矩是：

> **不变量 V：** 只要 D 不是空的，在下列任一事件发生前，必须先清空并验完 D：
> (a) 要派发一个不能安全延迟的步骤；
> (b) 这一轮结束或要返回成功；
> (c) 要评估显式 `until` 的成功条件。
> 验完之前只要有一项不符，就返回 `value-mismatch`，**不再派发后续输入**。

### 证明草图（照着 5 步看）

1. **入口。** 只有 `driver.deferEdits === true` 才可能进入。`batchEdits` 还要求 `args.until === undefined`，并且存在 `steps` 或 `op === "task"`。所以 D 非空时，不可能同时又有一个“显式 `until` 已经满足却继续提交”的情况。
2. **哪些步骤可以延迟。** `canDefer(step, view)` 要求：视图完整、没有安全焦点、步骤有 `name`、操作只能是 `fill` / `check` / `uncheck`、没有 `receipt` / `changes`、快照年龄不超过 2500 毫秒、目标可以定位且无需审批、目标有可检查的 `postcondition`。任一不满足就返回假。
3. **循环顶部先结账。** 每拿到下一步，如果 D 非空，先问 `canDefer(step, view)`。如果它说不能延迟——先 `await settle()`；它返回 `value-mismatch` 或 `matched` 时立刻退出，**这一步不会执行**。如果它说可以延迟，下一步同样只是另一个安全的可延迟编辑，不会跳过提交、菜单、粘贴或导航。
4. **派发后先记账。** 对需要验证的步骤，只有 `batchEdits` 为真才把它的 `verify` 放进了 D，省掉原来的逐条 `surface.read()`。循环回到顶部，规则 3 继续生效；普通路径仍然每次读取并立刻验证。
5. **最后关账。** 循环因为 `done` / `refresh` / 结束而退出时，会在给出结果前再 `settle()`。D 已经空就不读；D 非空，先读、验完，不符就失败。`settle()` 先把 D 清空，再读并逐项核对，因此不会出现“最后一次编辑静默失败，但调用仍返回成功”。**失败之后不重试**：直接返回 `value-mismatch`，不会回到步骤重新发输入。

由 1–5：在一个没有 `until` 的合格 `act` 或 `task` 批次里，任何结果返回前 D 必已清空；D 不为空时，下一步要么可安全延迟，要么在派发前已经清空。证毕。

### 四个“天真做法”的反例（都已成为测试）

| 天真做法 | 后果 | 现在怎么防 |
| --- | --- | --- |
| 每填完一个字段，不读，直接继续 | 应用若静默拒绝第一个输入，后面仍提交，结果错了也不知道 | `settle()` 先验完 D 才允许提交。测试：`a failed deferred postcondition stops before submit on the next read` |
| 最后一个编辑做完，直接返回成功 | 只有 `fill Name = Ada` + `done`，输入若没生效仍报成功 | 结束前也会 `settle()`。测试：`a final deferred edit is verified before a plan can finish without a submit` |
| 有 `until` 也合并读取 | `until: "Done early"` 可能第一个字段后就满足，继续填/按保存就越过了停止条件 | `batchEdits` 在有 `until` 时恒为假，逐步读。测试：`a plan with until never dispatches past an early confirmation` |
| 每个小对话框也有回执，却延迟到后面 | 上一项没确认就开下一项，可能重复输入或提交 | `inlineEligible` 排除带 `receipt` 的步骤，`canDefer` 再排除一次。已有对话框测试覆盖 |

`test/plugin.test.js` 里的 `program path batches independent named edits and verifies all before submitting` 还钉住正常情况：两个字段、一个复选框、一个提交，`reads` 从多次降到 3，`dispatched` 仍是 4，保存只按一次。**注意：这不等于输入变快。** benchmark 里 `inputMs` 基本不变，省下来的是读取。

0.5.0 的 `task` 用例也钉住同样的边界：

- `streaming planner batches adjacent edits and verifies them before the next action`（同样 3 次读取）
- `a failed deferred planner postcondition stops before the next planner action`（失败时不派发下一步）
- `a planner task with until never defers an edit across a possible confirmation`（有显式 `until` 仍逐步读）

`docs/task-read-benchmark.json` 是两条策略各三轮的**确定性计数**，不是实测耗时。

## 3. Windows 方言归一：只改名字，不改内容

**我们声明：** 对形如 `- [ID] RawRole ...` 的行，`normalizeRow`（`src/windows.js`）只改角色前缀和复选框值的 `true`/`false`；**不插入或删除 ID，不改引号里的值**。已经是 `AX*` 的行原样返回，所以对字符串或空值：

```text
normalizeTree(normalizeTree(t)) === normalizeTree(t)
```

`summarize` 先归一再切行，因此完整树、可访问文本和斜杠 ID 走同一套逻辑。

**怎么检查：**

- `test/windows.test.js` 固定了真实样例的 10 种角色映射；
- 单独验证 `AXTextField` 的值 `"true"` 不会被当成复选框改写；
- 确认 `[42/17061640/5]`、`[42/526454]` 这类带 `/` 的 ID 仍能被 `command`、`describe` 和段落读取识别；
- 如果有人把 `/` 从 ID 正则里拿掉，两个 Windows 测试会立刻失败。

**限制：** 映射表之外的 UIA 角色只是加上 `AX` 前缀，它们是否可操作、可读不由这条性质保证；没显示出来的控件更不可能被证明存在。复选框替换是文本级的，所以测试钉死了它只发生在 `AXCheckBox` 行。

## 4. 没被证明的事（别拿它当万能保证）

- 假设 provider 的 `getState` 返回的是操作后的真实 UI。如果应用收到了输入但可访问性树很久不更新，正确结果是 `value-mismatch`，不是“保证成功”。
- 只有在 `view.at` 不超过 2500 毫秒的已观察快照上才延迟；过期后 `canDefer` 为假，先重读。这不等于任何慢应用在 2.5 秒内一定一致。
- 两次调用之间，同一窗口被别人或别的程序改了：不在纯代码证明范围内。原有的 frame/guard 检查和失败样本是防护，不是形式化保证。
- 延迟读取只改读取次数和调度。它不减少每次 `fill`/`check`/`save` 的输入时间，不把模型等待变没，也不改变应用自己的保存耗时。
- 这些只是**不变量论证 + 单元/实测反例**，不声称做过 Isabelle、TLA+ 或 SMT 的全量机器证明。如果你发现违反上述条件的执行轨迹，请把它补成对应测试，再改实现。

## 5. 想自己复现

```sh
npm test
```

Windows 的 12 轮数据由 `docs/windows-harness.mjs` 经真实 CUA provider 采集，数据在 [`windows-benchmark.json`](windows-benchmark.json)。`test/docs.test.js` 会从 12 条记录重新算中位数并核对文档表格；`test/release.test.js` 会验证文档示例能被真实解析器执行。测试不申请桌面权限、也不访问网络。

想读更完整的参数与恢复方法，去 [cua_flow 工具参考](reference.md)；想看实际耗时，去 [Windows 实测](../BENCHMARK.md)。
