// The token-flow cursor is a web overlay: it never touches the operating
// system pointer. The CUA animations service owns the native pointer and
// remains independently controllable through cuaAnimationPreference.
window.__ModuleLoader__.load({
  id: 'dsh-skydive',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const VIEW = 512
    const HOT_X = 122
    const HOT_Y = 70
    const OUTER_D = 'M130.22 65.50C133.25 62.43 136.12 60.27 139.50 58.07C142.88 55.87 146.83 53.79 150.50 52.29C154.17 50.80 157.33 49.81 161.50 49.11C165.67 48.41 171.67 48.08 175.50 48.08C179.33 48.08 180.83 48.28 184.50 49.13C188.17 49.97 193.83 51.65 197.50 53.15C201.17 54.65 202.67 55.46 206.50 58.14C210.33 60.81 180.83 36.52 220.50 69.20C260.17 101.88 406.12 222.35 444.50 254.23C482.88 286.11 448.91 258.29 450.81 260.50C452.70 262.71 454.21 264.67 455.86 267.50C457.50 270.33 459.50 274.50 460.68 277.50C461.85 280.50 462.36 282.67 462.90 285.50C463.44 288.33 463.90 291.00 463.90 294.50C463.91 298.00 463.45 303.17 462.93 306.50C462.41 309.83 461.66 312.00 460.79 314.50C459.92 317.00 459.19 318.83 457.70 321.50C456.20 324.17 453.75 328.00 451.81 330.50C449.88 333.00 448.13 334.62 446.07 336.50C444.02 338.38 442.10 340.08 439.50 341.77C436.90 343.45 433.67 345.28 430.50 346.62C427.33 347.96 424.00 349.07 420.50 349.80C417.00 350.52 426.00 350.75 409.50 350.96C393.00 351.17 337.67 350.83 321.50 351.05C305.33 351.27 315.67 351.57 312.50 352.28C309.33 353.00 305.50 354.19 302.50 355.33C299.50 356.48 296.83 357.86 294.50 359.15C292.17 360.45 291.20 360.87 288.50 363.10C285.80 365.32 289.09 358.93 278.30 372.50C267.51 386.07 233.87 431.45 223.74 444.50C213.60 457.55 219.71 448.92 217.50 450.83C215.29 452.73 213.33 454.25 210.50 455.92C207.67 457.58 203.33 459.65 200.50 460.80C197.67 461.95 195.83 462.31 193.50 462.81C191.17 463.32 189.17 463.68 186.50 463.86C183.83 464.04 180.33 464.09 177.50 463.89C174.67 463.69 172.33 463.33 169.50 462.65C166.67 461.97 163.33 460.98 160.50 459.84C157.67 458.69 155.00 457.32 152.50 455.79C150.00 454.26 147.55 452.35 145.50 450.64C143.45 448.92 142.28 448.02 140.22 445.50C138.17 442.98 135.00 438.67 133.19 435.50C131.37 432.33 130.34 429.67 129.31 426.50C128.29 423.33 129.90 468.33 127.04 416.50C124.18 364.67 114.62 167.83 112.16 115.50C109.70 63.17 111.77 106.83 112.27 102.50C112.76 98.17 113.61 93.83 115.13 89.50C116.65 85.17 118.86 80.50 121.37 76.50C123.89 72.50 127.20 68.57 130.22 65.50Z'
    const INNER_D = 'M152.28 88.50C153.65 87.09 154.46 86.29 156.50 85.07C158.54 83.85 162.33 82.03 164.50 81.20C166.67 80.38 167.83 80.31 169.50 80.12C171.17 79.92 172.00 79.63 174.50 80.01C177.00 80.38 182.00 81.49 184.50 82.36C187.00 83.22 187.83 84.05 189.50 85.19C191.17 86.34 155.17 56.74 194.50 89.23C233.83 121.72 386.26 247.29 425.50 280.16C464.74 313.04 428.88 284.28 429.96 286.50C431.03 288.72 431.63 291.33 431.93 293.50C432.23 295.67 431.96 297.83 431.76 299.50C431.56 301.17 431.55 301.67 430.73 303.50C429.91 305.33 428.55 308.44 426.84 310.50C425.14 312.56 422.89 314.52 420.50 315.89C418.11 317.26 429.50 318.18 412.50 318.71C395.50 319.25 336.50 318.70 318.50 319.11C300.50 319.53 309.50 319.99 304.50 321.22C299.50 322.44 292.83 324.78 288.50 326.48C284.17 328.19 281.67 329.65 278.50 331.45C275.33 333.25 272.33 335.18 269.50 337.26C266.67 339.35 264.06 341.59 261.50 343.96C258.94 346.33 264.06 338.74 254.11 351.50C244.17 364.26 211.42 408.00 201.82 420.50C192.22 433.00 198.55 424.80 196.50 426.50C194.44 428.20 192.00 429.76 189.50 430.68C187.00 431.59 183.33 431.80 181.50 432.00C179.67 432.19 180.17 432.22 178.50 431.84C176.83 431.47 173.67 430.79 171.50 429.75C169.33 428.71 167.06 426.98 165.50 425.61C163.94 424.23 163.03 422.85 162.12 421.50C161.22 420.15 160.57 418.67 160.07 417.50C159.57 416.33 159.42 416.33 159.14 414.50C158.86 412.67 160.88 456.50 158.38 406.50C155.88 356.50 146.53 164.67 144.15 114.50C141.76 64.33 143.92 107.83 144.07 105.50C144.23 103.17 144.38 102.50 145.08 100.50C145.78 98.50 147.07 95.50 148.27 93.50C149.47 91.50 150.91 89.91 152.28 88.50Z'
    const TRAIL = 3

    const clamp = (value, low, high) => value < low ? low : value > high ? high : value

    function anchor(width, height) {
      return {
        x: clamp(width * 0.76, 90, Math.max(90, width - 110)),
        y: clamp(height * 0.58, 90, Math.max(90, height - 100)),
      }
    }

    function positionAt(phase) {
      return {
        x: Math.sin(phase) + 0.17 * Math.sin(2.3 * phase + 0.6),
        y: Math.sin(1.31 * phase + 0.7) + 0.15 * Math.sin(2.91 * phase),
      }
    }

    function chunkChars(entry) {
      if (!entry || entry.type !== 'transient') return 0
      const event = entry.event
      if (!event || event.type !== 'assistant/live-chunk') return 0
      const chunk = event.data?.chunk
      if (!chunk) return 0
      if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
        return typeof chunk.text === 'string' ? chunk.text.length : 0
      }
      if (chunk.type === 'tool-call-delta') {
        return typeof chunk.argumentsDelta === 'string' ? chunk.argumentsDelta.length : 0
      }
      return 0
    }

    // A visible flow cursor is reserved for calls that can actually touch the
    // screen. `cua_run_code` is also an ordinary JS runner, so inspect its
    // code for a CUA call instead of treating every call as computer use.
    function isScreenCall(name, rawArguments) {
      if (name === 'cua_flow' || name === 'cua') return true
      if (name !== 'cua_run_code') return false
      try {
        const code = JSON.parse(rawArguments ?? '{}').code
        if (typeof code !== 'string') return false
        return /\bcua\b\s*(?:\?\.|\(|\.|\[)/.test(code)
          || /\btools\s*\.\s*cua\b/.test(code)
      } catch {
        return false
      }
    }

    function createFlowEngine(ctx) {
      let nodes = null
      let listOff = null
      let bindOffs = []
      let binding = null
      let activeId = null
      let row = null
      let running = false
      let sessionRunning = false
      const screenCalls = new Set()
      let seenWindow
      let raf = 0
      let lastFrame = 0
      let phase = 0.6
      let intensity = 0
      let pulse = 0
      let opacity = 0
      let state = 'idle'
      let reducedMotion = false
      let motionQuery = null
      let recent = []

      const readList = () => {
        try { return ctx.sessions?.list?.getSnapshot?.() } catch { return undefined }
      }
      const readWindow = () => {
        try { return binding?.eventSource?.getSnapshot?.() } catch { return undefined }
      }

      function setState(next) {
        if (next === state) return
        state = next
        try { nodes?.root?.setAttribute('data-shouzhuo-flow', next) } catch {}
      }

      function unbind() {
        for (const off of bindOffs.splice(0)) {
          try { if (typeof off === 'function') off() } catch {}
        }
        binding = null
        seenWindow = undefined
        recent = []
        screenCalls.clear()
        intensity = 0
        pulse = 0
      }

      function syncRunning() {
        let next = Boolean(row?.running)
        try {
          const snapshot = binding?.session?.getSnapshot?.()
          if (typeof snapshot?.running === 'boolean') next = snapshot.running
        } catch {}
        if (next === sessionRunning) return
        sessionRunning = next
        if (!sessionRunning) {
          screenCalls.clear()
          recent = []
          pulse = 0
        }
        syncScreen()
      }

      function syncScreen() {
        const next = sessionRunning && screenCalls.size > 0
        if (next === running) return
        running = next
        if (!running) {
          recent = []
          pulse = 0
        }
        ensureFrame()
      }

      function noteCallEntry(entry) {
        if (!entry || entry.type !== 'event') return
        const event = entry.event
        if (event?.type === 'tool/call') {
          const data = event.data
          if (data && isScreenCall(data.name, data.arguments)) screenCalls.add(data.callId)
        } else if (event?.type === 'tool/result') {
          const message = event.data?.message
          const callId = message?.toolCallId ?? message?.source?.callId ?? event.data?.callId
          if (callId !== undefined) screenCalls.delete(callId)
        }
      }

      function scanWindow(windowState) {
        screenCalls.clear()
        for (const entry of windowState?.entries ?? []) noteCallEntry(entry)
        syncScreen()
      }

      function bind() {
        unbind()
        if (!activeId) return
        try { binding = ctx.sessions?.binding?.(activeId) ?? null } catch { binding = null }
        if (!binding) return
        const session = binding.session
        const events = binding.eventSource
        try {
          const off = session?.subscribe?.(() => syncRunning())
          if (typeof off === 'function') bindOffs.push(off)
        } catch {}
        try {
          const off = events?.subscribe?.(() => onWindow())
          if (typeof off === 'function') bindOffs.push(off)
        } catch {}
        const first = readWindow()
        seenWindow = first?.revision !== undefined ? 'r' + first.revision : first?.change ?? first
        scanWindow(first)
      }

      function sync() {
        const snapshot = readList()
        const rows = snapshot?.byId ? Object.values(snapshot.byId) : []
        const nextRow = rows.find(item => (item?.retainedBy?.mainView ?? 0) > 0) ?? null
        const nextId = nextRow?.id ?? null
        if (nextId !== activeId) {
          activeId = nextId
          row = nextRow
          bind()
        } else {
          row = nextRow
        }
        syncRunning()
      }

      function charge(count, at) {
        if (!running || count <= 0) return
        recent.push({ at, count })
        if (recent.length > 2000) recent.splice(0, recent.length - 2000)
        pulse = Math.min(1.8, pulse + 0.55 + Math.min(0.9, count / 80))
      }

      function onWindow() {
        const windowState = readWindow()
        if (!windowState) return
        const stamp = windowState.revision !== undefined ? 'r' + windowState.revision : windowState.change ?? windowState
        if (stamp === seenWindow) return
        seenWindow = stamp
        const change = windowState.change
        if (change?.kind === 'append') {
          const at = performance.now()
          for (const entry of change.entries ?? []) {
            noteCallEntry(entry)
            charge(chunkChars(entry), at)
          }
          syncScreen()
        } else if (change) {
          scanWindow(windowState)
        }
      }

      function wireMotion() {
        try {
          motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
          reducedMotion = Boolean(motionQuery?.matches)
          motionQuery?.addEventListener?.('change', onMotion)
        } catch {}
      }

      function onMotion() {
        reducedMotion = Boolean(motionQuery?.matches)
        ensureFrame()
      }

      function onVisibility() {
        if (!document.hidden) ensureFrame()
      }

      function attach(next) {
        if (nodes) detach()
        nodes = next
        if (!nodes?.root) {
          nodes = null
          return () => {}
        }
        running = false
        sessionRunning = false
        screenCalls.clear()
        activeId = null
        row = null
        unbind()
        try { listOff = ctx.sessions?.list?.subscribe?.(() => sync()) ?? null } catch { listOff = null }
        wireMotion()
        document.addEventListener?.('visibilitychange', onVisibility)
        try { nodes.root.setAttribute('data-shouzhuo-flow', state) } catch {}
        sync()
        ensureFrame()
        return () => {
          if (nodes === next) detach()
        }
      }

      function detach() {
        if (raf) cancelAnimationFrame(raf)
        raf = 0
        lastFrame = 0
        try { if (typeof listOff === 'function') listOff() } catch {}
        listOff = null
        unbind()
        try { motionQuery?.removeEventListener?.('change', onMotion) } catch {}
        motionQuery = null
        document.removeEventListener?.('visibilitychange', onVisibility)
        activeId = null
        row = null
        running = false
        sessionRunning = false
        screenCalls.clear()
        opacity = 0
        intensity = 0
        pulse = 0
        try {
          if (nodes?.root) {
            nodes.root.style.display = 'none'
            nodes.root.style.opacity = '0'
          }
        } catch {}
        nodes = null
        setState('idle')
      }

      function ensureFrame() {
        if (!nodes || raf) return
        raf = requestAnimationFrame(tick)
      }

      function tick() {
        raf = 0
        if (!nodes) return
        const now = performance.now()
        const width = Math.max(320, window.innerWidth || document.documentElement?.clientWidth || 1280)
        const height = Math.max(240, window.innerHeight || document.documentElement?.clientHeight || 720)
        const base = anchor(width, height)

        if (reducedMotion) {
          opacity = running ? 1 : 0
          const scale = clamp(Math.min(width, height) * 0.042, 26, 34) / VIEW
          try {
            nodes.root.style.display = running ? 'block' : 'none'
            nodes.root.style.opacity = opacity ? '0.92' : '0'
            nodes.pointer?.setAttribute('transform',
              `translate(${base.x.toFixed(2)} ${base.y.toFixed(2)}) rotate(0) scale(${scale.toFixed(4)}) translate(${-HOT_X} ${-HOT_Y})`)
            nodes.glow?.setAttribute('cx', base.x.toFixed(2))
            nodes.glow?.setAttribute('cy', base.y.toFixed(2))
            nodes.glow?.setAttribute('r', '22')
            nodes.glow?.setAttribute('stroke-opacity', '0.22')
            nodes.glow?.setAttribute('fill-opacity', '0.03')
            for (const spark of nodes.sparks ?? []) spark.setAttribute('fill-opacity', '0')
          } catch {}
          setState(running ? 'still' : 'idle')
          lastFrame = 0
          return
        }

        if (!lastFrame) lastFrame = now
        const dt = clamp((now - lastFrame) / 1000, 0.001, 0.05)
        lastFrame = now

        while (recent.length && now - recent[0].at > 1100) recent.shift()
        let rate = 0
        for (const item of recent) if (now - item.at <= 1000) rate += item.count
        const target = running ? Math.min(1, Math.sqrt(rate / 220)) : 0
        intensity += (target - intensity) * (1 - Math.exp(-dt * 9))
        phase += dt * (0.65 + 4.6 * intensity)
        pulse *= Math.exp(-dt * 4.5)
        if (pulse < 0.01) pulse = 0
        opacity += ((running ? 0.94 : 0) - opacity) * (1 - Math.exp(-dt * (running ? 9 : 6)))

        const ax = Math.min(90, width * 0.07) * (0.55 + 0.6 * intensity)
        const ay = Math.min(54, height * 0.055) * (0.55 + 0.6 * intensity)
        const here = positionAt(phase)
        const ahead = positionAt(phase + 0.015)
        const x = base.x + ax * here.x
        const y = base.y + ay * here.y
        const dx = ahead.x - here.x
        const dy = ahead.y - here.y
        const tilt = clamp(Math.atan2(dy, dx) * 180 / Math.PI * 0.2, -24, 24)
        const size = clamp(Math.min(width, height) * 0.042, 26, 34) * (1 + 0.06 * pulse)
        const scale = size / VIEW
        const shown = running || opacity > 0.003

        try {
          nodes.root.style.display = shown ? 'block' : 'none'
          nodes.root.style.opacity = shown ? opacity.toFixed(3) : '0'
          nodes.pointer?.setAttribute('transform',
            `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${tilt.toFixed(2)}) scale(${scale.toFixed(4)}) translate(${-HOT_X} ${-HOT_Y})`)
          nodes.glow?.setAttribute('cx', x.toFixed(2))
          nodes.glow?.setAttribute('cy', y.toFixed(2))
          nodes.glow?.setAttribute('r', (22 + 15 * intensity + 17 * pulse + 2 * Math.sin(phase * 1.4)).toFixed(2))
          nodes.glow?.setAttribute('stroke-opacity', (0.15 + 0.3 * intensity + 0.3 * pulse + 0.06 * Math.sin(phase * 1.4)).toFixed(3))
          nodes.glow?.setAttribute('fill-opacity', (0.02 + 0.05 * intensity + 0.09 * pulse).toFixed(3))
          for (let index = 0; index < TRAIL; index++) {
            const spark = nodes.sparks?.[index]
            if (!spark) continue
            const old = positionAt(phase - (0.12 + 0.1 * index) * (0.5 + 1.1 * intensity))
            spark.setAttribute('cx', (base.x + ax * old.x).toFixed(2))
            spark.setAttribute('cy', (base.y + ay * old.y).toFixed(2))
            spark.setAttribute('r', (size * (0.085 - index * 0.012)).toFixed(2))
            spark.setAttribute('fill-opacity', ((0.16 + 0.45 * intensity) * (1 - index * 0.23)).toFixed(3))
          }
        } catch {}

        if (running) setState(intensity > 0.045 ? 'streaming' : 'waiting')
        else if (opacity > 0.01) setState('fading')
        else setState('idle')

        if (!running && opacity < 0.01) {
          opacity = 0
          try { if (nodes?.root) { nodes.root.style.display = 'none'; nodes.root.style.opacity = '0' } } catch {}
          setState('idle')
          lastFrame = 0
          return
        }
        raf = requestAnimationFrame(tick)
      }

      return { attach, getState: () => ({ state, running, sessionRunning, screenCalls: screenCalls.size, intensity, pulse, opacity, phase, rate: recent.reduce((sum, item) => sum + item.count, 0) }) }
    }

    function apply(ctx) {
      const engine = createFlowEngine(ctx)

      function FlowCursor() {
        const rootRef = React.useRef(null)
        const pointerRef = React.useRef(null)
        const glowRef = React.useRef(null)
        const sparkRefs = [React.useRef(null), React.useRef(null), React.useRef(null)]
        React.useEffect(() => engine.attach({
          root: rootRef.current,
          pointer: pointerRef.current,
          glow: glowRef.current,
          sparks: sparkRefs.map(ref => ref.current),
        }), [])
        return h('svg', {
          ref: rootRef,
          xmlns: 'http://www.w3.org/2000/svg',
          'aria-hidden': 'true',
          focusable: 'false',
          'data-shouzhuo-flow': 'idle',
          style: {
            position: 'fixed', left: 0, top: 0, width: '100vw', height: '100vh',
            pointerEvents: 'none', userSelect: 'none', display: 'none', overflow: 'visible', opacity: 0,
          },
        },
        h('circle', { ref: glowRef, fill: '#2f81f7', stroke: '#5aa9ff', strokeWidth: 1.5, strokeOpacity: 0.18, fillOpacity: 0.03, cx: -100, cy: -100, r: 22 }),
        h('g', { ref: pointerRef },
          h('path', { d: OUTER_D, transform: 'translate(12 18)', fill: '#071120', opacity: 0.2 }),
          h('path', { d: OUTER_D, fill: '#ffffff', stroke: '#ffffff', strokeWidth: 8, strokeLinejoin: 'round' }),
          h('path', { d: INNER_D, fill: '#2f81f7' }),
        ),
        ...sparkRefs.map((ref, index) => h('circle', {
          key: `spark-${index}`, ref, cx: -100, cy: -100, r: 2.4, fill: '#72b8ff', fillOpacity: 0.3,
        })),
        )
      }

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay', id: 'shouzhuo-token-flow', order: 70,
      }, FlowCursor))
    }

    const api = { inject: ['slots', 'sessions'], apply }
    Object.defineProperty(api, '__flow', {
      value: { createFlowEngine, anchor, positionAt, chunkChars, isScreenCall, clamp }, enumerable: false,
    })
    return api
  },
})
