import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { recordingStats } from './record.js'

export function validateTimeline(data, group, pair) {
  assert.equal(data.group, group)
  assert.equal(data.pair, pair)
  assert.equal(data.target, 100)
  assert.ok(Number.isInteger(data.totalMs) && data.totalMs > 0 && data.totalMs <= 200000)
  assert.equal(typeof data.success, 'boolean')
  if (data.interruption !== undefined) {
    assert.equal(data.interruption, 'locked')
    assert.equal(data.success, false)
  }
  assert.equal(data.frames[0]?.ms, 0)
  assert.equal(data.frames[0]?.score, 0)
  for (const events of [data.frames, data.keys]) {
    let previous = 0
    for (const event of events) {
      assert.ok(Number.isSafeInteger(event.ms) && event.ms >= previous && event.ms < data.totalMs + 10000)
      previous = event.ms
    }
  }
  for (const [index, frame] of data.frames.entries()) {
    assert.ok(frame.file === index || (index > 0 && frame.file === data.frames[index - 1].file))
    assert.ok(Number.isSafeInteger(frame.score) && frame.score >= 0)
  }
  assert.equal(data.hitMs, recordingStats(data).hitMs)
  if (data.success) assert.ok(data.frames.at(-1).score >= data.target)
  for (const k of data.keys) assert.ok(['up', 'left', 'down', 'right'].includes(k.key))
}

// Emit only distinct frames to the concat demuxer. Retain the elapsed time
// of all observations and the quiet tail up to the final model response.
export function concatList({ frames, totalMs }) {
  const lines = ['ffconcat version 1.0']
  let last = frames[0]
  for (const frame of frames) {
    if (frame.ms >= totalMs) break
    if (frame.file === last.file) continue
    if (frame.ms > last.ms) lines.push('file ' + last.file + '.jpg', 'duration ' + (frame.ms - last.ms) / 1000)
    last = frame
  }
  lines.push('file ' + last.file + '.jpg', 'duration ' + (totalMs - last.ms) / 1000, 'file ' + last.file + '.jpg')
  return lines.join('\n') + '\n'
}

function take(dir, group, pair, video) {
  const cwd = join(dir, group + '-' + pair)
  const data = JSON.parse(readFileSync(join(cwd, 'timeline.json'), 'utf8'))
  validateTimeline(data, group, pair)
  const images = {}
  for (const { file } of data.frames) {
    images[file] ??= 'data:image/jpeg;base64,' + readFileSync(join(cwd, file + '.jpg')).toString('base64')
  }
  if (video) {
    writeFileSync(join(cwd, 'frames.ffconcat'), concatList(data))
    execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-n', '-f', 'concat', '-safe', '1', '-i', 'frames.ffconcat',
      '-an', '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-t', String(data.totalMs / 1000),
      '-c:v', 'libx264', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      '../' + group + '-' + pair + '.mp4'], { cwd, stdio: 'inherit' })
  }
  return { ...data, images }
}

export function review(dir, pair, video = false) {
  assert.ok(Number.isInteger(pair) && pair >= 1 && pair <= 6)
  const takes = ['builtin', 'flow'].map(group => take(dir, group, pair, video))
  const icon = readFileSync(new URL('../../icon.svg', import.meta.url), 'base64')
  const template = readFileSync(new URL('./review.html', import.meta.url), 'utf8')
  const html = template.replace('ICON_BASE64', icon).replace('/*TAKES*/', () => JSON.stringify(takes).replaceAll('<', '\\u003c'))
  const file = join(dir, 'review-' + pair + '.html')
  writeFileSync(file, html)
  return file
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error('Expected the take directory printed by the recorder')
  console.log(review(resolve(process.argv[2]), Number(process.argv[3] ?? 1), process.argv.includes('--video')))
}
