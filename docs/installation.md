# 安装与排查

[首页](../README.md) · [操作示例](usage.md) · [指针与高级配置](configuration.md) · [语音面板](voice.md)

## 选择版本

已验证的环境为 macOS arm64、DeepSeek Harness 0.3.0-rc.2、Node.js 22。插件通过 DSH 内置的电脑操作服务工作，无额外 npm 运行依赖。先确认系统已允许 DSH 使用辅助功能。只有需要截图时才需要屏幕录制权限。

| 功能 | npm 0.2.0 | npm 0.3.0 |
| --- | --- | --- |
| 读取窗口、固定计划、流式规划 | 支持 | 支持 |
| `apply` 表单、开关和逐行文档替换 | 支持 | 支持 |
| 可选 macOS 语音面板 | 支持 | 支持 |
| `task` 规划轮次 | 默认 1，最多 6，多轮需要 `until` | 默认 3，最多 12，`until` 可选 |
| 批量菜单 `items`、表格计算 `table`、整篇替换 | 未包含 | 支持 |
| `status.pointerOverlay` 注册信息 | 未包含 | 标准预设支持 |

从 0.2.0 升级时，若要保留单轮规划，请在 `task` 中显式设置 `"rounds": 1`。默认仍为预览模式。

虚拟指针由 DSH 绘制。旧版插件即便没有 `pointerOverlay` 字段，宿主也可能已开启动画。

## 从 npm 安装

### Desktop 应用内安装

1. 在「插件」页打开「添加插件」旁的下拉菜单，选择「安装第三方插件」。
2. 在「包名或地址」中输入 `dsh-skydive`，检查安装来源，点击「安装」。
3. 看到「已安装」后点击「立即启用」，或在「已安装插件」中打开 SkyDive 开关。再确认「自动电脑操作」已启用。
4. 新建会话，按下方步骤验证。首次操作应用时，核对授权提示里的应用名。可以在插件设置中管理应用权限。

应用内安装和命令行安装任选其一。下面的退出要求仅适用于命令行管理 Desktop 配置。

## 命令行安装

### 1. 找到命令行入口

如果终端能直接运行 `dsh`，后面的 `"$DSH"` 也可替换为 `dsh`。macOS 用户可以在同一个终端先设置变量。

```sh
DSH="$(command -v dsh || printf '%s' '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')"
```

### 2. 选择使用的客户端

在 DSH 0.3.0-rc.2 中，`plugin` 必须指定 `--profile`。只写包名即可安装 npm 最新发布版。两个配置相互独立。

**DSH Desktop** 先打开一次桌面应用初始化配置，随后用 ⌘Q 完全退出。只关闭窗口可能会留下后台进程。详见 [Desktop 官方说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.zh.md)。

```sh
"$DSH" plugin --profile desktop add dsh-skydive
```

**DSH Web**

```sh
"$DSH" plugin --profile web add dsh-skydive
```

### 3. 验证加载

命令行安装后重新打开对应的 DSH。确认 SkyDive 和「自动电脑操作」均已启用。新建会话，发送下面这句话。

> 用 cua_flow 调用 status。只告诉我桌面是否锁定、有哪些可用操作和当前调用通道。不要打开应用或执行输入。

结果中应有 `caps` 和 `transport`。先确认 `caps.sessionLocked` 为 `false`。再用 [windows 和 observe](usage.md) 确认目标窗口。

Web 用户还可以检查配置。

```sh
"$DSH" web --dump-config | grep -A2 'id: cua-flow'
```

## 从源码安装

已有源码时直接在仓库根目录运行最后三条命令。压缩包内的版本号可能与发布版相同，复现问题时请附上 `git rev-parse --short HEAD` 的输出。

```sh
git clone https://github.com/howtomakeaname/dsh-skydive.git
cd dsh-skydive
npm test
archive="$(npm pack --silent)"
printf '%s\n' "$PWD/$archive"
```

切换版本前先移除同一配置里的旧包。旧包名 `dsh-cua-flow` 和新包名 `dsh-skydive` 都会注册 `cua_flow`。

Desktop 用户可在插件管理器中选择上一步打印的压缩包。也可完全退出桌面应用后使用第一条命令。Web 用户只执行第二条。

```sh
"$DSH" plugin --profile desktop add "$PWD/$archive"
"$DSH" plugin --profile web add "$PWD/$archive"
```

重启对应客户端，按上面的步骤验证加载。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 找不到 `cua_flow` | 检查安装的 Web 或 Desktop 配置、重启后的新会话和当前工具预设 |
| 返回 `ptc` | 按 [程序预设](configuration.md#程序预设) 初始化桥接，或使用标准预设 |
| 只能看到计划 | 省略 `mode` 默认预览。核对目标并同意执行后，明确指定 `background` |
| 返回 `select-window` | 用 `windows` 确认可见窗口，再传返回的 `windowId`。进程号只用作 `app` |
| 后台操作看不到鼠标 | 检查 [DSH 虚拟指针](configuration.md#虚拟指针)。快捷键和粘贴没有指针轨迹 |
| `items` 或 `table` 被拒绝 | 先检查当前配置中的版本。0.2.0 用户需升级到 0.3.0，再新建会话 |
| 桌面锁定、应用拒绝访问或权限被拒 | 停止操作。解锁或在 DSH 中核实权限后，重新读取窗口再决定是否继续 |

## 卸载

Web 用户在同一个终端执行下列命令，再重启 Web。若启动时使用过 `--patch`，同时去掉对应参数。Desktop 用户在桌面插件管理器中移除插件。

```sh
"$DSH" plugin --profile web remove dsh-skydive
```
