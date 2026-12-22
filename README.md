# <img src="icon.svg" alt="" width="30" height="30"> DSH Skydive

**DeepSeek Harness 的电脑操作加速插件。** 它把有明确边界的批量操作留在一次调用里，并在窗口变化时继续校验。0.4.0 增加了 Windows UI Automation 兼容和 `cua_run_code` 批处理快路径；0.5.0 增加流式光标、守拙动效技能、`task` 延迟验证和几何坐标吸附；0.5.1 修复 AX 只暴露窗口外壳时误导性的操作提示和输入回执后缀，并补齐 PTC 路径的重复提交保护、最小化窗口提示和 `table` 回归测试；0.6.0 补齐 PTC 取消与失败历史、显式窗口激活、Windows `cmd` 快捷键归一，并区分已确认派发与未确认尝试；0.6.1 让流式光标只在屏幕操作工具调用期间显示。

[English](docs/README.en.md)　·　[安装](docs/installation.md)　·　[操作示例](docs/usage.md)　·　[流式光标与动效](docs/token-flow.md)　·　[Windows 实测](BENCHMARK.md)　·　[不变量与证明](docs/INVARIANTS.md)

## 0.4.0 Windows 实测（0.5.0 起未重测耗时）

在 Windows 11 的真实 WinForms 表单窗口上，以同一组输入、同一个已观察快照做 3 轮交替 A/B：

| 调用方式 | 工具内部耗时中位数 | 观测 | 宿主机程序 | CUA 调用 |
| --- | ---: | ---: | ---: | ---: |
| `act`，基线 | 4200.68 ms | 2036.79 ms | 11 个 | 13 次 |
| `act`，0.4.0 本版 | **3249.16 ms** | **1100.13 ms** | **1 个** | 10 次 |
| `act` + 显式 `until`，基线 | 4169.60 ms | 2038.85 ms | 11 个 | 13 次 |
| `act` + 显式 `until`，0.4.0 本版 | 4176.35 ms | 2040.86 ms | **1 个** | 13 次 |

0.4.0 的普通 `act` 中位耗时减少 **22.65%**（中位差值 951.52 ms），读取从 6 次降到 3 次，派发仍是 5 次。这个结果**不是 100 倍**，也没有测模型生成时间。调用者已经用 `until` 指定结束条件时，插件不能跳过逐步观察，实测没有节省时间。这些数字只属于 0.4.0；0.5.0 起没有新的真实耗时证据。[完整分项、原始记录与限制](BENCHMARK.md)

0.5.0 的 `task` 延迟验证另用同一模拟夹具做过对照：四个输入步骤中窗口读取从 5 次降到 3 次，派发仍是 4 次，保存结果一致。这是确定性的读取次数对照，不是实机耗时或模型速度的倍数。[复现脚本与口径](BENCHMARK.md#task-延迟验证)

## 0.5.0 新增

- **流式光标**：只在一个屏幕操作工具调用进行时显示（`cua_flow`、`cua`，或代码确实调用 `cua` 的 `cua_run_code`），用仅含显示层的守拙光标跟随调用中的可见输出节奏。普通对话、新会话、纯文件脚本和已结束的调用不显示；它不移动系统指针、不发送输入、不调用模型。详见[流式光标与动效](docs/token-flow.md)。
- **内置 `shouzhuo-cursor` 技能**：把守拙鼠标动效的规则和资源随插件分发；它服务于动画里的模拟鼠标，与电脑操作系统指针无关。
- **精准点击（有条件的吸附）**：只有视图完整、AX 含已启用的可交互控件且相对坐标命中其有限矩形时，`click`/`hold` 才吸附为元素 ID，`trace` 标记 `snapped: true`。AX 只有标题栏或没有合格控件、视图不完整、缺少几何、输入框/文本区域或 `screenOnly` 都会保留原始坐标；`vision: true` 只附截图，不会补齐吸附。不能把截图加 AX 描述成普遍的双保障，也不宣称物理毫米级精度。
- **`task` 延迟验证**：没有显式 `until` 的任务可以把可验证的字段编辑合并到最后一次读取；遇到显式结束条件或视图不完整时仍逐步观察，不会越过提前成立的停止条件。

## 0.6.0 审查修复

- **PTC 终态历史**：`flow(input, { signal })`（或直接传 `AbortSignal`）可以取消正在进行的操作；成功、失败、取消都会在结束时写入一次 `history`。失败条目带 `status: failed` 和 `error`，取消条目为 `status: cancelled`。
- **显式窗口激活**：`activate [WINDOW_ID]` 或带 `windowId` 的 `cua_flow` 激活会先核对窗口仍属于目标应用。多窗口时通过定向 `show` 并再次读取焦点；只有唯一可见窗口使用应用级 `activate`。无效窗口会返回可用的候选窗口 ID。
- **Windows 按键归一**：仅把白名单里的普通编辑、应用快捷键 `cmd` 映射为 Windows 的 `control`；`cmd+tab` 等系统组合明确拒绝，`win` 保持原义，macOS 不变。
- **尝试与派发分开**：失败提示会分别报告已确认派发的输入（`acknowledged inputs`）和只尝试过、未收到确认的输入（`unacknowledged attempts`）。后者也可能已经送达：先在同一目标上 `observe` 当前状态，再决定是否重试，不要重放已确认的输入。

## 0.6.1 流式光标显示修复

- **只在屏幕工具调用期间出现**：光标现在由当前主视图会话里的 `tool/call` / `tool/result` 驱动，只有 `cua_flow`、`cua`，或代码确实调用 `cua` 的 `cua_run_code` 才算屏幕操作。普通对话、刚开启的新会话、纯文件/测试脚本和已经结束的调用都不显示；匹配的结果到达、会话停止或窗口整体替换时会收起，淡出后不再调度动画。等待调用返回时显示等待态，参数或结果开始流式输出时继续按可见增量驱动动效。

## 快速开始

在 Desktop 的「插件」页选择「安装第三方插件」，输入 `github:qq123443/dsh-skydive`。也可以在完全退出对应客户端后使用 DSH 命令行：

```sh
dsh plugin --profile desktop add github:qq123443/dsh-skydive
dsh plugin --profile web add github:qq123443/dsh-skydive
```

重新打开 DSH，确认 SkyDive 和「自动电脑操作」已启用。新建会话，先调用 `cua_flow` 的 `{"op":"status"}` 检查 `caps.sessionLocked`，再用 `windows` 与 `observe` 选择目标窗口。安装细节见[安装指南](docs/installation.md)。

从源码打包：

```sh
git clone https://github.com/qq123443/dsh-skydive.git
cd dsh-skydive
npm test
npm pack
```

## 主要用法

- **`apply`**：一次调用修改有明确标签的字段、开关和菜单项；支持最多 6 个同类菜单项。需要确认文字时，未满足条件就停在提交前。
- **`act`**：校验一个动作计划；在本版可把独立字段的编辑合并读取，并在提交或结束前统一验证。没写元素 ID 的 `click`/`hold` 会尝试吸附到命中的可交互控件。
- **`task` / `watch`**：让模型边生成指令边执行。`task` 没有 `until` 时可把这些安全的字段编辑合并读取；显式条件或窗口变化后照常重新观察，匹配到 `until` 就停止后续派发。
- **Windows**：把 UI Automation 的 `Window`、`Edit`、`CheckBox` 等角色归一为插件已有的 `AX*` 方言，保留控件 ID 与字段值。[不变量](docs/INVARIANTS.md)说明合并读与提前停止为什么不会越过验证。

## 边界

- 默认预览；`background` 才在后台派发，系统键鼠的 `drive` 需要批准。预览仍可能把窗口文字交给模型，截图默认关闭。
- 输入一旦被应用接受就不会因取消而回滚。继续前先[检查回执](docs/reference.md#回执与恢复)。
- 语音面板仅支持 macOS，Windows 上不启动；其余工具仍可用。
- 实测范围是一个本地 WinForms 表单、3 轮、无模型请求的 A/B。它不能外推到所有应用或所有任务。别的系统与真实任务还需单独验证。
- 流式光标反映最近约 1 秒的可见增量，不是计费 token 计数，也不能证明服务端仍在生成。截图定位加 AX 吸附依赖视图完整且 provider 返回准确的几何信息；只有标题栏的应用、文本字段和无 AX 树的画布不做自动吸附。

## 测试与开发

```sh
npm test
npm pack --dry-run
```

测试只使用模拟驱动，不申请桌面权限，不访问在线模型，也不需要旧版 macOS 基准脚本。开发地图见 [CONTRIBUTING.md](CONTRIBUTING.md)。

0.6.1 的自动测试为 **152 项全部通过**（包括文档链接/打包检查、客户端事件测试、几何吸附、`task` 合并读取、AX 外壳提示、PTC 保护及最小化窗口的回归测试）。

## 来源与声明

本项目最初基于 [howtomakeaname/dsh-skydive](https://github.com/howtomakeaname/dsh-skydive) 0.3.0，由 qq123443 维护并修改。原项目说明了它受 ChatGPT 的 SkyDive 和 [Freefall](https://github.com/walidboulanouar/freefall) 启发。原项目的声明继续适用：**供研究与学习，不得用于任何商业用途**；第三方组件遵循各自的许可条款。
