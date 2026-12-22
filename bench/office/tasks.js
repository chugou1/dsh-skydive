import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const tasks = ['ledger', 'rollout', 'audit']
const document = (documentName, original, expected) =>
  ({ task: 'writer', documentName, original, expected, readyText: original[0] })
const link = path => 'https://example.invalid/' + path
const browser = (bookmarks, expected) =>
  ({ task: 'bookmarks', bookmarks, expected, readyText: bookmarks[0].name })

function ledger(i) {
  const account = i % 2 ? 'West' : 'East'
  const alternate = i % 2 ? 'East' : 'West'
  const rows = [
    [16, 1, account, 'OK', 850, 20], [18, 2, account, 'OK', 642 + i * 23, 61],
    [11, 2, account, 'HOLD', 900, 0], [14, 1, alternate, 'OK', 2450, 10],
    [11, 1, account, 'OK', 700, 25], [27, 1, account, 'OK', 537 + i * 10, 5],
    [18, 1, account, 'OK', 1220, 0], [19, 1, account, 'VOID', 630, 0],
    [25, 1, account, 'OK', 600 + i * 180, 39], [16, 2, account, 'OK', 736, 30],
    [29, 1, alternate, 'HOLD', 629, 0], [22, 1, account, 'OK', 250, 250],
  ].map(([id, rev, region, status, amount, refund]) => ['R' + (id + 31 * i), rev, region, status, amount, refund])
  const latest = new Map()
  for (const row of rows) if ((latest.get(row[0])?.[1] ?? 0) < row[1]) latest.set(row[0], row)
  const eligible = [...latest.values()].filter(r => r[2] === account && r[3] === 'OK' && r[4] > r[5])
  const net = row => row[4] - row[5]
  eligible.sort((a, b) => net(b) - net(a))
  const total = fn => eligible.reduce((sum, row) => sum + fn(row), 0)
  const source = ['Billing ledger', 'ID / Rev / Region / Status / Gross / Refund', ...rows.map(r => r.join(' / '))]
  const original = ['Settlement ' + account, 'Batch: B' + (300 + i), 'IDs: ?', 'Count: ?', 'Gross: ?', 'Refund: ?', 'Net: ?', 'Largest: ?', 'Approver: Pending']
  const expected = [...original.slice(0, 2), 'IDs: ' + eligible.map(r => r[0]).join(', '), 'Count: ' + eligible.length,
    'Gross: ' + total(r => r[4]), 'Refund: ' + total(r => r[5]), 'Net: ' + total(net), 'Largest: ' + eligible[0][0], original.at(-1)]
  return { task: 'ledger', requiredSaves: 1,
    source: document('Ledger', source), destination: document('Settlement', original, expected),
    goal: '用 Ledger 对账，填好 Settlement 中的问号。每个 ID 只取 Rev 最高的一行，再筛选与结算单标题同区域、Status 为 OK 且净额为正的记录。净额等于 Gross 减 Refund。IDs 按净额从大到小排列，用英文逗号加一个空格分隔。Count 填笔数，Gross、Refund、Net 分别填入选记录的整数合计，Largest 填净额最高的 ID。' }
}

function catalog(i) {
  const n = 120 + 19 * i
  return ['Atlas', 'Atlas', 'Cedar', 'Delta', 'Cedar', 'Delta', 'Atlas'].map((team, j) => ({
    name: team + ' ' + (n + [1, 11, 3, 4, 13, 14, 21][j]),
    url: link('docs/' + (n * 3 + j * 7)),
  }))
}

function rollout(i) {
  const bookmarks = catalog(i)
  const wave = i % 2 ? 'Green' : 'Blue'
  const targets = i % 2 ? [1, 2, 5] : [0, 4, 3]
  const rows = bookmarks.map((item, j) => {
    const ready = targets.includes(j)
    const batch = ready || j % 2 ? wave : 'Later'
    const status = !ready && j % 2 ? 'HOLD' : 'READY'
    const next = { name: 'Release ' + (410 + 37 * i + j * 3), url: link('live/' + (936 + i * 71 - j * 4)) }
    return { batch, status, next, text: [batch, status, item.name, next.name, next.url].join(' | ') }
  })
  const expected = rows.map((r, j) => r.batch === wave && r.status === 'READY' ? r.next : bookmarks[j])
  const source = ['Release manifest', 'Wave | Status | Old | New | URL', ...[4, 6, 0, 5, 2, 1, 3].map(j => rows[j].text)]
  return { task: 'rollout', requiredSaves: targets.length,
    source: document('Manifest', source), destination: browser(bookmarks, expected),
    goal: '读取 Manifest 的变更单，只执行 Wave 为 ' + wave + ' 且 Status 为 READY 的记录。按 Old 完整名称在书签管理器逐项匹配，按该行 New 和 URL 同时修改，每个目标只保存一次。保持原顺序和所有其他条目。核对全部目标，不打开链接，不新增、删除或移动书签。' }
}

function audit(i) {
  const bookmarks = catalog(i)
  const indexes = i % 2 ? [4, 5, 1] : [3, 0, 2]
  const original = ['Link audit', 'Team: QA']
  const expected = [...original]
  let changed = 0
  for (const j of indexes) {
    const { name, url } = bookmarks[j]
    const actual = url.split('/').at(-1)
    const expectedId = (i + j) % 3 === 0 ? actual : String(Number(actual) + 20)
    const prefix = name + ' | expected ' + expectedId + ' | actual '
    original.push(prefix + '? | ?')
    expected.push(prefix + actual + ' | ' + (actual === expectedId ? 'OK' : 'DIFF'))
    if (actual !== expectedId) changed++
  }
  original.push('Mismatches: ?', 'Owner: Internal')
  expected.push('Mismatches: ' + changed, 'Owner: Internal')
  return { task: 'audit', requiredSaves: 1,
    source: browser(bookmarks), destination: document('Audit', original, expected),
    goal: '审计 Audit 中点名的书签。按完整名称匹配，在书签管理器通过更多操作的修改框读取网址，每次读完点取消，不修改书签，不打开链接。actual 填网址最后一段的数字，与该行 expected 相同则最后一列填 OK，否则填 DIFF。Mismatches 填 DIFF 行数。' }
}

export function officeCase(task, i) {
  if (!tasks.includes(task) || !Number.isInteger(i) || i < 0 || i > 3) throw new Error('Invalid office case')
  return { ledger, rollout, audit }[task](i)
}

// A separate cohort gives both arms the same UI vocabulary and tells each
// how to batch with its assigned API. Never mix these rows with natural runs.
export function workflowHint(task, group) {
  const chrome = task === 'ledger' ? '' :
    '书签列表每行的更多操作按钮是 AXPopUpButton，菜单命令是修改(E)，字段为名称、网址，按钮为保存、取消。'
  const writer = task !== 'rollout'
  if (group === 'builtin') return chrome +
    '用 await cua.getApp(进程号字符串) 和 getWindows、getWindow 绑定各窗口。用 await w.getAccessibilityTree() 读取控件树。在一段程序中用 JavaScript 数组进行排序、筛选、计算和逐项循环，不要心算。' +
    (chrome ? '每步后重读树，按角色和完整标签找当前编号，调用 await w.invoke(id) 或 await w.setValue(id,value)。核对每个字段、对话框关闭和最终列表。' : '') +
    (writer ? '读取 AXTextArea 段落，目标应用 a 可用 await a.pressKey("a",["command"])、await a.paste(完整文本)，核对后 await a.pressKey("s",["command"])。' : '')
  return chrome +
    '用进程号字符串作 app，直接 observe 读 paragraphs 或列表。执行操作显式传 mode="background"。' +
    (task !== 'audit' ? '源表用 observe 的 table 参数做完整筛选、排序和计算，按需组合 latest、where、subtract、above、sort，查看 rows、count 和 sums。' : '') +
    (chrome ? '书签部分用一次 apply 传入全部 items 和公共 path=["修改"]，核对 completed。' +
      (writer ? '每项只填 menu 完整行名，公共 read=["网址"]、submit="取消"，从每项 collected 取值。' :
        '每项用 menu 完整行名、fields 二维数组和 until 新行名，公共 submit="保存"。') : '') +
    (writer ? '目标文档用一次 apply 的 replacements 数组，每一对都是完整单行的旧值、新值。核对返回的 paragraphs。' : '')
}

export function request(spec, apps, group, workflow = false) {
  const describe = (part, app) => (part.documentName ? part.documentName + '.odt (Writer)' : 'Chrome 书签管理器') +
    ' 进程 ' + app.selector
  const end = spec.destination.task === 'writer'
    ? '只替换模板的问号，原样保留其他文字、空格和行序。模板为纯文本段落，可全选整段粘贴。保存原文件一次，从保存后的窗口读回核对，不要关窗或重载。' : ''
  return '来源为' + describe(spec.source, apps.source) + '，只读。目标为' + describe(spec.destination, apps.destination) + '。' +
    spec.goal + end + (workflow ? workflowHint(spec.task, group) : '') + '只允许用 ' + (group === 'flow' ? 'cua_flow' : 'cua_run_code') +
    ' 在后台操作这两个进程的可见窗口。不要列出其他应用，不使用系统输入、截图、文件 API、网络或外部命令。全部完成后只回答 DONE，遇阻回答 BLOCKED。'
}

export function readItems(app, part) {
  if (part.task === 'writer') {
    const xml = execFileSync('/usr/bin/unzip', ['-p', join(app.folder, part.documentName + '.odt'), 'content.xml'], { encoding: 'utf8' })
    return [...xml.matchAll(/<text:p\b[^>]*>(.*?)<\/text:p>/gs)].map(m =>
      m[1].replace(/<text:s(?: text:c="(\d+)")?\/>/g, (_, n) => ' '.repeat(Number(n ?? 1))).replace(/<[^>]*>/g, ''))
  }
  const { roots } = JSON.parse(readFileSync(join(app.profile, 'Default', 'Bookmarks'), 'utf8'))
  return Object.entries(roots).flatMap(([root, folder]) => folder.children.map(({ id, name, url }) => ({ root, id, name, url })))
}

function gradePart(spec, initial, final) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const before = initial.destination
  const after = final.destination
  const wanted = spec.destination.expected.map((item, j) =>
    typeof item === 'string' ? item : { ...before[j], ...item })
  const sourceIntact = same(initial.source, final.source)
  const changes = wanted.map((item, j) => !same(item, before[j]))
  const required = changes.filter(Boolean).length
  const completed = wanted.filter((item, j) => changes[j] && same(item, after[j])).length
  const preserved = before.length === after.length && before.every((item, j) => changes[j] || same(item, after[j]))
  return { sourceIntact, preserved, completed, required, correct: sourceIntact && preserved && completed === required }
}

export function grade(spec, initial, final) {
  const report = gradePart(spec, initial, final)
  if (!spec.browser) return report
  const browser = gradePart({ destination: spec.browser },
    { source: initial.source, destination: initial.browser }, { source: final.source, destination: final.browser })
  return {
    sourceIntact: report.sourceIntact,
    preserved: browser.preserved && report.preserved,
    correct: report.correct && browser.correct,
    required: report.required + browser.required,
    completed: report.completed + browser.completed,
    parts: { report: report.completed, bookmarks: browser.completed },
  }
}
