import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(root + file, 'utf8').replace(/\r\n/g, '\n')
const project = 'https://github.com/qq123443/dsh-skydive/'
const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean))

function checkLinks(file, packed) {
  const text = read(file).replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '')
  const links = text.matchAll(/\]\(([^)\s]+)\)|\b(?:src|href)="([^"]+)"/g)
  for (const [, markdown, html] of links) {
    const url = markdown || html
    const [path, anchor] = decodeURI(url).split('#')
    const context = file + ' → ' + url
    let target
    if (path.startsWith(project + 'blob/main/')) {
      target = path.slice((project + 'blob/main/').length)
    } else if (path.startsWith(project + 'actions/workflows/')) {
      target = '.github/' + path.slice((project + 'actions/').length)
    } else if (/^https?:/.test(path)) {
      continue
    } else {
      target = path ? posix.join(posix.dirname(file), path) : file
      if (packed) assert.ok(packed.has(target), 'Not packed: ' + context)
      else assert.ok(tracked.has(target), 'Not tracked: ' + context)
    }
    assert.ok(!target.startsWith('../') && existsSync(root + target), context)
    if (anchor) {
      const headings = [...read(target).matchAll(/^#+ (.+)$/gm)]
      assert.ok(headings.some(([, title]) => title.toLowerCase().replaceAll(' ', '-') === anchor), context)
    }
  }
}

test('guide links, headings and images resolve in the checkout', () => {
  for (const dir of ['', 'docs/']) {
    for (const file of readdirSync(root + dir, { recursive: Boolean(dir) })) {
      // Windows readdir returns nested relative paths with backslashes; Markdown
      // links are always resolved relative to a POSIX-style path.
      const relative = (dir + file).replaceAll('\\', '/')
      if (relative.endsWith('.md')) checkLinks(relative)
    }
  }
})

test('the npm archive contains the DSH bundle and self-contained user guides', t => {
  const cache = mkdtempSync(join(tmpdir(), 'dsh-pack-'))
  t.after(() => rmSync(cache, { recursive: true, force: true }))
  const args = ['pack', '--cache', cache, '--offline', '--dry-run', '--ignore-scripts', '--json']
  // npm is a .cmd shim on Windows. Prefer Node's own CLI entry (no shell,
  // no quoting); fall back to the platform command when that layout differs.
  const cli = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
  const [archive] = JSON.parse(existsSync(cli)
    ? execFileSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' })
    : execFileSync('npm', args, { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' }))
  const packed = new Set(archive.files.map(entry => entry.path))
  const manifest = JSON.parse(read('package.json'))
  for (const file of [manifest.main, manifest.icon, manifest.dsh.bundle.patch, 'src/ptc.js', 'SKILL.md',
    'locale/en.json', 'locale/zh.json', 'profiles/pointer-macos.yml', 'README.md', 'BENCHMARK.md',
    'docs/README.en.md', 'docs/INVARIANTS.md', 'docs/windows-benchmark.json', 'docs/windows-harness.mjs']) {
    assert.ok(packed.has(posix.normalize(file)), file)
  }
  for (const file of packed) {
    assert.doesNotMatch(file, /^(?:test\/|bench\/|\.local\/|\.github\/)/)
    if (file.endsWith('.md')) checkLinks(file, packed)
  }
})

test('the published Windows benchmark JSON supports every summary row', () => {
  const rows = JSON.parse(read('docs/windows-benchmark.json'))
  assert.equal(rows.length, 12)
  const median = values => [...values].sort((a, b) => a - b)[1]
  const expected = {
    'now/false': [4201.03, 4200.68, 2036.79, 2040.81, 456.10, 6, 13, 11],
    'now/true': [3249.44, 3249.16, 1100.13, 2037.64, 477.60, 3, 10, 1],
    'until/false': [4169.93, 4169.60, 2038.85, 2025.16, 452.49, 6, 13, 11],
    'until/true': [4176.60, 4176.35, 2040.86, 2029.30, 453.99, 6, 13, 1],
  }
  for (const kind of ['now', 'until']) {
    for (const opt of [false, true]) {
      const group = rows.filter(row => row.kind === kind && row.opt === opt)
      assert.equal(group.length, 3)
      const observed = [
        median(group.map(row => row.wall)), median(group.map(row => row.metrics.totalMs)),
        median(group.map(row => row.metrics.observeMs)), median(group.map(row => row.metrics.inputMs)),
        median(group.map(row => row.metrics.firstInputMs)), median(group.map(row => row.metrics.reads)),
        median(group.map(row => row.metrics.calls)), median(group.map(row => row.programs)),
      ]
      assert.deepEqual(observed, expected[kind + '/' + opt])
      for (const row of group) {
        assert.equal(row.status, kind === 'now' ? 'dispatched' : 'matched')
        assert.equal(row.title, 'Skydive Form Lab [saved]')
        assert.equal(row.receipt, 'Saved: Name=Alice | Email=alice@example.com | Owner=Lee | Urgent=on | Notify=off')
        assert.equal(row.metrics.dispatched, 5)
        assert.equal(row.cuaCalls, row.metrics.calls)
      }
    }
  }
})

test('published hot-path claims follow the final samples, cooling costs and control runs', () => {
  const hot = JSON.parse(read('docs/hotpath-cache-benchmark.json'))
  const cold = JSON.parse(read('docs/hotpath-cold-benchmark.json'))
  assert.equal(hot.rows, 1200)
  assert.equal(hot.rounds, 51)
  assert.equal(hot.iterationsPerSample, 100)
  assert.equal(hot.cases.length, 4)
  assert.equal(hot.schemaVersion, 2)
  for (const item of hot.cases) {
    assert.equal(item.minRatio, Math.min(...item.baselineSamplesNs) / Math.min(...item.candidateSamplesNs), item.name)
    assert.equal(item.medianReductionPct, (1 - item.candidateNsPerCall / item.baselineNsPerCall) * 100, item.name)
    assert.ok(item.candidateNsPerCall > 0 && item.baselineNsPerCall > 0)
    assert.equal(item.minRatioReductionPct, (1 - 1 / item.minRatio) * 100, item.name)
    assert.equal('speedup' in item || 'reductionPct' in item, false, 'ambiguous legacy fields must stay out of v2')
  }
  const raw = hot.cases.find(item => item.name === 'summarize raw UIA tree (1200 rows)')
  const ax = hot.cases.find(item => item.name === 'summarize already-normalized AX tree (1200 rows)')
  assert.ok(Math.abs(raw.minRatio - 1321.23415765) < 0.01)
  assert.ok(Math.abs(raw.medianReductionPct - 99.8956879) < 0.0001)
  assert.ok(Math.abs(ax.minRatio - 1141.72205438) < 0.01)
  assert.ok(Math.abs(ax.medianReductionPct - 99.879072) < 0.0001)
  assert.ok(raw.candidateNsPerCall < raw.baselineNsPerCall / 100)
  for (const item of hot.cases.filter(item => item.name.startsWith('normalizeTree'))) {
    assert.ok(item.minRatio > 0.95 && item.minRatio < 1.05, 'unchanged control must stay near 1×: ' + item.name)
    assert.ok(Math.abs(item.medianReductionPct) < 3, 'unchanged control median must stay near zero: ' + item.name)
  }
  assert.equal(cold.rowsPerTree, 800)
  assert.equal(cold.cases.length, 2)
  assert.equal(cold.schemaVersion, 2)
  const miss = cold.cases.find(item => item.name.includes('cache miss every call'))
  const churn = cold.cases.find(item => item.name.includes('every frame metadata differs'))
  assert.ok(Math.abs(miss.medianReductionPct - 3.7101513) < 0.0001)
  assert.ok(Math.abs(miss.minRatio - 0.9970975) < 0.00001, 'cold-miss minima ratio must stay near one')
  assert.ok(churn.minRatio > 20 && churn.candidateNsPerCall < churn.baselineNsPerCall / 4)
  assert.ok(Math.abs(churn.medianReductionPct - 81.1342786) < 0.0001)
  for (const item of [miss, churn]) {
    assert.equal(item.medianReductionPct, (1 - item.candidateNsPerCall / item.baselineNsPerCall) * 100, item.name)
    assert.equal(item.minRatio, Math.min(...item.baselineSamplesNs) / Math.min(...item.candidateSamplesNs), item.name)
  }
  for (const file of ['docs/hotpath-cache.md', 'BENCHMARK.md', 'README.md', 'docs/README.en.md', 'BUGS.md']) {
    const prose = read(file)
    assert.equal(prose.includes('37.34'), false, 'stale hot-path claim in ' + file)
    for (const value of ['1,862,680', '1,943', '99.90%', '1,321.23', '3.71%']) {
      assert.ok(prose.includes(value), file + ' must publish the final measured value ' + value)
    }
  }
  for (const file of ['docs/hotpath-cache.md', 'BENCHMARK.md']) {
    const prose = read(file)
    for (const value of ['1,571,185', '1,900', '99.88%', '1,141.72', '981,317', '944,908', '799,333', '150,800', '81.13%']) {
      assert.ok(prose.includes(value), file + ' must publish the final measured value ' + value)
    }
  }
  assert.ok(read('docs/hotpath-cache.md').includes('内部槽在首次写入前为空'))
  assert.ok(read('README.md').includes('**201 / 201 通过**') && read('docs/README.en.md').includes('**201 / 201 automated tests passing**'))
})
