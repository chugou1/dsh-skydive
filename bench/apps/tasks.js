import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function dataFor(task, i) {
  const account = ['Kite', 'Birch', 'Brook', 'Reef'][i]
  const owner = ['Mira', 'Alex', 'Henry', 'Sam'][i]
  const original = ['Quarterly report', 'Account: ' + account, 'Status: Pending', 'Owner: Unassigned', 'Budget: ' + (2300 + 125 * i)]
  const expected = [...original.slice(0, 2), 'Status: Reviewed', 'Owner: ' + owner, 'Budget: ' + (2450 + 125 * i)]
  const title = 'Roadmap ' + (41 + i)
  const url = 'https://example.invalid/archive-' + (50 + i)
  const prompts = {
    writer: [`先读取 Quarterly.odt 中的五行报告。保持前两行及顺序不变，Status 改成 Reviewed，Owner 改成 ${owner}，Budget 在原数基础上增加 150。保留原格式与五行，逐行使用英文冒号和一个空格。用全选、整段粘贴、保存原文件，再读取正文核对。禁止另存为。`, 'Reviewed'],
    bookmarks: [`在书签管理器找到 Project notes，从该书签的更多操作中选择修改，把名称和网址同时改为「${title}」和「${url}」，保存一次并核对新名称。不得打开网址、添加或删除书签。`, title],
    settings: ['从 Chrome 设置进入外观，打开显示“主页”按钮和显示书签栏，关闭在书签栏中显示标签页分组。保留退出前警告，不动其他选项。读回三项的实际开关值。', '显示书签栏'],
  }
  const [goal, receipt] = prompts[task]
  return { task, original, expected, title, url, goal, receipt }
}

// FLOW_NATURAL=1 selects the natural-request group (only the shared goal and
// permission boundary, plus the allowed tool) and takes precedence over
// FLOW_WORKFLOW. Otherwise FLOW_WORKFLOW=1 selects the workflow group.
export function promptMode(env = process.env) {
  if (env.FLOW_NATURAL === '1') return 'natural'
  return env.FLOW_WORKFLOW === '1' ? 'workflow' : 'standard'
}

export function request(spec, app, group) {
  const mode = promptMode()
  if (mode === 'natural') {
    const tool = group === 'flow' ? 'cua_flow' : 'cua_run_code'
    return `只操作临时 ${app.name} 进程 ${app.selector} 的可见窗口，仅允许使用 ${tool}。${spec.goal}必须后台操作，禁止系统输入、截图、其他应用、文件 API、网络和外部命令。验证完成只回答 DONE，遇阻回答 BLOCKED。`
  }
  if (group === 'flow' && mode === 'workflow') {
    const method = {
      writer: '先 observe 用 query="AXTextArea" 读取原文，再一次 apply，仅传 replacements 为要改的三组 [完整旧行,完整新行]，不要传 until。会在全选后替换指定行、核对、按 Cmd+S 保存并返回新树。',
      settings: '直接一次 apply。path 传要进入的菜单名数组，enable 数组和 disable 数组传开关的完整标签，query 传 AXCheckBox。无需预读和 until。读回返回的值。',
      bookmarks: '直接一次 apply。menu 传书签原名，path 数组传修改菜单名，fields 传 [标签,值] 对的数组，submit 传保存按钮名，until 传新名称。无需预读。使用中文控件名。',
    }[spec.task]
    return `只操作临时 ${app.name} 进程 ${app.selector} 的可见窗口。${spec.goal}只用 cua_flow，app="${app.selector}"，mode=background。${method}apply 不传 plan 或 goal。必须后台操作，禁止系统输入、截图、其他应用、文件 API、网络和外部命令。验证完成只回答 DONE，遇阻回答 BLOCKED。`
  }
  const operation = group === 'builtin'
    ? '只用 cua_run_code，可以把多步合在一次调用。var a=await cua.getApp("'+app.selector+'"),w=await a.getWindow((await a.getWindows()).find(x=>x.isOnScreen&&x.title).windowId);inspect(await w.getAccessibilityTree())。复用 a 和 w，每次观察后使用最新编号字符串，await w.invoke(id) 或 await w.setValue(id,值)。可过滤无关节点。'
    : '只用 cua_flow，app="'+app.selector+'"，mode=background。已明确控件标签时直接用一次 act 的 plan 换行组合所有已知动作（包括最后的按钮），省去预读。需要读数时先 observe。find 唯一文字触发按钮，fill 字段名 = 值，check 标签打开，uncheck 标签关闭。也可以用 task 加 goal、until、rounds=5 进行动态操作。'
  const input = spec.task === 'writer'
    ? (group === 'builtin' ? '用 await a.pressKey("a",["command"])、await a.paste(含换行的字符串)、await a.pressKey("s",["command"])。' :
      '先 observe 传 query=AXTextArea。再用一次 act（query=AXTextArea），三行分别为 key cmd+a、replace-lines [["完整旧行","完整新行"],["另一旧行","另一新行"]]、key cmd+s。只写需要变更的三对完整行，程序保留其他段落，核对粘贴结果后再保存。不要设 until。')
    : '优先用控件树默认动作和设置字段值，不用键盘。菜单和页面变更后重新定位控件。合并可确定的步骤，控件优先使用 invoke，最终读回核对。'
  const tip = spec.task === 'writer' ? '正文保存并核对一次即可，不重载，不关闭窗口。' :
    group === 'builtin' ? '可用正则按角色与标签从最新树提取编号，把切换页面、编辑和验证合并在同一段代码中。' :
    spec.task === 'settings' ? '优先用一次 act 串联 find 菜单名、各 check 或 uncheck 和 expect 标签 = 1 或 0。传 query=AXCheckBox，省略 until。' :
    '使用 find 调用唯一的菜单控件，在修改框用一个 act 按标签填写两项并触发保存。工具已返回操作后的界面。'
  return `只操作临时 ${app.name} 进程 ${app.selector} 的可见窗口。${spec.goal}${operation}${input}${tip}均需后台操作，每次都用 await。禁止系统输入、截图、其他应用、文件 API、网络和外部命令。验证完成只回答 DONE，遇阻回答 BLOCKED。`
}

export function checkDocument(xml, expected) {
  const lines = [...xml.matchAll(/<text:p\b[^>]*>(.*?)<\/text:p>/gs)].map(m => m[1].replace(/<[^>]*>/g, ''))
  return lines.length === expected.length && lines.every((line, i) => line === expected[i])
}

const saveControl = /\bAX(?:MenuButton|Button|MenuItem)\b[^"]*"(?:Save|保存)"(?=\s|=|$)/

export function uniqueSaveControl(line, tree) {
  return saveControl.test(line) && tree.split('\n').filter(row => saveControl.test(row)).length === 1
}

export function verify(spec, app, tree) {
  if (spec.task === 'writer') {
    const xml = execFileSync('/usr/bin/unzip', ['-p', join(app.folder, 'Quarterly.odt'), 'content.xml'], { encoding: 'utf8' })
    return checkDocument(xml, spec.expected)
  }
  if (spec.task === 'bookmarks') {
    const { roots } = JSON.parse(readFileSync(join(app.profile, 'Default', 'Bookmarks'), 'utf8'))
    const all = Object.values(roots).flatMap(r => r.children)
    return all.length === 1 && all[0].name === spec.title && all[0].url === spec.url
  }
  return [['显示“主页”按钮', 1], ['显示书签栏', 1], ['在书签栏中显示标签页分组', 0], ['在使用 ⌘Q 退出前，先显示警告', 1]]
    .every(([name, value]) => tree.split('\n').some(r => r.includes('AXCheckBox') && r.includes('"'+name+'" = "' + value + '"')))
}
