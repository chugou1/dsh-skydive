# dsh-skydive 独立复核记录

- 基线：`65ec6fc41beff6c6fa366596aea505fd87db9b48`；只核对这个提交的源码。本轮只写本文件，不改源码、测试或其它文档，不操作桌面、不联网、不加载全局配置。
- 证据来自当前源码、下面的内存 fixture 探针和离线测试，不把任何验收自述或其它旧报告当成事实。仓库在复核期间有其它工作树变化，故不将工作树干净当作证据。
- 离线回归：`node --test test/runtime/mission.test.js test/runtime/ptc.test.js test/runtime/plugin.test.js test/runtime/run.test.js`，108 项通过。它是提交内测试的结果，不等于下列真实调用边界已覆盖。

## 一、已确认缺陷

### SKY-01 · P1 · PTC 的 stop/steer 只撤销状态与 signal，挂起的真实 cua Promise 仍占住单飞槽位

**位置**

- `src/runtime/ptc.js:18-31`：`driver.call` 的 `await getTools().cua({ method, params })` 没有 signal，也没有与 abort 的 `Promise.race`；`signal.throwIfAborted()` 只在 Promise 返回之后。
- `src/runtime/ptc.js:33-39`：connect 经同一个 `driver.call`；卡在最初的只读读取也会中招，不必等审批或写操作。
- `src/runtime/ptc.js:82,85,103-114,136-148`：`current` 在入口设置，只在 `finally` 清除；循环中的 `await run(...)` 涵盖这个不可中断的 await。
- `src/runtime/ptc.js:166-168,172-177`：`steer`/`stop` 同步改变 Mission、abort controller 后立即返回；没有释放 `current`。`AbortSignal.timeout(120000)` 同样不能提前结束没有接收 signal 的底层 Promise。

**触发时序**

1. 在同一个 `flow` 上开始 `task`/`observe`；底层 `getTools().cua` 进入一个暂不返回的 Promise（例如 `getState`）。
2. 调用 `await flow.stop()`（或 `flow.steer('new goal')`）。Mission 立即 `cancelled`（或 v2 `active`），`stop()` 返回 `stopping:true`。
3. 不释放第 1 步的 Promise，马上再调用任意 `flow(...)`。入口命中 `current`，抛 `Another operation is running`；原 `flow(...)` 也一直不结束。即使没有手动 `stop`，120 秒 signal 到期也不会打断这个 await。

**最小复现（仓库根目录，PowerShell 7；不写文件）**

```powershell
@'
import { connectFlow } from './src/runtime/ptc.js'
import { fixture } from './test/helpers/fixture.js'
const d = fixture(); let entered, release
const gate = new Promise(r => release = r)
const flow = connectFlow(() => ({ cua: async ({ method, params }) => {
  if (method === 'getState') { entered?.(); await gate }
  return d.call(method, params, new AbortController().signal)
} }))
const started = new Promise(r => entered = r)
const first = flow({ op: 'observe', app: 'Fixture', windowId: 'main' }); first.catch(() => {})
await started
console.log((await flow.stop()).stopping) // true
try { await flow({ op: 'observe', app: 'Fixture', windowId: 'main' }) } catch (e) { console.log(e.message) } // Another operation is running
console.log(await Promise.race([first.then(() => 'settled', () => 'settled'), new Promise(r => setTimeout(() => r('still-pending'), 30))])) // still-pending
release(); await first.catch(e => console.log(e.code)) // MISSION_TERMINAL
console.log((await flow({ op: 'observe', app: 'Fixture', windowId: 'main' })).status) // observed
'@ | node --input-type=module -
```

本次实测得到 `true`、`Another operation is running`、`still-pending`、`MISSION_TERMINAL`、`observed`。这是用可控 Promise 固定了竞态窗口；真实宿主是否/多久返回由 provider 决定。已证实的是这里没有取消/等待上限，signal abort 并不释放槽位。若底层已经收发但在等待期间挂住，stop 也无法保证其后续不产生效果。

**可能修法**

给 PTC 的每次实际 cua 调用一个只属于本次 flow 的取消边界：若宿主 API 支持 AbortSignal，就传入；否则把底层 Promise 与 abort race，并及时挂接迟到 resolve/reject 的处理器。不要让旧调用的完成或清理写新的 flow：`driver.mission` 是可变的，应在调用入口捕获 mission（目前 `driver.call` 已捕获）并把清理绑定到自己的 attempt，而非当前槽位。槽位尽快释放；迟到成功仍只能把对应旧 token 留作 `uncertain`，不能触发重放。物理输入若已交给不可取消的宿主，只能如实报告“结果未知”，不能把早退称作已阻止。

**回归断言**

`stop`/`steer` 在底层 Promise 未决时立即结束旧 run（有界等待），随后新调用能进入；旧 Promise 之后分别 resolve(`dispatched:true`)、reject，都不得改变新 Mission/历史、不得再次调用 cua；旧尝试保留为不确定而不是成功收据。再覆盖卡在 connect 只读调用、卡在写调用两种入口。

---

### SKY-02 · P1 · steer 之后旧版本调用迟到 reject，会把已建立的新版本 active 任务直接取消，且不重规划

**位置**

- `src/runtime/ptc.js:18-31`：`driver.call` 捕获任意旧调用的异常后原样抛出；只有成功返回才走到第 30 行的 `signal.throwIfAborted()`，因此异常路径拿不到 steer 存的 `MISSION_STALE` reason。
- `src/runtime/ptc.js:103-113`：重规划只认 `mission.status==='active' && error.code==='MISSION_STALE'`。旧调用的 `NATIVE_READ`/连接错误等不匹配。
- `src/runtime/ptc.js:123-131`：外层捕获时 Mission 仍为 active，于是 `mission.fail(error,{aborted:!!runSignal?.aborted})`；steer abort 了本轮 runSignal，所以 mission 变 `cancelled`，历史也记 cancelled。`flow.steer` 第 166-169 行当时已成功返回 v2 active。

**触发时序**

1. 开始 task，旧版本 v1 的 `driver.connect` 正在 `getState`；模型尚未进入计划/输入。
2. `flow.steer('new goal')` 返回 `{steering:true, mission:{version:2,status:'active',goal:'new goal'}}`。
3. 早已发出的 v1 `getTools().cua` 随后因本机读取错误 reject（新版本没有收到这个错误的 reason，因为 signal 没传给底层）。
4. `flow` 以旧错误的 code/message reject；不能开始 v2。最终历史是 `{op:'task',status:'cancelled',error:'late provider read failure'}`，行为与“新目标仍 active，应重新观察后规划”相矛盾。

**最小复现（仓库根目录；不写文件）**

```powershell
@'
import { connectFlow } from './src/runtime/ptc.js'
import { fixture } from './test/helpers/fixture.js'
const d = fixture(); let entered, rejectOld
const gate = new Promise((_, reject) => rejectOld = reject); gate.catch(() => {})
const flow = connectFlow(() => ({ cua: async ({ method, params }) => {
  if (method === 'getState') { entered?.(); await gate }
  return d.call(method, params, new AbortController().signal)
} }))
const started = new Promise(r => entered = r)
const task = flow({ op: 'task', app: 'Fixture', windowId: 'main', goal: 'old goal', mode: 'preview' }); task.catch(() => {})
await started
const steered = flow.steer('new goal'); console.log(steered.steering, steered.mission.version, steered.mission.status) // true 2 active
rejectOld(Object.assign(new Error('late provider read failure'), { code: 'NATIVE_READ' }))
try { await task } catch (e) { console.log(e.code, e.message) } // NATIVE_READ late provider read failure
console.log((await flow({ op: 'history' })).runs[0].status) // cancelled
'@ | node --input-type=module -
```

本次实测输出与上面注释一致。这是内存 host 注入的迟到拒绝；任何底层读取/连接在 steer 后失败的时序都走同一条路径，并非猜测某个平台会固定返回什么 code。

**可能修法**

在 `driver.call` 的 catch 里先 `mission.after(token, undefined, error)`，再检查本次捕获的 `signal.aborted`；若已 abort，统一抛 `signal.reason`（这里就是带 `MISSION_STALE` 的 steer reason），把旧调用失败归到旧尝试，不污染新目标。不要吞掉非 abort 的真实错误。外层随后按现有循环在新版本重新 connect/observe/规划；旧输入仍不重放。

**回归断言**

在 v1 只读尚未完成时 steer；旧 Promise reject 任意 `NATIVE_READ`。断言 `flow` 不拒绝、不把 v2 Mission 送进 cancelled，旧调用只出现一次，新尝试第一次调用是新版本观察；另测非 steer、非 stop 的真实错误仍照原样失败，以及旧写调用 reject 后账本为 `uncertain` 且没有自动重放。

---

## 二、待验证风险与已复现的规格边界（不是已确认可利用漏洞）

### RISK-01 · 待验证（当前产品路径未证实可触发）· 审批只绑定版本、类别、目标，不绑定审批请求实例

`src/runtime/mission.js:86-97` 每次 `requestApproval` 生成新 UUID 并覆盖槽位；`src/runtime/mission.js:99-120` 的 `grant(version, detail)` 不接收也不比较这个 UUID。小探针：同一 Mission、同一版本、同一 goal 连续 `requestApproval(1,d)` 两次，再调用不带 ID 的 `grant(1,d)` 返回 `true`，即旧提示的答复在类型上可以满足新提示。

但当前 `run()` 对每个审批都是 `await driver.approve` 串行等待；PTC 的旧提问 promise 被 `Promise.race` 留下但只供旧闭包消费，新提问是另一次 `ask`。所以本轮**未证实**能从 flow/PTC 同时弹出同类审批并借旧答复越权。`docs/architecture/INVARIANTS.md` 6.4 也把它列为未来并发审批的扩展性风险。若改并行审批或宿主重投旧答复，应把 `approval.id` 纳入 `grant` 条件并用并发同版本/同类反例测试；目前不要定成审批绕过。

### RISK-02 · 已复现的账本保留边界（与有界规格一致，不单独计为缺陷）· 大量输入后确认会只留下最近 32 条

`src/runtime/mission.js:6-17` 的 `clip` 截尾；`:164-190` 先向 `uncertain` 追加，`confirm` 又一次截尾后并入 `confirmed`。探针：v1 依次签发并 `after(..., {dispatched:true})` 34 个输入，`before confirm` 的 uncertain ID 是 `3..34`；`confirm(1)` 返回 32，confirmed 只有 `3..34`，ID `1,2` 在账本完全消失。超出 32 的更晚输入被挤出 `uncertain` 后，之后新鲜观察也永远不能确认它们。

代码确实有界、没有把未知写成成功，且 `docs/architecture/INVARIANTS.md` I8 明说各保留最近 32 条，因此这是可用性/取证取舍，不是安全防线破裂。若需要可审计回执，建议在追加前把溢出项转入独立 append-only 审计日志或显式返回淘汰数；测试应固定“确认数、被淘汰数量、留下的 ID”，不要把 `confirmed.length===32` 当作所有输入已经核验。是否列作产品缺陷应由报告使用者按保留语义决定。

### RISK-03 · 待验证宿主契约 · 目标绑定只检查“出现且不相等”的直接参数

`src/runtime/mission.js:138-145` 在 `params.appHandle`/`windowId` 只是未提供时不会拒绝；合法 `activate` 原始请求按现有设计只带 `appHandle`（`src/runtime/run.js:155-166`），所以这种不对称有实际原因。若宿主允许非只读 method 省略任一目标字段并默认操作当前前台/其它窗口，则有目标绑定缺口；本轮没有读取宿主真实 raw cua schema，也没有桌面证据，不能认定存在绕过。仅做 Mission 探针可以确认 `before` 对缺字段会继续审批/签发，但这不等于宿主接受该请求。建议离线核对每个可写 raw method 的 schema：对除已论证的 activate/show 等特殊契约外强制两个字段，或 transport 在进 Mission 前先规范化实际目标；加“目标字段缺失/别名/嵌套目标”拒绝测试，同时保留只读发现和合法 activate 行为。

### RISK-04 · 已确认的范围边界、未证明是绕过 · inline 快速路径不经过 Mission 的 before/after 账本

`src/runtime/dsh.js:147-163` 对 `inlineEligible` 的 `act` 直接发程序并调用 `tools.cua`；`src/runtime/inline.js:13-19,27-29,32-48,56+` 自建 driver，没有 Mission，也没有 `driver.mission`。这条路径不是 `task`，已有自己的 `Host review required` 防线；若 inline 途中要求审批，外层转 `run()` 再按正常审批。它因此不等于“无审批写入”，也不破坏旧防线。不过它确实不走新 Mission token/收据，不能拿这类调用的成功来证明 Mission 覆盖了每个真实输入。若“所有实际调用均被 before/after 围住”是交付承诺，应要么让 inline 也使用受控 gate，要么在规格中明确排除审批豁免的快速路径；加测试确认 inline 需审批时一个输入都未发送，且不会留下伪 confirmed 条目。

## 三、既有加固与检查结果（不计作本轮新缺陷）

- **旧版本批准/票据未复用**：current `steer` 清空 approval/taskGrant/oneShot，并把 acknowledged 降 uncertain（`src/runtime/mission.js:199-215`）；`fail`/`cancel` 同样降级并清空（`:243-268`）。`before` 对版本/目标不匹配 fail-closed，终止后拒绝签发。当前状态机测试通过；未发现旧版本授权直接驱动新版本输入的路径。
- **任务完成门槛和终态冻结**：当前 `finish` 只有 `matched` completed，其它首次结果 paused；终止后 `after` 不改账本（`:172-180,218-269`）。离线契约测试通过；本轮 SKY-02 是 PTC 适配层错误地提前取消仍在 active 的新版本，不是旧 token 被当新收据。
- **PTC 审批等待的取消**：`src/runtime/ptc.js:44-64` 用 stopped race，abort 后复查第 64 行，迟到 Allow 仅满足旧 promise，不派发。现有 `stop releases a PTC approval wait...` 通过；本轮未推翻。它不能覆盖 SKY-01 的任意 cua Promise。
- **输入未确认/重复派发**：PTC 丢失 ack 的既有测试通过（attempted=1、dispatched=0、setValue 只调用一次，并给出不可自动重放提示）。Mission 只在 `result.dispatched===true` 且旧 token 仍属当前 active 版本时标 acknowledged；没有把异常/旧版本迟到回执写成成功。Host 实际是否在报错前已落盘仍是“不确定”语义，不是本报告的已确认重复派发。
- **结论**：本轮没有证实 P0（没有拿到越过既有审批/安全防线、跨目标写入或重复实际输入的实证）。新增可稳定复现的两项都集中在 `src/runtime/ptc.js` 的取消/重规划边界，列 P1；不要把上述待验证风险写成已发生绕过。

## 四、复核后的修复与严格复验（2026-12-26）

上面保留的是独立复核时的发现和原始复现；以下记录随后对当前工作树的处理结果，不回写成“复核当时已通过”。

| 编号 | 处置 | 当前证据 |
|---|---|---|
| SKY-01 P1：PTC 底层 Promise 不可取消会占住单飞槽位 | 已修。每次调用与本次 attempt 的 signal race，清理只碰自己的监听器；`stop` 立即解除当前槽位，旧流程 finally 用 entry identity 判断，不能清掉新流程快照/句柄/任务。宿主没有接收取消时，旧调用仅被游离，不宣称物理输入已撤销。 | `test/runtime/ptc.test.js` 新增挂起只读、挂起写入两条回归：`stop` 后无需释放宿主 Promise，新 flow 即可进入；迟到 resolve 不再调用宿主；写入 token 在停止快照里为 `uncertain`。 |
| SKY-02 P1：steer 后旧调用迟到 reject 取消新版本 | 已修。中断后的任意 provider 异常统一归因为本次 signal 的 reason（steer 即 `MISSION_STALE`），保留原错误给未中断调用；旧目标错误不再命中新版本 `mission.fail`。 | 两条回归：旧只读失败后新目标重新读取并只调用新目标的规划器；旧写失败后旧 token 仍为 `uncertain` 且没有自动重放；随即停止新任务后，旧调用不会续发。 |
| SKY-03 P1：`finish()` 终态仍把遗留传输标为 `acknowledged` | 由独立属性测试发现并已修。`finish()` 在改写状态和追加目标收据前，把 `inflight`/`acknowledged` 统一降为 `uncertain`。 | `test/runtime/mission-properties.test.js` 不再规避该差异，16 个固定种子 × 180 步严格对照通过；聚焦属性覆盖 `unverified`、`dispatched`、`matched` 三种结束。 |

风险处置：

- **RISK-01** 仍未改 API；当前串行审批路径不构成已证实绕过。已明确列入 `docs/architecture/INVARIANTS.md` 6.4；若以后并发审批，必须增加 approval ID 绑定，不能把当前模型外推。
- **RISK-02** 是有界账本的规格，当前不扩大为 append-only；报告和 I8 都写明只保留最近 32 条、不假装所有输入均已逐个确认。
- **RISK-03** 仍需对照真实宿主 raw schema；离线 fixture 不能证明真实传输必定需要显式目标。没有证据时不把缺省字段改写成已发生跨目标写入。
- **RISK-04** inline 快速路径仍不属于 Mission 账本；它保留自己的审批防线，报告不声称 Mission 已覆盖每个实际输入。

这些是代码级和内存 fixture 级修复，不等同于真实桌面、真实模型或跨进程取消的证明。真机基准和最终全套计数在验收报告中另列。

## 五、0.7.0 隔离真机探针与交付边界（同日收尾）

- **只证到宿主装载。** 从全新隔离 `DSH_HOME` 加载当前工作树后，真实工具注册表出现 `cua_flow`、`cua_run_code`，没有 raw `cua`；真实 `cua_run_code` 执行到 `cua.listApps()` 并返回应用清单。
- **没有成功点击。** 对自建无害 WinForms 计数窗口，`cua_run_code` 与 `cua_flow observe` 在访问精确 PowerShell 应用 ID 时分别约 62.36 秒、60.15 秒后返回 `APP_ACCESS_TIMED_OUT`；未取得 AX 树，独立点击计数始终为 0。这是授权阻断，不能写成通过、退化量或新的实测加速。继续验证须由本人在可见临时会话批准该自建目标；本任务未改正式 profile、ACL 或权限设置。
- **探针不代答授权。** 最终留档在验收证据 `realbench/runtime/probe-source/index.js`（不进 npm 包），只直接调用真实工具并记录返回，不拦截或回答权限问题。初稿中未触发的一段会话内自动应答监听已在整合时删除；原始证据轨迹没有相应应答事件，未用修订后的探针重跑去覆盖轨迹。
- **性能口径。** 真实 Windows 耗时仍只有 0.4.0 的 1 个表单 × 4 条件 × 3 轮：`metrics.totalMs` 中位数 4200.68→3249.16 ms（−951.52 ms，−22.65%）；`until` 两组为 4169.60→4176.35 ms（未见节省）；首输入中位数约 456.10→477.60 ms（没有全面更快）。n=3 没有 p95 或置信区间，且是 provider 级而非当前安装版完整链路。`task` 的读取 5→3 是确定性模拟，不是计时。
- **发布仍未做。** 历史 0.3.0 与上游文件相同；当前 GitHub 仓库为 public、包声明无 license，根目录无覆盖全部源码的许可证，六款皮肤素材的再分发授权未确认。本轮没有发布包、推远端、改仓库可见性或改许可；隔离探针也没有成功执行动作类输入。公开源码不等于已获再分发授权。
- **测试边界。** 最终 `npm test` 的 191 项全部通过（离线模拟与协议测试，含 16 个固定种子共 2880 步、BFS 三档和真实 TLC 留档）；它证明所列不变量在这些模型中成立，不替代真机、真实模型或发布授权。

## 六、正式桌面会话追加实测（同一验收窗口）

- **已证到的动作。** 当前正式桌面会话暴露真实的 `cua_run_code`。在记事本新建独立空白标签，读取 AX，键入 53 个 ASCII 验收字符并读回一致；Ctrl+A 选中 `[0,53]`，Ctrl+B 后 AX 报告加粗 `true`，再按一次恢复 `false`。自己的临时标签选择不保存，随后 AX 确认原有两个标签均未修改、窗口回到原标签。没有把任何既有笔记正文复制到证据中。
- **未证到的动作。** 后台点击“加粗”按钮虽返回已派发，前后 AX 均为 `false`，不算有效点击；前台系统鼠标请求返回 `SYSTEM_INPUT_APPROVAL_TIMED_OUT`（30.015 秒，未发送输入），没有重试。故只认定真实键盘/AX 读写成功，不宣称真实鼠标点击、全程点击或新的对比加速。
- **证据边界。** 实况日志在验收目录 `realbench/runtime/real-session-walkthrough.json`，23 条阶段记录（22 条调用成功，1 条审批超时），SHA-256 `F003E5055230EBBA0123A96E5B9E47E89828EADAC145E3F02209553842AE1F09`。它和上一节的隔离探针、0.4.0 的 n=3 计时是不同证据，不混算。源码、状态机、审批及许可的其余边界不变。

## 七、写时复制之后的性能口径与兼容边界

- **已修的统计缺陷。** 上一版把“样本最小值之比”和“中位数变化”放在含混的倍率字段里，文档正文一度用最小值之比讲快慢。基准脚本与留档 JSON 升为 v2：`minRatio`、`medianReductionPct`、`minRatioReductionPct` 分列，测试校验定义、原始样本和文档声明。旧声明不再混用这两种统计口径。
- **最终纯函数结果。** 相对冻结的初始 `36a08b8`，同一棵 1,200 行原始 UIA 树重复读取：`summarize` 中位 1,862,680 → 1,943 ns（−99.90%），最小值之比 1,321.23×；AX 树为 1,571,185 → 1,900 ns（−99.88%），最小值之比 1,141.72×。800 行新树（每次未命中）中位 981,317 → 944,908 ns，本次快 3.71%，但最小值之比约 1.00×，同日复跑方向曾翻转，故不声称冷未命中稳定受益或稳定退化；树命中但焦点每次不同为 799,333 → 150,800 ns（−81.13%）。这些仍是合成树的纯函数单阶段数据，不是端到端加速；约 1,300 倍只对应样本最小值之比。
- **实现取舍。** `elements` 命中时返回 `CachedElements extends Map` 的独立写时复制视图。常规 `get/has/size/set/delete/clear/forEach/keys/values/entries`、展开、`for…of` 与隔离性有回归测试。独立复核发现首版 `forEach` 在回调写入时仍遍历旧 backing map；现改为在 `forEach` 开始时物化一次并交给原生 Map 遍历，新增“回调中删除已访问项、更新待访问项、删除待访问项、追加新项”的回归，结果与填充好的原生 Map 相同且不污染其他视图。它首次写入前的原生内部槽为空，`structuredClone(view)`、`Map.prototype.get.call(view)`、依赖内部槽的 `deepStrictEqual` 以及写入前取得的旧迭代器不等同于完整填充的普通 Map。仓库内消费者只使用受支持的方法；外部消费者若需要真实内部槽，应显式 `new Map(view)` 并承担复制成本。这个限制不能被“继承自 Map”的表面类型检查掩盖。
- **该基线的验证。** 该源码树 `npm test` **199 / 199 通过**，`git diff --check` 通过，`npm pack --dry-run` 能列出 0.7.0 的 97 个打包文件。这里的记录是 0.8.0 发布前的结果，后续发布情况见下一节；没有替用户补许可证或声明素材再分发权。

## 八、0.8.0 发布复核

- **版本与身份。** 复盘发现 0.7.0 之后已有行为修复和缓存优化，但包版本与部分导航链接还停在旧状态。本次把 npm 包版本提升为 **0.8.0**，将包元数据的仓库、主页、问题与作者从旧账号 `qq123443` 对齐到 canonical `chugou1`。README 里的兼容安装标识 `github:qq123443/dsh-skydive` 暂时保留，等有存量锁文件迁移验证再改；没有把兼容标识改写成新仓库已经可安装的保证。
- **文档与历史。** README、英文 README、安装、参考与皮肤文档的“当前版本”和排查文案改为 0.8.0；贡献指南的 clone 与 issue 链接改为 canonical。0.7.0 的皮肤史、旧实测 97 文件记录保留为历史；新增 `CHANGELOG.md` 记录 0.8.0 的修复和优化。守拙鼠标动效指南的失效外部预览链接改为指向随包演示 GIF，缓存说明修正为“最近 32 个帧键、可写写时复制 Map”。
- **防漂移检查。** `test/contracts/release.test.js` 同时核对包版本、作者、仓库/主页/问题链接、CHANGELOG 存在与打包清单、当前文档版本，以及包元数据和贡献/不变量文档不再含旧账号导航链接。当前 `npm test` **199 / 199 通过**；`npm pack --dry-run` 为 **dsh-skydive-0.8.0.tgz，98 个文件**。
- **发布结果。** `main` 已推送到 `chugou1/dsh-skydive`；annotated tag `v0.8.0` 指向发布准备提交 `a63ed3e`，公开的 GitHub Release 已创建。之后只追加了文档修订，不改源码；不可变标签与最终文档提交的差异见 CHANGELOG。没有发布到 npm registry，也没有把 GitHub Release 说成 npm 发布。
- **结论边界。** GitHub Release 不代表已发布到 npm，也不等于完成真实桌面或端到端性能验收。前面的真实 CUA 授权阻断、性能只属纯函数微基准、有限 TLC 模型、许可证与素材再分发未确认等边界继续有效；尤其六款内嵌皮肤的公开再分发许可仍需权利人确认，本仓库不替作者补授权。

## 九、0.8.1 文档修订

- **范围。** 0.8.0 公开后的复核未确认新的 P0/P1 源码缺陷；修正了缓存与实现的表述差异、守拙鼠标动效指南的失效外链，以及发布状态记录。运行源码与测试逻辑不变，仅同步版本与防漂移断言。
- **版本与发布。** 包版本升为 **0.8.1**，追加新标签与新 GitHub Release，从最终文档提交出包；已公开的 `v0.8.0` 标签保持不动。仍未发布到 npm，仍不声称取得皮肤、演示 GIF 的再分发授权或完成真实端到端加速目标。

## 十、0.8.2 素材与许可范围

- **已替换。** 按用户“代码 MIT、原创素材 CC BY 4.0”的选择，删除了 `src/client.js` 中六款来源受限的第三方同人 WebP，并换成新绘制的六款原创 SVG 抽象尾迹。热点仍为 `(122, 70)`，随机选择和减少动态效果不变。源 SVG 位于 `assets/skins/`，客户端测试逐字节核对内嵌内容与源文件并检查不含脚本或外部链接。
- **许可不能越权。** 根 LICENSE 已有范围前言，MIT 仅覆盖 NOTICE 明确列出的八个独立新增源码与测试文件；上游 `howtomakeaname/dsh-skydive` 0.3.0 的原有代码及派生修改仍受其“仅供研究与学习，不得商用”声明约束，根 MIT 不覆盖它们。已经取得 MIT 的 `skills/shouzhuo-cursor` 及其演示 GIF 保持原许可，不改标 CC BY 4.0。范围说明在 [NOTICE.md](../../NOTICE.md)，素材署名与修改说明在 [assets/skins/ATTRIBUTION.md](../../assets/skins/ATTRIBUTION.md)。历史里另有 `GuoKe` 署名；Git 署名不能证明与维护者是同一人，其文档贡献不列入八个文件的 MIT 授权，若为另一权利人需单独确认。
- **旧版本不追溯。** 0.8.1 及更早的公开提交、标签和发布记录仍含原第三方图案，没有被重新许可；0.8.2 发布包不得包含这些旧 data URL。若要清除旧对象存储中的历史版本，需另行处理旧标签/发布并重写历史，不能把删除 HEAD 文案说成已清除所有历史副本。
- **验证边界。** 这次是许可文件与素材替换，不是法律意见，也不补全真实端到端或 npm 发布状态；以最终运行结果和 registry 回读为准。
