import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

const baselineDir = process.argv[2]
const candidateDir = process.argv[3]
const output = process.argv[4]
const load = async dir => ({
  surface: await import(pathToFileURL(join(dir, 'surface.js')).href),
  windows: await import(pathToFileURL(join(dir, 'windows.js')).href),
})
const old = await load(baselineDir)
const next = await load(candidateDir)
const roles = ['Button', 'Text', 'Edit', 'Document', 'Other', 'Pane', 'Header', 'Hyperlink',
  'CheckBox', 'TabItem', 'TreeItem', 'CustomControl', 'Window', 'AXButton']
const rows = []
for (let i = 0; i < 1200; i++) {
  const role = roles[i % roles.length]
  const indent = '  '.repeat(i % 6)
  const value = role === 'CheckBox' ? ` = "${i % 2 ? 'false' : 'true'}"` : ''
  const title = role === 'Text' ? `Value ${i} — Item name [saved]` : `Control ${i} — field label`
  rows.push(`${indent}- [42/${100000 + i}] ${role} "${title}"${value} patterns=["ScrollItem"]`)
}
const rawTree = rows.join('\n')
const axTree = old.windows.normalizeTree(rawTree)
const state = {
  appHandle: 'benchmark-app', windowId: '723432', focusedWindowId: '723432',
  tree: rawTree, truncated: false, hasUnreadableElements: false,
  windows: [{ windowId: '723432', bounds: { x: 0, y: 0, width: 1426, height: 778 } }],
}
const expected = old.surface.summarize(state)
const actual = next.surface.summarize(state)
if (JSON.stringify([...expected.elements]) !== JSON.stringify([...actual.elements]) ||
    expected.tree !== actual.tree || expected.axControls !== actual.axControls ||
    expected.secureFocus !== actual.secureFocus || expected.axEmpty !== actual.axEmpty ||
    expected.incomplete !== actual.incomplete || expected.bounds !== actual.bounds ||
    expected.onScreen !== actual.onScreen || expected.frame !== actual.frame) {
  throw new Error('baseline and candidate summarize outputs differ')
}
if (old.windows.normalizeTree(rawTree) !== next.windows.normalizeTree(rawTree) ||
    old.windows.normalizeTree(axTree) !== next.windows.normalizeTree(axTree)) {
  throw new Error('baseline and candidate normalize outputs differ')
}
const cases = [
  { name: 'summarize raw UIA tree (1200 rows)', run: (impl) => impl.surface.summarize(state).frame.length },
  { name: 'summarize already-normalized AX tree (1200 rows)', run: (impl) => impl.surface.summarize({ ...state, tree: axTree }).frame.length },
  { name: 'normalizeTree raw UIA rows (1200 rows)', run: (impl) => impl.windows.normalizeTree(rawTree).length },
  { name: 'normalizeTree already-normalized AX rows (1200 rows)', run: (impl) => impl.windows.normalizeTree(axTree).length },
]
const median = xs => { const a = [...xs].sort((x, y) => x - y); return (a[Math.floor((a.length - 1) / 2)] + a[Math.ceil((a.length - 1) / 2)]) / 2 }
const result = { schemaVersion: 2, node: process.version, rows: rows.length, chars: rawTree.length, rounds: 51,
  iterationsPerSample: 100, clock: 'performance.now (wall ms -> ns/call), forced major GC before every sample',
  aggregate: 'minRatio and medianReductionPct are separate, explicitly named statistics', cases: [] }
let checksum = 0
for (const item of cases) {
  for (let i = 0; i < 80; i++) { item.run(old); item.run(next) }
  const a = []; const b = []; const ratios = []
  for (let round = 0; round < result.rounds; round++) {
    const order = round % 2 ? [['next', next, b], ['old', old, a]] : [['old', old, a], ['next', next, b]]
    let base; let cand
    for (const [which, impl, dst] of order) {
      global.gc?.()
      const start = performance.now()
      for (let i = 0; i < result.iterationsPerSample; i++) checksum += item.run(impl)
      const ns = (performance.now() - start) * 1e6 / result.iterationsPerSample
      dst.push(ns)
      if (which === 'old') base = ns; else cand = ns
    }
    ratios.push(base / cand)
  }
  const baselineNs = median(a); const candidateNs = median(b)
  const minRatio = Math.min(...a) / Math.min(...b)
  const quantile = (xs, q) => [...xs].sort((x, y) => x - y)[Math.floor((xs.length - 1) * q)]
  result.cases.push({ name: item.name, baselineNsPerCall: baselineNs, candidateNsPerCall: candidateNs,
    medianReductionPct: (1 - candidateNs / baselineNs) * 100, minRatio,
    minRatioReductionPct: (1 - 1 / minRatio) * 100, pairedRatios: ratios,
    baselineIqrNs: [quantile(a, .25), quantile(a, .75)], candidateIqrNs: [quantile(b, .25), quantile(b, .75)],
    baselineMinNs: Math.min(...a), candidateMinNs: Math.min(...b),
    baselineSamplesNs: a, candidateSamplesNs: b })
}
result.checksum = checksum
writeFileSync(output, JSON.stringify(result, null, 2) + '\n')
for (const c of result.cases) console.log(`${c.name}: median ${c.baselineNsPerCall.toFixed(0)} -> ${c.candidateNsPerCall.toFixed(0)} ns (${c.medianReductionPct.toFixed(2)}% change); best ${c.baselineMinNs.toFixed(0)} -> ${c.candidateMinNs.toFixed(0)} ns; min ratio ${c.minRatio.toFixed(3)}x`)
