import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, relative, resolve, sep } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const src = resolve(root, 'src')
const posix = value => value.split(sep).join('/')

function filesUnder(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = resolve(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
}

const sources = filesUnder(src).filter(file => file.endsWith('.js'))
const edges = new Map()
for (const file of sources) {
  const text = readFileSync(file, 'utf8')
  const targets = []
  for (const [, spec] of text.matchAll(/(?:from\s+|import\s*\(\s*)['"](\.[^'"]+)['"]/g)) {
    const target = resolve(dirname(file), spec)
    assert.ok(existsSync(target) && statSync(target).isFile(), `${posix(relative(root, file))} → ${spec}`)
    targets.push(target)
  }
  for (const [, spec] of text.matchAll(/new URL\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g)) {
    assert.ok(existsSync(resolve(dirname(file), spec)), `${posix(relative(root, file))} → ${spec}`)
  }
  edges.set(file, targets)
}

test('the layered source graph points inward and has no static cycles', () => {
  const allowed = {
    '': new Set(['planner', 'observation', 'runtime', 'voice']),
    planner: new Set(['planner']),
    observation: new Set(['observation']),
    runtime: new Set(['planner', 'observation', 'runtime']),
    voice: new Set(['runtime', 'voice']),
  }
  for (const [file, targets] of edges) {
    const from = posix(relative(src, file))
    const layer = from.includes('/') ? from.split('/')[0] : ''
    for (const target of targets) {
      const to = posix(relative(src, target))
      const targetLayer = to.includes('/') ? to.split('/')[0] : ''
      assert.ok(allowed[layer]?.has(targetLayer), `${from} must not depend on ${to}`)
      if (targetLayer === '') assert.ok(!from.includes('/'), `${from} must not depend on entrypoint ${to}`)
    }
  }
  const visiting = new Set()
  const visited = new Set()
  const visit = file => {
    assert.ok(!visiting.has(file), 'static cycle through ' + posix(relative(src, file)))
    if (visited.has(file)) return
    visiting.add(file)
    for (const target of edges.get(file) ?? []) visit(target)
    visiting.delete(file)
    visited.add(file)
  }
  for (const file of sources) visit(file)
})

test('source, tests, docs and evidence keep one predictable location', () => {
  const entries = dir => readdirSync(dir).sort()
  assert.deepEqual(entries(resolve(root, 'src')), ['client.js', 'observation', 'planner', 'plugin.js', 'runtime', 'voice'])
  assert.deepEqual(entries(resolve(root, 'test')), ['contracts', 'helpers', 'observation', 'planner', 'runtime'])
  assert.deepEqual(entries(resolve(root, 'docs')), ['README.en.md', 'README.md', 'architecture', 'engineering', 'evidence', 'guides', 'reference'])
  for (const layer of ['planner', 'observation', 'runtime']) {
    for (const file of filesUnder(resolve(src, layer))) assert.equal(extname(file), '.js', 'source layer must contain JavaScript only: ' + file)
    for (const file of filesUnder(resolve(root, 'test', layer))) assert.ok(file.endsWith('.test.js'), 'tests mirror a source layer: ' + file)
  }
  for (const file of ['ARCHITECTURE.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'SKILL.md', 'NOTICE.md',
    'benchmarks/README.md', 'benchmarks/hotpath-bench.mjs', 'benchmarks/task-read-benchmark.mjs',
    'docs/guides/installation.md', 'docs/reference/tools.md', 'docs/architecture/INVARIANTS.md',
    'docs/engineering/BUGS.md', 'formal/MissionSA.tla', 'assets/icon.svg']) {
    assert.ok(existsSync(resolve(root, file)), file)
  }
  for (const file of ['BENCHMARK.md', 'BUGS.md', 'icon.svg', 'src/commands.js', 'src/run.js',
    'test/run.test.js', 'docs/installation.md', 'docs/reference.md', 'docs/hotpath-cache.md']) {
    assert.equal(existsSync(resolve(root, file)), false, 'retired path must stay absent: ' + file)
  }
})
