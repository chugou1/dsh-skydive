# 不变量、证明与反例：为什么它不会“偷偷多点一下”

[返回首页](../../README.md) · [Windows 实测](../../benchmarks/README.md) · [测试目录](https://github.com/chugou1/dsh-skydive/tree/main/test)

> **这页是给想验证“它凭什么”的人看的。** 如果你只是第一次使用，可以先看[安装](../guides/installation.md)和[操作示例](../guides/usage.md)，回头再来。
> 这里说的“不变量”就是：**不管发生什么异常，代码都不应该违反的一条规矩**。我们不只说“我保证”，还把天真实现会踩的坑写成测试，全部能重跑。

本文主要证明 0.4.0 快路径与 0.5.0 延迟验证的边界；后面的版本只是增加功能或修补，不扩大这两个保证。具体来说：

- 0.5.1：AX 外壳提示、最小化诊断、输入回执后缀——由回归测试钉住，不改变下面的前置条件。
- 0.5.0 的 `task` 延迟验证和 0.4.0 的 `act` 快路径共用同一套证明。
- 0.6.0：PTC 终态历史、显式窗口激活、Windows 快捷键白名单、attempted/dispatched 的区分——由新增的回归测试覆盖，**不扩大**延迟验证的保证。
- 0.6.1：流式光标只在当前有屏幕操作调用时显示——由客户端测试覆盖，不影响电脑操作。
- 0.7.0：皮肤只在流式光标新出现时选一次；当时六张内嵌 WebP 的选择逻辑不影响操作指针与延迟验证。0.8.2 已把它们替换为六份原创 SVG，内嵌字节与源文件一致性由客户端测试核对。
- 0.7.0 本地加固：新增的任务目标版本、审批绑定、回执确认与终态规则见[第 6 节](#6-任务状态机的不变量（本地加固）)；它约束任务控制面，不改变前面关于 UI 回读和延迟验证适用范围的限制。

> 这些都只证明**插件自己的代码**；它不证明 Windows、UI Automation 或 DSH 宿主永远遵守契约。PTC 的同一轮 guard 与改名映射只在同一个 `flow` 实例内生效，换实例不保留。

## 1. 先看“准入条件”：什么情况下才会走快速路径

**先记住两个名字：**

- `inlineEligible(args)`（在 `src/runtime/inline.js`）：决定一条 `act` 能不能在宿主程序里直接跑。
- `batchEdits`（在 `src/runtime/run.js`）：决定某一步能不能“先不逐条读，等会儿一起验”。

### `inlineEligible` 必须同时满足

1. `op === "act"`；
2. `mode === "background"`；
3. 有 `windowId`；
4. 没有 `vision`、`screenOnly` 或 `query`；
5. `parsePlan(args.plan)` 能解析，而且每一步只能是 `find / menu / fill / check / uncheck / save / wait / expect / done / refresh`；
6. 没有逐项确认的 `receipt`；
7. 步骤里的 `name`、`text`、`key` 都不命中 `src/observation/surface.js` 里的 `costly` 高风险词表。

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

`test/runtime/plugin.test.js` 里的 `program path batches independent named edits and verifies all before submitting` 还钉住正常情况：两个字段、一个复选框、一个提交，`reads` 从多次降到 3，`dispatched` 仍是 4，保存只按一次。**注意：这不等于输入变快。** benchmark 里 `inputMs` 基本不变，省下来的是读取。

0.5.0 的 `task` 用例也钉住同样的边界：

- `streaming planner batches adjacent edits and verifies them before the next action`（同样 3 次读取）
- `a failed deferred planner postcondition stops before the next planner action`（失败时不派发下一步）
- `a planner task with until never defers an edit across a possible confirmation`（有显式 `until` 仍逐步读）

`benchmarks/task-read-benchmark.json` 是两条策略各三轮的**确定性计数**，不是实测耗时。

## 3. Windows 方言归一：只改名字，不改内容

**我们声明：** 对形如 `- [ID] RawRole ...` 的行，`normalizeRow`（`src/observation/windows.js`）只改角色前缀和复选框值的 `true`/`false`；**不插入或删除 ID，不改引号里的值**。已经是 `AX*` 的行原样返回，所以对字符串或空值：

```text
normalizeTree(normalizeTree(t)) === normalizeTree(t)
```

`summarize` 先归一再切行，因此完整树、可访问文本和斜杠 ID 走同一套逻辑。

**怎么检查：**

- `test/observation/windows.test.js` 固定了真实样例的 10 种角色映射；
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

Windows 的 12 轮数据由 `benchmarks/windows-harness.mjs` 经真实 CUA provider 采集，数据在 [`windows-benchmark.json`](../../benchmarks/windows-benchmark.json)。`test/contracts/docs.test.js` 会从 12 条记录重新算中位数并核对文档表格；`test/contracts/release.test.js` 会验证文档示例能被真实解析器执行。测试不申请桌面权限、也不访问网络。

想读更完整的参数与恢复方法，去 [cua_flow 工具参考](../reference/tools.md)；想看实际耗时，去 [Windows 实测](../../benchmarks/README.md)。

## 6 任务状态机的不变量（本地加固）

这一节记录 2026-12-26 对工作树新增的 `Mission` 控制面的保证。它不是把旧章节升级成“全系统已证明”：旧章节讨论的是 UI 读取与输入调度，本节只讨论任务版本、审批和内部回执。下列性质由 `test/runtime/mission.test.js` 的定向契约测试和有限深度枚举检查；TLA+ 模型与未覆盖范围见[形式模型说明](../../formal/README.md)。

### 6.1 对象与边界

`Mission` 是 `src/runtime/mission.js` 的同步纯状态对象，不接时钟、定时器、桌面或模型；调用方在传输层 `before` / `after` 围住真实调用，`run()` 用新鲜观察调用 `confirm`，`cua_flow` / PTC 适配层调用 `steer`、`finish`、`fail`、`cancel`。它是一个进程内保险丝，不是跨进程鉴权令牌或加密签名；若宿主、调用方或插件自身被替换，本节不提供保护。

### 6.2 不变量

- **I1 版本只前进。** 对 `active` 任务，只有 `steer(non-empty goal)` 能把版本从 `v` 改为 `v+1`；被拒绝的请求不改变公开状态，终态不接受 `steer`。版本是目标修订号，不是全局计数器。
- **I2 签发必须对应当前版本。** `before` 返回输入 token 时，任务处于 `active` 且 token 的 `version` 等于当前版本。若绑定了目标，带目标参数的非只读调用必须与该目标的 `appHandle` 和 `windowId` 一致。只读调用不签发 token。
- **I3 批准必须有效、绑定且不跨步。** 可以覆盖输入的依据只有当前版本/当前目标的 pending `granted` 批准、同版本/同目标的 `taskGrant` 或单次 `oneShot`；`before` 通过后立即清掉 `oneShot` 并要求下一步重新审批。`steer`、`finish`、`fail`、`cancel` 撤销三类依据。`setApprovalRequirement(false)` 是调用方在实际步骤已完成自身审批/判定后显式设置的一次性 runner 豁免，不属于用户批准；它也只覆盖下一个实际输入，任何持有该对象引用的代码都能设置它，因此不能把它算作权限边界。
- **I4 传输确认不等于验证。** `after(token, result, error)` 只有在 token 仍属当前版本、任务仍 `active` 且 `result.dispatched === true` 时才把该 token 标为 `acknowledged`；错误、缺失派发确认或旧版本结果只能保持/降为 `uncertain`。它不写 `confirmed`，不改目标版本，不结束任务。
- **I5 只有新鲜确认才写收据。** `confirm(v)` 在 `v` 是当前版本时，只把已经 `acknowledged` 且属于 `v` 的 ledger 条目移入 `confirmed`；`inflight`、`uncertain` 或其它版本不会被顺带确认。`steer` 与终止迁移把此前的 `acknowledged` 降为 `uncertain`，所以跨修订的迟到回执不能充作新目标的收据。
- **I6 目标完成有更高门槛。** `finish(status)` 只有 `status === 'matched'` 才进入 `completed` 并追加 `goal` 收据；派发确认、普通 `dispatched`、超时或未验证结果不会完成目标。非 `matched` 的首次结束进入 `paused`，同样撤销授权；当前 API 没有把 `paused` 自动唤醒的通道，后续需创建新任务。
- **I7 终态冻结。** `completed`、`paused`、`failed`、`cancelled` 下 `before` 拒绝签发，`after` 不改账本、版本、目标、完成收据或时间，`steer`/`finish`/`fail`/`cancel` 不改已冻结结果。`fail`、`cancel` 会把所有 `inflight`/`acknowledged` 降为 `uncertain`。
- **I8 账本有界且不伪造。** `uncertain` 与 `confirmed` 分别只保留最近 32 条。被淘汰的旧 token 不能被 `after` 或 `confirm` 找回。`confirmed` 的条目表示该版本曾有新鲜读取/验证被调用方接受，不表示每一条输入都被单独逐项验证；`run()` 的 `confirm` 粒度就是一次成功结果，语义比逐输入证明弱。

### 6.3 检查结果与反例

`test/runtime/mission.test.js` 的定向测试加上 15 类抽象动作的确定性 BFS。BFS 从空任务逐层应用动作，只保留每个规范状态的第一条代表路径，逐步检查上述不变量；拒绝的动作必须不改变公开快照，只读动作不改变任务，终态动作不得放宽授权。

| 最大深度 | 去重状态 | 应用迁移 | 接受/拒绝 | 不变量检查 | 结果 |
|---:|---:|---:|---:|---:|---|
| 6（默认） | 747 | 5,010 | 4,363 / 647 | 5,011 | 通过 |
| 8 | 3,720 | 24,975 | 21,653 / 3,322 | 24,976 | 通过 |
| 10 | 18,797 | 125,160 | 108,013 / 17,147 | 125,161 | 通过 |

三个深度是修复 `finish()` 的确认降级缺陷后重跑的，原始输出在仓库的 [`mission-bfs-depth6.log`](../evidence/mission-bfs-depth6.log)、[`mission-bfs-depth8.log`](../evidence/mission-bfs-depth8.log)、[`mission-bfs-depth10.log`](../evidence/mission-bfs-depth10.log)。这是**有界**抽象模型检查，不是全状态空间穷举，也不证明真实并发、审批 UI、迟到答案的跨线程投递或系统驱动会按模型执行。它不能替代 TLA+/TLC 的机器检查；后者及其常量、检查过的性质、状态数和边界单独写在[形式模型说明](../../formal/README.md)。

开发中实际抓到的反例已经加入回归：

- `steer` 曾保留旧计划的免审批标记，导致新目标第一次输入无批准也可签发。修复为在修订切换时重置标记并要求重新审批。
- `finish('dispatched')` 曾直接进入 `completed` 并写目标收据，把传输确认当桌面成功。修复为只有 `matched` 完成，其余进入 `paused`。
- 终态下迟到的 `after` 曾改写时间/账本；`cancel` 曾只降级 `inflight` 而保留 `acknowledged`。两者都已修复并由 `terminal missions stay frozen...` 覆盖。
- 独立属性测试又抓到 `finish()` 进入 `paused`/`completed` 时未把遗留的 `inflight`/`acknowledged` 降为 `uncertain`；终止后 `confirm()` 又必然拒绝，于是这些条目会永久冒充“已确认传输”。已在 `finish()` 写入终态前统一降级；固定种子随机遍历不再规避这一缺陷，严格逐状态对照通过。

### 6.4 未被这些保证覆盖的事情

- `grant` 只核对版本、批准类别和当前目标，不核对审批请求实例 ID；当前产品路径在单个任务里每次只等待一个审批，跨任务/跨版本迟到答案会被拒绝。但若未来在同一任务中并发弹出多个同类审批，应把批准绑定到 approval ID。这是待消除的扩展性风险，不应把当前模型理解成支持并发审批。
- `finish('matched')` 信任调用方给出的结果状态；它不重新检查 UI。保证依赖 `run()` 只在真实成功条件被证实后传入 `matched`。
- 账本确认是成功结果级的，不是输入级证明。`uncertain`/`acknowledged` 是内部控制状态，不是可从外部核验的桌面事实。
- 有界枚举和 TLA+ 都不验证操作系统、DSH 宿主、真实 AX 树、PTC 单飞调度、网络/时钟行为或性能。
