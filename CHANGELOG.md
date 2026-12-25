# 更新记录

## 0.8.1

文档修订版，复用 0.8.0 的代码和测试，不改变运行行为。

- 缓存说明改为“每份摘要保留最近 32 个帧键、`elements` 是可写写时复制 Map 视图”，与实现和 BUGS 的兼容边界一致。
- 守拙鼠标动效指南的失效外部预览链接改为随包演示 GIF。
- 同步发布记录：GitHub `v0.8.0` Release 已公开，但未发布到 npm；许可证与素材再分发边界不变。

## 0.8.0

这是当前仓库的维护版本；此前 0.7.0 的 Git 提交之后已经合入了可靠性修复和缓存优化，本版本把它们与发布文档对齐。远端发布状态请以 [提交记录](https://github.com/chugou1/dsh-skydive/commits/main) 与 [GitHub Releases](https://github.com/chugou1/dsh-skydive/releases) 为准。

- **停止和重规划不再串线。** PTC 的每次调用独立竞速、清理；Mission 的输入 token 绑定目标和任务版本；旧的取消、失败和迟到回执不能影响新目标。
- **回执不夸大。** 只有 `dispatched: true` 才算传输层确认；完成、暂停、失败或取消时，未确认条目降为 `uncertain`，不声称输入被物理撤销，也不会自动重放。
- **缓存复用不改语义。** UIA 归一化与 AX 摘要走有数量上限的 LRU；每份摘要保留最近 32 个帧键，`elements` 对外是写入时复制、写入与共享缓存隔离的可写 Map 视图，安全字段不进入缓存。热路径微基准有单进程 p99 改善，但这不是端到端或跨进程性能保证；原生 Map 内部槽边界见 [BUGS.md](BUGS.md)。
- **验证更完整。** 自动测试、确定性 Mission 属性测试、有界 BFS、TLA+ 模型检查与缓存微基准的适用边界分别记录在 [BUGS.md](BUGS.md)、[docs/INVARIANTS.md](docs/INVARIANTS.md) 和 [BENCHMARK.md](BENCHMARK.md)。它们不替代真实桌面验收，TLC 也不是无界形式证明。
- **发布身份与指南对齐。** 发布包的 `package.json` 仓库、主页、问题和作者元数据指向 `chugou1/dsh-skydive`；旧账号 `qq123443` 仅作为历史与兼容安装标识保留在说明中，不表示包已发布到 npm。守拙鼠标动效指南的失效外部预览链接改为指向随包演示 GIF。

## 0.7.0 及更早

0.4.0–0.7.0 的能力演进、流式光标与六款皮肤见 [README.md](README.md) 第 8 节和 [BENCHMARK.md](BENCHMARK.md)。0.7.0 的 97 文件打包记录是当时的历史结果，不是 0.8.0 的打包计数。
