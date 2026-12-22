# 参与开发

[项目首页](README.md) · [测试说明](bench/README.md) · [维护记录](docs/handoff.md)

## 本地验证

使用 Node.js 22 或更高版本。项目不依赖第三方 npm 包，检出源码后可以直接运行测试。

```sh
git clone https://github.com/howtomakeaname/dsh-skydive.git
cd dsh-skydive
npm test
npm pack --dry-run
```

单元测试使用模拟驱动，不申请桌面权限，也不会访问在线模型。修改文档时，示例中的 JSON 应是可直接交给 `cua_flow` 的参数。测试会校验这些示例和仓库内的文档链接。

## 代码导航

| 需要修改 | 从这里开始 |
| --- | --- |
| DSH 注册、技能和授权 | [plugin.js](src/plugin.js) · [dsh.js](src/dsh.js) · [SKILL.md](SKILL.md) |
| 模型流、指令语法和工作流 | [stream.js](src/stream.js) · [commands.js](src/commands.js) · [workflow.js](src/workflow.js) |
| 窗口选择和执行 | [connection.js](src/connection.js) · [run.js](src/run.js) · [surface.js](src/surface.js) |
| 控件重定位、表格与文档校验 | [controls.js](src/controls.js) · [table.js](src/table.js) · [paragraphs.js](src/paragraphs.js) |
| 单步优化和程序预设 | [single.js](src/single.js) · [snapshot.js](src/snapshot.js) · [ptc.js](src/ptc.js) |
| 本地语音与配置 | [语音模块](src/voice/) · [覆盖配置](profiles/) |
| 测试与测量 | [单元测试](test/) · [桌面对照](bench/README.md) · [评分逻辑](bench/online/report.js) |

## 验证行为变化

- 改动执行逻辑时，给正常流程和失败分支都补测试。重点检查选错窗口、失效的控件编号、回显误判、重复保存和取消后仍有输入的情况。
- 本地有 macOS、DSH、中文 Chrome 和 LibreOffice Writer 时，可用 `npm run check:office` 验证真实窗口。脚本使用临时应用配置，会操作窗口和剪贴板。
- 做性能对照时，记录插件提交、模型、提示、指针模式和失败样本。在线测试消耗模型额度，见[运行方法](bench/README.md)。原始日志、个人路径、截图及凭证留在本地。
- 用 [Conventional Commits](https://www.conventionalcommits.org/) 按功能分层提交。提交说明或 PR 中写明用户可见变化、验证方法及尚未覆盖的平台。

## 报告问题

在 [Issues](https://github.com/howtomakeaname/dsh-skydive/issues) 附上插件版本或提交、DSH 版本、操作系统、使用的预设、最小复现步骤及预期结果。可以附上脱敏后的 `status` 和 `history` 指标。请先移除窗口正文、文件名、个人信息和认证内容。
