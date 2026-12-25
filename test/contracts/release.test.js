import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { command } from '../../src/planner/commands.js'
import { validate } from '../../src/runtime/run.js'
import { validateVoice } from '../../src/voice/session.js'
import { compile } from '../../src/planner/workflow.js'
import { name } from '../../src/plugin.js'

const root = new URL('../../', import.meta.url)
// A Windows checkout may convert LF to CRLF; the published files keep LF.
const read = file => readFileSync(new URL(file, root), 'utf8').replace(/\r\n/g, '\n')

test('package identity, DSH patch and install instructions agree', () => {
  const manifest = JSON.parse(read('package.json'))
  assert.equal(manifest.name, name)
  assert.equal(manifest.version, '0.9.0')
  assert.equal(manifest.author, 'chugou1')
  assert.equal(manifest.repository.url, 'git+https://github.com/chugou1/dsh-skydive.git')
  assert.equal(manifest.homepage, 'https://github.com/chugou1/dsh-skydive#readme')
  assert.equal(manifest.bugs.url, 'https://github.com/chugou1/dsh-skydive/issues')
  assert.ok(manifest.files.includes('CHANGELOG.md'))
  assert.ok(read('CHANGELOG.md').includes('## ' + manifest.version))
  assert.ok(read(manifest.dsh.bundle.patch).includes('name: ' + name))
  assert.ok(!existsSync(new URL('bench/', root)))
  assert.deepEqual(Object.keys(manifest.scripts), ['test', 'prepack'])
  for (const file of ['README.md', 'docs/README.en.md', 'docs/guides/installation.md']) {
    const text = read(file)
    assert.ok(text.includes('github:qq123443/dsh-skydive'), file)
    for (const profile of ['desktop', 'web']) {
      assert.ok(text.includes(`dsh plugin --profile ${profile} add github:qq123443/dsh-skydive`), file + ' → ' + profile)
    }
  }
  assert.ok(read('docs/guides/installation.md').includes(manifest.version))
  assert.ok(read('README.md').includes(`**${manifest.version}**`), 'README.md current version')
  assert.ok(read('README.md').includes(`确认插件是 ${manifest.version}`), 'README.md troubleshooting version')
  assert.ok(read('docs/README.en.md').includes(`**${manifest.version}**`), 'English current version')
  assert.ok(read('docs/README.en.md').includes(`confirm version ${manifest.version}`), 'English troubleshooting version')
  for (const file of ['docs/reference/tools.md', 'docs/guides/skins.md']) {
    assert.ok(read(file).includes(manifest.version), file + ' current version')
  }
  assert.ok(!JSON.stringify(manifest).includes('qq123443'), 'manifest navigation metadata must use the canonical account')
  for (const file of ['CONTRIBUTING.md', 'docs/architecture/INVARIANTS.md']) {
    assert.ok(!read(file).includes('github.com/qq123443/'), file + ' canonical links')
  }
})

test('licences and package metadata state the project boundaries', () => {
  const manifest = JSON.parse(read('package.json'))
  const licence = read('LICENSE')
  const notice = read('NOTICE.md')
  assert.equal(manifest.license, 'SEE LICENSE IN NOTICE.md')
  assert.ok(licence.startsWith('MIT License — applies only to the original contributions identified in NOTICE.md.'))
  assert.ok(licence.includes('Copyright (c) 2026 chugou1 and the original contributors'))
  assert.ok(licence.includes('Permission is hereby granted, free of charge'))
  assert.ok(licence.includes('THE SOFTWARE IS PROVIDED "AS IS"'))
  assert.ok(notice.includes('根 MIT 不覆盖这些部分'))
  assert.ok(notice.includes('仅供研究与学习，不得用于任何商业用途'))
  assert.ok(notice.includes('[assets/skins](./assets/skins/ATTRIBUTION.md)'))
  for (const file of ['src/client.js', 'src/runtime/inline.js', 'src/runtime/mission.js', 'src/observation/windows.js',
    'test/contracts/client.test.js', 'test/runtime/mission-properties.test.js', 'test/runtime/mission.test.js', 'test/observation/windows.test.js']) {
    assert.ok(notice.includes('`' + file + '`'), file + ' must be in the scoped licence list')
  }
  assert.ok(notice.includes('GuoKe'))
  for (const entry of ['LICENSE', 'NOTICE.md', 'assets']) assert.ok(manifest.files.includes(entry), entry)
  assert.ok(read('skills/shouzhuo-cursor/LICENSE').includes('MIT License'))
})

test('retired third-party skins are absent from the current client', () => {
  const client = read('src/client.js')
  assert.ok(!client.includes('data:image/webp;base64,'))
  assert.ok(!client.includes('const OUTER_D =') && !client.includes('const INNER_D ='))
  for (const retired of ['daqiao', 'daji-xindong', 'daji-matcha', 'xiaoqiao-swan', 'xiaoqiao-puppy', 'dolia']) {
    assert.ok(!new RegExp("id=\\\\?" + retired + "[,'\\\"]").test(client), retired)
  }
  const attribution = read('assets/skins/ATTRIBUTION.md')
  assert.ok(attribution.includes('CC BY 4.0'))
  assert.ok(attribution.includes('https://creativecommons.org/licenses/by/4.0/'))
  assert.ok(attribution.includes('Copyright 2026 chugou1'))
})

test('multiline examples and individual command samples match the public grammar', () => {
  const docs = [
    'README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'benchmarks/README.md',
    ...['docs', 'benchmarks'].flatMap(dir => readdirSync(new URL(dir + '/', root), { recursive: true })
      .map(file => dir + '/' + file.replaceAll('\\', '/')).filter(file => file.endsWith('.md'))),
  ]
  const covered = new Set()
  for (const path of docs) {
    for (const [, body] of read(path).matchAll(/^```json\n([\s\S]*?)\n```$/gm)) {
      const args = JSON.parse(body)
      assert.doesNotThrow(() => {
        if (args.op === 'voice') validateVoice(args)
        else validate(compile(args))
      }, path + ' ' + body)
      covered.add(args.op)
    }
  }
  for (const op of ['windows', 'observe', 'watch', 'act', 'apply', 'task', 'history', 'voice']) {
    assert.ok(covered.has(op), 'Missing example for ' + op)
  }
  const samples = read('docs/reference/tools.md').match(/^```text\n([\s\S]*?)\n```$/m)
  assert.ok(samples)
  for (const line of samples[1].split('\n')) assert.doesNotThrow(() => command(line), line)
})
