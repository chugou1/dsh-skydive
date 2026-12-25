import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { normalizeRow, normalizeTree } from '../../src/observation/windows.js'
import { summarize, surfaceCacheStats } from '../../src/observation/surface.js'
import { visibleParagraphs } from '../../src/observation/paragraphs.js'
import { command } from '../../src/planner/commands.js'
import { describe, hasListItem } from '../../src/observation/controls.js'

const raw = [
  '- [42/723432] Window "Skydive Form Lab [saved]" patterns=["Transform", "Window"]',
  '  - [42/330030] Other automationId="330030"',
  '    - [42/1902524] Text "Name" automationId="1902524"',
  '    - [42/526454] Edit valueWritable=true selectionWritable=true "Name" = "Alice" automationId="NameBox" selection=[0,0] patterns=["Value", "Text"]',
  '    - [42/854430] CheckBox "Urgent" = "true" automationId="854430" patterns=["Toggle"]',
  '    - [42/264472] CheckBox "Notify" = "false" automationId="264472" patterns=["Toggle"]',
  '    - [42/5244750] Button "Save" automationId="5244750" patterns=["Invoke"]',
  '  - [4/723432/0] Other "TitleBar" automationId="TitleBar"',
  '    - [1/723432/472844459] MenuBar "System"',
  '      - [1/723432/472844459/0] MenuItem "System"',
].join('\n')

test('Windows UI Automation roles normalize to the engine AX dialect without changing IDs', () => {
  const normalized = normalizeTree(raw)
  const rows = normalized.split('\n')
  assert.match(rows[0], /\[42\/723432\] AXWindow "Skydive Form Lab \[saved\]"/)
  assert.match(rows[1], /\[42\/330030\] AXGroup automationId="330030"/)
  assert.match(rows[2], /\[42\/1902524\] AXStaticText "Name"/)
  assert.match(rows[3], /\[42\/526454\] AXTextField valueWritable=true/)
  assert.match(rows[4], /AXCheckBox "Urgent" = "1"/)
  assert.match(rows[5], /AXCheckBox "Notify" = "0"/)
  assert.match(rows[6], /AXButton "Save"/)
  assert.match(rows[7], /AXGroup "TitleBar"/)
  assert.match(rows[8], /AXMenuBar "System"/)
  assert.match(rows[9], /AXMenuItem "System"/)
  assert.equal(normalizeTree(normalized), normalized)
})

test('normalization preserves AX rows and literal text-field values', () => {
  const ax = '  - [42/1] AXTextField "Name" = "true"'
  assert.equal(normalizeRow(ax), ax)
  const literal = '  - [42/2] Edit valueWritable=true "Name" = "true"'
  assert.equal(normalizeRow(literal), '  - [42/2] AXTextField valueWritable=true "Name" = "true"')
  assert.equal(normalizeTree(''), '')
  assert.equal(normalizeTree(null), null)
})

test('Windows rows retain slash IDs and become actionable after summarization', () => {
  const view = summarize({
    appHandle: 'h', windowId: '723432', focusedWindowId: '723432', tree: raw,
    truncated: false, hasUnreadableElements: false,
    windows: [{ windowId: '723432', bounds: { x: 0, y: 0, width: 100, height: 100 } }],
  })
  assert.equal(view.incomplete, false)
  assert.equal(view.secureFocus, false)
  assert.equal(view.elements.get('42/526454').includes('"Alice"'), true)
  assert.equal(describe(view.elements.get('42/526454')).id, '42/526454')
  assert.equal(describe(view.elements.get('42/526454')).name, 'Name')
  assert.deepEqual(command('invoke 42/17061640/5'), { op: 'invoke', id: '42/17061640/5' })
  assert.deepEqual(command('click [42/17061640/5]'), { op: 'click', id: '42/17061640/5' })
})

test('Windows text areas remain readable as paragraphs with slash IDs', () => {
  const tree = normalizeTree([
    '- [42/1] Document valueWritable=true = "Alpha" selection=[0,5]',
    '- [42/2] Document valueWritable=true = "Beta" selection=[0,4]',
  ].join('\n'))
  assert.deepEqual(visibleParagraphs({ tree, incomplete: false, secureFocus: false }), ['Alpha', 'Beta'])
})

test('list-item detection accepts Windows tab and tree item roles', () => {
  assert.equal(hasListItem({ tree: '- [42/1] AXTabItem "Overview"' }, 'Overview'), true)
  assert.equal(hasListItem({ tree: '- [42/2] AXTreeItem "Documents"' }, 'Documents'), true)
  assert.equal(hasListItem({ tree: '- [42/3] AXButton "Overview"' }, 'Overview'), false)
})

test('generated UIA rows normalize to one stable AX dialect row without changing ID or title', () => {
  const roles = ['Window', 'Text', 'Edit', 'Document', 'Other', 'Pane', 'Header', 'Hyperlink',
    'PasswordBox', 'PopUpButton', 'Button', 'CheckBox', 'TabItem', 'TreeItem', 'CustomControl']
  for (let i = 0; i < roles.length; i++) {
    const id = `42/${i + 7}/nested-${i}`
    const title = `Field ${i} — untouched copy`
    const value = roles[i] === 'CheckBox' ? ` = "${i % 2 ? 'false' : 'true'}"` : ''
    const row = `- [${id}] ${roles[i]} "${title}"${value}`
    const once = normalizeRow(row)
    assert.equal(normalizeRow(once), once, once)
    assert.ok(once.startsWith(`- [${id}] AX`), once)
    assert.ok(once.includes(`"${title}"`), once)
    assert.ok(!/\] (?:Window|Text|Edit|Document|Other|Pane|Header|Hyperlink|PasswordBox|PopUpButton|Button|CheckBox|TabItem|TreeItem|CustomControl)(?=\s)/.test(once), once)
  }
})

const cacheState = (tree = raw) => ({
  appHandle: 'cache-app', windowId: '723432', focusedWindowId: '723432', tree,
  truncated: false, hasUnreadableElements: false,
  windows: [{ windowId: '723432', bounds: { x: 10, y: 20, width: 500, height: 400 } }],
})

const frameOf = (state, view, image) => createHash('sha256').update(JSON.stringify([
  state.appHandle, state.windowId, state.focusedWindowId,
  state.windows.find(window => window.windowId === state.windowId)?.bounds,
  state.truncated, state.hasUnreadableElements, view.tree,
  image?.attachment?.attachmentId ?? image?.attachmentId,
])).digest('hex').slice(0, 24)

test('repeated identical trees keep every summary field and frame deterministic', () => {
  const state = cacheState()
  const first = summarize(state)
  const second = summarize({ ...state, snapshotId: 'reading-2' })
  const cached = summarize(state)
  assert.equal(first.frame, second.frame)
  assert.equal(first.frame, cached.frame)
  assert.equal(first.frame, frameOf(state, first))
  assert.equal(first.tree, second.tree)
  assert.equal(first.snapshotId, undefined)
  assert.equal(second.snapshotId, 'reading-2')
  for (const key of ['axControls', 'axEmpty', 'secureFocus', 'incomplete', 'onScreen']) assert.equal(first[key], second[key], key)
  assert.deepEqual([...first.elements], [...second.elements])
})

test('a caller mutating an elements Map cannot poison the cached analysis', () => {
  const state = cacheState()
  const first = summarize(state)
  first.elements.clear()
  first.elements.set('fake', 'poison')
  first.tree = 'mutated'
  const second = summarize(state)
  assert.equal(second.elements.has('fake'), false)
  assert.ok(second.elements.get('42/526454').includes('"Alice"'))
  assert.ok(second.tree.startsWith('- [42/723432] AXWindow'))
})

test('cached elements are lazy copy-on-write Maps with isolated reads, writes and iteration', () => {
  const state = cacheState(raw + '\n- [42/777777] Button "COW probe"')
  summarize(state)
  summarize(state) // second read admits the tree to the cache
  const first = summarize(state).elements
  const second = summarize(state).elements
  assert.ok(first instanceof Map)
  assert.ok(second instanceof Map)
  assert.notEqual(first, second)
  assert.deepEqual([...first], [...second])
  assert.deepEqual([...first.keys()], [...second.keys()])
  assert.deepEqual([...first.values()], [...second.values()])
  assert.deepEqual([...new Map(first)], [...second])
  let seen = 0
  let receiver
  first.forEach((row, id, map) => { seen++; receiver = map; assert.equal(row, second.get(id)) })
  assert.equal(seen, first.size)
  assert.equal(receiver, first)

  const key = [...first.keys()][0]
  assert.equal(first.set('only-first', 'private'), first)
  assert.equal(first.get('only-first'), 'private')
  assert.equal(first.has('only-first'), true)
  assert.equal(second.has('only-first'), false)
  assert.equal(first.delete(key), true)
  assert.equal(first.has(key), false)
  assert.equal(first.delete(key), false)
  assert.equal(second.has(key), true)
  assert.equal(summarize(state).elements.has(key), true)

  second.set('only-second', 'private')
  assert.equal(summarize(state).elements.has('only-second'), false)
  first.clear()
  assert.equal(first.size, 0)
  assert.equal(second.has('only-second'), true)
  assert.ok(second.has(key))
  assert.equal(first.delete(key), false)
  assert.equal(first.set('after-clear', 'fresh'), first)
  assert.deepEqual([...first], [['after-clear', 'fresh']])
  assert.equal(summarize(state).elements.has('after-clear'), false)
})

test('the lazy Map view is deterministic at its normal read and write interface', () => {
  const state = cacheState(raw + '\n- [42/777778] Button "COW interface probe"')
  summarize(state)
  const one = summarize(state).elements
  const two = summarize(state).elements
  assert.equal(Object.prototype.toString.call(one), '[object Map]')
  assert.equal(one.size, two.size)
  assert.equal(one.get('42/777778'), '- [42/777778] AXButton "COW interface probe"')
  assert.equal(one.has('missing'), false)
  assert.deepEqual(Array.from(one), Array.from(two.entries()))
  assert.deepEqual([...one.keys()], Array.from(two, ([id]) => id))
  const returned = one.delete('42/777778')
  assert.equal(returned, true)
  assert.equal(two.get('42/777778'), '- [42/777778] AXButton "COW interface probe"')
  assert.equal(summarize(state).elements.get('42/777778'), two.get('42/777778'))
})

test('forEach visits callback mutations like a populated native Map, without leaking them', () => {
  const state = cacheState(raw + '\n- [42/777779] Button "forEach probe"')
  summarize(state)
  const peer = summarize(state).elements
  const original = [...peer]
  const [first, pending, removed] = peer.keys()
  const view = summarize(state).elements
  const seen = []
  let changed = false
  view.forEach((row, id, receiver) => {
    assert.equal(receiver, view)
    seen.push([id, row])
    if (!changed) {
      changed = true
      view.delete(first) // removing the visited entry must not skip its successor
      view.set(pending, 'updated-pending')
      view.delete(removed) // a pending deletion must suppress the old value
      view.set('added-during-iteration', 'new-value') // additions are visited at the end
    }
  })
  // Native Map.forEach keeps entries already visited even if the callback later deletes them.
  // Deletions only suppress entries that have not been reached yet.
  const expected = original.filter(([id], index) => index === 0 || id !== removed)
    .map(([id, row]) => [id, id === pending ? 'updated-pending' : row])
  expected.push(['added-during-iteration', 'new-value'])
  assert.deepEqual(seen, expected)
  assert.equal(view.has(first), false)
  assert.equal(view.get(pending), 'updated-pending')
  assert.equal(view.has('added-during-iteration'), true)
  assert.deepEqual([...peer], original)
  assert.deepEqual([...summarize(state).elements], original)
})

test('cached frames change with every frame-material field and a one-off image', () => {
  const state = cacheState()
  const frames = new Set()
  for (const changed of [
    state,
    { ...state, appHandle: 'other-app' },
    { ...state, windowId: 'other' },
    { ...state, focusedWindowId: 'other' },
    { ...state, windows: [{ windowId: state.windowId, bounds: { x: 0, y: 0, width: 501, height: 400 } }] },
    { ...state, truncated: true },
    { ...state, hasUnreadableElements: true },
  ]) {
    const view = summarize(changed)
    frames.add(view.frame)
    assert.equal(view.frame, frameOf(changed, view))
  }
  assert.equal(frames.size, 7)
  const withImage = { attachmentId: 'image-1' }
  assert.equal(summarize(state, withImage).frame, frameOf(state, summarize(state), withImage))
})

test('the tree and frame caches stay bounded and never retain marked secure trees', () => {
  for (let i = 0; i < 20; i++) {
    const tree = raw.replace('Skydive Form Lab', `Cache Lab ${i}`)
    const once = summarize(cacheState(tree))
    once.elements.set('poison-before-admission', 'must not survive')
    summarize(cacheState(tree))
  }
  assert.ok(surfaceCacheStats().trees <= 8)
  assert.ok(surfaceCacheStats().retainedTrees <= 9)
  const state = cacheState()
  for (let i = 0; i < 50; i++) summarize({ ...state, focusedWindowId: `focus-${i}` })
  assert.ok(surfaceCacheStats().maxFrames <= 32)
  assert.ok(surfaceCacheStats().maxFrames > 0)
  const before = surfaceCacheStats().trees
  const secret = raw + '\n  - [42/999] PasswordBox "Password" = "must-not-enter-cache"'
  const view = summarize(cacheState(secret))
  assert.equal(view.tree.includes('must-not-enter-cache'), false)
  assert.equal(surfaceCacheStats().trees, before)
})
