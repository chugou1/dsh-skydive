# 参与开发

[项目首页](README.md) · [Windows 实测](BENCHMARK.md) · [不变量与证明](docs/INVARIANTS.md)

## 本地验证

需要 Node.js 22 或更高版本；项目没有第三方 npm 运行依赖。检出后直接运行：

```sh
git clone https://github.com/qq123443/dsh-skydive.git
cd dsh-skydive
npm test
npm pack --dry-run
```

测试使用模拟驱动，不申请桌面权限、不调用在线模型、不需要 macOS。修改文档时，示例里的 JSON 要能交给 `cua_flow`；文档和示例会被 `test/docs.test.js` 与 `test/release.test.js` 校验。

Windows 相关的测试在 `test/windows.test.js`，覆盖 UI Automation 角色归一、复选框状态、斜杠控件 ID、文档段落以及 `TabItem`/`TreeItem` 列表识别。修改执行器时，重点保留以下反例：应用静默拒绝输入、最后一个编辑后直接结束、`until` 在第一个步骤后提前满足、重复提交。

## 代码导航

| 需要修改 | 从这里开始 |
| --- | --- |
| DSH 注册、技能和授权 | [plugin.js](src/plugin.js) · [dsh.js](src/dsh.js) · [SKILL.md](SKILL.md) |
| `cua_run_code` 快速路径 | [inline.js](src/inline.js) · [dsh.js](src/dsh.js) |
| 模型流、指令语法和工作流 | [stream.js](src/stream.js) · [commands.js](src/commands.js) · [workflow.js](src/workflow.js) |
| 窗口选择和执行 | [connection.js](src/connection.js) · [run.js](src/run.js) · [surface.js](src/surface.js) |
| Windows UI Automation 归一 | [windows.js](src/windows.js) |
| 控件重定位、表格与文档校验 | [controls.js](src/controls.js) · [table.js](src/table.js) · [paragraphs.js](src/paragraphs.js) |
| 单步优化和程序预设 | [single.js](src/single.js) · [snapshot.js](src/snapshot.js) · [ptc.js](src/ptc.js) |
| 本地语音与配置 | [语音入口](src/voice/session.js) · [覆盖配置](profiles/pointer-macos.yml) |
| 测试 | [单元测试](https://github.com/qq123443/dsh-skydive/tree/main/test) · [Windows 实测数据](docs/windows-benchmark.json) |

## 测量约定

做性能对照时写清插件版本、操作系统、桌面提供方、任务与输入、失败样本和中位数。这个版本的 Windows 对照见 [BENCHMARK.md](BENCHMARK.md)；它只测插件和 provider，不含模型等待。不要把它写成端到端加速，也不要把旧版 macOS 的准确性数据搬到这个 fork 上继续引用。

## 报告问题

在 [Issues](https://github.com/qq123443/dsh-skydive/issues) 附上插件版本或提交、DSH 版本、操作系统、工具预设、最小复现步骤与预期结果。可附脱敏后的 `status` 与 `history` 指标；发送前移除窗口正文、文件名、个人信息和认证内容。
