import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../../src/client.js', import.meta.url), 'utf8')

function load(reducedMotion = false) {
  let api
  let time = 1000
  let nextFrame = 1
  const frames = new Map()
  const window = {
    innerWidth: 1280, innerHeight: 800,
    __ModuleLoader__: {
      load(module) {
        assert.equal(module.id, 'dsh-skydive')
        api = module.factory(name => {
          assert.equal(name, 'react')
          return { createElement: (...args) => args, useRef: value => ({ current: value }), useEffect: fn => fn() }
        })
      },
    },
    matchMedia: () => ({ matches: reducedMotion, addEventListener() {}, removeEventListener() {} }),
  }
  const document = { hidden: false, documentElement: { clientWidth: 1280, clientHeight: 800 },
    addEventListener() {}, removeEventListener() {} }
  const context = {
    window, document, performance: { now: () => time },
    requestAnimationFrame: fn => { const id = nextFrame++; frames.set(id, fn); return id },
    cancelAnimationFrame: id => frames.delete(id),
  }
  vm.runInNewContext(source, context, { filename: 'client.js' })
  return {
    api, window, document,
    step(ms = 16) {
      time += ms
      const pending = [...frames]
      frames.clear()
      for (const [, fn] of pending) fn(time)
    },
    pending: () => frames.size,
  }
}

function nodes() {
  const node = () => ({ attrs: {}, style: {}, setAttribute(name, value) { this.attrs[name] = String(value) } })
  return { root: node(), pointer: node(), skin: node(), glow: node(), sparks: [node(), node(), node()] }
}

function harness({ reducedMotion = false, entries = [], random } = {}) {
  const world = load(reducedMotion)
  const listListeners = new Set()
  const sessionListeners = new Set()
  const eventListeners = new Set()
  let list = { byId: { one: { id: 'one', running: true, retainedBy: { mainView: 1 } } } }
  let session = { running: true }
  let events = { entries, revision: 1, change: { kind: 'append', entries } }
  const bound = []
  const binding = {
    session: {
      getSnapshot: () => session,
      subscribe(fn) { sessionListeners.add(fn); return () => sessionListeners.delete(fn) },
    },
    eventSource: {
      getSnapshot: () => events,
      subscribe(fn) { eventListeners.add(fn); return () => eventListeners.delete(fn) },
    },
  }
  const ctx = {
    sessions: {
      list: {
        getSnapshot: () => list,
        subscribe(fn) { listListeners.add(fn); return () => listListeners.delete(fn) },
      },
      binding(id) { bound.push(id); return binding },
    },
  }
  const engine = world.api.__flow.createFlowEngine(ctx, random ? { random } : undefined)
  const view = nodes()
  const cleanup = engine.attach(view)
  return {
    world, engine, view, cleanup, bound,
    get listListeners() { return listListeners }, get sessionListeners() { return sessionListeners },
    get eventListeners() { return eventListeners },
    setList(next) { list = next; for (const fn of [...listListeners]) fn() },
    setSession(next) { session = next; for (const fn of [...sessionListeners]) fn() },
    push(entry) {
      events = {
        entries: [...events.entries, entry],
        revision: events.revision + 1,
        change: { kind: 'append', entries: [entry] },
      }
      for (const fn of [...eventListeners]) fn()
    },
    replaceEntries(next) {
      events = { entries: next, revision: events.revision + 1, change: { kind: 'replace', entries: next } }
      for (const fn of [...eventListeners]) fn()
    },
  }
}

const chunk = (text, type = 'text-delta') => ({
  type: 'transient',
  event: { type: 'assistant/live-chunk', data: { chunk: { type, text } } },
})

const call = (name = 'cua_flow', args = {}, callId = 'call-1') => ({
  type: 'event',
  event: {
    type: 'tool/call',
    data: { turn: 1, step: 1, callId, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
  },
})

const result = (callId = 'call-1') => ({
  type: 'event',
  event: {
    type: 'tool/result',
    data: { message: { role: 'tool', toolCallId: callId, source: { kind: 'tool', callId } } },
  },
})

test('client exports a slot plugin and counts streamed text, reasoning and tool arguments', () => {
  const world = load()
  assert.equal(JSON.stringify(world.api.inject), JSON.stringify(['slots', 'sessions']))
  assert.equal(typeof world.api.apply, 'function')
  const { chunkChars } = world.api.__flow
  assert.equal(chunkChars(chunk('hello')), 5)
  assert.equal(chunkChars(chunk('思考', 'reasoning-delta')), 2)
  assert.equal(chunkChars({ type: 'transient', event: { type: 'assistant/live-chunk',
    data: { chunk: { type: 'tool-call-delta', argumentsDelta: '{"a":1}' } } } }), 7)
  assert.equal(chunkChars({ type: 'event', event: { type: 'assistant/live-chunk' } }), 0)
  assert.equal(chunkChars(chunk('ignored', 'usage')), 0)
  assert.equal(chunkChars(null), 0)
  const { isScreenCall } = world.api.__flow
  assert.equal(isScreenCall('cua_flow', '{}'), true)
  assert.equal(isScreenCall('cua', '{}'), true)
  assert.equal(isScreenCall('cua_run_code', JSON.stringify({ code: 'const s = await cua.getState({})' })), true)
  assert.equal(isScreenCall('cua_run_code', JSON.stringify({ code: 'await tools.cua({ method: "getState" })' })), true)
  assert.equal(isScreenCall('cua_run_code', JSON.stringify({ code: "await readFile('dsh-cua/README.md')" })), false)
  assert.equal(isScreenCall('cua_run_code', 'not json'), false)
  assert.equal(isScreenCall('read', '{}'), false)
})

test('client applies to the root overlay as a non-interactive, accessible decoration', () => {
  const world = load()
  let injected, registered
  const ctx = {
    slots: {
      inject(name, fn) { injected = name; return fn() },
      register(meta, component) { registered = { meta, component }; return () => {} },
    },
  }
  world.api.apply(ctx)
  assert.equal(injected, 'shell.overlay')
  assert.equal(JSON.stringify(registered.meta),
    JSON.stringify({ name: 'shell.overlay', id: 'shouzhuo-token-flow', order: 70 }))
  assert.equal(typeof registered.component, 'function')
})

test('only screen-operation tool calls open the flow cursor; ordinary streamed text stays hidden', () => {
  const h = harness()
  assert.deepEqual(h.bound, ['one'])
  h.world.step()
  assert.equal(h.engine.getState().state, 'idle')
  assert.equal(h.view.root.style.display, 'none')
  h.push(chunk('ordinary answer'))
  h.world.step()
  assert.equal(h.engine.getState().state, 'idle')
  h.push(call())
  h.world.step()
  assert.equal(h.engine.getState().state, 'waiting')
  assert.equal(h.view.root.style.display, 'block')
  h.push(chunk('x'.repeat(220)))
  h.world.step()
  const active = h.engine.getState()
  assert.equal(active.state, 'streaming')
  assert.ok(active.intensity > 0.1)
  assert.ok(h.view.root.style.display === 'block')
  assert.match(h.view.pointer.attrs.transform, /^translate\(.+\) rotate\(.+\) scale\(.+\) translate\(-122 -70\)$/)
  assert.notEqual(h.view.glow.attrs.r, '22')
  assert.ok(Number(h.view.sparks[0].attrs['fill-opacity']) > 0.15)
  assert.match(h.view.skin.attrs.href, /^data:image\/svg\+xml;base64,/)
  assert.ok(h.world.api.__flow.skins.some(skin => skin.id === h.engine.getState().skin))
  for (let i = 0; i < 40; i++) h.world.step(50)
  assert.equal(h.engine.getState().state, 'waiting')
  assert.ok(h.engine.getState().intensity < 0.05)
})

test('six embedded original SVG skins match their CC BY 4.0 sources and every appearance picks a fresh random one', () => {
  const world = load()
  const skins = world.api.__flow.skins
  assert.equal(skins.length, 6)
  assert.equal(new Set(skins.map(skin => skin.id)).size, 6)
  for (const skin of skins) {
    assert.match(skin.src, /^data:image\/svg\+xml;base64,/)
    const bytes = Buffer.from(skin.src.split(',')[1], 'base64')
    const markup = bytes.toString('utf8')
    assert.ok(bytes.length > 500)
    assert.equal(markup, readFileSync(new URL(`../../assets/skins/${skin.id}.svg`, import.meta.url), 'utf8').trim())
    assert.match(markup, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 512 512"/)
    assert.ok(!/<script\b|href="(?:https?:|\/\/)/i.test(markup), 'skin must be self-contained')
    assert.ok(readFileSync(new URL('../../assets/skins/ATTRIBUTION.md', import.meta.url), 'utf8').includes('CC BY 4.0'))
  }
  const picks = [0, 0, 0.7, 0.7, 0.4]
  const h = harness({ random: () => picks.shift() ?? 0 })
  const expected = ['cinnabar', 'celadon', 'indigo', 'tide', 'pine']
  for (let i = 0; i < expected.length; i++) {
    h.push(call('cua_flow', {}, `skin-${i}`))
    h.world.step()
    assert.equal(h.engine.getState().skin, expected[i])
    assert.equal(h.view.root.attrs['data-shouzhuo-skin'], expected[i])
    assert.equal(h.view.skin.attrs.href, skins.find(skin => skin.id === expected[i]).src)
    h.push(result(`skin-${i}`))
    for (let frame = 0; frame < 30; frame++) h.world.step(50)
    assert.equal(h.engine.getState().state, 'idle')
  }
})

test('cua_run_code is gated by its code, and tool/result matching is required to close the operation', () => {
  const h = harness()
  const code = text => JSON.stringify({ code: text })
  h.push(call('cua_run_code', code("const fs = await import('node:fs'); await fs.readFile('dsh-cua/README.md')")))
  h.world.step()
  assert.equal(h.engine.getState().state, 'idle')
  h.push(result())
  h.push(call('cua_run_code', code('await cua.getState({ windowId: "main" })'), 'call-2'))
  h.world.step()
  assert.equal(h.engine.getState().running, true)
  h.push(result('call-1'))
  h.world.step()
  assert.equal(h.engine.getState().running, true)
  h.push(result('call-2'))
  for (let i = 0; i < 30; i++) h.world.step(50)
  assert.equal(h.engine.getState().state, 'idle')
})

test('an active screen call is restored with the window and a session replacement closes it', () => {
  const h = harness({ entries: [call('cua_flow', {}, 'call-9')] })
  h.world.step()
  assert.equal(h.engine.getState().state, 'waiting')
  h.replaceEntries([])
  for (let i = 0; i < 30; i++) h.world.step(50)
  assert.equal(h.engine.getState().state, 'idle')
})

test('stopping the model fades the cursor out; a new turn stays hidden until a screen call', () => {
  const h = harness()
  h.push(call())
  h.world.step()
  h.push(chunk('y'.repeat(600)))
  h.world.step()
  assert.equal(h.engine.getState().state, 'streaming')
  h.setSession({ running: false })
  assert.equal(h.engine.getState().running, false)
  for (let i = 0; i < 30; i++) h.world.step(50)
  assert.equal(h.engine.getState().state, 'idle')
  assert.equal(h.view.root.style.display, 'none')
  assert.equal(h.world.pending(), 0)
  h.setSession({ running: true })
  h.world.step()
  assert.equal(h.engine.getState().state, 'idle')
  assert.equal(h.view.root.style.display, 'none')
  h.push(call('cua_flow', {}, 'call-2'))
  h.world.step()
  assert.equal(h.engine.getState().state, 'waiting')
  assert.equal(h.view.root.style.display, 'block')
})

test('reduced motion shows a still pointer and switching the main view rebinds subscriptions', () => {
  const h = harness({ reducedMotion: true })
  h.push(call())
  h.world.step()
  assert.equal(h.engine.getState().state, 'still')
  assert.match(h.view.pointer.attrs.transform, /rotate\(0\)/)
  assert.equal(h.sessionListeners.size, 1)
  h.setList({ byId: {
    one: { id: 'one', running: true, retainedBy: { mainView: 0 } },
    two: { id: 'two', running: true, retainedBy: { mainView: 2 } },
  } })
  assert.deepEqual(h.bound, ['one', 'two'])
  assert.equal(h.sessionListeners.size, 1)
  assert.equal(h.eventListeners.size, 1)
})

test('detaching is idempotent and removes every subscription', () => {
  const h = harness()
  h.cleanup()
  h.cleanup()
  assert.equal(h.listListeners.size, 0)
  assert.equal(h.sessionListeners.size, 0)
  assert.equal(h.eventListeners.size, 0)
  assert.equal(h.world.pending(), 0)
})
