# 用 cua_flow 操作窗口：照着例子做

[首页](../../README.md) · [安装](./installation.md) · [参数与指令](../reference/tools.md) · [语音面板](./voice.md)

> **这一页解决一个问题：怎么开口让 DSH 看窗口、填表、点按钮。**
> 不需要背参数。第一次只需要记住三句话：**先看（observe）、再想（preview）、最后才是动手（background）**。

## 0. 先用 60 秒把这几个词认熟

| 你会看到的词 | 人话解释 |
| --- | --- |
| `cua_flow` | DSH 里用来“看窗口、点按钮、输入文字”的工具。你只要用中文说想做什么，模型会替你把请求转成它。 |
| `op` | 这一步想干嘛。`windows` 看窗口、`observe` 看内容、`apply` 改表单、`act` 执行固定步骤、`task` 让模型接着想下一屏。 |
| `app` | 目标应用的名字，例如 `Google Chrome`、`记事本`。写清楚名字，别让工具猜。 |
| `windowId` | 窗口的编号。第一次找窗口时会给你；之后请原样使用，不要自己编。 |
| `preview`（默认） | **只给你看计划，不会真的点。** 第一次先用它。 |
| `background` | 真的要操作了：在后台对这个窗口输入。它仍可能触发 DSH 的审批。 |
| `drive` | 明确需要使用系统级键鼠时才用；它需要你在 DSH 里单独授权。 |
| `until` | 等着看到的“成功文字”。它必须是成功之后才出现的话，**不要**把按钮上已经有的字写进去。 |

**先记住一句：** 应用的按钮、字段名要以你在窗口里**实际看到**的文字为准。本页的 `Projects`、`Owner`、`Save` 只是通用例子；你的窗口也许叫 `Project`、`保存` 或 `Save`，按实际改。

> 你不需要自己写下面的 JSON。那是在展示模型传给 `cua_flow` 的参数长什么样：出问题时你可以看懂它在做什么。平时直接对 DSH 说「用 cua_flow……」就行。

## 1. 第一次操作：先定位，后执行

先找窗口，再让 DSH 看目标窗口，**只看，不点**。

> 用 cua_flow 查看 Projects 的可见窗口，找到项目编辑页。只读取 Owner 字段和保存按钮，先不要修改。

```json
{"op":"windows","app":"Projects"}
```

看到窗口列表后，记住返回的 `windowId`。然后只看这个窗口：

```json
{"op":"observe","app":"Projects","windowId":"42","query":"Owner|Save"}
```

**这一步要检查什么：**

- 如果只有**一个**可见窗口，可以省略 `windowId`。
- 有多个窗口就一定要选一个；把上一步返回的编号原样放进去。
- 后续调用保持**同一个应用选择器**，不要中途把同一个应用换成另一个名字。
- 选择应用可能让 DSH 先向你申请授权，并在后台打开它，这是正常的。
- `query` 用 `|` 分隔文字筛选，只要 `Owner` 和 `Save` 相关的内容。只想看结构时，去掉 `query`。
- 如果结果里有 `axEmpty: true`，说明这个应用没把控件信息交出来；改用截图方式（见 [reference 的“模式与隐私”](../reference/tools.md#模式与隐私)）。

**别急着跳到下一步。** 你能看到 `Owner` 字段和保存按钮，再继续。

## 2. 标签和值都已知：一次 `apply` 改完

> 在 Projects 的项目编辑页把 Owner 改成 Mira，保存一次，核对 Changes saved。只操作这个窗口。

```json
{
  "op": "apply",
  "app": "Projects",
  "windowId": "42",
  "mode": "background",
  "fields": [["Owner", "Mira"]],
  "submit": "Save",
  "until": "Changes saved"
}
```

`apply` 按顺序做这几件事：

1. 如果给了 `menu`、`path`，按菜单路径找到目标对话框；
2. 按 `fields` 一行行填写（`[[字段标题, 要填的值], ...]`）；
3. 按 `enable` / `disable` 勾上或关闭复选框；
4. 每一项都**回读**，值和你要的不一样就停止；
5. 最后点击 `submit` 指定的按钮。

这些字段都能省略：不是每一个表单都需要菜单、复选框或提交按钮。**不要套用“把所有字段都写进来”的模板**，没听到的项就不要传。

> `until` 必须用来只在成功后出现的文字，比如 `Changes saved`。**不要写按钮上本来就有的 `Save`，也不要写你刚填的 `Mira`**——它们不能证明操作成功。如果没有这样的文字，就省略 `until`，检查工具返回的控件树。

### `apply` 的例子：修改书签名字

> 在 Chrome 当前文件夹中只有一个名为“项目草稿”的书签，没有“项目文档”。用一次 apply 把它改名为“项目文档”，保存后核对新名字。

```json
{
  "op": "apply",
  "app": "Google Chrome",
  "mode": "background",
  "menu": "项目草稿",
  "path": ["修改"],
  "fields": [["名称", "项目文档"]],
  "submit": "保存",
  "until": "项目文档"
}
```

Chrome 的菜单和字段名会随语言、版本变化；如果你的菜单叫 `Edit`、字段叫 `Name`，就换成 `Edit` / `Name`。这里只改了名字。需要核对网址时，再次打开修改对话框查看后取消，别乱保存。

### `apply` 的例子：开关项自动保存

> 在 Projects 的偏好设置里，把 Alerts 打开、Sounds 关掉；设置是自动保存的，不要点提交。

```json
{
  "op": "apply",
  "app": "Projects",
  "mode": "background",
  "path": ["Preferences"],
  "enable": ["Alerts"],
  "disable": ["Sounds"],
  "query": "AXCheckBox"
}
```

自动保存的设置不需要 `submit`。如果你不确定目标是不是自动保存，先预览，别猜。

### `apply` 的例子：替换纯文本文档的整行

> 在 LibreOffice 的这份纯文本文档里，把唯一的两行 `Owner: Sam`、`Status: Draft` 改成 `Owner: Mira`、`Status: Ready`。只改这两行，其他行原样保留。

```json
{
  "op": "apply",
  "app": "LibreOffice",
  "mode": "background",
  "replacements": [["Owner: Sam", "Owner: Mira"], ["Status: Draft", "Status: Ready"]]
}
```

**这段只适用于：**

- 目标编辑器把内容暴露为独立的 `AXTextArea` 段落（简单纯文本）；
- 旧行在文档里**完全唯一**，你想整行替换；
- 你确认没有隐藏内容、富文本或格式要保留。

插件会全选、核对选区、只替换完整旧行，粘贴后再核对文本，最后发送保存快捷键。不要拿它去改不认识的富文本。

从 0.3.0 起也可以一次替换一大段：传入一对完整旧文和新文，**逐行必须一个一个对上、行数相同、最多 32 行**，编译后最多 4096 字符。即使按下保存，屏幕上的文字也不能证明文件已落盘——请再打开看一次。

## 3. 步骤明确时：用 `act`

当每个动作都很明确（比如“填这个字段 → 勾这个框 → 按保存”），可以一次说清楚。

**第一次先预览：** 用 `guide` 看控件附近的标记坐标。

```json
{"op":"act","app":"Projects","windowId":"42","mode":"guide","plan":"find 搜索"}
```

核对目标没错后，用 `background` 发完整计划。一行一条指令，JSON 里用 `\n` 换行。

```json
{
  "op": "act",
  "app": "Projects",
  "windowId": "42",
  "mode": "background",
  "plan": "fill Owner = Mira\ncheck Alerts\nfind Save",
  "until": "Changes saved"
}
```

**读计划时看这些：**

- `fill` 填内容，`check` / `uncheck` 勾上或取消，`find` 找唯一匹配并点击它。
- `fill`、`check`、`uncheck` 用**完整标签**。已经满足的状态会自动跳过。
- 有独立回执的固定计划，如果执行前就已经是目标状态，可能不再输入。
- **不要用弹窗出现之前的控件编号去点弹窗**；编号变了就重新看。

## 4. 需要看下一屏：用 `task`

有些任务要展开菜单、换页、滚动后才看到下一步；此时让 `task` 的规划器边看边决定。

```json
{
  "op": "task",
  "app": "Projects",
  "windowId": "42",
  "mode": "background",
  "goal": "展开项目列表，切到已归档视图。不要修改项目。",
  "until": "归档项目列表",
  "rounds": 3
}
```

- `goal` 用一句话说清楚目标与限制（**该做什么、不该做什么**）。
- `rounds` 默认 3，最多 12；每轮都看一次最新的窗口。
- 规划器会用 `refresh` 请求下一轮；界面没动静就停。
- 「向下滚动 3 行」「点击“搜索”」「按下 cmd+t」这类完整短句可以本地解析；更自由的表述可能交给规划模型。
- 模型会看到当前观察和选定窗口的内容；**截图只有你明确要求时才会带上**。更多见[模式与隐私](../reference/tools.md#模式与隐私)。

## 5. 不只是一个字段：表格和批量菜单

### 5.1 只读一张表并做算术

```json
{
  "op": "observe",
  "app": "LibreOffice",
  "table": {
    "latest": ["SKU", "Version"],
    "where": [["State", "open"]],
    "subtract": ["Price", "Cost", "Margin"],
    "above": ["Margin", "0"],
    "sort": ["Margin", "desc"]
  }
}
```

**怎么用：**

1. 先用不带 `table` 的 `observe` 看窗口，记下真实的列名，例如 `SKU`、`Version`、`State`、`Price`、`Cost`。
2. 把列名照抄进 `table`。插件按以下顺序算：按版本去重 → 等值筛选 → 列相减 → 数值筛选 → 排序。
3. 返回 `rows`、`count`、`sums`。数字最多六位小数。
4. 表格必须是**完整可见的纯文本**，列之间有带空格的 `|`、`/` 或 `;`。
5. 不要和 `query`、`vision` 或 `screenOnly` 一起用。

### 5.2 同一组菜单，逐个查看后取消

> 对相同“修改”菜单里的 Alpha、Beta 两个书签，分别打开查看「网址」，然后用“取消”关闭；不要修改任何东西。

```json
{
  "op": "apply",
  "app": "Google Chrome",
  "mode": "background",
  "items": [{"menu": "Alpha"}, {"menu": "Beta"}],
  "path": ["修改"],
  "read": ["网址"],
  "submit": "取消"
}
```

- `read` 放顶层，写每一项都要读的**精确字段名**。
- 关闭按钮只能是「取消」或「Cancel」，不会替你保存。
- 返回的 `completed` 每一项都有 `menu` 和读到的 `collected`。

### 5.3 同一组菜单，逐项修改并核对

```json
{
  "op": "apply",
  "app": "Google Chrome",
  "mode": "background",
  "items": [
    {"menu": "Alpha", "fields": [["名称", "First"]], "until": "First"},
    {"menu": "Beta", "fields": [["名称", "Second"]], "until": "Second"}
  ],
  "path": ["修改"],
  "submit": "保存"
}
```

- 每一行的菜单名、新值、成功后的**独立新标题**都要完整。
- 每次保存后，插件会核对列表是否出现新标题，再处理下一项。
- 一次最多 6 项、总共 32 步。
- 中途停下时先看 `completed`，重新读取列表，**不要重试整个批量**——已经改好的不会自动撤回。

## 6. 做完以后：怎么确认没闯祸？

1. **看最后的界面。** 工具说“已派发”只代表输入送出去了，不代表保存成功。
2. **看回执文字。** `until` 或 `expect` 的文字必须真的出现。
3. **看 `completed`。** 批量操作检查哪些真的完成了。
4. **看到 `repeat-blocked`、`value-mismatch`、`stale` 怎么办？** 别直接重发。先看[回执与恢复](../reference/tools.md#回执与恢复)和当前的窗口内容。
5. **已经生效的操作不能自动撤销。** 所以动删除、支付、发送、覆盖之前，先预览，再确认。

## 7. 接着读哪一页

- 想查每个 op 的完整参数、错误码和指令语法 → [cua_flow 工具参考](../reference/tools.md)
- 想知道窗口为什么点不中 / 怎么调指针动画和皮肤 → [指针与高级配置](../reference/configuration.md)、[流式光标与动效](../architecture/token-flow.md)、[随机光标皮肤](./skins.md)
- 想用本机语音下命令（仅 macOS）→ [语音面板](./voice.md)
- 想用 `shouzhuo-cursor` 给**动画里的假鼠标**加动作 → 看 [SKILL.md](../../SKILL.md) 与 `skills/shouzhuo-cursor/README.md`
