# <img src="icon.svg" alt="" width="30" height="30"> DSH Skydive

**DeepSeek Harness 的电脑操作加速插件。** 一次工具调用就能填表、保存并核对结果。界面变化时，模型可以边生成下一步指令，边执行已校验的步骤。

[English](docs/README.en.md)　·　[安装](docs/installation.md)　·　[操作示例](docs/usage.md)　·　[性能与准确率](BENCHMARK.md)

> 读完变更单，只迁移本批次已就绪的书签。保留原网址的编号，把新旧编号写回交接单，其他条目保持原样。

[![一轮真实的三窗口交接。读取 Writer 清单，修改 4 条 Chrome 书签，写回报告。36 个原生输入，43.15 秒，9 项核验通过。](docs/assets/handover.zh.svg)](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/office/extended.md)

图中跟踪 4 条书签中的一条，按实测输入时间以 8 倍速回放。[完整结果与失败样本](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/office/extended.md)

## 快速开始

选你使用的一端安装 [npm 最新发布版](https://www.npmjs.com/package/dsh-skydive)。Desktop 和 Web 各自管理插件。

**Desktop** 在「插件」页打开「添加插件」旁的菜单，选「安装第三方插件」，输入 `dsh-skydive`，安装后启用插件。

也可以用命令行安装。先打开一次桌面应用，再完全退出。

```sh
dsh plugin --profile desktop add dsh-skydive
```

**Web**

```sh
dsh plugin --profile web add dsh-skydive
```

命令行安装后重新打开对应的 DSH。确认插件页的 SkyDive 和「自动电脑操作」均已启用，macOS 已授予 DSH 辅助功能权限。配置好模型后，新建会话检查连接。

> 用 cua_flow 调用 status，告诉我当前操作通道和桌面锁定状态。不要打开应用或输入内容。

看到 `caps.sessionLocked` 为 `false` 后，可以在测试窗口里试一次编辑。

> 在 Chrome 书签管理器中，把唯一的「项目草稿」改名为「项目文档」，网址不变。先预览，等我确认后在后台保存一次，回到列表核对新名称。

找不到 `dsh` 时，可用桌面应用自带的 CLI。0.3.0 新增批量菜单、表格计算和整篇文本替换。[版本差异与安装步骤](docs/installation.md#选择版本)

<details>
<summary>从源码打包</summary>

```sh
git clone https://github.com/howtomakeaname/dsh-skydive.git
cd dsh-skydive
npm test
archive="$(npm pack --silent)"
printf '%s\n' "$PWD/$archive"
```

Desktop 选择上一步输出的文件。Web 用户可在同一终端运行 `dsh plugin --profile web add "$PWD/$archive"`。同一配置内切换版本前先移除旧版。

</details>

## 怎么省下等待

**已知目标就合并执行。** 修改上面的书签时，`apply` 在一次调用内打开菜单、定位字段、填入新值、回读并保存。字段值不符时停在保存之前。还可以用 `items` 一次核对最多 6 行。[查看调用示例](docs/usage.md)

**界面变化时流式执行。** 把目标和操作边界交给 `task`。模型生成一条完整指令后，插件就能校验并执行。窗口发生变化时重新读取控件，回执满足条件后停止。[查看指令与回执](docs/reference.md)

## 实际快了多少

在本机 DSH 中使用官方 `deepseek-flash`，让 DSH 内置 CUA（`cua_run_code`）和 DSH-SkyDive 开发版（`eaa264b`，`cua_flow`）分别操作 Writer 和 Chrome。**10 组办公任务，Skydive 通过 9 组，内置通过 5 组。** 保存后逐项核对，分别写对 53/58 和 33/58 项。

| 任务 | DSH 内置 CUA 通过 | DSH-SkyDive 通过 | 双方都成功时的整轮耗时 |
| --- | ---: | ---: | --- |
| [双窗口对账、迁移、审计](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/office/fresh.md#双窗口) | 5/6 | 6/6 | 5 对中 4 对更快，逐对节省时间的中位数为 **4.63 秒** |
| [三窗口交接、盘点](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/office/fresh.md#三窗口) | 0/4 | 3/4 | 没有共同成功的任务，无法比较 |

双窗口共同通过的 5 对中，首次输入提前 **1.73 秒**，整轮用时缩短 **28.9%**，均为逐对差值或降幅的中位数。早一轮双窗口测试中，Skydive 在 3 对里只快了 1 对。这次也有一次改对书签后漏存报告却回复完成。批量操作请逐个窗口核对保存结果。[计时方法、版本与失败样本](BENCHMARK.md)

## 你可以控制什么

- **执行范围**　省略模式时默认预览。后台执行显式指定 `background`。系统键鼠输入需选择 `drive` 并通过审批。预览也可能将窗口文字交给模型，截图默认关闭。[权限与隐私](docs/reference.md#模式与隐私)
- **指针与语音**　后台操作通常不移动系统鼠标。DSH 可显示[虚拟指针](docs/configuration.md#虚拟指针)。macOS 的[本地语音面板](docs/voice.md)默认关闭，转写内容确认后才提交。
- **中断恢复**　用 DSH 停止按钮中断。已发出的输入不会自动撤销，继续前先[检查回执](docs/reference.md#回执与恢复)。

[开发与测试](https://github.com/howtomakeaname/dsh-skydive/blob/main/CONTRIBUTING.md)　·　[高级配置](docs/configuration.md)　·　[反馈问题](https://github.com/howtomakeaname/dsh-skydive/issues)

## 致谢

感谢 ChatGPT 的 **SkyDive** 和 [Freefall](https://github.com/walidboulanouar/freefall) 为本项目的流式电脑操作设计提供灵感。

## 使用限制

**DSH Skydive 仅供研究与学习，不得用于任何商业用途。** 第三方项目及组件遵循各自的许可条款。
