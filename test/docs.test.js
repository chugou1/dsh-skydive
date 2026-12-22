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
