// Optional board-only capture for the real webpage. No desktop media,
// keystrokes outside the fixture, browser chrome or page contents in logs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const observation = `(() => {
  if (location.origin !== 'https://2048game.com' || location.pathname !== '/') return null
  const board = document.querySelector('.game-container')
  if (!board) return null
  const { x, y, width, height } = board.getBoundingClientRect()
  const cells = Array.from(board.querySelectorAll('.grid-cell'), cell => {
    const rect = cell.getBoundingClientRect()
    return [rect.x, rect.y, rect.right, rect.bottom]
  })
  const score = Number(/^[0-9]+/.exec(document.querySelector('.score-container .value')?.textContent?.trim() || '')?.[0])
  return { x, y, width, height, cells, score, viewport: [innerWidth, innerHeight] }
})()`

export function boardClip(region) {
  if (!region) throw new Error('Expected the isolated game page')
  const { x, y, width, height, cells, viewport, score } = region
  if (![x, y, width, height, ...viewport].every(Number.isFinite) ||
      x < 0 || y < 0 || width !== height || width < 300 || width > 600 ||
      x + width > viewport[0] || y + height > viewport[1] ||
      cells.length !== 16 || cells.some(([left, top, right, bottom], i) =>
        left < x || top < y || right > x + width || bottom > y + height ||
        Math.floor((left - x) * 4 / width) !== i % 4 ||
        Math.floor((top - y) * 4 / height) !== Math.floor(i / 4))) {
    throw new Error('Expected an unobstructed 4 by 4 board. Check the browser viewport.')
  }
  if (!Number.isSafeInteger(score) || score < 0) throw new Error('Missing current score')
  return { x, y, width, height, scale: 1 }
}

export function direction(params) {
  const key = String(params?.key ?? '').toLowerCase().replace(/^arrow/, '')
  if (!params?.useSystemInput && !params?.modifiers?.length && ['left', 'right', 'up', 'down'].includes(key)) return key
}

export function recordingStats({ frames, keys, target }) {
  const index = frames.findIndex(f => f.score >= target)
  const maxGapMs = frames.reduce((max, f, i) => Math.max(max,
    f.ms - (frames[i - 1]?.ms ?? 0)), 0)
  return {
    hitMs: frames[index]?.ms ?? null,
    previousSampleMs: frames[index - 1]?.ms ?? null,
    firstAckMs: keys[0]?.ms ?? null,
    maxGapMs, samples: frames.length, keys: keys.length,
  }
}

export async function prepareRecording(cdp, directory) {
  mkdirSync(directory)
  const frames = [], keys = []
  let previous, bounds, start, running, failure, stopped = false
  const elapsed = () => start === undefined ? 0 : Math.round(performance.now() - start)
  async function sample() {
    const state = await cdp.evaluate(observation)
    const clip = boardClip(state)
    if (bounds && JSON.stringify(clip) !== bounds) throw new Error('Board moved during capture')
    if (!bounds && state.score !== 0) throw new Error('Start recording only from a fresh game')
    bounds = JSON.stringify(clip)
    const ms = elapsed()
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'jpeg', quality: 94, clip, captureBeyondViewport: false,
    })
    if (!data) throw new Error('Empty board frame')
    // Preserve the observation time even on an unchanged board.
    if (data !== previous) {
      writeFileSync(join(directory, frames.length + '.jpg'), Buffer.from(data, 'base64'), { flag: 'wx' })
      previous = data
      frames.push({ ms, file: frames.length, score: state.score })
    } else frames.push({ ms, file: frames.at(-1).file, score: state.score })
  }
  await sample()
  async function loop() {
    while (!stopped) {
      const at = performance.now()
      await sample()
      await delay(Math.max(0, 1000 / 15 - (performance.now() - at)))
    }
  }
  return {
    begin(origin) {
      start = origin
      running = loop().catch(error => { failure = error })
    },
    press(params) {
      const key = direction(params)
      if (key && !stopped) keys.push({ ms: elapsed(), key })
    },
    async stop() {
      stopped = true
      await running
    },
    async finish(row, target) {
      await this.stop()
      if (failure) throw failure
      const { totalMs, group, pair, firstMs, success, interruption } = row
      if (frames.at(-1).score !== row.score) throw new Error('Current board score disagrees with independent verification')
      const summary = recordingStats({ frames, keys, target })
      writeFileSync(join(directory, 'timeline.json'), JSON.stringify({
        group, pair, firstMs, totalMs, target, hitMs: summary.hitMs, success, interruption, frames, keys,
      }), { flag: 'wx' })
      return summary
    },
  }
}
