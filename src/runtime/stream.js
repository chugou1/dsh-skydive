import { command, limits } from '../planner/commands.js'

// A line break commits a command. A buffered tail commits only after a clean model stop.
// Pull one line at a time so a slow desktop cannot build an unbounded input queue.
export async function* decode(chunks, signal) {
  let pending = '', total = 0, count = 0, stopped = false
  const blocks = new Map()
  function* feed(delta) {
    total += delta.length
    if (total > limits.total) throw new Error('Plan too long')
    pending += delta
    for (let i; (i = pending.indexOf('\n')) !== -1;) {
      const row = pending.slice(0, i).replace(/\r$/, '')
      pending = pending.slice(i + 1)
      if (!row.trim()) continue
      signal.throwIfAborted()
      if (++count > limits.lines) throw new Error('Command budget exhausted')
      try {
        yield command(row)
      } catch (error) {
        throw new Error(error.message + ' (line ' + count + ': ' + row.slice(0, 120) + ')')
      }
    }
    if (pending.length > limits.line + 1) throw new Error('Command too long')
  }
  for await (const chunk of chunks) {
    signal.throwIfAborted()
    if (stopped) throw new Error('Unexpected data after finish')
    switch (chunk.type) {
      case 'text-delta':
        blocks.set(chunk.index, (blocks.get(chunk.index) ?? '') + chunk.text)
        yield* feed(chunk.text)
        break
      case 'block-end':
        if (chunk.block.type === 'text') {
          const seen = blocks.get(chunk.index)
          if (seen === undefined) yield* feed(chunk.block.text)
          else if (seen !== chunk.block.text) throw new Error('Model revised streamed text')
          blocks.delete(chunk.index)
        }
        break
      case 'tool-call-delta':
        throw new Error('Planner may only emit commands')
      case 'finish':
        if (chunk.reason.kind !== 'stop') throw new Error('Planner stopped: ' + chunk.reason.kind)
        stopped = true
        break
    }
  }
  signal.throwIfAborted()
  if (!stopped) throw new Error('Planner disconnected')
  if (pending.trim()) yield* feed('\n')
  if (!count) throw new Error('Empty plan')
}
