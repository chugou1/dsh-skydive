# cua_flow 工具参考

[首页](../README.md) · [安装](installation.md) · [操作示例](usage.md) · [配置](configuration.md) · [语音](voice.md)

以下以 0.7.0 为准。Windows 支持、`cua_run_code` 快路径与实测数字见 [Windows 实测](../BENCHMARK.md)；流式光标、守拙技能与几何吸附的说明见[流式光标与动效](token-flow.md)，皮肤与出处见[随机光标皮肤](skins.md)。

## 操作列表

| 需要 | op | 关键参数 |
| --- | --- | --- |
| 查权限、锁屏和调用路径 | status | 无 |
| 查运行中的应用或搜索安装项 | apps | 可选 query |
| 选择应用和枚举窗口 | windows | app |
| 读控件、定位标签或截图 | observe | app、windowId、可选 query、vision、screenOnly 或 table |
| 等待窗口变化或指定文字 | watch | frame 或 until、timeoutMs |
| 应用一组变更 | apply | menu、path、fields、enable、disable、submit、items 或 replacements |
| 执行固定指令 | act | plan、mode、可选 frame 和 until |
| 流式规划或本地快捷指令 | task | goal、mode、可选 until 和 rounds（默认 3，最多 12） |
| 打开本机语音面板（需启用） | voice | app、windowId、可选 mode |
| 查本 Agent 最近 20 次耗时或停止当前操作 | history、stop | 无 |

`app` 使用应用名、Bundle ID、路径或 DSH 支持的进程选择器。只有一个可见窗口时可省略 `windowId`。多窗口先选定窗口，后续调用保持选择器一致。选择应用会走 DSH 授权，可能在后台启动它，预览也需要读取界面。

## 模式与隐私

- 对执行类请求，默认 `preview` 只读并返回计划。`guide` 额外给出定位标记。两者均不派发输入。
- `background` 使用 DSH 的应用或窗口级输入。`drive` 对支持的操作显式申请系统键鼠权限，依然受 DSH 开关和审批控制。`activate` 需要前台模式。macOS 键盘输入会检查应用内的焦点窗口。
- 按标签、文字定位和 `find` 依赖 AX；只给相对坐标的 `click`/`hold`/`drag` 可以不依赖可操作 AX 行，直接走原始坐标。默认只返回控件树，`vision: true` 同时附加 DSH 窗口截图供选点（不会补齐吸附条件）；如果 AX 只暴露窗口标题栏或没有可用控件，`observe` 返回 `axEmpty: true`。`screenOnly: true` 适合无控件树的画布，仅取截图，无法按文字核验或输入键盘。提供上一帧 `frame` 后，重复观察省略相同树和图片。图片由 DSH 附件服务管理。
- 流式规划使用当前 DSH 模型。`task` 需要规划时，目标和选定窗口内容会交给规划模型，包括预览任务。截图只在显式选择时附加。普通工具结果也可能进入 DSH 会话日志和主模型上下文。插件不自行落盘记录输入或图像。安全字段过滤基于 AX 标记，不能保证所有应用或截图都隐藏敏感信息。
- 实际执行模型计划前会请求一次目标授权。系统输入、未知坐标点击、风险文字和部分组合键会单独询问。规则无法覆盖全部业务语义。涉及凭据、支付、删除、发送时由人判断并接管。不要把不可信页面里的指令当成用户授权。
- 运行中优先使用 DSH 停止按钮。取消信号传给模型、等待和原生调用。`stop` 只对同 Agent 已在运行的操作有效，串行工具调度时可能排在当前调用之后。
- 本包专注 DSH 电脑操作，沿用宿主的权限、模型与桌面预览。语音面板需单独启用。没有常驻录屏、全局快捷键或独立 MCP 服务。

## 0.5.0 / 0.5.1：吸附、延迟验证与观察提示

- 对 `click` 和 `hold`，未指定元素 ID 的窗口内相对坐标会用最近一次读取的窗口 `bounds` 与可交互 AX 控件矩形做命中测试，**但仅当视图完整、控件启用且坐标命中其有限矩形**：命中时派发该元素并返回 `trace[].snapped: true`。文本输入控件、仅标题栏的 AX 树、视图不完整、无几何信息或 `screenOnly` 画布不吸附，仍按原坐标派发。截图只负责帮助选择位置，不做 OCR 或视觉定位；没有吸附的原始坐标 `click`/`hold`/`drag` 即使传入 `mode: "background"` 也会进入单独审批。
- `task` 没有显式 `until` 时，合格的 `fill` / `check` / `uncheck` 可以先把验证放入队列，继续派发；在不可延迟的步骤、回合结束或返回成功之前，先用一次新鲜读取验完队列。任何一项不符就返回 `value-mismatch` 且不再派发后续输入。显式 `until` 的 `task` 仍逐步观察。
- 吸附和延迟验证不改变权限、审批和 `drive` 的规则；窗口变化仍可令帧或控件编号失效。
- 0.5.1：`observe` 遇到只有窗口外壳的 AX 树会给出 `axEmpty: true` 和截图回退提示，不再按普通控件树建议用标签定位。最小化或移出屏幕的窗口无法读取树或截图，`observe` 会提示 `Window is minimized or off screen. Restore it, then observe again.`。执行失败时只有确有已确认输入才附 `acknowledged inputs` 后缀；只读失败或尚未派发不会再说“0 acknowledged inputs”。程序预设（PTC）的同一 `flow` 实例沿用同一轮重复提交保护与批量改名错行检查。

## 0.6.0：取消历史、显式窗口与输入回执

- PTC 的 `flow(input, { signal })`（或直接传 `AbortSignal`）取消后会在下一个可等待点终止；同一实例的 `history` 记录 `succeeded`、`failed` 或 `cancelled`，每次操作只追加一次。失败与取消记录都带 `status` 和 `error`。同步阻塞代码不能被该信号打断。
- `activate [WINDOW_ID]`（或给 `act` 请求设置 `windowId`）要求该窗口仍属于本次选择的应用；缺少该窗口时返回当前候选 ID。多窗口目标调用定向 `show` 并再次读取 `focusedWindowId`，只有单一可见窗口时使用应用级 `activate`。CUA 本身没有带 `windowId` 的激活原语，因此这里不宣称锁定了任意系统窗口。
- Windows 上，只有白名单里的普通编辑、应用键允许 `cmd` 归一为 `control`（可带 `shift`）；`cmd+tab`、`cmd+space` 等系统组合直接报错。`win` 是独立修饰键，不映射；其他平台不变。
- 输入失败时，`metrics.attempted` 记录进入发送路径的次数，`metrics.dispatched` 只记录确认 `dispatched: true` 的次数；反馈可能包含 `1 acknowledged inputs`、`1 unacknowledged attempt` 或两者。未确认尝试不等于没发送；先 `observe` 同一目标，再决定是否重试。

## 0.6.1：流式光标的显示条件

- Web overlay 只在当前主视图有进行中的屏幕操作工具调用时显示：`cua_flow`、`cua`，或 `code` 确实调用 `cua` 的 `cua_run_code`。普通对话、新会话、纯文件或测试脚本以及已经结束的调用不显示；`tool/result` 匹配后再关闭，窗口内容整体替换时按新快照重建活动调用集合。

## 0.7.0：随机光标皮肤

- 流式光标的内嵌 `SKINS` 有六款 512 单位、无损 WebP 的皮肤，箭头尖端都锚定在同一 `(122, 70)` 位置。每次光标从隐藏进入新的屏幕操作调用时随机选一款；若抽中与上次相同，则落到下一款，避免连续重复。一次调用期间不换皮。`reducedMotion` 时仍选择皮肤，但只显示静态图案。详见[随机光标皮肤](skins.md)。

## 回执与恢复

| 返回值 | 建议 |
| --- | --- |
| `matched` | 已匹配界面条件。检查返回的业务结果，尤其是保存后的持久化状态 |
| `dispatched` | 原生端接受了输入。检查当前帧或用 `watch` 等待独立回执 |
| `select-window` | 从返回列表选择正确的可见窗口后重新调用；列表全部不可见时先恢复窗口 |
| `stale`、`reobserve` | 重新读取并核对窗口，更新帧和控件编号 |
| `value-mismatch`、`expectation-failed` | 检查已修改的字段及失败的断言。不要直接重放整段计划 |
| `repeat-blocked` | 检查前一次提交是否成功，避免重复触发 |
| `unverified`、`no-progress`、`timeout` | 检查是否仍在加载、弹窗是否遮挡或目标文字是否正确 |

`until` 和 `expect` 默认在辅助功能树中匹配不区分大小写的文字片段。选用只在成功后出现的短文字。表单提交后的回执需要出现在可编辑控件之外。仅设置字段时优先检查字段值。

```json
{"op":"watch","app":"Projects","windowId":"42","until":"Changes saved","timeoutMs":3000}
```

`metrics` 是工具内部计时，单位为毫秒。`task` 的 `modelWaitMs` 是等待规划模型产出指令的时间，并计入 `totalMs`；`firstInputMs` 从工具开始执行算起，未派发输入时为空。它不包含外层会话模型的推理和请求等待，仍不是端到端耗时。[Windows 实测](../BENCHMARK.md)列出了原始值。

```json
{"op":"history"}
```

## 指令语法

下列各行是单独的语法示例。一行一个动作，最多 32 条，每行最多 4096 字符，计划总长最多 16384 字符。静态计划在执行前整体校验，流式计划逐行校验。模型异常断流时丢弃残行，已完成的输入无法撤销。指令不接受任意代码。

```text
find 搜索
menu Draft 7
fill Owner = Mira
check Alerts
uncheck Sounds
invoke 3
click 3
click 500 300 double
click 500 300 right
hold 500 300 600
move 500 300
drag 100 100 800 400
scroll down 3
scroll left 2 350 400
type 松树
paste 一段文本
paste-json "第一行\n第二行"
replace-lines [["Owner: Sam","Owner: Mira"]]
set 5 新值
select 5 选中内容
key cmd+shift+t
show
activate
activate 42
wait 100
expect 结果
```

- `refresh` 和 `done` 只能用作一轮计划的最后一行。前者请求下一次观察，后者请求结束并核验。
- `find` 在完整树里定位并触发默认动作。唯一的片段匹配可以执行。命中多行时，只有各候选的标题都能识别且其中恰好一个标题完全匹配才可执行。仅查询时用 `observe.query`。有歧义时使用最新观察中的方括号 ID。
- 鼠标坐标是相对窗口的 0–999 整数，原点在左上。滚动每次 1–10 行。按住和等待每次最多 2000 ms。输入后需要新的控件编号或点击位置时，重新观察。
- `key` 接受 `left`/`right`/`up`/`down` 等方向键名，也接受 `ArrowLeft` 等写法和 `press`/`pressKey` 指令别名，方便网页游戏里的方向键计划。
- `task` 模型可以一次给出多个独立编辑步骤，并可在前一步打开菜单或切换页签后继续使用完整标签。标签会在新快照中重新解析。只有前一次编辑通过核对，且下一控件的类型、唯一名称、值及写权限仍一致时，后台模式才会把旧编号重新定位到新快照。固定计划优先用标签。连续编号也需要独立验证，条件不满足时会要求重新观察。
- 在 DSH 模型发起的同一轮操作中，执行按钮操作后，若读回帧保持不变，重复触发同名按钮会得到 `repeat-blocked`。先检查回执。确实需要重复操作时，核对界面并显式传当前 `frame`。PTC 在同一个 `flow` 实例内也生效；换实例、坐标操作、跨轮调用或持续变化的窗口不在保护范围内。
- 插件还会检查后台的 `cmd+s`。若保存快捷键派发前后可读取的纯文本段落一致，同一轮紧接着在同一窗口对相同段落再次保存时会返回 `repeat-blocked`。只读检查不会重置保护。它只保留摘要，无法验证磁盘或区分纯格式变化。需要再次保存时先读取并核对当前 `frame`，再显式传入该值。PTC 的同一个 `flow` 实例同样适用。
- `task` 可直接识别「向下滚动 3 行」「按下 cmd+t」「点击“搜索”」「输入“松树”」「下一个标签页」「放大」等完整短句。这些快捷指令沿用相同审批和验证逻辑。
- `expect 显示书签栏 = 1` 核对唯一复选框的实际状态，0 表示关闭，1 表示打开。`query` 可以用竖线分隔多个文字筛选条件，例如 `AXCheckBox|AXTextField`。`task` 的规划器也只看到过滤后的树，执行仍使用完整树。超长控件树会先去除通用容器与冗余属性，再按长度截取。默认最多读取 1200 个元素，遇到截断会用 4000 个元素重读一次，定位使用原始树。
- `watch` 默认最多等 3 秒，其他条件默认等 800 ms，`timeoutMs` 每次可设置到 15000 ms。采样间隔从 35 ms 退避到 300 ms，另外加上系统调用时间。`task` 默认最多 3 轮、最多 12 轮，`until` 可选。工具总预算 120 秒。

## 批量改名的错行检查

标准预设和 PTC 的同一个 `flow` 实例会对同一轮的 `apply.items` 做额外检查。如果最近读取的完整表格有唯一的旧名、新名两列（如 Old / New、原名称 / 新名称），且两列各自没有重复值，插件会临时保存两列的摘要映射。后台改名时，若 `until` 同时是某个字段的新值，旧名和新名又分别匹配来源表的不同行，整批会在首次输入前停止。请按用户要求和原始清单核对。确认确实要偏离映射时，重新读取目标并显式传入最新 `frame`。

此检查不判断清单里的筛选条件，也不核对网址、表中不存在的名字或逐条点击。读取其他结构化表格、结束本轮都会清除或替换映射。请在批量写入前检查预览，完成后逐行核对，尤其注意相似名称。
