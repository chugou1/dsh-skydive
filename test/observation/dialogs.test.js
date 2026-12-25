import test from 'node:test'
import assert from 'node:assert/strict'
import { run, validate } from '../../src/runtime/run.js'
import { compile } from '../../src/planner/workflow.js'
import { fixture, output, finish } from '../helpers/fixture.js'

const base = { op: 'apply', app: 'Demo', mode: 'background', path: ['修改'], timeoutMs: 2 }
const items = ['Alpha', 'Beta', 'Gamma'].map((name, i) => ({ menu: name, until: 'New ' + i,
  fields: [['名称', 'New ' + i], ['网址', 'target/' + i]] }))
const write = { ...base, items, submit: '保存' }
const read = { ...base, items: items.map(({ menu }) => ({ menu })), read: ['网址'], submit: '取消' }
const execute = (d, args) => run(compile(args), d, new AbortController().signal)

function desktop({ stuck, changed, command = '修改(E)' } = {}) {
  const d = fixture(), call = d.call
  const records = items.map(({ menu }, i) => [menu, 'source/' + i])
  let active, edited, iteration = 0
  const button = i => 50 + iteration * 10 + i
  d.opened = []
  d.closed = []
  const list = () => records.map(([name], i) => '- [r' + i + '] AXRow "' + name +
    '"\n  - [' + button(i) + '] AXPopUpButton "显示可对“' + name + '”执行的更多操作"').join('\n')
  const form = () => '- [17] AXTextField expanded=false valueWritable=true selectionWritable=true "名称" = "' + edited[0] +
    '"\n- [23] AXTextField expanded=false valueWritable=true selectionWritable=true "网址" = "' + edited[1] +
    '"\n- [26] AXButton "取消"\n- [29] AXButton "保存"'
  d.tree = list()
  d.call = async (method, params, signal) => {
    const id = Number(params.elementId)
    if (method === 'invoke') {
      if (id >= 50) {
        active = id - button(0)
        assert.ok(records[active])
        d.opened.push(active)
        d.tree = '- [12] AXMenuItem expanded=false "' + command + '"'
      } else if (id === 12) {
        edited = records[active].slice()
        d.tree = form()
      } else {
        assert.ok(id === 26 || id === 29)
        d.closed.push(id)
        if (active !== stuck) {
          if (id === 29) records[active] = edited
          iteration++
          d.tree = list()
        }
      }
    }
    if (method === 'setValue') {
      edited[id === 17 ? 0 : 1] = params.value
      if (active === changed && id === 23) edited[0] = 'Reset'
      d.tree = form()
    }
    return call(method, params, signal)
  }
  return d
}

test('three edits rebind changing menu IDs, check both fields and wait for every new list row', async () => {
  const d = desktop()
  const r = await execute(d, write)
  assert.equal(r.status, 'matched')
  assert.deepEqual(r.completed.map(row => row.menu), items.map(x => x.menu))
  assert.deepEqual(d.opened, [0, 1, 2])
  assert.deepEqual(d.closed, [29, 29, 29])
  assert.equal(r.metrics.dispatched, 15)
  assert.ok(items.every(x => r.tree.includes(x.until)))
})

test('inspection collects exact labeled text per item and cancels without editing', async () => {
  const d = desktop()
  const r = await execute(d, read)
  assert.deepEqual(r.completed, items.map(({ menu }, i) => ({ menu, collected: [['网址', 'source/' + i]] })))
  assert.equal(r.status, 'matched')
  assert.deepEqual(d.closed, [26, 26, 26])
  assert.ok(!d.calls.some(c => c.method === 'setValue'))
  assert.ok(!JSON.stringify([r.trace, r.metrics]).includes('source/'))
})

test('an unclosed dialog stops the batch and gives no credit for an editable field echo', async () => {
  for (const args of [read, write]) {
    const d = desktop({ stuck: 1 })
    const r = await execute(d, args)
    assert.equal(r.status, 'unverified')
    assert.deepEqual(r.completed.map(x => x.menu), ['Alpha'])
    assert.deepEqual(d.opened, [0, 1])
  }
})

test('invalid or ambiguous requests fail before any input', async () => {
  for (const args of [{ ...read, submit: 'Save' }, { ...write, read: ['网址'] }, { ...write, until: 'X' },
    { ...write, items: [items[0], items[0]] }, { ...read, items: [{ menu: 'X\nkey cmd+s' }] },
    { ...write, items: [{ ...items[0], fields: [] }] }, { ...read, items: Array(7).fill({ menu: 'Beta' }) },
    { ...write, items: [items[0], { ...items[1], until: 'Gamma' }] },
    { ...read, items: [{ menu: 'Beta' }, { menu: 'missing' }] }]) {
    const d = desktop()
    await assert.rejects(async () => execute(d, args))
    assert.deepEqual(d.opened, [])
  }
  assert.throws(() => validate({ op: 'act', app: 'Demo', plan: 'read-field Name' }))
  assert.throws(() => validate({ op: 'act', app: 'Demo', plan: 'menu A\nfind Edit\nread-field Name\nend-dialog ["Save",null]' }))
})

test('stop on a lookalike menu command, a field reset, or a missing exact submit button', async () => {
  const d = desktop({ command: '修改并发布' })
  await assert.rejects(execute(d, write), /exact menu/)
  assert.deepEqual(d.closed, [])
  const other = desktop({ changed: 0 })
  assert.equal((await execute(other, write)).status, 'value-mismatch')
  assert.deepEqual(other.closed, [])
  const single = fixture()
  single.tree = '- [1] AXButton "Save and publish"'
  await assert.rejects(execute(single, { ...base, path: [], submit: 'Save' }), /exact save/)
  assert.ok(!single.calls.some(c => c.method === 'invoke'))
})

test('omitting mode previews deferred dialog operations without opening any menu', async () => {
  const d = desktop()
  const r = await execute(d, { ...write, mode: undefined })
  assert.equal(r.status, 'preview')
  assert.equal(r.trace.length, 15)
  assert.ok(r.trace[1].deferred)
  assert.deepEqual(d.opened, [])
})

test('refresh after a verified field edit plus a navigation uses the post-navigation view', async () => {
  const d = fixture(), call = d.call
  d.tree = '- [1] AXTextField valueWritable=true "Name" = "A"\n- [2] AXButton "Next"'
  d.call = async (method, params, signal) => {
    if (method === 'setValue') d.tree = d.tree.replace('"A"', '"B"')
    if (method === 'invoke') d.tree = '- [3] AXButton "Final"'
    return call(method, params, signal)
  }
  let n = 0
  d.plan = async function* ({ observation }) {
    if (++n === 1) yield output('fill Name = B\nfind Next\nrefresh\n')
    else { assert.match(observation.tree, /Final/); yield output('done\n') }
    yield finish
  }
  await execute(d, { op: 'task', app: 'Demo', goal: 'Continue', mode: 'background' })
  assert.equal(n, 2)
})
