// The provider reports one anonymous AX text area per plain-text paragraph.
// Only rewrite fully selected paragraphs whose visible values can be verified.
const area = /^\s*-?\s*\[[\w.:/\-]+\] AXTextArea\s+/
const paragraph = /^((?:[\w.:-]+(?:=[\w.:-]+)?\s+)*)= ("(?:[^"\\]|\\.)*") (.*)$/u

function lines(view, selected) {
  if (view.incomplete || view.secureFocus) return
  const result = []
  for (const row of view.tree.split('\n')) {
    if (!area.test(row)) continue
    const content = row.replace(area, '')
    const m = paragraph.exec(content)
    if (!m) {
      // Labeled style controls are not document paragraphs.
      if (/^[^"]+"[^"]+" = /.test(content) && !/\bselected\b/.test(content)) continue
      return
    }
    if (!/\bvalueWritable=true\b/.test(m[1])) return
    let text
    try { text = JSON.parse(m[2]) } catch { return }
    if (!text || /[\r\n\x00-\x1f]/u.test(text)) return
    if (selected && (!/\bselected\b/.test(m[1]) ||
        !m[3].startsWith('selection=[0,' + text.length + '] selectedText=' + m[2]))) return
    result.push(text)
  }
  if (!result.length || result.join('\n').length > 4096) return
  return result
}

export function replaceLines(view, changes, wholeDocument = false) {
  const before = lines(view, true)
  if (!before) throw new Error('Select all plain-text paragraphs and check the selection before replacing lines')
  let text
  if (wholeDocument) {
    if (before.length !== changes.length || before.some((line, i) => line !== changes[i][0])) {
      throw new Error('Whole document must match the exact selected paragraphs in order')
    }
    text = changes.map(([, line]) => line).join('\n')
  } else {
    const replacements = new Map(changes)
    for (const old of replacements.keys()) {
      if (before.filter(line => line === old).length !== 1) throw new Error('Each source line must occur exactly once')
    }
    text = before.map(line => replacements.get(line) ?? line).join('\n')
  }
  if (text.length > 4096) throw new Error('Replacement exceeds the selection limit')
  return { text, verify: next => lines(next, false)?.join('\n') === text }
}

// Keep paragraph boundaries explicit in the model's observation. Never expose
// content from outside a filtered, redacted or truncated public tree.
export function visibleParagraphs(frame) {
  if (!frame.tree || frame.incomplete || !frame.tree.includes('AXTextArea')) return
  const values = lines(frame, false)
  if (values?.length >= 2 && values.length <= 64) return values
}
