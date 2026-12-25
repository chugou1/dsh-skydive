// Standalone so the program transport can perform selection in a single host crossing.
// This function has no captures. Only validated JSON data crosses into the program.
export async function connect(request, call) {
  const { op, app, windowId, query } = request
  const caps = await call('getCapabilities', {})
  if (op === 'status') return { caps }
  if (caps.sessionLocked !== false) throw new Error('An unlocked desktop is required')
  if (op === 'apps') return { apps: query ? await call('findApps', { query }) : await call('listApps', {}) }
  let appHandle = request.retained
  if (appHandle == null) {
    try {
      appHandle = (await call('getApp', { selector: app })).appHandle
    } catch (error) {
      // A document title cannot disambiguate two processes of the same app.
      // Do not enumerate other applications or switch targets on a failure.
      if (!/^\d+$/.test(app) && /\b(?:APP_UNAVAILABLE|AMBIGUOUS_APP)\b/.test(error?.message)) {
        throw new Error(error.message + ' If the user supplied a process ID, pass that exact PID as the app string. ' +
          'Use observe without windowId to read a sole visible window. Do not guess app names or use a document title.')
      }
      throw error
    }
  }
  if (!appHandle) throw new Error('Application access unavailable')
  let selected = windowId
  if (!selected || op === 'windows') {
    const windows = await call('listWindows', { appHandle })
    const visible = windows.filter(w => w.isOnScreen)
    if (op === 'windows' || visible.length !== 1) return { appHandle, windows }
    selected = visible[0].windowId
  }
  const target = { appHandle, windowId: selected, caps }
  if (request.read) {
    const start = Date.now()
    let attempts = 0
    for (let attempt = 0; ; attempt++) {
      try {
        attempts++
        target.first = await call('getState', { appHandle, windowId: selected, ...request.read })
        break
      } catch (error) {
        if (attempt >= 2 || !/NATIVE_ERROR|AXError|Accessibility read .*failed|AXFocusedWindow|error -2520\d/i.test(error?.message ?? '')) throw error
        await new Promise(resolve => setTimeout(resolve, 80 * (attempt + 1)))
      }
    }
    target.readMs = Date.now() - start
    target.readAttempts = attempts
  }
  return target
}
