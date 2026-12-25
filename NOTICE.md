# 许可范围

这个仓库不是单一许可证的包。以下边界以各文件自己的声明和 Git 历史为准；根 [LICENSE](./LICENSE) 不能替第三方更改许可。该 MIT 文本只覆盖下表第一行明确列出的独立原创贡献，不覆盖上游派生部分或任何第三方作品。

| 范围 | 许可 / 声明 |
| --- | --- |
| 下列 **8 个在上游 0.3.0 之后独立新增、且不再包含上游或第三方路径数据的源码与测试文件**（以本文的明确清单为限）：`src/client.js`、`src/runtime/inline.js`、`src/runtime/mission.js`、`src/observation/windows.js`、`test/contracts/client.test.js`、`test/runtime/mission-properties.test.js`、`test/runtime/mission.test.js`、`test/observation/windows.test.js` | **MIT**，见根 [LICENSE](./LICENSE)；各文件里另有明确第三方声明的部分不从本行授权 |
| [assets/skins](./assets/skins/ATTRIBUTION.md) 中标注为原创的六份 SVG，以及 `src/client.js` 中由它们直接编码的对应图案 | **CC BY 4.0**，见[署名与修改说明](./assets/skins/ATTRIBUTION.md) |
| [skills/shouzhuo-cursor](./skills/shouzhuo-cursor/LICENSE) 整个技能目录，包括其光标资源与四张演示 GIF | 守拙 Shouzhuo 的 **MIT**；不是 chugou1 的原创素材，也不改标为 CC BY 4.0 |
| 由 [howtomakeaname/dsh-skydive](https://github.com/howtomakeaname/dsh-skydive) 0.3.0 导入并继续修改的代码、文档和图标，以及它们的派生修改 | 原权利人的条款继续适用。基线 README 明示**仅供研究与学习，不得用于任何商业用途**；上游未附可放行商业再分发的宽松许可证。**根 MIT 不覆盖这些部分。** |

0.9.0 只调整了文件位置；上表路径随源码目录更新，许可对象和范围不变。`package.json` 使用 `SEE LICENSE IN NOTICE.md`，而不把整个包标成 SPDX `MIT`。如果你需要商用或把整个包作为 MIT 软件复用，需要先取得上游权利人的许可，或者重写所有上游派生部分。

**贡献者范围仍需确认。** Git 历史中有 `qq123443`（现显示名 `chugou1`）和另一个署名 `GuoKe <2414335686@qq.com>`。后者的提交是初始化 `.gitignore` 与若干文档改写，不在上面的 8 文件清单中。Git 提交署名本身不能证明两个名字是同一自然人，也不能代替授权；如 GuoKe 是另一权利人，其在相关文档中的可版权贡献不在本 MIT 授权内，需要单独确认。

## 0.8.2 的素材替换

0.8.1 及更早版本曾内嵌六款来自本地同人光标包的 WebP，并在说明中注明其非商业限制。0.8.2 起，当前源码和发布包已移除那些图案，换成六款新绘制的中性配色矢量光标；历史标签与旧提交仍保留原样，不被重新许可。旧版本的第三方素材仍受各自原条款约束。
