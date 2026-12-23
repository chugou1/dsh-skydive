# 不变量、证明与反例

[返回首页](../README.md) · [Windows 实测](../BENCHMARK.md) · [测试目录](https://github.com/qq123443/dsh-skydive/tree/main/test)

这里列出 0.4.0 快路径与 0.5.0 `task` 延迟验证所依赖的条件，给出可逐行核对的证明草图，并记录天真实现会踩的反例。0.5.1 的 AX 外壳提示、最小化诊断与输入回执后缀由回归测试钉住，不改变这些前置条件；0.6.0 的 PTC 终态历史、显式窗口激活、Windows 快捷键白名单与 attempted/dispatched 区分同样由新增回归测试覆盖，也不扩大上述延迟验证保证；0.6.1 的流式光标显示条件（只跟随进行中的屏幕操作工具调用）由客户端回归测试覆盖，不影响电脑操作的延迟验证保证；0.7.0 的皮肤仅在流式光标的新一次出现时选择，六个内嵌 WebP 的完整性与选择逻辑由客户端测试覆盖，同样不改变操作指针与延迟验证。PTC 在同一个 `flow` 实例内复用同一轮的 guard 与改名映射；换实例后不保留，因此不扩大该保证。证明针对插件代码本身；它不证明 Windows、UI Automation 或 DSH 宿主永远按契约工作。

## 1. 快速路径的准入条件

`src/inline.js:13` 的 `inlineEligible(args)` 只有在以下条件同时成立时才返回真：

- `op === "act"`、`mode === "background"`、有 `windowId`，且没有 `vision`、`screenOnly` 或 `query`；
- `parsePlan(args.plan)` 可解析，全部步骤属于 `find / menu / fill / check / uncheck / save / wait / expect / done / refresh`，且没有逐项确认的 `receipt`；
- 步骤的 `name`、`text`、`key` 都不命中 `src/surface.js:10` 的 `costly` 词表。

`src/inline.js:35` 的内联驱动器与 `src/dsh.js:115` 的普通 `cua_flow` 驱动器会把 `deferEdits` 设为 `true`。真正启用下面的延迟验证还要同时满足 `run.js` 里的 `batchEdits` 条件：没有显式 `until`，并且有静态 `steps` 或 `op === "task"`（`src/run.js:270-271`）。其他观察和交互走原有路径。

**反例（规划器不能偷偷加风险）：** 把 `fill` 的字段名写成 `Delete`、内容写成 `submit now`，或试图用 `invoke`、`click`、`paste`、逐项确认的 `receipt`，都会在派发第一个输入前被拒绝进入内联路径。词表只覆盖明确的高风险词，不是无所不包的权限系统；需要确认的操作应继续走宿主的审批流程。

## 2. 延迟验证的安全性

先定义运行中的集合 **D**：已派发、但尚未在新鲜读取中验证的 `postcondition`。预期的不变量是：

> **不变量 V。** 当 D 非空时，在下列任一事件之前必须先清空并验完 D：(a) 派发一个不可安全延迟的步骤；(b) 结束本回合或返回成功；(c) 评估显式 `until` 的成功条件。验完之前若任一条件不成立，返回 `value-mismatch`，不再派发后续输入。

### 证明草图

1. **入口。** 只有 `driver.deferEdits === true` 才会进入。`batchEdits` 还要求 **`args.until === undefined`**，并且存在 `steps` 或 `op === "task"`（`src/run.js:270-271`）。因此 D 非空时不存在必须检查的显式 `until`：`confirmed` 在无 `until` 时恒为假（`src/run.js:224`），不会出现“条件已满足却继续提交”。
2. **可延迟的步骤。** `canDefer(step, view)` 要求视图完整、没有安全焦点、步骤有 `name`、操作只可能是 `fill`/`check`/`uncheck`、没有 `receipt`/`changes`、快照年龄不超过 2500 ms、目标可定位且无审批要求、目标有可检查的 `postcondition`（`src/run.js:279-291`）。不满足时 `canDefer` 返回假。
3. **循环顶部。** 每拿到下一步，若 D 非空，先问 `canDefer(step, surface.view)`。为假就 `await settle()`，并在它返回 `value-mismatch` 或 `matched` 时立刻返回，**不会执行该步**；为真则下一步同样是可延迟的编辑，不存在提交、菜单、粘贴或导航被跳过验证（`src/run.js:292-300`）。
4. **派发后。** 对会被验证的步骤（`verify` 存在）只在 `batchEdits` 下把 `verify` 压进 D 并 `continue`，跳过原来每步一次 `surface.read()`（`src/run.js:445-448`）。循环回到顶部，规则 3 继续生效。普通路径仍立刻读取并验证。
5. **结束。** 循环因 `done`/`refresh`/结束而退出时，`src/run.js:454-457` 在产生结果前再次 `settle()`；若 D 已空它不读也不耗时；若非空而尚未验证，先读、验证、必要时返回失败。`settle()` 先 `splice` 清空 D，再 `await surface.read()`，逐项验证后才可能返回 `matched`（`src/run.js:272-278`）。因此不存在“最后一次编辑静默失败但调用返回成功”的分支。
6. **失败不重试。** `settle()` 验证失败返回 `value-mismatch`；它不回到动作步骤，也不重发输入。重复动作的唯一防护另有 guard 和既有测试；该证明不把“重试”当作安全措施。

由 1–5：在一个没有 `until` 的合格 `act` 或 `task` 批次中，每一次结果返回前 D 必已清空；而在 D 非空的全程中，任何被执行的下一步都满足 `canDefer`，或者 D 已在派发前清空。证毕。

### 四个反例（均已变成测试）

| 天真做法 | 后果 | 现在的处理与测试 |
| --- | --- | --- |
| 每次 `fill` 之后不读，直接继续 | 应用静默拒绝第一个输入，后面的提交仍可能发生 | `settle()` 先验全部 D，再允许提交；`test/plugin.test.js`「a failed deferred postcondition stops before submit on the next read」 |
| 最后一个编辑后直接 `dispatched` | 计划只有 `fill Name = Ada` + `done`，没有任何提交；这个输入若未生效仍报成功 | 循环结束后也 `settle()`；「a final deferred edit is verified before a plan can finish without a submit」 |
| 有 `until` 时也合并 | `until: "Done early"` 可能在第一个字段后已成立；继续填、继续按保存就越过了调用者的停止条件 | `batchEdits` 在有 `until` 时恒为假，逐步骤读取；「a plan with until never dispatches past an early confirmation」 |
| 用每项回执（`receipt`）的对话框计划也延迟 | 未确认上一项就进入下一菜单项，可能重复输入或提交 | `inlineEligible` 排除所有带 `receipt` 的步骤，`canDefer` 再排除一次；原有对话框测试覆盖 |

`test/plugin.test.js` 的「program path batches independent named edits and verifies all before submitting」还钉住正常情形：两个字段、一个复选框、一个提交，`reads` 从多次降到 3，`dispatched` 仍是 4，保存只按一次。注意这不等于“输入更快”：benchmark 里 `inputMs` 基本不变，收益来自少了读取。

0.5.0 的 `task` 用例 `streaming planner batches adjacent edits and verifies them before the next action` 钉住同样三个读取；`a failed deferred planner postcondition stops before the next planner action` 钉住失败时不会派发后续动作；`a planner task with until never defers an edit across a possible confirmation` 钉住显式 `until` 仍逐步读取。`docs/task-read-benchmark.json` 则是两条策略各三轮的确定性计数，不是实测耗时。

## 3. Windows 方言归一

**声明。** 对形如 `- [ID] RawRole ...` 的行，`normalizeRow`（`src/windows.js:11-20`）只改角色前缀以及复选框值的 `true`/`false`；不插入或删掉 ID，不改引号中的值。角色已经是 `AX*` 的行原样返回，所以 `normalizeTree(normalizeTree(t)) === normalizeTree(t)`（在输入是字符串或空值时）。`summarize` 先归一再切行（`src/surface.js:72`），因此完整树、可访问文本和斜杠 ID 走同一套逻辑。

**检查。** `test/windows.test.js` 固定真实样例的 10 种角色映射，单独验证 `AXTextField` 值 `"true"` 不被当成复选框改写，并确认 `[42/17061640/5]`、`[42/526454]` 仍可被 `command`、`describe` 和段落读取识别。把 `/` 从 ID 正则去掉会立刻使「Windows rows retain slash IDs …」与「Windows text areas remain readable …」失败。

**限制。** 映射表外的 UIA 角色只是加 `AX` 前缀。它们是否可操作、可读，不由这条性质保证；没有真实显示出来的控件更不能被证明存在。对复选框值的替换是文本级处理，因此测试也钉住了它们只发生在 `AXCheckBox` 行。

## 4. 没被证明的事

- 该证明假设 provider 的 `getState` 返回操作后的真实 UI；如果应用接收输入却长期不反映到可访问性树，正确结果是 `value-mismatch`，不是“保证成功”。
- 只有在 `view.at` 不超过 2500 ms 的已观察快照上才会延迟；超过后 `canDefer` 为假，先读取再继续。这不等于对任意慢应用都在 2.5 秒内一致。
- 同一窗口在两次调用之间被人或别的程序修改，不在纯代码证明范围内；原有的 frame/guard 检查与失败样本是防护，不是形式化保证。
- 延迟读取只改变了读取次数和调度。它不减少每次 `fill` / `check` / `save` 的输入时间，不把模型等待变没，也不改变应用本身的保存耗时。
- 这些是不变量论证与单元/实测反例，不声称做过 Isabelle、TLA+ 或 SMT 的全量机器证明；若发现违反上述条件的执行轨迹，应把那条轨迹补进对应测试再改实现。

## 5. 复现

```sh
npm test
```

Windows 12 轮数据由 `docs/windows-harness.mjs` 经真实 CUA provider 采集，数据在 [`windows-benchmark.json`](windows-benchmark.json)。`test/docs.test.js` 会重新从这 12 条记录计算表中的中位数并核对；`test/release.test.js` 会验证文档示例能被真实解析器执行。测试不申请桌面权限，也不访问网络。
