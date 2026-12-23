# 安装与排查

[首页](../README.md) · [操作示例](usage.md) · [指针与高级配置](configuration.md) · [语音面板](voice.md)

需要 DeepSeek Harness 和 Node.js 22 或更高版本。插件没有第三方 npm 运行依赖，所有状态使用 DSH 的电脑操作服务。Windows 使用 UI Automation；macOS 使用辅助功能权限，只有截图才需要屏幕录制权限。

## 从 GitHub 安装

### Desktop 应用内安装

1. 打开「插件」页，在「添加插件」旁选择「安装第三方插件」。
2. 在「包名或地址」中输入 `github:qq123443/dsh-skydive`，确认来源后安装。
3. 点击「立即启用」，并确认「自动电脑操作」已启用。重启或新建会话。

### 命令行安装

完全退出对应的 DSH Desktop 后运行。命令行和 Web 可以各自管理自己的配置，二者不能混用。

```sh
dsh plugin --profile desktop add github:qq123443/dsh-skydive
dsh plugin --profile web add github:qq123443/dsh-skydive
```

如果终端找不到 `dsh`，可使用桌面应用自带的 CLI；不同安装位置不同，请按本机 DSH 的说明设置入口。

## 从源码安装

```sh
git clone https://github.com/qq123443/dsh-skydive.git
cd dsh-skydive
npm test
npm pack
```

也可以直接使用桌面应用插件页选择生成的 `.tgz`。命令行安装：

```sh
dsh plugin --profile desktop add "$PWD/$(npm pack --silent)"
dsh plugin --profile web add "$PWD/$(npm pack --silent)"
```

切换版本前先移除同一配置里的旧包，再重新打开对应客户端。

## 验证加载

确认 SkyDive 和「自动电脑操作」已启用，新建会话后发送：

> 用 cua_flow 调用 status，只告诉我 `caps.sessionLocked`、`caps` 里可用的方法和当前调用通道。不要打开应用或输入。

接受结果应包含 `caps` 与 `transport`。`caps.sessionLocked` 必须为 `false`。随后用 `windows` 确认可见窗口，再用 `observe` 读取指定窗口；不要直接在没有观察的情况下猜控件编号。

0.7.0 的 Web 客户端（流式光标自 0.5.0 引入，六款随机皮肤自 0.7.0 引入）启用后，只有当前主视图会话正在执行屏幕操作工具调用时才会看到流式光标；每次新出现会从六款皮肤中随机选一款。普通对话或刚开启的新会话不应显示它。它不影响 `cua_flow` 的可用性。若只看到旧的工具而没有光标，完全退出并重新打开对应客户端，确认插件仍启用，并参见[流式光标与动效](token-flow.md)和[随机光标皮肤](skins.md)。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 找不到 `cua_flow` | 检查安装的是 Web 还是 Desktop 配置、是否重启并新建了会话、工具预设在当前会话是否启用 |
| 返回 `ptc` | 按 [程序预设](configuration.md#程序预设) 初始化桥接，或使用标准预设 |
| 只能看到计划 | 省略 `mode` 默认是预览。核对后再显式传 `background` |
| Windows 控件不可操作 | 先 `observe` 看角色是否已变为 `AX*` 方言；0.4.0 起包含 Windows UI Automation 归一化。若 `axEmpty: true` 或只有标题栏，改看截图并用相对坐标；原始坐标点击不吸附且仍走审批 |
| 后台看不到鼠标 | 指针只是显示层，见 [虚拟指针](configuration.md#虚拟指针)；快捷键和粘贴没有指针轨迹 |
| 桌面锁定、拒绝访问或权限被拒 | 停止输入，解锁并核实 DSH 权限，再重新观察 |
| 重复执行了已经成功的操作 | 输入不会自动回滚。先 [检查回执](reference.md#回执与恢复) 与当前窗口 |

## 卸载

```sh
dsh plugin --profile web remove dsh-skydive
```

Desktop 在插件管理器移除后完全退出并重启。语音面板始终只在 macOS 启动。
