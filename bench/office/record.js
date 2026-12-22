// Out-of-band macOS capture. The agent receives no frames or process access.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { closeApp } from '../apps/desktop.js'

export function timeline(events, origin, totalMs) {
  const frames = events.map(({ at, file }) => ({ ms: Math.max(0, Math.round(at - origin)), file }))
  if (!frames.length || frames[0].ms !== 0) throw new Error('Missing opening frame')
  return frames.filter((item, i) => item.ms <= totalMs && (item.ms > 0 || frames[i + 1]?.ms !== 0))
}

export async function startRecording(directory, targets, spec, row) {
  const root = join(directory, [spec.task, row.pair, row.group].join('-'))
  mkdirSync(root)
  const jobs = []
  let stopping
  const stop = () => {
    stopping ??= Promise.all(jobs.map(async ({ child, done }) => {
      child.stdin.end()
      const timer = setTimeout(() => closeApp(child).catch(() => {}), 3500)
      try { await done } finally { clearTimeout(timer) }
    }))
    return stopping
  }
  try {
    for (const [side, app] of Object.entries(targets)) {
      const folder = join(root, side)
      mkdirSync(folder)
      const key = spec[side].documentName ?? 'bookmarks'
      const child = spawn(join(directory, 'capture'), [app.selector, key, folder], { stdio: ['pipe', 'pipe', 'ignore'] })
      child.stdin.on('error', () => {})
      const frames = []
      const done = once(child, 'close').then(([code]) => code === 0, () => false)
      const lines = createInterface({ input: child.stdout })
      lines.on('line', value => {
        if (value === String(frames.length)) frames.push({ at: performance.now(), file: frames.length })
      })
      jobs.push({ side, frames, child, done })
      const signal = AbortSignal.timeout(10000)
      const ready = await Promise.race([once(lines, 'line', { signal }).then(() => true), done.then(() => false)])
      if (!ready || !frames.length) throw new Error('No isolated ' + key + ' capture. Check window title and Screen Recording permission.')
    }
  } catch (err) {
    await stop()
    throw err
  }
  return {
    stop,
    async finish(origin) {
      await stop()
      const windows = {}
      for (const { side, frames, done } of jobs) {
        if (!await done) throw new Error('Window capture ended unexpectedly')
        windows[side] = timeline(frames, origin, row.totalMs)
      }
      writeFileSync(join(root, 'timeline.json'), JSON.stringify({ ...row, windows }), { flag: 'wx' })
    },
  }
}
