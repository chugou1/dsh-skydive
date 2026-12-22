import { describe } from './controls.js'

// Offer syntax only. Never retain a window tree, a field value or a row name.
// One transition at a time, using only the public, unfiltered AX result.
export function dialogHint(previous, args, result) {
  if (args.mode !== 'background' || args.query || args.vision || args.screenOnly ||
      result.incomplete || result.compact || !result.windowId || result.status !== 'dispatched' ||
      !result.tree || result.metrics?.dispatched !== 1) return
  const rows = result.tree.split('\n')
  const target = { app: args.app, windowId: result.windowId }
  const commands = rows.map(row => /^\s*- \[(\d+)\] AXMenuItem\b([^"]*)"(Edit|Modify|Rename|修改|编辑|重命名)(?:\([A-Za-z]\))?"/i.exec(row))
    .filter(m => m && !/\bdisabled\b/.test(m[2]))
  if (commands.length === 1) return { ...target, id: commands[0][1], command: commands[0][3] }

  if (previous?.app !== target.app || previous.windowId !== target.windowId ||
      /^(?:click|invoke) (\d+)(?:\nrefresh)?$/.exec(args.plan)?.[1] !== previous.id) return
  if (previous.example) {
    if (rows.some(r => /\] AXRow\b/.test(r)) && rows.some(r => /\] AX(?:PopUp|Menu)Button\b/.test(r))) {
      return { show: previous.example }
    }
    return
  }
  const dialogs = rows.filter(r => /\] (?:AXDialog|AXSheet|AXGroup subrole=AXApplicationDialog)\b/.test(r))
  if (dialogs.length !== 1) return
  const root = dialogs[0]
  const controls = []
  for (const row of rows.slice(rows.indexOf(root) + 1)) {
    if (!row.trim()) continue
    if (row.search(/\S/) <= root.search(/\S/)) break
    const item = describe(row)
    if (item) controls.push(item)
  }
  const cancel = controls.filter(c => c.role === 'Button' && /^(取消|Cancel)$/i.test(c.name))
  const labels = controls.filter(c => c.role === 'TextField' && c.value !== undefined).map(c => c.name)
  if (cancel.length !== 1 || !labels.length || labels.length > 6 || new Set(labels).size !== labels.length ||
      labels.some(s => !/^[\p{L}\p{N} _-]{1,32}$/u.test(s))) return
  const example = { op: 'apply', mode: 'background', path: [previous.command],
    items: [{ menu: '<row A>' }, { menu: '<row B>' }], read: labels, submit: cancel[0].name }
  return { ...target, id: cancel[0].id, example }
}
