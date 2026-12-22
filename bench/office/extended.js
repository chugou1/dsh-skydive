// Three independent application profiles. The expected document is only used by the grader.
export const extendedTasks = ['handover', 'inventory']
const writer = (documentName, original, expected) =>
  ({ task: 'writer', documentName, original, expected, readyText: original[0] })

export function extendedCase(task, i) {
  if (!extendedTasks.includes(task) || !Number.isInteger(i) || i < 0 || i > 3) throw new Error('Invalid extended trial')
  const change = task === 'handover'
  const teams = ['Atlas', 'Atlas', 'Cedar', 'Delta', 'Cedar', 'Delta', 'Atlas', 'Delta']
  const bookmarks = teams.map((team, j) => ({
    name: team + ' ' + (120 + 30 * i + [1, 11, 3, 4, 13, 14, 21, 24][j]),
    url: 'https://example.invalid/docs/' + (300 + 110 * i + [27, 91, 63, 17, 52, 38, 77, 85][j]),
  }))
  const order = i % 2 ? [2, 1, 3, 7, 4, 5, 0, 6] : [5, 0, 3, 2, 6, 4, 1, 7]
  const chosen = order.filter((_, j) => !(change ? [1, 3, 4, 7] : [1, 4]).includes(j))
  const items = bookmarks.map((b, j) => {
    const old = Number(b.url.split('/').at(-1))
    const id = 952 + i * 70 - 7 * j
    const next = { name: 'Release ' + (400 + 43 * i + 3 * j), url: 'https://example.invalid/live/' + id }
    const expected = old + ((j + i) % 3 ? 0 : 12)
    return { ...b, old, next, id, expected, active: chosen.includes(j) }
  })
  const list = order.map(j => items[j])
  const wave = i % 2 ? 'Green' : 'Blue'
  const source = change
    ? ['Release manifest', 'Wave | State | Old | New | URL', ...list.map((r, j) =>
      [r.active || j % 2 ? wave : 'Later', !r.active && j % 2 ? 'HOLD' : 'READY', r.name, r.next.name, r.next.url].join(' | '))]
    : ['Reference list', 'Item | State | Expected', ...list.map(r =>
      [r.name, r.active ? 'CHECK' : 'SKIP', r.expected].join(' | '))]
  const original = [change ? 'Handover' : 'Inventory', 'Batch: ' + (90 + i)]
  const expected = [...original]
  let count = 0
  for (const j of [...chosen].reverse()) {
    const r = items[j]
    original.push(r.name + ' | ? | ?')
    expected.push(r.name + ' | ' + r.old + ' | ' + (change ? r.id : r.old === r.expected ? 'OK' : 'DIFF'))
    if (change || r.old !== r.expected) count++
  }
  const label = change ? 'Updated' : 'Mismatches'
  original.push(label + ': ?', 'Owner: QA')
  expected.push(label + ': ' + count, 'Owner: QA')
  const goal = change
    ? '只迁移 Wave 为 ' + wave + ' 且 State 为 READY 的书签。先从 Chrome 逐项读取并记住原网址，查看后取消。按变更单同时修改名称和网址，每个目标只保存一次。按旧名称匹配交接单，两个问号依次填原网址和新网址末段的数字，Updated 填实际修改条数。核对新名称。'
    : '只核查清单中 State 为 CHECK 的书签。逐个打开修改框读取网址并取消，不要保存或更改书签。按完整名称匹配报告，第一个问号填网址末段的数字，第二个填与清单 Expected 一致时的 OK 或不一致时的 DIFF。Mismatches 填 DIFF 的总数。'
  return {
    task, goal, requiredSaves: change ? chosen.length + 1 : 1,
    source: writer('Manifest', source),
    browser: { task: 'bookmarks', bookmarks, readyText: bookmarks[0].name, writable: change,
      expected: items.map((r, j) => change && r.active ? r.next : bookmarks[j]) },
    destination: writer('Report', original, expected),
  }
}

export function extendedRequest(spec, apps, group) {
  return '只读清单 Manifest.odt (Writer) 进程 ' + apps.source.selector + '，Chrome 书签管理器进程 ' +
    apps.browser.selector + '，报告 Report.odt (Writer) 进程 ' + apps.destination.selector + '。' + spec.goal +
    '只能修改指定内容，保留所有其他条目和顺序，不打开网址。报告为纯文本段落，只填问号，保持空格和行序，可全选粘贴，保存原文件一次并读回核对。' +
    '只允许用 ' + (group === 'flow' ? 'cua_flow' : 'cua_run_code') +
    ' 在后台操作这三个进程的可见窗口。不使用系统输入、截图、文件 API、网络或外部命令。不列举其他应用。全部完成只回答 DONE，遇阻回答 BLOCKED。'
}
