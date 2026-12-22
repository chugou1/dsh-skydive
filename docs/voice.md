# 本地语音面板

[首页](../README.md) · [安装](installation.md) · [操作示例](usage.md) · [工具参考](reference.md) · [配置](configuration.md)

需要 DSH 标准预设、macOS 26 和对应的 Apple 命令行开发工具。语音面板默认关闭。使用本机已安装的普通话或英语模型。没有本机模型时仍可键入指令。启用时在 Web profile 的 `cordis.patch.yml` 合并下列配置，再重启 Web。也可以在[安装指南](installation.md)设置好 `$DSH` 后，从源码目录执行 `"$DSH" web --patch "$PWD/profiles/voice-macos.yml"` 临时启用。

```yaml
- id: cua-flow
  config:
    voice: true
```

## 启动与停止

1. 在 DSH 中说「列出 Example 的窗口，让我选择，然后用 cua_flow 为所选窗口打开语音面板，先用预览模式」。确认目标后可另开后台操作模式。面板固定到指定应用和窗口 ID。首次调用使用本机 Swift 编译并临时签名，缓存于 `~/Library/Caches/dsh-skydive/`。安装插件不会启动面板或录音。
2. 在面板选择语言，点击「开始说话」才申请麦克风权限。识别草稿实时显示，最长 25 秒。录完核对文字，特别是同音词、数值和否定词。可以修改后再确认。可选填操作后独有的提示文字，作为验收条件。
3. 点击确认后才交给 DSH。模型规划的后台操作仍需在 DSH 批准。执行期间可按 Esc、使用 DSH 停止按钮，或主动打开「监听停止」再说「停止」或「Stop」。语音识别有延迟。取消无法撤销已经生效的动作。可选播报固定状态短句。
4. 同一面板可连续确认最多 6 条独立指令，整个调用含编译和等待最多 120 秒。点击「结束会话」交回最后一次结果和各次耗时。没有跨指令的语音对话记忆。部分识别文字不会直接执行。音频留在本机，确认后的目标和窗口内容可能进入 DSH 的模型或日志。

```json
{"op":"voice","app":"Example","windowId":"42","mode":"preview"}
```

## 本地短句

在语音面板或文字 `task` 中，可用「把名称改为北京，然后保存」。这一短句要求可写字段和「保存」按钮的完整名称都唯一。插件在同一次调用里读取、修改、回读、保存并返回末帧，`metrics.localForm` 为 1 时无需额外规划请求。若按钮是「保存并发布」，会在修改前停止。没有独立验收文字时仍可进行最多 4 轮规划，派发成功仍需检查结果。其他自由表述可能使用规划模型。

[查看语音测试及限制](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/voice/README.md)
