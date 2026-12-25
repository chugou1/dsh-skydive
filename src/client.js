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
    const TRAIL = 3
    // Six original vector cursor skins, pinned to the same 512-unit pointer
    // space. Their artwork and embedded encodings are CC BY 4.0; attribution
    // and modification details live in assets/skins/ATTRIBUTION.md.
    const SKINS = Object.freeze([
      { id: "cinnabar", label: "朱砂 · 余烬尾迹", src: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA1MTIgNTEyIiByb2xlPSJpbWciIGFyaWEtbGFiZWxsZWRieT0idGl0bGUiPgogIDx0aXRsZSBpZD0idGl0bGUiPuacseeggiDCtyDkvZnng6zlsL7ov7nlhYnmoIc8L3RpdGxlPgogIDxkZWZzPgogICAgPGxpbmVhckdyYWRpZW50IGlkPSJib2R5IiB4MT0iMTIyIiB5MT0iNzAiIHgyPSI0MDAiIHkyPSI0NTgiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIj4KICAgICAgPHN0b3Agc3RvcC1jb2xvcj0iI2ZmY2Y5ZiIvPjxzdG9wIG9mZnNldD0iLjQyIiBzdG9wLWNvbG9yPSIjZTg1YjQyIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjOGIyMTM3Ii8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogICAgPHJhZGlhbEdyYWRpZW50IGlkPSJoYWxvIj48c3RvcCBzdG9wLWNvbG9yPSIjZmY5Yjc2IiBzdG9wLW9wYWNpdHk9Ii40MiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2ZmOWI3NiIgc3RvcC1vcGFjaXR5PSIwIi8+PC9yYWRpYWxHcmFkaWVudD4KICA8L2RlZnM+CiAgPGNpcmNsZSBjeD0iMTcwIiBjeT0iMTUwIiByPSIxNjAiIGZpbGw9InVybCgjaGFsbykiLz4KICA8ZyBmaWxsPSIjZmZjNDliIiBvcGFjaXR5PSIuOSI+PGNpcmNsZSBjeD0iNDA2IiBjeT0iMTg0IiByPSI4Ii8+PGNpcmNsZSBjeD0iNDMyIiBjeT0iMjA4IiByPSI1Ii8+PGNpcmNsZSBjeD0iNDU1IiBjeT0iMjMxIiByPSIzIi8+PC9nPgogIDxwYXRoIGQ9Ik0xMjIgNzAgMzkwIDI4NSAyNzAgMzEwIDM0MiA0MzAgMjkwIDQ1OCAyMjAgMzM4IDEyMiA0MTBaIiBmaWxsPSJ1cmwoI2JvZHkpIiBzdHJva2U9IiNmZmYwZGQiIHN0cm9rZS13aWR0aD0iNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPgogIDxwYXRoIGQ9Ik0xNTEgMTAyIDM2NSAyNjkgMjc1IDI4N00xNjcgMTMyIDI4NiAzODQiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZjZlOSIgc3Ryb2tlLXdpZHRoPSI1IiBzdHJva2UtbGluZWNhcD0icm91bmQiIG9wYWNpdHk9Ii40MiIvPgo8L3N2Zz4=" },
      { id: "celadon", label: "青瓷 · 釉光气泡", src: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA1MTIgNTEyIiByb2xlPSJpbWciIGFyaWEtbGFiZWxsZWRieT0idGl0bGUiPgogIDx0aXRsZSBpZD0idGl0bGUiPumdkueTtyDCtyDph4nlhYnmsJTms6HlhYnmoIc8L3RpdGxlPgogIDxkZWZzPgogICAgPGxpbmVhckdyYWRpZW50IGlkPSJib2R5IiB4MT0iMTIyIiB5MT0iNzAiIHgyPSI0MDAiIHkyPSI0NTgiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIj4KICAgICAgPHN0b3Agc3RvcC1jb2xvcj0iI2M5ZmZmMCIvPjxzdG9wIG9mZnNldD0iLjQyIiBzdG9wLWNvbG9yPSIjNTVhYzljIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjMTY1MDVkIi8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogICAgPHJhZGlhbEdyYWRpZW50IGlkPSJoYWxvIj48c3RvcCBzdG9wLWNvbG9yPSIjN2RlNGQxIiBzdG9wLW9wYWNpdHk9Ii40Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjN2RlNGQxIiBzdG9wLW9wYWNpdHk9IjAiLz48L3JhZGlhbEdyYWRpZW50PgogIDwvZGVmcz4KICA8Y2lyY2xlIGN4PSIxNzAiIGN5PSIxNTAiIHI9IjE2MCIgZmlsbD0idXJsKCNoYWxvKSIvPgogIDxnIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2M0ZmZmMiIgc3Ryb2tlLXdpZHRoPSI0IiBvcGFjaXR5PSIuOCI+PGNpcmNsZSBjeD0iNDA5IiBjeT0iMTkzIiByPSIxMiIvPjxjaXJjbGUgY3g9IjQ0MSIgY3k9IjIyMiIgcj0iNiIvPjxjaXJjbGUgY3g9IjQ1OCIgY3k9IjE4NyIgcj0iNCIvPjwvZz4KICA8cGF0aCBkPSJNMTIyIDcwIDM5MCAyODUgMjcwIDMxMCAzNDIgNDMwIDI5MCA0NTggMjIwIDMzOCAxMjIgNDEwWiIgZmlsbD0idXJsKCNib2R5KSIgc3Ryb2tlPSIjZTNmZmY5IiBzdHJva2Utd2lkdGg9IjYiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz4KICA8cGF0aCBkPSJNMTUxIDEwMiAzNjUgMjY5IDI3NSAyODdNMTY3IDEzMiAyODYgMzg0IiBmaWxsPSJub25lIiBzdHJva2U9IiNmMWZmZmIiIHN0cm9rZS13aWR0aD0iNSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBvcGFjaXR5PSIuNDIiLz4KPC9zdmc+" },
      { id: "pine", label: "松烟 · 松针尾迹", src: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA1MTIgNTEyIiByb2xlPSJpbWciIGFyaWEtbGFiZWxsZWRieT0idGl0bGUiPgogIDx0aXRsZSBpZD0idGl0bGUiPuadvueDnyDCtyDmnb7pkojlsL7ov7nlhYnmoIc8L3RpdGxlPgogIDxkZWZzPgogICAgPGxpbmVhckdyYWRpZW50IGlkPSJib2R5IiB4MT0iMTIyIiB5MT0iNzAiIHgyPSI0MDAiIHkyPSI0NTgiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIj4KICAgICAgPHN0b3Agc3RvcC1jb2xvcj0iI2VlZjZiOSIvPjxzdG9wIG9mZnNldD0iLjQyIiBzdG9wLWNvbG9yPSIjOTBhZDViIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjM2U1OTQ1Ii8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogICAgPHJhZGlhbEdyYWRpZW50IGlkPSJoYWxvIj48c3RvcCBzdG9wLWNvbG9yPSIjYzVlMThiIiBzdG9wLW9wYWNpdHk9Ii4zNiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2M1ZTE4YiIgc3RvcC1vcGFjaXR5PSIwIi8+PC9yYWRpYWxHcmFkaWVudD4KICA8L2RlZnM+CiAgPGNpcmNsZSBjeD0iMTcwIiBjeT0iMTUwIiByPSIxNjAiIGZpbGw9InVybCgjaGFsbykiLz4KICA8ZyBmaWxsPSIjZDlmNGE0IiBvcGFjaXR5PSIuOSI+PHBhdGggZD0iTTQyNCAxOThxMTMtOCAyMi0yLTEzIDktMjIgMloiLz48cGF0aCBkPSJNNDQ5IDIyOHExNC01IDIwIDMtMTQgNC0yMC0zWiIvPjxwYXRoIGQ9Ik00NjAgMTk1cTExLTEzIDE5LTEzLTUgMTQtMTkgMTNaIi8+PC9nPgogIDxwYXRoIGQ9Ik0xMjIgNzAgMzkwIDI4NSAyNzAgMzEwIDM0MiA0MzAgMjkwIDQ1OCAyMjAgMzM4IDEyMiA0MTBaIiBmaWxsPSJ1cmwoI2JvZHkpIiBzdHJva2U9IiNmNmZmZGQiIHN0cm9rZS13aWR0aD0iNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPgogIDxwYXRoIGQ9Ik0xNTEgMTAyIDM2NSAyNjkgMjc1IDI4N00xNjcgMTMyIDI4NiAzODQiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZmZlYiIgc3Ryb2tlLXdpZHRoPSI1IiBzdHJva2UtbGluZWNhcD0icm91bmQiIG9wYWNpdHk9Ii40MiIvPgo8L3N2Zz4=" },
      { id: "frost", label: "月白 · 霜星尾迹", src: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA1MTIgNTEyIiByb2xlPSJpbWciIGFyaWEtbGFiZWxsZWRieT0idGl0bGUiPgogIDx0aXRsZSBpZD0idGl0bGUiPuaciOeZvSDCtyDpnJzmmJ/lsL7ov7nlhYnmoIc8L3RpdGxlPgogIDxkZWZzPgogICAgPGxpbmVhckdyYWRpZW50IGlkPSJib2R5IiB4MT0iMTIyIiB5MT0iNzAiIHgyPSI0MDAiIHkyPSI0NTgiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIj4KICAgICAgPHN0b3Agc3RvcC1jb2xvcj0iI2ZmZmZmZiIvPjxzdG9wIG9mZnNldD0iLjQyIiBzdG9wLWNvbG9yPSIjYzBkM2ViIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjNzM4ZGFmIi8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogICAgPHJhZGlhbEdyYWRpZW50IGlkPSJoYWxvIj48c3RvcCBzdG9wLWNvbG9yPSIjZThmNWZmIiBzdG9wLW9wYWNpdHk9Ii41MiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2U4ZjVmZiIgc3RvcC1vcGFjaXR5PSIwIi8+PC9yYWRpYWxHcmFkaWVudD4KICA8L2RlZnM+CiAgPGNpcmNsZSBjeD0iMTcwIiBjeT0iMTUwIiByPSIxNjAiIGZpbGw9InVybCgjaGFsbykiLz4KICA8ZyBmaWxsPSJub25lIiBzdHJva2U9IiNmM2Y4ZmYiIHN0cm9rZS13aWR0aD0iMyIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBvcGFjaXR5PSIuOTUiPjxwYXRoIGQ9Ik00MzAgMTgxdjMyTTQxNyAxODlsMjYgMTZNNDQzIDE4OWwtMjYgMTYiLz48cGF0aCBkPSJNNDYzIDIyM3YxNk00NTYgMjI3bDE0IDhNNDcwIDIyN2wtMTQgOCIvPjwvZz4KICA8cGF0aCBkPSJNMTIyIDcwIDM5MCAyODUgMjcwIDMxMCAzNDIgNDMwIDI5MCA0NTggMjIwIDMzOCAxMjIgNDEwWiIgZmlsbD0idXJsKCNib2R5KSIgc3Ryb2tlPSIjZmZmIiBzdHJva2Utd2lkdGg9IjYiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz4KICA8cGF0aCBkPSJNMTUxIDEwMiAzNjUgMjY5IDI3NSAyODdNMTY3IDEzMiAyODYgMzg0IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iNSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBvcGFjaXR5PSIuNTIiLz4KPC9zdmc+" },
      { id: "indigo", label: "靛青 · 星屑尾迹", src: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA1MTIgNTEyIiByb2xlPSJpbWciIGFyaWEtbGFiZWxsZWRieT0idGl0bGUiPgogIDx0aXRsZSBpZD0idGl0bGUiPumdm+mdkiDCtyDmmJ/lsZHlsL7ov7nlhYnmoIc8L3RpdGxlPgogIDxkZWZzPgogICAgPGxpbmVhckdyYWRpZW50IGlkPSJib2R5IiB4MT0iMTIyIiB5MT0iNzAiIHgyPSI0MDAiIHkyPSI0NTgiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIj4KICAgICAgPHN0b3Agc3RvcC1jb2xvcj0iI2MxZDRmZiIvPjxzdG9wIG9mZnNldD0iLjQyIiBzdG9wLWNvbG9yPSIjNjA3OWM3Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjMjQyZTYyIi8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogICAgPHJhZGlhbEdyYWRpZW50IGlkPSJoYWxvIj48c3RvcCBzdG9wLWNvbG9yPSIjOTFhN2ZmIiBzdG9wLW9wYWNpdHk9Ii40Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjOTFhN2ZmIiBzdG9wLW9wYWNpdHk9IjAiLz48L3JhZGlhbEdyYWRpZW50PgogIDwvZGVmcz4KICA8Y2lyY2xlIGN4PSIxNzAiIGN5PSIxNTAiIHI9IjE2MCIgZmlsbD0idXJsKCNoYWxvKSIvPgogIDxnIGZpbGw9IiNkN2UxZmYiPjxwYXRoIGQ9Im00MjUgMTc4IDQgMTAgMTAgNC0xMCA0LTQgMTAtNC0xMC0xMC00IDEwLTRaIi8+PGNpcmNsZSBjeD0iNDUyIiBjeT0iMjE4IiByPSI0Ii8+PGNpcmNsZSBjeD0iNDY4IiBjeT0iMTkzIiByPSIzIi8+PC9nPgogIDxwYXRoIGQ9Ik0xMjIgNzAgMzkwIDI4NSAyNzAgMzEwIDM0MiA0MzAgMjkwIDQ1OCAyMjAgMzM4IDEyMiA0MTBaIiBmaWxsPSJ1cmwoI2JvZHkpIiBzdHJva2U9IiNlZWYyZmYiIHN0cm9rZS13aWR0aD0iNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPgogIDxwYXRoIGQ9Ik0xNTEgMTAyIDM2NSAyNjkgMjc1IDI4N00xNjcgMTMyIDI4NiAzODQiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZhZmZmZiIgc3Ryb2tlLXdpZHRoPSI1IiBzdHJva2UtbGluZWNhcD0icm91bmQiIG9wYWNpdHk9Ii40MiIvPgo8L3N2Zz4=" },
      { id: "tide", label: "潮蓝 · 浪花尾迹", src: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA1MTIgNTEyIiByb2xlPSJpbWciIGFyaWEtbGFiZWxsZWRieT0idGl0bGUiPgogIDx0aXRsZSBpZD0idGl0bGUiPua9ruiTnSDCtyDmtaroirHlsL7ov7nlhYnmoIc8L3RpdGxlPgogIDxkZWZzPgogICAgPGxpbmVhckdyYWRpZW50IGlkPSJib2R5IiB4MT0iMTIyIiB5MT0iNzAiIHgyPSI0MDAiIHkyPSI0NTgiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIj4KICAgICAgPHN0b3Agc3RvcC1jb2xvcj0iI2Q1ZjdmZiIvPjxzdG9wIG9mZnNldD0iLjQyIiBzdG9wLWNvbG9yPSIjNDlhYWRiIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjMWQ0ZDhlIi8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogICAgPHJhZGlhbEdyYWRpZW50IGlkPSJoYWxvIj48c3RvcCBzdG9wLWNvbG9yPSIjNzhkOGZmIiBzdG9wLW9wYWNpdHk9Ii40MiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzc4ZDhmZiIgc3RvcC1vcGFjaXR5PSIwIi8+PC9yYWRpYWxHcmFkaWVudD4KICA8L2RlZnM+CiAgPGNpcmNsZSBjeD0iMTcwIiBjeT0iMTUwIiByPSIxNjAiIGZpbGw9InVybCgjaGFsbykiLz4KICA8ZyBmaWxsPSJub25lIiBzdHJva2U9IiNjMmYyZmYiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBvcGFjaXR5PSIuOSI+PHBhdGggZD0iTTQwNSAxOTRxMTYtMTUgMzIgMHQzMiAwIi8+PHBhdGggZD0iTTQyMSAyMjRxMTMtMTEgMjYgMCIvPjwvZz4KICA8cGF0aCBkPSJNMTIyIDcwIDM5MCAyODUgMjcwIDMxMCAzNDIgNDMwIDI5MCA0NTggMjIwIDMzOCAxMjIgNDEwWiIgZmlsbD0idXJsKCNib2R5KSIgc3Ryb2tlPSIjZWJmYmZmIiBzdHJva2Utd2lkdGg9IjYiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz4KICA8cGF0aCBkPSJNMTUxIDEwMiAzNjUgMjY5IDI3NSAyODdNMTY3IDEzMiAyODYgMzg0IiBmaWxsPSJub25lIiBzdHJva2U9IiNmNWZkZmYiIHN0cm9rZS13aWR0aD0iNSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBvcGFjaXR5PSIuNDIiLz4KPC9zdmc+" },
    ])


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

    function createFlowEngine(ctx, options = {}) {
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
      let skin = null
      let skinIndex = -1
      const randomSkin = typeof options?.random === 'function' ? options.random : Math.random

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

      function chooseSkin() {
        if (SKINS.length === 0) return
        let index = Math.floor(Number(randomSkin()) * SKINS.length)
        if (!Number.isFinite(index) || index < 0) index = 0
        if (index >= SKINS.length) index = SKINS.length - 1
        if (SKINS.length > 1 && index === skinIndex) index = (index + 1) % SKINS.length
        skinIndex = index
        skin = SKINS[index]
        try { nodes?.skin?.setAttribute('href', skin.src) } catch {}
        try { nodes?.root?.setAttribute('data-shouzhuo-skin', skin.id) } catch {}
      }

      function syncScreen() {
        const next = sessionRunning && screenCalls.size > 0
        if (next === running) return
        running = next
        if (running) {
          chooseSkin()
        } else {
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

      return { attach, getState: () => ({ state, running, sessionRunning, screenCalls: screenCalls.size, intensity, pulse, opacity, phase, rate: recent.reduce((sum, item) => sum + item.count, 0), skin: skin?.id ?? null }) }
    }

    function apply(ctx) {
      const engine = createFlowEngine(ctx)

      function FlowCursor() {
        const rootRef = React.useRef(null)
        const pointerRef = React.useRef(null)
        const skinRef = React.useRef(null)
        const glowRef = React.useRef(null)
        const sparkRefs = [React.useRef(null), React.useRef(null), React.useRef(null)]
        React.useEffect(() => engine.attach({
          root: rootRef.current,
          pointer: pointerRef.current,
          skin: skinRef.current,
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
          h('image', { ref: skinRef, href: '', x: 0, y: 0, width: VIEW, height: VIEW, preserveAspectRatio: 'xMidYMid meet' }),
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
      value: { createFlowEngine, anchor, positionAt, chunkChars, isScreenCall, clamp, skins: SKINS }, enumerable: false,
    })
    return api
  },
})
