export const caps = {
  platform: 'macos', keyboard: ['app'], sessionLocked: false, systemInput: false,
  methods: ['invoke', 'click', 'scroll', 'pressKey', 'typeText', 'paste', 'mouseMove', 'drag', 'setValue', 'selectText',
    'show', 'activate'],
}
export const output = text => ({ type: 'text-delta', index: 0, text })
export const finish = { type: 'finish', reason: { kind: 'stop' } }
export function fixture() {
  const calls = [], approvals = []
  let snapshot = 0
  const windows = [{ windowId: 'hidden', isOnScreen: false }, { windowId: 'main', isOnScreen: true }]
  const driver = {
    calls, windows, approvals, focused: 'main', caps: structuredClone(caps),
    tree: 'AX scope=window\n- [1] AXButton "Increment"\n- [2] AXButton "Send"\n  - [3] AXTextField focused\nCount 0',
    async approve(question) { approvals.push(question); return true },
    async call(method, params, signal) {
      signal.throwIfAborted()
      calls.push({ method, params })
      switch (method) {
        case 'getCapabilities': return driver.caps
        case 'getApp': return { appHandle: 'app' }
        case 'listWindows': return windows
        case 'screenshot': return { type: 'image', attachment: { attachmentId: 'sha256:fixture' } }
        case 'getState':
          return { appHandle: 'app', windowId: 'main', windows, focusedWindowId: driver.focused,
            tree: driver.tree, snapshotId: String(++snapshot), truncated: false }
        case 'show':
          driver.focused = params.windowId
          return { dispatched: true, windowId: params.windowId, foregroundChanged: true }
        default:
          if (method === 'invoke' && params.elementId === '1') driver.tree = driver.tree.replace(/Count (\d+)/, (_, n) => 'Count ' + (+n + 1))
          return { dispatched: true }
      }
    },
  }
  return driver
}
