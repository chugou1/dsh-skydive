// DSH's Windows provider uses UI Automation role names, while the macOS
// provider uses AX names. Normalize the former into the engine's existing
// sparse AX dialect so the same safety checks and action rules work on both.
const roles = new Map(Object.entries({
  Window: 'AXWindow', Text: 'AXStaticText', Edit: 'AXTextField',
  Document: 'AXTextArea', Other: 'AXGroup', Pane: 'AXGroup',
  Header: 'AXHeading', Hyperlink: 'AXLink', PasswordBox: 'AXSecureTextField',
  PopUpButton: 'AXPopUpButton',
}))

export function normalizeRow(row) {
  const match = /^(\s*-?\s*\[[^\]\r\n]+\]\s+)([A-Za-z][A-Za-z0-9]*)(?=\s|$)(.*)$/u.exec(row)
  if (!match || match[2].startsWith('AX')) return row
  const [, prefix, rawRole, suffix] = match
  const role = roles.get(rawRole) ?? 'AX' + rawRole
  if (role !== 'AXCheckBox') return prefix + role + suffix
  return prefix + role + suffix
    .replace(/ = "true"/i, ' = "1"')
    .replace(/ = "false"/i, ' = "0"')
}

export function normalizeTree(tree) {
  return typeof tree === 'string' && tree ? tree.split('\n').map(normalizeRow).join('\n') : tree
}
