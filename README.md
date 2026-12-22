# <img src="icon.svg" alt="" width="30" height="30"> DSH Skydive

**DeepSeek Harness 的电脑操作加速插件。** 它把有明确边界的批量操作留在一次调用里，并在窗口变化时继续校验。0.4.0 增加 Windows UI Automation 兼容和 `cua_run_code` 批处理快路径。

[English](docs/README.en.md)　·　[安装](docs/installation.md)　·　[操作示例](docs/usage.md)　·　[Windows 实测](BENCHMARK.md)　·　[不变量与证明](docs/INVARIANTS.md)

## 实测结果

在 Windows 11 的真实 WinForms 表单窗口上，以同一组输入、同一个已观察快照做 3 轮交替 A/B：

| 调用方式 | 工具内部耗时中位数 | 观测 | 宿主机程序 | CUA 调用 |
| --- | ---: | ---: | ---: | ---: |
| `act`，基线 | 4200.68 ms | 2036.79 ms | 11 个 | 13 次 |
| `act`，本版 | **3249.16 ms** | **1100.13 ms** | **1 个** | 10 次 |
| `act` + 显式 `until`，基线 | 4169.60 ms | 2038.85 ms | 11 个 | 13 次 |
| `act` + 显式 `until`，本版 | 4176.35 ms | 2040.86 ms | **1 个** | 13 次 |

普通 `act` 的中位耗时减少 **22.65%**（中位差值 951.52 ms），读取从 6 次降到 3 次，派发仍是 5 次。这个结果**不是 100 倍**，也没有测模型生成时间。调用者已经用 `until` 指定结束条件时，插件不能跳过逐步观察，实测没有节省时间。[完整分项、原始记录与限制](BENCHMARK.md)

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
- **`act`**：校验一个动作计划；在本版可把独立字段的编辑合并读取，并在提交或结束前统一验证。
- **`task` / `watch`**：让模型边生成指令边执行。窗口变化后重新观察，匹配到 `until` 就停止后续派发。
- **Windows**：把 UI Automation 的 `Window`、`Edit`、`CheckBox` 等角色归一为插件已有的 `AX*` 方言，保留控件 ID 与字段值。[不变量](docs/INVARIANTS.md)说明合并读与提前停止为什么不会越过验证。

## 边界

- 默认预览；`background` 才在后台派发，系统键鼠的 `drive` 需要批准。预览仍可能把窗口文字交给模型，截图默认关闭。
- 输入一旦被应用接受就不会因取消而回滚。继续前先[检查回执](docs/reference.md#回执与恢复)。
- 语音面板仅支持 macOS，Windows 上不启动；其余工具仍可用。
- 实测范围是一个本地 WinForms 表单、3 轮、无模型请求的 A/B。它不能外推到所有应用或所有任务。别的系统与真实任务还需单独验证。

## 测试与开发

```sh
npm test
npm pack --dry-run
```

测试只使用模拟驱动，不申请桌面权限，不访问在线模型，也不需要旧版 macOS 基准脚本。开发地图见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 来源与声明

本项目最初基于 [howtomakeaname/dsh-skydive](https://github.com/howtomakeaname/dsh-skydive) 0.3.0，由 qq123443 维护并修改。原项目说明了它受 ChatGPT 的 SkyDive 和 [Freefall](https://github.com/walidboulanouar/freefall) 启发。原项目的声明继续适用：**供研究与学习，不得用于任何商业用途**；第三方组件遵循各自的许可条款。
