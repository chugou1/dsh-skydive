# 参与开发 / 报 Bug：从“看不懂”到“能提一个别人秒懂的 Issue”

[项目首页](./README.md) · [架构与目录地图](./ARCHITECTURE.md) · [文档导航](./docs/README.md) · [Windows 实测](./benchmarks/README.md) · [不变量与证明](./docs/architecture/INVARIANTS.md)

> **第一次来？** 不用先读全套源码。按下面顺序：会跑测试 → 会找文件 → 会提清楚问题，就已经能帮忙了。

## 0. 安装开发环境（5 分钟）

**需要：** Node.js 22 或更高版本；项目**没有第三方 npm 运行依赖**。和桌面自动操作无关的单元测试在 macOS、Windows、Linux 都能跑。

打开终端（Windows 可用 PowerShell），依次执行：

```sh
git clone https://github.com/chugou1/dsh-skydive.git
cd dsh-skydive
npm test
npm pack --dry-run
```

**一条条解释：**

- `git clone`：把代码下载到本机。网络慢可以多等一会。
- `cd dsh-skydive`：进入下载好的文件夹。
- `npm test`：跑全部测试。预期 203 个通过，0 个失败；不用桌面权限，不用联网，也不会调用模型。
- `npm pack --dry-run`：演练“发布时会打包哪些文件”，不会真的发布。

> 如果 `npm test` 找不到命令：先确认 `node --version` 显示 ≥ 22。Windows 上如果 `npm` 的 `.cmd` 受策略限制，可改用 `node node_modules/npm/bin/npm-cli.js test`，或用 DSH 自带的 Node。

**测试为什么不需要你的桌面？** 用的是模拟驱动，不申请桌面权限、不调用在线模型、不需要 macOS。

## 1. 改文档之前的硬规矩

- 文档里的 `json` 代码块会被 `test/contracts/docs.test.js` 和 `test/contracts/release.test.js` **真的解析**；写错逗号或用了不存在的 op，测试会当场报错。
- 相对链接不能写坏；锚点（`#` 后面那段）要对得上标题。**改标题就会让旧链接失效**，改完记得全仓库搜一下。
- 别只改一处说法：同一个数字/版本（比如 203 个测试、0.9.0 的当前版本声明）在多个文档都有出现，一起改。带版本标题的历史记录保持原样。
- 改完至少运行 `npm test`。想快一点可以只跑 `node --test test/contracts/docs.test.js`，但提交前跑全套。

## 2. 代码地图：想改哪里，先点哪里

先读 [ARCHITECTURE.md](./ARCHITECTURE.md)：`planner` 和 `observation` 是纯规则，`runtime` 负责 I/O、状态和编排，`plugin.js` / `client.js` 只做入口装配。结构测试会拒绝反向依赖，所以先选对层再写代码。

| 你想改什么 | 从哪个文件开始 |
| --- | --- |
| DSH 注册、技能和授权 | [src/plugin.js](./src/plugin.js) · [src/runtime/dsh.js](./src/runtime/dsh.js) · [SKILL.md](./SKILL.md) |
| `cua_run_code` 快速路径 | [src/runtime/inline.js](./src/runtime/inline.js) · [src/runtime/dsh.js](./src/runtime/dsh.js) |
| 模型流、指令语法、工作流 | [src/runtime/stream.js](./src/runtime/stream.js) · [src/planner/commands.js](./src/planner/commands.js) · [src/planner/workflow.js](./src/planner/workflow.js) |
| 窗口选择与执行 | [src/runtime/connection.js](./src/runtime/connection.js) · [src/runtime/run.js](./src/runtime/run.js) · [src/observation/surface.js](./src/observation/surface.js) |
| Windows UI Automation 归一 | [src/observation/windows.js](./src/observation/windows.js) |
| 控件重定位、表格和文档校验 | [src/observation/controls.js](./src/observation/controls.js) · [src/observation/table.js](./src/observation/table.js) · [src/observation/paragraphs.js](./src/observation/paragraphs.js) |
| 单步优化和程序预设 | [src/runtime/single.js](./src/runtime/single.js) · [src/runtime/snapshot.js](./src/runtime/snapshot.js) · [src/runtime/ptc.js](./src/runtime/ptc.js) |
| 本地语音与配置 | [语音入口](./src/voice/session.js) · [覆盖配置](./profiles/pointer-macos.yml) |
| 测试 | [单元测试](https://github.com/chugou1/dsh-skydive/tree/main/test) · [Windows 实测数据](./benchmarks/windows-benchmark.json) |

### 如果你要改执行器，请记住这几类反例

Windows 相关测试在 `test/observation/windows.test.js`，覆盖 UI Automation 角色归一、复选框状态、斜杠控件 ID、文档段落以及 `TabItem`/`TreeItem` 列表识别。改执行器时，下面这些反例必须继续通过：

- 应用静默拒绝了输入；
- 最后一个编辑之后计划直接结束，没有提交；
- `until` 在第一个步骤后就已经提前满足；
- 同一个按钮被重复触发。

任何一条松动，都可能让程序“看起来成功、实际白做”，或者多点了不该点的按钮。

## 3. 做性能对比：别写成“端到端快 X 倍”

要写性能对比，至少交代这些：

1. 插件版本、操作系统、桌面提供方；
2. 任务和输入是否完全相同；
3. 失败样本有几个；
4. 为什么用中位数；
5. 单位是毫秒还是秒。

当前 Windows 对照见 [benchmarks/README.md](./benchmarks/README.md)。它只测插件和 provider，**不含模型等待**；不要把“工具内部省了 22.65%”写成“你和 DSH 聊天快 22%”，更不能写成 100 倍。旧版 macOS 的准确性数据也不适用于这个 fork。

## 4. 提一个“别人能照着复现”的 Issue

去 [Issues](https://github.com/chugou1/dsh-skydive/issues) 新建，按模板填。最少要有：

- 插件版本或提交号；
- DSH 的版本和入口（Desktop 或 Web）；
- 操作系统；
- 你用的工具预设；
- **最小步骤**：第 1 步做什么、第 2 步做什么、期望什么、实际什么；
- 可附脱敏后的 `status` 和 `history` 指标，尤其是 `metrics`。

**发之前删掉：** 窗口正文、文件名、你的私人路径、账号、凭证和未打码截图。用“给我举一个例子”代替复制真实数据。只有你能提供的信息越具体，别人越容易一眼复现。

## 5. 提一个干净的 Pull Request（可选）

- 只改和你问题有关的文件；格式修改单独提交。
- 行为改了，就补测试；文档改了，跑 docs 测试。
- 提交前：`npm test` 和 `npm pack --dry-run` 都通过，`git diff --check` 无输出。
- 在 PR 说明里写：**改了什么、为什么要改、怎么验证、可能影响什么**。不要只贴截图。
- 本仓库许可证与素材使用限制见 README 和 [docs/guides/skins.md](./docs/guides/skins.md)；不要把未获许可的第三方皮肤重新打包上传。
