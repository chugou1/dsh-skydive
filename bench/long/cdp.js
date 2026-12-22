// Read-only DevTools helper used only by the long-horizon benchmark for
// independent verification. The agent under test never receives this handle.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function waitForPort(profile, { timeoutMs = 15000 } = {}) {
  const file = join(profile, 'DevToolsActivePort')
  const deadline = performance.now() + timeoutMs
  while (performance.now() < deadline) {
    try {
      const [port] = readFileSync(file, 'utf8').trim().split('\n')
      if (Number(port) > 0) return Number(port)
    } catch {}
    await delay(100)
  }
  throw new Error('Chrome DevTools port was not ready')
}

export async function connectPage(port, { timeoutMs = 20000 } = {}) {
  const deadline = performance.now() + timeoutMs
  let target
  while (performance.now() < deadline) {
    try { target = (await listPages(port))[0] } catch {}
    if (target) break
    await delay(150)
  }
  if (!target) throw new Error('No inspectable browser page target')
  return connectTarget(target)
}

export async function listPages(port) {
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  return list.filter(item => item.type === 'page' && /^https?:/.test(item.url) && item.webSocketDebuggerUrl)
}

export async function connectTarget(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error('DevTools socket failed to open'))
  })
  let sequence = 0
  const pending = new Map()
  socket.onmessage = event => {
    const message = JSON.parse(event.data)
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)))
    else entry.resolve(message.result)
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error('DevTools evaluation failed: ' + JSON.stringify(result.exceptionDetails).slice(0, 300))
    return result.result.value
  }
  return { send, evaluate, close: () => socket.close() }
}
