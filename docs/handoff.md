# 维护交接

[首页](../README.md) · [代码导航](../CONTRIBUTING.md) · [测试总览](../BENCHMARK.md) · [重组前的详细记录](https://github.com/howtomakeaname/dsh-skydive/blob/5f655d5ce98e0ba20a582f57820645d10f8570b0/handoff.md)

## 版本边界

- [npm 版本记录](https://www.npmjs.com/package/dsh-skydive?activeTab=versions) 可核对当前发布版本。安装后由 DSH 加载 `cua_flow` 工具和 `cua-flow` 技能。Web 与 Desktop 分别管理插件配置。
- 0.3.0 新增表格计算、批量对话框、指针状态及整篇替换。早期开发包和 npm 0.2.0 曾共用版本号。复测时请记录源码提交和压缩包校验值，历史性能数据保留对应的开发版编号。
- 同一配置只安装一个版本。早期的 `dsh-cua-flow` 会注册同名工具。测试使用独立的 `DSH_HOME`，不需要修改日常配置。

## 最近验证

| 范围 | 对应代码与证据 | 仍需留意 |
| --- | --- | --- |
| 同一开发版的 20 个办公会话 | [两套新数据](../bench/office/fresh.md) | `eaa264b` 内置通过 5/10，插件通过 9/10。共同通过的 5 对均为双窗口。交接 3 中插件没有保存报告却答复 DONE。两边各出现一次误报 |
| 另录办公双屏对照 | [回放与复现](../bench/office/fresh.md#另录的三组办公对照) | 复用第 4 套数据，内置通过 3/3，插件 2/3。迁移保存内容正确但插件调用超限。结合操作时间查找重复请求，避免跳过最终核验 |
| 2048 短局录制 | [计时、异常和复现](../bench/long/README.md#2048-双路实录) | 第二组内置锁屏中断，恢复后双侧从头补跑。四组完整对照均通过，插件四组更快。原始中断记录单列。不要公开录屏和本地日志 |
| 三方交互 | [27 个会话](../bench/interaction/README.md) | 内置、插件、外部原生客户端分别通过 6/9、9/9、7/9。外部组使用同一 DSH 模型和受限命令行适配器 |
| 三窗口自然请求 | [交接、盘点和逐次复测](../bench/office/extended.md) | 原始对照双方没有共同通过的任务。复测曾误改相似名称的测试项。批量改名新增来源行一致性检查，无法约束逐条点击 |
| 错行检查后的交接专项 | [原始记录](../bench/office/extended-rename-result.json) · [锁屏补跑](../bench/office/extended-recovery-result.json) | `f03afc6` 两套交接均未通过。优先解决多轮后的链接抄错和连续无效重试，防止报告先于实际修改完成 |
| 双窗口自然请求 | [14239f1](https://github.com/howtomakeaname/dsh-skydive/commit/14239f1) · [12 个会话](../bench/office/natural-static-result.json) | 插件严格通过 6/6，内置 3/6。共同通过的 3 对中插件有 2 对较慢 |
| 明确说明工具用法 | [独立的 6 个会话](../bench/office/guided-static-result.json) | 双方均通过 3/3，批量操作有效。一次最终答复没有按约定输出 DONE |
| 固定步骤 | [整篇替换修复](https://github.com/howtomakeaname/dsh-skydive/commit/e4890c2) · [窗口检查](../bench/office/direct-checks.jsonl) | 3/3 通过，13 项全部写对。没有调用模型，不能外推到自然请求 |
| 长程网页 | [独立报告](../bench/long/README.md) | 2048 一万分目标仍未通过。此前单局最高 6608 分 |
| 语音 | [转写记录](../bench/voice/README.md) | 测过本地合成语音。尚无真人语音指令到落盘的完整对照 |

## 执行边界

保持默认预览、窗口范围、风险审批和锁屏保护。输入失败后先重新观察，避免重放已经生效的步骤。重复按钮保护只覆盖部分同轮、同帧操作。窗口出现多个候选时，先检查标题、可见性与窗口 ID。

后台输入通常不移动系统鼠标。桌面实测默认启用 DSH 静态虚拟指针。已观察到原生覆盖层和指针准备事件，尚未逐帧验证每次点击。按键和粘贴本身没有指针轨迹。遇到锁屏时保留中断记录，恢复后重新运行完整配对。

## 下一轮工作

1. **减少重复菜单操作。** 首个菜单对话框取消后已可返回 `batchExample`。仍需区分请求 `apply.items`、成功执行和最终落盘。用独立数据测试模型是否选对行，记录重复保存、错行和误报完成。
2. **扩展配对样本。** 用同一插件快照比较 `FLOW_POINTER=off` 和 `static`，将 `FLOW_WORKFLOW=1` 单列。检查 `workflows`、`actionModes`、`pairedCorrect` 和 `pairedSuccess`。用 `node bench/office/pairs.js` 逐对计算耗时差值，不要从两列中位数推断典型任务的变化。
3. **补语音与长程验证。** 分开测量转写、人工确认后首动作、停止后残余输入。在浏览器中区分单局得分与历史最高分。不要用模型自述替代独立验收。

开始前运行 `npm test`。如需启动桌面或在线模型，请先看[环境要求和命令](../bench/README.md)。保留脱敏结果，避免提交调试日志。
