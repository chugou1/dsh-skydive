# 更新记录

## 0.9.0

结构与维护体验版本；不改变工具名、调用协议或桌面执行行为。

- **源码按职责分层。** 根目录只保留 `plugin.js`（DSH 组合根）与 `client.js`（独立 Web 入口）；纯规则进入 `src/planner/`、`src/observation/`，I/O 与状态编排进入 `src/runtime/`，可选语音留在 `src/voice/`。依赖只能由运行时指向纯规则，并由结构测试持续检查。
- **测试、文档和证据各归其位。** 测试镜像源码层次并集中共享夹具；文档拆为指南、参考、架构与工程记录；脚本、原始 JSON 与解释一起归入 `benchmarks/`；图标和许可素材归入 `assets/`。
- **阅读与修改入口更直接。** 新增 [架构与目录地图](./ARCHITECTURE.md) 和[文档导航](./docs/README.md)，贡献指南给出“修改意图 → 入口 → 对应测试”的索引。
- **打包契约同步。** `exports["./ptc"]`、`icon`、`files` 和入口实际位置一致；发布包包含重构后的文档、基准资产与署名，`prepack` 自动运行测试。203 项自动测试通过；其中原有行为/契约断言全部随路径迁移，并新增两层结构守卫。历史版本、真实桌面验证范围与许可边界不变。

## 0.8.2

素材许可与范围澄清版本。

- **替换来源受限的皮肤。** 0.8.1 及更早版本内嵌的六款同人 WebP 在 0.8.2 的源码和发布包中移除，换成六款新绘制的抽象 SVG 尾迹光标；仍保留 512 单位坐标、`(122, 70)` 热点、随机不连续重复和减少动态效果规则。新图案及 `src/client.js` 中的直接编码采用 CC BY 4.0，署名见 [assets/skins/ATTRIBUTION.md](./assets/skins/ATTRIBUTION.md)。
- **写清许可边界。** 根 `LICENSE` 在开头写明范围，MIT 仅覆盖 [NOTICE.md](./NOTICE.md) 明确列出的八个独立新增源码与测试文件，不覆盖上游派生部分、其他文档、未确认贡献者或第三方内容；上游 0.3.0 的非商业声明不被覆盖，守拙技能及其演示 GIF 保持目录内 MIT。npm 元数据使用 `SEE LICENSE IN NOTICE.md`，不把含上游代码的整包误标为纯 MIT。
- **验证。** 客户端测试校验六个 SVG 源、字节级内嵌对应、自包含安全和随机规则；发布测试校验许可文件与打包范围。当前 201 项自动测试全部通过；旧标签、旧版本和其素材许可不改写。

## 0.8.1

文档修订版，复用 0.8.0 的代码和测试，不改变运行行为。

- 缓存说明改为“每份摘要保留最近 32 个帧键、`elements` 是可写写时复制 Map 视图”，与实现和 BUGS 的兼容边界一致。
- 守拙鼠标动效指南的失效外部预览链接改为随包演示 GIF。
- 同步发布记录：GitHub `v0.8.0` Release 已公开，但未发布到 npm；许可证与素材再分发边界不变。

## 0.8.0

这是当前仓库的维护版本；此前 0.7.0 的 Git 提交之后已经合入了可靠性修复和缓存优化，本版本把它们与发布文档对齐。远端发布状态请以 [提交记录](https://github.com/chugou1/dsh-skydive/commits/main) 与 [GitHub Releases](https://github.com/chugou1/dsh-skydive/releases) 为准。

- **停止和重规划不再串线。** PTC 的每次调用独立竞速、清理；Mission 的输入 token 绑定目标和任务版本；旧的取消、失败和迟到回执不能影响新目标。
- **回执不夸大。** 只有 `dispatched: true` 才算传输层确认；完成、暂停、失败或取消时，未确认条目降为 `uncertain`，不声称输入被物理撤销，也不会自动重放。
- **缓存复用不改语义。** UIA 归一化与 AX 摘要走有数量上限的 LRU；每份摘要保留最近 32 个帧键，`elements` 对外是写入时复制、写入与共享缓存隔离的可写 Map 视图，安全字段不进入缓存。热路径微基准有单进程 p99 改善，但这不是端到端或跨进程性能保证；原生 Map 内部槽边界见 [docs/engineering/BUGS.md](./docs/engineering/BUGS.md)。
- **验证更完整。** 自动测试、确定性 Mission 属性测试、有界 BFS、TLA+ 模型检查与缓存微基准的适用边界分别记录在 [docs/engineering/BUGS.md](./docs/engineering/BUGS.md)、[docs/architecture/INVARIANTS.md](./docs/architecture/INVARIANTS.md) 和 [benchmarks/README.md](./benchmarks/README.md)。它们不替代真实桌面验收，TLC 也不是无界形式证明。
- **发布身份与指南对齐。** 发布包的 `package.json` 仓库、主页、问题和作者元数据指向 `chugou1/dsh-skydive`；旧账号 `qq123443` 仅作为历史与兼容安装标识保留在说明中，不表示包已发布到 npm。守拙鼠标动效指南的失效外部预览链接改为指向随包演示 GIF。

## 0.7.0 及更早

0.4.0–0.7.0 的能力演进、流式光标与六款皮肤见 [README.md](./README.md) 第 8 节和 [benchmarks/README.md](./benchmarks/README.md)。0.7.0 的 97 文件打包记录是当时的历史结果，不是 0.8.0 的打包计数。
