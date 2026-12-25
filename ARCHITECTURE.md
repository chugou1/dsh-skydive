# DSH Skydive 架构与目录地图

DSH Skydive 是一个面向 DeepSeek Harness 的电脑操作插件。它把模型生成的受限指令编译为桌面操作计划，读取并归一窗口状态，再通过宿主提供的 CUA 工具执行、校验和回执。仓库没有第三方运行时依赖；源码按**变化原因**分层，测试镜像源码，文档按用途分类，实测资产单独存放。

## 一分钟看懂仓库

```text
dsh-skydive/
├─ src/                    运行时代码：按职责分层，依赖只能向下
│  ├─ plugin.js            DSH 服务端组合根：注册工具、技能、配置和客户端入口
│  ├─ client.js            DSH Web 客户端入口：流式光标、皮肤与显示状态
│  ├─ planner/             纯规划：指令语法、工作流编译；不读桌面、不发输入
│  ├─ observation/         纯视图：窗口/控件/表格/段落归一、定位与匹配
│  ├─ runtime/             编排：连接、执行、快照、PTC、Mission、DSH 适配
│  └─ voice/               可选语音适配：会话与面板构建，依赖 runtime
├─ test/                   自动测试：目录与 src 职责对应
│  ├─ helpers/             共享夹具与输出断言
│  ├─ planner/             commands、workflow
│  ├─ observation/         controls、dialogs、tables、windows
│  ├─ runtime/             Mission、PTC、run、plugin、voice
│  └─ contracts/           文档链接/示例、发布元数据、包内容、架构边界
├─ docs/
│  ├─ README.md / README.en.md  双语文档入口
│  ├─ guides/              安装、使用、皮肤、语音
│  ├─ reference/           工具与配置参考
│  ├─ architecture/        TLC 不变量、流式光标设计
│  └─ engineering/         缺陷、反例、复验与已知边界
├─ benchmarks/             可复现实验：脚本、原始 JSON、结果说明
├─ formal/                 TLA+ 规范、TLC 配置、运行脚本与结果日志
├─ assets/                 图标、六款原创 SVG 皮肤及署名
├─ skills/                 随包提供的独立 Agent 技能及许可
├─ profiles/ locale/       宿主配置覆盖与本地化
├─ CHANGELOG.md            用户可见的版本变化
├─ CONTRIBUTING.md         修改入口、测试命令与提交约定
├─ NOTICE.md               分文件许可范围；不是整包单一许可证
└─ cordis.patch.yml        DSH bundle 注册声明
```

`package.json` 的 `exports`、`main`、`icon` 和 `dsh.bundle.patch` 是打包契约；移动入口或随包资产时须一起修改并由契约测试核对。`test/`、`benchmarks/` 和自动化配置不随 npm 包分发。

## 依赖方向

```text
plugin.js ───────────────▶ planner/*
    │                          ▲
    ├──────────────────▶ observation/* ──▶ controls.js / windows.js
    │                          ▲
    └──────────────────▶ runtime/* ───────▶ planner/*、observation/*
                             ▲
voice/* ─────────────────────┘

client.js 是独立 Web 入口，不导入其他 src 模块。
```

这是一条约定而非语言强制：`test/contracts/structure.test.js` 会扫描静态导入并在反向依赖出现时失败。`runtime` 可以组合纯规则，纯规则不能读取宿主或驱动桌面；`plugin.js` 负责装配，业务逻辑不堆在入口里。

## 按修改意图找入口

| 要修改什么 | 首选入口 | 对应测试 |
| --- | --- | --- |
| 一条指令的语法或错误信息 | `src/planner/commands.js` | `test/planner/commands.test.js` |
| `apply`/`act`/`task` 的参数编译 | `src/planner/workflow.js` | `test/planner/workflow.test.js` |
| 控件定位、确认与对话框提示 | `src/observation/controls.js`、`dialog.js` | `test/observation/controls.test.js`、`dialog.test.js` |
| 无障碍树归一、摘要、定位和目标验证 | `src/observation/windows.js`、`surface.js` | `test/observation/windows.test.js` |
| 文档段落、表格提取与重命名检查 | `src/observation/paragraphs.js`、`table.js` | `test/observation/windows.test.js`、`table.test.js` |
| 执行循环、回执、匹配与等待 | `src/runtime/run.js` | `test/runtime/run.test.js` |
| 快路径、快照与程序式调用 | `src/runtime/inline.js`、`single.js`、`snapshot.js`、`ptc.js` | `test/runtime/plugin.test.js`、`ptc.test.js` |
| 取消、重规划、输入回执和版本隔离 | `src/runtime/mission.js`、`dsh.js` | `test/runtime/mission*.test.js`、`test/observation/windows.test.js` |
| 插件装配、工具注册和公开说明 | `src/plugin.js`、`SKILL.md` | `test/runtime/plugin.test.js`、`test/contracts/*` |
| 光标显示与皮肤 | `src/client.js`、`assets/skins/` | `test/contracts/client.test.js` |
| 性能对比 | `benchmarks/*.mjs` | 对应 `benchmarks/*.md` 与原始 JSON |
| 形式化性质 | `formal/MissionSA.tla` | `formal/run-tlc.ps1`、`formal/README.md` |

## 一次调用的数据流

1. `src/plugin.js` 从 DSH 注册工具；`src/runtime/dsh.js` 或 `src/runtime/ptc.js` 接收调用并绑定会话。
2. `src/planner/commands.js` 或 `workflow.js` 把输入解析为受限步骤；不合法输入在产生桌面副作用前被拒绝。
3. `src/runtime/run.js` 取得视图，`src/observation/*` 把原始树/文档/表格归一为可定位、可验证的摘要。
4. 运行时检查锁定、权限、预览/后台/系统输入模式与审批，再经 `src/runtime/connection.js` 调用 CUA。回执区分已确认派发、未确认尝试与匹配完成。
5. `src/runtime/mission.js` 为可取消/重规划的调用维护版本、目标、审批与回执账本；迟到结果不能跨版本结算。
6. `src/client.js` 独立消费宿主事件，只在屏幕操作调用期间显示光标；它不参与输入执行。

## 目录维护规则

- **新规则先找层。** 无副作用的解析、匹配、编译放 `planner` 或 `observation`；需要 I/O、宿主或状态的放 `runtime`。不要在 `plugin.js` 新增长业务函数。
- **新测试镜像源码。** 例如 `src/runtime/x.js` 的单元测试放 `test/runtime/x.test.js`；跨多模块的契约放 `test/contracts/`。
- **文档按用途放。** 操作步骤进 `guides/`，稳定 API/参数进 `reference/`，不变量和设计进 `architecture/`，缺陷与复验进 `engineering/`。历史版本记录保留原貌，不随当前版本号更新。
- **测量与声明放在一起。** 基准脚本、原始数据、解释和限制同放 `benchmarks/`；它是证据，不是通用工具目录。没有测到的收益不写成结论。
- **许可随文件走。** 移动 `NOTICE.md` 明列的源码/测试要同步路径，但不扩大许可范围；素材的来源和例外见 `NOTICE.md` 与 `assets/skins/ATTRIBUTION.md`。

修改后从仓库根运行 `npm test`。打包演练用 `npm pack --dry-run`；真实桌面验收和有限模型检查分别按其文档执行，不能用离线测试替代。
