import { checkboxMatches, describe } from './controls.js'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { normalizeTree } from './windows.js'

export const treeLimits = Object.freeze({ maxElements: 1200, maxDepth: 32 })
export const expandedLimits = Object.freeze({ maxElements: 4000, maxDepth: 48 })
const secure = /AXSecureTextField|AXSecureInput|password(?:field| edit)|密码框/i
const secureTree = /AXSecureTextField|AXSecureInput|password(?:field| edit|box)|密码框/i
const actionable = /^\s*-?\s*\[([\w.:/\-]+)\]\s+/
export const costly = /\b(send|submit|purchase|pay|buy|checkout|delete|remove|trash|erase|confirm|post|publish|transfer|allow|grant|install|subscribe|share|discard|sign in|password|token|secret)\b|发送|提交|支付|购买|删除|移除|确认|转账|授权|发布|分享|密码|密钥|安装|允许/iu
const transientRead = /NATIVE_ERROR|AXError|Accessibility read .*failed|AXFocusedWindow|error -2520\d/i
const pointerRoles = new Set(['AXButton', 'AXLink', 'AXCheckBox', 'AXRadioButton', 'AXMenuItem',
  'AXMenuButton', 'AXPopUpButton', 'AXTab', 'AXSwitch', 'AXDisclosureTriangle', 'AXComboBox'])
const interactiveRoles = new Set([...pointerRoles, 'AXTextField', 'AXTextArea', 'AXSecureTextField',
  'AXSearchField', 'AXSlider', 'AXIncrementor'])
const titleChrome = /\bAXTitleBar\b|automationId="TitleBar"/
const windowsCommandKeys = new Set(['a', 'c', 'v', 'x', 'z', 'y', 'f', 'h', 's', 'p', 'n', 'o', 't', 'w', 'l', 'r',
  '=', '+', '-', '0'])

// CUA accepts `command` on Windows but it is not the Windows Control key. Map
// only ordinary editing/application shortcuts; never reinterpret system keys
// such as cmd+tab. The plan keeps its original modifiers for approvals,
// confirmations and the save guard.
export function keyboardModifiers(step, caps) {
  const mods = step.mods ?? []
  if (!/^win/i.test(caps.platform ?? '') || !mods.includes('command')) return mods
  if (!mods.every(m => m === 'command' || m === 'shift') || !windowsCommandKeys.has(step.key)) {
    throw new Error(`cmd+${step.key} is not mapped to ctrl on Windows. Use only an explicit ctrl shortcut for a Windows command, or a verified Windows-supported action.`)
  }
  return mods.map(m => m === 'command' ? 'control' : m)
}

// Reads are idempotent, so a transient accessibility failure can be retried.
// Never apply this to input calls: a timed-out input may already have landed.
export async function retryRead(read, signal, attempts = 3) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read()
    } catch (error) {
      if (attempt >= attempts - 1 || !transientRead.test(error?.message ?? '')) throw error
      await delay(80 * (attempt + 1), undefined, { signal })
    }
  }
}

export function indexRows(visible) {
  const elements = new Map()
  for (const row of visible) {
    const id = actionable.exec(row)?.[1]
    if (id) elements.set(id, elements.has(id) ? null : row)
  }
  return elements
}

// Some desktop toolkits expose only the native title bar through accessibility.
// Count usable content controls and ignore a title-bar subtree (including its
// minimize/maximize/close buttons) so callers do not mistake chrome for an app UI.
function countInteractive(rows) {
  let titleIndent = -1
  let count = 0
  for (const row of rows) {
    const indent = /^\s*/.exec(row)[0].length
    if (titleIndent >= 0 && indent <= titleIndent) titleIndent = -1
    if (titleIndent >= 0) continue
    if (titleChrome.test(row)) { titleIndent = indent; continue }
    const role = /^\s*-?\s*\[[^\]]+\]\s+(?:focused\s+)?(AX[A-Za-z]+)\b/.exec(row)?.[1]
    if (interactiveRoles.has(role)) count++
  }
  return count
}

// Snapshot polling often repeats the same accessibility tree while the frame
// metadata changes. Keep only the bounded tree-derived analysis. Public results
// get a fresh copy-on-write Map view so mutation can never poison another read.
const surfaceCache = new Map()
let pendingTree = null
const SURFACE_CACHE_LIMIT = 8
const SURFACE_CACHE_MAX_CHARS = 2_000_000
const FRAME_CACHE_LIMIT = 32

// Returning the cached Map directly would let one caller poison later reads.
// Copying every control into a new Map costs tens of microseconds on large
// windows, even though consumers almost always only read the snapshot. This
// Map subclass is an empty native shell until its first mutation, then lazily
// copies the private canonical entries. Its overridden methods cover the
// repository's consumers; native-slot operations such as structuredClone(view)
// or Map.prototype.get.call(view) are intentionally not equivalent. Documents
// that need a fully populated native Map must explicitly copy with new Map(view).
class CachedElements extends Map {
  #source
  #owned = null

  constructor(source) {
    super()
    this.#source = source
  }

  #current() { return this.#owned ?? this.#source }

  get size() { return this.#current().size }
  get(id) { return this.#current().get(id) }
  has(id) { return this.#current().has(id) }
  keys() { return this.#current().keys() }
  values() { return this.#current().values() }
  entries() { return this.#current().entries() }
  [Symbol.iterator]() { return this.#current()[Symbol.iterator]() }
  forEach(callback, thisArg) {
    // forEach callbacks may mutate the view while it is being visited. Materialize
    // once so the native Map loop sees additions, deletions and updates normally.
    // Read-only key/value/iterator views stay lazy and are snapshots before mutation.
    if (this.#owned === null) this.#owned = new Map(this.#source)
    this.#owned.forEach((row, id) => callback.call(thisArg, row, id, this))
  }

  set(id, row) {
    if (this.#owned === null) this.#owned = new Map(this.#source)
    this.#owned.set(id, row)
    return this
  }
  delete(id) {
    if (this.#owned === null) {
      if (!this.#source.has(id)) return false
      this.#owned = new Map(this.#source)
    }
    return this.#owned.delete(id)
  }
  clear() {
    if (this.#owned === null) this.#owned = new Map()
    else this.#owned.clear()
  }
}

function analyzeSurface(tree, cacheable = false) {
  const rows = normalizeTree(tree).split('\n')
  const visible = rows.filter(row => !secure.test(row))
  return {
    tree: visible.join('\n'),
    entries: indexRows(visible),
    axControls: countInteractive(rows),
    secureFocus: rows.some(row => secure.test(row) && /\bfocused\b/.test(row)),
    frames: new Map(),
  }
}

function cachedAnalysis(tree) {
  if (typeof tree !== 'string' || tree.length > SURFACE_CACHE_MAX_CHARS) {
    pendingTree = null
    return null
  }
  // Only already-vetted trees can be in the map. Equal string content carries
  // the same safe content back, so hits can skip the expensive marker scan.
  const hit = surfaceCache.get(tree)
  if (hit) {
    surfaceCache.delete(tree)
    surfaceCache.set(tree, hit)
    pendingTree = null
    return hit
  }
  if (tree.includes('Password') || secureTree.test(tree)) {
    pendingTree = null
    return null
  }
  // Only admit a tree after seeing the exact value again. One-off screens pay
  // the uncached cost without building and retaining a dead cache entry.
  if (pendingTree !== tree) {
    pendingTree = tree
    return null
  }
  pendingTree = null
  const analysis = analyzeSurface(tree, true)
  surfaceCache.set(tree, analysis)
  if (surfaceCache.size > SURFACE_CACHE_LIMIT) surfaceCache.delete(surfaceCache.keys().next().value)
  return analysis
}

function cachedFrame(analysis, state, image) {
  const metadata = [state.appHandle, state.windowId, state.focusedWindowId,
    state.windows?.find(w => w.windowId === state.windowId)?.bounds,
    state.truncated, state.hasUnreadableElements,
    image?.attachment?.attachmentId ?? image?.attachmentId]
  const key = JSON.stringify(metadata)
  const hit = analysis.frames.get(key)
  if (hit !== undefined) {
    analysis.frames.delete(key)
    analysis.frames.set(key, hit)
    return hit
  }
  const frame = createHash('sha256').update(JSON.stringify(metadata.slice(0, 6).concat(analysis.tree, metadata[6]))).digest('hex').slice(0, 24)
  analysis.frames.set(key, frame)
  if (analysis.frames.size > FRAME_CACHE_LIMIT) analysis.frames.delete(analysis.frames.keys().next().value)
  return frame
}

// Bounded-cache observability without exposing retained screen text.
export function surfaceCacheStats() {
  let frames = 0
  let maxFrames = 0
  for (const analysis of surfaceCache.values()) {
    frames += analysis.frames.size
    maxFrames = Math.max(maxFrames, analysis.frames.size)
  }
  return { trees: surfaceCache.size, retainedTrees: surfaceCache.size + (pendingTree === null ? 0 : 1), frames, maxFrames }
}

export function summarize(state, image) {
  // Never retain trees containing a secure-field marker: the raw string key
  // could outlive the caller's snapshot. Those reads keep the uncached path.
  const cached = cachedAnalysis(state.tree)
  const analysis = cached ?? analyzeSurface(state.tree)
  const { tree, axControls, secureFocus } = analysis
  const elements = cached ? new CachedElements(analysis.entries) : analysis.entries
  const window = state.windows?.find(w => w.windowId === state.windowId)
  const bounds = window?.bounds
  const frame = cachedFrame(analysis, state, image)
  return { frame, tree, elements, image, bounds, at: performance.now(), time: Date.now(),
    snapshotId: state.snapshotId, focused: state.focusedWindowId,
    onScreen: window?.isOnScreen,
    secureFocus,
    axControls, axEmpty: axControls === 0,
    incomplete: Boolean(state.truncated || state.hasUnreadableElements) }
}

export function publicFrame(view, query, prior) {
  const result = { frame: view.frame, capturedAt: view.time, incomplete: view.incomplete }
  if (prior === view.frame) return { ...result, changed: false }
  if (prior) result.changed = true
  const terms = query?.split('|').map(s => s.trim()).filter(Boolean)
  if (terms && !terms.length) terms.push(query)
  let text = terms?.length ? view.tree.split('\n').filter(row => terms.some(t => contains(row, t))).join('\n') : view.tree
  if (text.length > 12000) {
    // Drop generic containers and provider metadata before truncating a large window.
    // Preserve quoted text verbatim. Execution always resolves against the full tree.
    text = text.split('\n').map(line => line.trim())
      .filter(line => !/^- (?:\[[^\]]+\] )?AXGroup(?: expanded=false)?$/.test(line))
      .map(line => line.replace(/"(?:[^"\\]|\\.)*"| (?:expanded=false|selection=(?:unavailable|\[[\d,]+\])|selectionWritable=\w+|valueWritable=false)(?= |$)/g,
        token => token.startsWith('"') ? token : '')).join('\n')
    result.compact = true
  }
  if (text.length > 12000) result.incomplete = true
  result.tree = text.slice(0, 12000)
  if (view.axEmpty) result.axEmpty = true
  if (view.image) result.image = view.image
  return result
}

// A pointer coordinate is a ratio of the same window frame that AX bounds use.
// Snap only when it lands inside a single visible, enabled, action-bearing
// control. Overlapping boxes are resolved by the smallest (innermost) target.
// Static text, groups and text areas deliberately stay raw so the caller keeps
// control over a caret position inside them.
export function targetAt(view, x, y) {
  const bounds = view?.bounds
  if (!bounds || !(bounds.width > 0) || !(bounds.height > 0) ||
      !Number.isFinite(x) || !Number.isFinite(y) || view.incomplete) return null
  const px = bounds.x + x / 1000 * bounds.width
  const py = bounds.y + y / 1000 * bounds.height
  let found = null
  let smallest = Infinity
  for (const [id, row] of view.elements ?? []) {
    if (!row || /\bdisabled\b/.test(row)) continue
    const role = /^\s*-?\s*\[[^\]]+\]\s+(?:focused\s+)?(AX[A-Za-z]+)\b/.exec(row)?.[1]
    if (!pointerRoles.has(role)) continue
    const rect = /\bbounds=\[([^\]]+)\]/.exec(row)?.[1].split(',').map(Number)
    if (rect?.length !== 4 || !rect.every(Number.isFinite)) continue
    const [rx, ry, width, height] = rect
    if (!(width > 0) || !(height > 0) || px < rx || px > rx + width || py < ry || py > ry + height) continue
    const area = width * height
    if (area < smallest) { smallest = area; found = { id, row, rect } }
  }
  return found
}

export function satisfies(view, assertion) {
  return checkboxMatches(view, assertion) ?? contains(view.tree, assertion)
}

export function contains(text, query) {
  return text.toLowerCase().includes(query.toLowerCase())
}

// AX bounds are global display points. Guide markers use the same window ratios as input.
function marker(step, row, bounds) {
  if (step.from) return { from: step.from, to: step.to }
  if (step.x !== undefined) return { x: step.x, y: step.y }
  const rect = /\bbounds=\[([^\]]+)\]$/.exec(row ?? '')?.[1].split(',').map(Number)
  if (!bounds?.width || !bounds.height || rect?.length !== 4 || !rect.every(Number.isFinite)) return null
  const [x, y, w, h] = rect
  const px = Math.floor((x + w / 2 - bounds.x) / bounds.width * 1000)
  const py = Math.floor((y + h / 2 - bounds.y) / bounds.height * 1000)
  if (px < 0 || py < 0 || px > 999 || py > 999) return null
  return { x: px, y: py }
}

export function resolve(step, view, target, mode) {
  const { appHandle, windowId, caps } = target
  const scope = { appHandle, windowId }
  const drive = mode === 'drive'
  let row, id = step.id
  if (step.op === 'menu') {
    const hits = [...view.elements].filter(([, label]) => label && /\] AX(?:PopUp|Menu)Button\b/.test(label) && contains(label, step.text))
    if (view.incomplete || hits.length !== 1) throw new Error('Expected a single matching popup button')
    id = hits[0][0]
  }
  if (step.op === 'find') {
    const hits = [...view.elements].filter(([, label]) => label &&
      !/^\s*-?\s*\[[^\]]+\] AX(?:StaticText|Heading|Group|Window|WebArea)\b/.test(label) && contains(label, step.text))
    // Prefer a unique full title over longer alternatives. Only disambiguate when
    // every candidate has a recognized title. Never use selection order as a tie-break.
    const controls = hits.map(([, label]) => describe(label))
    const exact = controls.filter(item => item?.name.toLowerCase() === step.text.toLowerCase())
    if (view.incomplete || [...view.elements.values()].includes(null)) throw new Error('Incomplete or ambiguous control tree')
    if (exact.length === 1 && controls.every(Boolean)) id = exact[0].id
    else if (hits.length === 1) id = hits[0][0]
    else throw new Error('Need one unambiguous match in a complete window tree')
  }
  if (id !== undefined) {
    row = view.elements.get(id)
    if (!row || /\bdisabled\b/.test(row)) throw new Error('Missing, ambiguous or disabled element. Observe again.')
  }
  let snapped = false
  if ((step.op === 'click' || step.op === 'hold') && id === undefined) {
    const hit = targetAt(view, step.x, step.y)
    if (hit) { id = hit.id; row = hit.row; snapped = true }
  }
  const element = { snapshotId: view.snapshotId, elementId: id }
  const point = { x: step.x, y: step.y, relative: true }
  let method, params
  switch (step.op) {
    case 'invoke': case 'menu': case 'find':
      method = 'invoke'
      params = element
      break
    case 'show':
      method = 'show'
      params = {}
      break
    case 'activate':
      if (mode === 'background') throw new Error('Activation requires explicit drive mode')
      if (step.windowId !== undefined && step.windowId !== windowId) {
        throw new Error('activate can only target the selected window. Pass that windowId on the op and observe that window first.')
      }
      method = 'activate'
      delete scope.windowId
      params = {}
      break
    case 'hold':
      method = 'click'
      params = { ...(row ? element : point), holdMs: step.ms }
      break
    case 'click':
      method = 'click'
      params = { ...(row ? element : point), ...(step.kind === 'double' && { clickCount: 2 }),
        ...(step.kind === 'right' && { mouseButton: 'right' }) }
      break
    case 'move':
      method = 'mouseMove'
      params = point
      break
    case 'drag':
      method = 'drag'
      params = { fromX: step.from.x, fromY: step.from.y, toX: step.to.x, toY: step.to.y, relative: true }
      break
    case 'scroll':
      method = 'scroll'
      params = { ...point, deltaLinesX: step.dx, deltaLinesY: step.dy }
      break
    case 'set': case 'select':
      method = step.op === 'set' ? 'setValue' : 'selectText'
      params = { ...element, [step.op === 'set' ? 'value' : 'text']: step.text }
      break
    case 'type': case 'key': case 'paste': {
      if (!view.snapshotId) throw new Error('Keyboard input needs accessibility focus')
      if (view.secureFocus) throw new Error('Secure input requires manual takeover')
      if (!caps.keyboard.includes('window')) {
        if (!caps.keyboard.includes('app') || view.focused !== windowId) {
          throw new Error('Target is not the focused window of the application')
        }
        delete scope.windowId
      }
      method = { type: 'typeText', key: 'pressKey', paste: 'paste' }[step.op]
      params = step.op === 'key' ? { key: step.key, modifiers: keyboardModifiers(step, caps) } : { text: step.text }
      break
    }
    default: throw new Error('Unsupported action')
  }
  if (!caps.methods.includes(method)) throw new Error('Unavailable operation: ' + method)
  const system = drive && ['pressKey', 'click', 'mouseMove', 'drag'].includes(method)
  if (system && !caps.systemInput) throw new Error('System input is disabled in DSH')
  const op = { method, params: { ...scope, ...params, ...(system && { useSystemInput: true }) } }
  const keyRisk = step.op === 'key' && (['return', 'enter', 'delete', 'forwarddelete', 'backspace', 'space'].includes(step.key) ||
    step.mods.some(m => ['control', 'command', 'win'].includes(m)) && !['a', 'c', 'f', 'l', 't', 'tab'].includes(step.key))
  const approval = system || (step.op === 'paste' && /[\n\t]/.test(step.text)) || step.op === 'activate' || keyRisk || costly.test(row?.split(' actions=')[0] ?? '') || costly.test(step.text ?? '') ||
    (!row && ['click', 'hold', 'drag'].includes(step.op))
  return { op, approval, snapped, label: row?.slice(0, 240) ?? '',
    marker: mode === 'guide' ? marker(step, row, view.bounds) : null }
}

// A surface never outlives a single bounded execution.
export class Surface {
  constructor(call, target, signal, metrics, args) {
    Object.assign(this, { call, target, signal, metrics, args })
  }

  async read() {
    const { appHandle, windowId } = this.target
    const start = performance.now()
    const { mode, screenOnly, vision } = this.args
    let state = { appHandle, windowId, tree: '' }
    if (!screenOnly) {
      // Bounds are part of the click surface: coordinate clicks can be
      // snapped to the exact AX control box instead of trusting a point.
      const details = { details: true }
      if (this.target.first) {
        state = this.target.first
        delete this.target.first
        if (state.truncated) {
          this.expanded = true
          state = await retryRead(() => this.call('getState', { appHandle, windowId, ...expandedLimits, ...details }), this.signal)
        }
      } else {
        state = await retryRead(() => this.call('getState', { appHandle, windowId,
          ...(this.expanded ? expandedLimits : treeLimits), ...details }), this.signal)
        if (state.truncated && !this.expanded) {
          // Large web pages often exceed the small default tree. Retry once with
          // a larger bound so exact-title operations can still be proven unique.
          this.expanded = true
          state = await retryRead(() => this.call('getState', { appHandle, windowId, ...expandedLimits, ...details }), this.signal)
        }
      }
      if (state.appHandle !== appHandle || state.windowId !== windowId || !state.snapshotId) {
        throw new Error('Unexpected observation target')
      }
      if (Array.isArray(state.windows) && !state.windows.some(window => window.windowId === windowId)) {
        throw new Error(`Window ${windowId} no longer belongs to the target application. Choose a current windowId from windows: ${state.windows.map(window => window.windowId).join(', ') || '(none)'}`)
      }
    }
    let image
    if (vision || screenOnly) {
      const window = state.windows?.find(w => w.windowId === windowId)
      if (window?.isOnScreen === false) {
        throw new Error('Window is minimized or off screen. Restore it, then observe again.')
      }
      try {
        image = await retryRead(() => this.call('screenshot', { appHandle, windowId }), this.signal)
      } catch (error) {
        if (/minimi[sz]ed|not on screen|off[- ]screen|hidden|not visible/i.test(error?.message ?? '')) {
          throw new Error('Window is minimized or off screen. Restore it, then observe again. ' + error.message)
        }
        throw error
      }
    }
    const next = summarize(state, image)
    // A screen-only observation deliberately has no AX tree; it is not an
    // accessibility-blind window. Keep axEmpty for tree-bearing observations.
    if (screenOnly) next.axEmpty = false
    this.metrics.reads++
    this.metrics.observeMs += performance.now() - start
    if (this.view?.frame === next.frame) this.metrics.unchanged++
    this.view = next
    this.dirty = false
    return next
  }

  async poll({ until, frame, timeout, assertion, matches }) {
    const deadline = performance.now() + timeout
    let pause = 35
    for (;;) {
      const view = await this.read()
      if (matches ? matches(view) : assertion ? satisfies(view, assertion) : until ? contains(view.tree, until) : view.frame !== frame) return true
      const left = deadline - performance.now()
      if (left <= 0) return false
      await delay(Math.min(left, pause), undefined, { signal: this.signal })
      pause = Math.min(pause * 1.6, 300)
    }
  }

  async verifyUnchanged() {
    const previous = this.view.frame
    if ((await this.read()).frame !== previous) throw new Error('Window changed. Observe before resuming.')
  }
}
