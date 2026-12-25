# `Mission` 状态机的 TLA+ 模型检查

## 结论与快照

最终一次 TLC 运行退出码为 0，报告 `Model checking completed. No error has been found.`。它穷举了本模型在下列有限常量下的完整可达状态图：**1 个初始状态、2,588,017 个生成状态、35,930 个不同状态、最大搜索深度 23、队列剩余 0**。这是对小参数模型全部可达状态的安全性检查，不是对无界实现的形式证明，也不检查活性。

建模的源快照是工作区 `src/runtime/mission.js`（2026-12-26 02:14:34 +08 核对）：

- `HEAD`：`65ec6fc41beff6c6fa366596aea505fd87db9b48`。
- 工作区相对 `HEAD` 仅有 `finish()` 的 3 行未提交改动：进入 `completed` 或 `paused` 前，把 `uncertain` 中状态为 `inflight` 或 `acknowledged` 的条目降为 `uncertain`。
- `src/runtime/mission.js` 长度 11,829 字节，SHA-256：`88A7F40A678610216421771E4D72F14B4F07D02E5E2B07F354E58E7FF00C56F1`。最终模型已包含这 3 行语义；如果之后源文件再变，应以新快照重新审阅并运行。

本目录的产物：

- `MissionSA.tla`：纯 TLA+ 规范，未用 PlusCal。
- `MissionSA.cfg`：常量、不变式和时序性质清单。
- `run-tlc.ps1`：复现运行并把标准输出/错误写入 `tlc.log`。
- `tlc.log`：最终一次真实 TLC 输出。

## 状态与转移

每个同步公开方法的有效调用对应一个原子转移；动作名和实现位置大致对应如下。行号针对上面的源快照。

| 源码 | 模型动作 | 状态效果 |
| --- | --- | --- |
| 构造器（27–45 行） | `Init` | `status="active"`, `version=1`, `seq=0`, 无授权/无回执。 |
| `requestApproval`（86–97 行） | `RequestTask` / `RequestAction` | 设置当前版本的 pending 审批，清掉一次性授权；不撤销仍在版本内的任务授权。 |
| `grant`（99–121 行） | `GrantTask` / `GrantAction` | 任务审批保留在审批槽并使 `taskGrant=version`；一次性审批进入授权槽并使 `oneShot=version`。 |
| `setApprovalRequirement`（126–128 行） | `SetRequirement(required)` | 任意状态都可改布尔开关；终态也能改开关，但开关本身不能签发 token。 |
| `before`（132–168 行） | `BeforeInput` | 校验有效授权链；签发 `seq+1`、当前版本的 `inflight` 条目，清一次性授权，恢复 `requireApproval=true`；任务授权继续保留。 |
| `after`（172–180 行） | `After` | 只在活动状态查 `id+version` 条目；成功、失败、缺失和错误结果只影响条目状态，不产生确认回执或完成任务。 |
| `confirm`（184–197 行） | `Confirm` | 只把当前版本已 `acknowledged` 的输入移入 `confirmed` 回执；不清 in-flight/uncertain，不改变任务状态。 |
| `steer`（199–216 行） | `Steer` | 仅活动任务；`version+1`，把 `acknowledged` 降为 `uncertain`，清两类授权与审批，并重置 `requireApproval=true`。 |
| `finish("matched")`（220–244 行） | `FinishMatched` | 先把 `inflight/acknowledged` 降为 `uncertain`，置 `completed`、`outcome.status="matched"`，分配一个 goal 回执 id，清授权。 |
| `finish(status)` 非 matched | `FinishPaused("dispatched")` / `FinishPaused("unverified")` | 同样先降级未确认条目，置 `paused` 和相应 outcome，不分配回执 id，清授权。 |
| `fail(error)`（246–258 行） | `FailFailed` / `FailAborted` | 降级未确认条目，分别置 `failed` 或 `cancelled`，清授权；错误文本仅作不透明值。 |
| `cancel`（260–273 行） | `Cancel` | 降级未确认条目，置 `cancelled`，清授权；不增加版本或序号。 |
| `snapshot`、只读方法、终态 no-op/抛错 | 不建模转移 | 无状态修改，用 stuttering step 表示。 |

`seq` 是输入 token 与匹配完成时 goal 回执共用的单调 id 来源。审批记录为 `{kind, atVersion, granted}`，授权槽为 `taskGrant` 和 `oneShot`，缺失用 `0` 表示。`outcomeStatus` 记录最后的 `matched`、`dispatched`、`unverified`、`failed` 或 `cancelled`。

## 有限化的范围

`.cfg` 中的显式常量：

| 常量 | 模型值 | 含义 |
| --- | ---: | --- |
| `MaxLedger` | 2 | `uncertain` 与 `confirmed` **各自**最多 2 条；超过时按 `clip` 淘汰最旧条目。生产 `MAX_ENTRIES=32`，模型仍是同一个淘汰机制，只缩小容量以穷举。 |
| `MaxVersion` | 3 | `version ∈ 1..3`；从 1 起最多再成功 `steer` 两次。生产版本没有此数值上界。 |
| `MaxSeq` | 4 | 所有输入 token 与匹配完成 goal 回执合计最多使用 4 个 id；达到上限后相关动作被禁用，不模拟数值回绕。生产序号没有此上界。 |

其他抽象和覆盖边界：

- 固定为有效的活动 `task`、固定合法目标；不枚举 schema/调用者伪造的错误目标、非法 goal 文本和 `kind` 参数。审批目标绑定由实际代码及独立测试覆盖，本模型只验证有版本字段的状态机。
- 从公共合法调用出发，`before` 的陈旧审批分支不可达；其抛错/无状态变化分支省略。非任务 `steer` 属于源码前置校验，未作为可变 `kind` 状态枚举。
- `after` 的目标环境可任取 `tokenId ∈ 1..4`、`tokenVersion ∈ 1..3`、`result.dispatched` 为真/假/缺失及错误标志真/假，包含已淘汰或伪造的旧 token。范围外任意大整数或结构化垃圾输入不枚举。
- `finish` 只区分 `matched` 与源码使用的非匹配结果 `dispatched`/`unverified`；`fail` 枚举 `aborted` 两分支，`cancel` 与其 `cancelled` 效果重复故保留独立入口。`error` 内容、证据 frame 等不影响控制流的值省略。
- `requestApproval` 的审批槽只有“当前版本 pending task/action、已授予 task、无审批”等效果建模；外部界面是否展示、实际 process permit 和网络传输不在模型内。
- UUID、时间戳、快照深拷贝/别名、Promise 调度和数据竞争不在模型内。这里检查的是同步状态机方法在任意顺序结果回调下的安全性，不是 JS 运行时并发证明。
- 只检查安全性质；无公平性假设，不证明“最终一定确认”“一定完成”等活性。

## 检查的性质

`MissionSA.cfg` 共列出 **8 个不变式 + 8 个时序性质**，TLC 全部通过。

| 目标 | 模型检查项 | 含义 |
| --- | --- | --- |
| 非活动不可签发 | `BeforeOnlyActive`（时序）、`BeforeInput` 的守卫、终态冻结性质 | 只有 `active` 能产生输入 token；终态上的 late/error/old-version `after`、`before`、确认等都不能产生新 token，也不能改状态或账本。 |
| 签发版本绑定 | `IssuedTokenVersionIsCurrent`、`TypeOK` | 每次 `BeforeInput` 令 `seq` 恰增 1，末条新条目是 `inflight`，其版本等于转移前（也是签发时）的当前版本。 |
| 迟到结果不能确认/完成 | `AfterNeverVerifiesOrCompletes`、`StaleTokensAreNeverAcknowledged`、`NoFutureLedgerVersion` | `After` 不产生回执、不改变任务状态、序号或 outcome；版本低于当前版本的旧条目永远不会是 `acknowledged`。`after` 只有在活动且 `id+version` 匹配、无错误且 `dispatched===true` 时才可能暂时标 `acknowledged`，不等于 `confirmed`。 |
| 只有 matched 完成 | `CompletedOnlyByMatchedFinish`、`OnlyMatchedFinishCompletes`、`TerminalShape` | 只有 `active` 上的 `FinishMatched` 能进入 `completed`，且 outcome 为 `matched`、有对应 goal 回执；`paused` 没有 goal 回执。 |
| 授权按版本隔离 | `GrantsNeverCrossVersions`、`NoFutureLedgerVersion`、`StaleTokensAreNeverAcknowledged` | 审批 granted 的任务必须有同版本 `taskGrant`；`taskGrant`/`oneShot` 要么为 0 要么等于当前版本；`approval.atVersion` 与账本版本不超前。模型保留任务授权跨多次输入，因此同版本多步无需重复审批；`oneShot` 用后清零；`steer` 升版后旧审批和两类授权都失效，旧 ack 不保留。 |
| cancel 终态 | `CancelledCannotIssueTokens`、`InactiveFreezesTokenSequence`、`InactiveFreezesLedgerAndOutcome`、`TerminalGrantsCleared` | `cancelled` 不会回到 `active`，版本、序号、两类账本与 outcome 不再变；所有非活动状态的任务授权、一次性授权都已清零且审批槽为空；重复 cancel/no-op 均不能签发。 |
| 账本有界与回执可信 | `TypeOK`、`NoFutureLedgerVersion`、`LedgerIdsAreUniqueAndIssued`、`TerminalShape` | 两本账本长度均不超过 `MaxLedger`；条目版本合法且不超前；账本 id 唯一且属于已分配序号；非 completed 时无 goal 回执，completed 时末条为 matched goal 回执。 |
| finish 结算 | `FinishDowngradesUnsettledTokens` | `finish("matched")` 或多个非匹配 finish 的每一步，都先把所有 `inflight` 和 `acknowledged` 条目降为 `uncertain`；只有之后终态上的 `after` 才能对新的当前版本 token 再记 transport ack，仍不能新增回执或改变完成状态。 |

这里的“通过”只表示上述模型和参数范围内 TLC 未找到反例。没有在最终模型中观察到源实现与规范的不一致。

## 可复现运行

工具来自官方 `tlaplus/tlaplus` 发布：

- 资产：`tla2tools.jar`，发布标签 `v1.8.0`，<https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar>。
- 本地缓存：`D:\个人项目\缓存\tla2tools.jar`，大小 4,515,175 字节，SHA-256：`9B36E67CD0E1200C7C9CB7CB33EE3B23ACE9DF55D15E90A9A939F04A5A771EA1`。
- 运行日志显示 `TLC2 Version 2026.12.24.201134 (rev: cc8aa01)`；Java 为 Microsoft OpenJDK 21.0.13.1 x64。

在仓库根目录运行：

```powershell
pwsh -File .\formal\run-tlc.ps1
```

或直接在 `formal` 目录运行（脚本设置的 `JAVA_TOOL_OPTIONS` 只是让日志里的中文路径按 UTF-8 保存）：

```powershell
$env:JAVA_TOOL_OPTIONS='-Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8'
java -XX:+UseParallelGC -jar 'D:\个人项目\缓存\tla2tools.jar' -workers auto -config MissionSA.cfg MissionSA.tla *> tlc.log
```

TLC 运行时会在 `formal/states/` 生成临时状态文件；交付前已清理该目录及失败尝试的临时 trace/日志。`run-tlc.ps1` 会重新生成它们，并把真实输出覆盖写进 `tlc.log`。

最终 `tlc.log` 的关键结果（27–35 行）：

```text
Model checking completed. No error has been found.
  Estimates of the probability that TLC did not check all reachable states
  because two distinct states had the same fingerprint:
  calculated (optimistic):  val = 5.0E-9
  based on the actual fingerprints:  val = 7.6E-11
2588017 states generated, 35930 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 23.
The average outdegree of the complete state graph is 1 (minimum is 0, the maximum is 12 and the 95th percentile is 4).
Finished in 18s at (2026-12-26 02:15:51)
```

这里的生成状态数包含同一状态经不同转移到达的重复生成；搜索完整性以 BFS 队列清空、不同状态数 35,930 为准。TLC 给出的指纹碰撞估计是工具的概率性误差估计，不是数学证明。
