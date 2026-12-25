import { performance } from 'node:perf_hooks'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

const [baselineDir, candidateDir, output] = process.argv.slice(2)
const load = async dir => ({
  surface: await import(pathToFileURL(join(dir, 'surface.js')).href),
  windows: await import(pathToFileURL(join(dir, 'windows.js')).href),
})
const old = await load(baselineDir)
const next = await load(candidateDir)
const roles = ['Button', 'Text', 'Edit', 'Document', 'Other', 'Pane', 'Header', 'Hyperlink',
  'CheckBox', 'TabItem', 'TreeItem', 'CustomControl', 'Window', 'AXButton']
function makeTree(serial, count = 800) {
  const rows = []
  for (let i = 0; i < count; i++) {
    const role = roles[i % roles.length]
    const value = role === 'CheckBox' ? ` = "${i % 2 ? 'false' : 'true'}"` : ''
    rows.push(`${'  '.repeat(i % 6)}- [42/${100000 + i}] ${role} "Control ${i}, capture ${serial}"${value} patterns=["ScrollItem"]`)
  }
  return rows.join('\n')
}
const mkState = (tree, serial = 0) => ({
  appHandle: 'benchmark-app', windowId: '723432', focusedWindowId: '723432', snapshotId: `s${serial}`,
  tree, truncated: false, hasUnreadableElements: false,
  windows: [{ windowId: '723432', bounds: { x: 0, y: 0, width: 1426, height: 778 } }],
})
const fields = ['frame', 'tree', 'axControls', 'axEmpty', 'secureFocus', 'incomplete', 'onScreen', 'bounds', 'snapshotId', 'focused']
const same = (a, b) => fields.every(k => JSON.stringify(a[k]) === JSON.stringify(b[k])) &&
  JSON.stringify([...a.elements]) === JSON.stringify([...b.elements])
for (let i = 0; i < 16; i++) {
  const state = mkState(makeTree(i))
  if (!same(old.surface.summarize(state), next.surface.summarize(state))) throw new Error('cold outputs differ')
}
const median = xs => { const a = [...xs].sort((x, y) => x - y); return (a[Math.floor((a.length - 1) / 2)] + a[Math.ceil((a.length - 1) / 2)]) / 2 }
const result = { schemaVersion: 2, node: process.version, rowsPerTree: 800, iterationsPerSample: 12, rounds: 31,
  clock: 'performance.now wall ms -> ns/call; forced major GC before each sample', cases: [] }

async function pairedCase(name, prepare, invoke) {
  const ctx = await prepare()
  for (let i = 0; i < 24; i++) { invoke(old, ctx, i); invoke(next, ctx, i) }
  const a = []; const b = []
  for (let round = 0; round < result.rounds; round++) {
    const order = round % 2 ? [['candidate', next, b], ['baseline', old, a]] : [['baseline', old, a], ['candidate', next, b]]
    for (const [which, impl, dst] of order) {
      global.gc?.()
      const start = performance.now()
      for (let i = 0; i < result.iterationsPerSample; i++) invoke(impl, ctx, i, round)
      dst.push((performance.now() - start) * 1e6 / result.iterationsPerSample)
      if (which === 'candidate') ctx.tail = performance.now()
    }
  }
  const baselineMin = Math.min(...a); const candidateMin = Math.min(...b); const minRatio = baselineMin / candidateMin
  result.cases.push({ name, baselineNsPerCall: median(a), candidateNsPerCall: median(b),
    baselineMinNs: baselineMin, candidateMinNs: candidateMin,
    medianReductionPct: (1 - median(b) / median(a)) * 100, minRatio,
    minRatioReductionPct: (1 - 1 / minRatio) * 100, baselineSamplesNs: a, candidateSamplesNs: b })
  if (ctx.tail === undefined) throw new Error('benchmark did not run')
}

await pairedCase('cold distinct raw UIA trees (cache miss every call)', async () => {
  const trees = Array.from({ length: 600 }, (_, i) => makeTree(1000 + i))
  return { trees, cursor: 0 }
}, (impl, ctx, i, round = 0) => {
  const serial = (round * result.iterationsPerSample + i) % ctx.trees.length
  impl.surface.summarize(mkState(ctx.trees[serial], serial))
})

await pairedCase('raw tree cache hit while every frame metadata differs', async () => ({ tree: makeTree(5000) }), (impl, ctx, i, round = 0) => {
  impl.surface.summarize({ ...mkState(ctx.tree, round * 1000 + i), focusedWindowId: `focus-${round}-${i}` })
})

result.interpretation = 'Only the pure summarize function on synthetic trees. These are not end-to-end GUI timings or a 100x claim.'
writeFileSync(output, JSON.stringify(result, null, 2) + '\n')
for (const c of result.cases) console.log(`${c.name}: median ${c.baselineNsPerCall.toFixed(0)} -> ${c.candidateNsPerCall.toFixed(0)} ns (${c.medianReductionPct.toFixed(2)}% change); best ${c.baselineMinNs.toFixed(0)} -> ${c.candidateMinNs.toFixed(0)} ns; min ratio ${c.minRatio.toFixed(3)}x`)
