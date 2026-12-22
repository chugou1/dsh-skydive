import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { extendedCase } from './extended.js'

const { rows } = JSON.parse(readFileSync(new URL('extended-natural-result.json', import.meta.url), 'utf8'))
const row = rows.find(r => r.group === 'flow' && r.task === 'handover' && r.pair === 1)
const task = extendedCase('handover', 0)
const [wave, state, name, next] = task.source.original[2].split(' | ')
const line = task.destination.expected.find(s => s.startsWith(name + ' | '))
const [, oldId, newId] = line.split(' | ')
const inputs = row.interaction.inputMs
assert.ok(row.success && row.completed === row.required && row.inputs.length === inputs.length)

// A single run, never a speed comparison. One tick per submitted input.
// The playhead follows recorded time at 8x with a short pause at the end.
export function handover(lang) {
  const zh = lang === 'zh'
  const total = (row.totalMs / 1000).toFixed(2) + ' s'
  const title = zh ? '三窗口交接' : 'Three-window handover'
  const description = zh ? '一次实测，时间轴上每个刻度代表一次原生输入。' : 'One trial. Each tick is a native input.'
  const receipt = row.completed + '/' + row.required + (zh ? ' 项通过' : ' checks passed')
  const label = zh ? '第 1 组 · 实测' : 'Trial 1'
  const count = inputs.length + (zh ? ' 次输入' : ' inputs')
  const checks = '<path d="m0 7 5 5L16 1" fill="none" stroke="#087a66" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
  const doc = '<path d="M2 1h10l6 6v14H2zM12 1v7h6M6 12h8M6 16h6"/>'
  const bookmark = '<path d="M3 1h14v20l-7-5-7 5z"/>'
  const cards = [
    [doc, 'Manifest.odt', wave + '  ·  ' + state, name, zh ? '读取清单' : 'Read manifest'],
    [bookmark, zh ? '书签管理器' : 'Bookmarks', next, oldId + '  →  ' + newId, zh ? '更新书签' : 'Update links'],
    [doc, 'Report.odt', line, task.destination.expected.at(-2), zh ? '写回交接单' : 'Save report'],
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="450" viewBox="0 0 864 360" role="img" aria-labelledby="title desc">
  <title id="title">${title} · ${receipt} · ${total}</title>
  <desc id="desc">${description} ${count} · 8×</desc>
  <defs>
    <linearGradient id="bg" x2="1" y2=".5"><stop stop-color="#eff9ff"/><stop offset=".5" stop-color="#e7efff"/><stop offset="1" stop-color="#eeecff"/></linearGradient>
    <linearGradient id="rail"><stop stop-color="#1dbbbf"/><stop offset=".5" stop-color="#397cfc"/><stop offset="1" stop-color="#6656ed"/></linearGradient>
  </defs>
  <style>
    text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;fill:#142445;font-size:19px;font-weight:500}
    .small{font-size:17px;fill:#506485}.strong{font-weight:650}.title{font-size:26px;font-weight:660}.value{font-size:21px;font-weight:650;fill:#275acf}
    .head{animation:play ${(row.totalMs / 800).toFixed(3)}s linear infinite}
    @keyframes play{0%{transform:translateX(0)}80%,100%{transform:translateX(790px)}}
    @media (prefers-reduced-motion:reduce){.head{display:none}}
  </style>
  <rect x=".5" y=".5" width="863" height="359" fill="url(#bg)" rx="22" stroke="#d7e3fa"/>
  <text x="33" y="47" class="title">${title}</text>
  <text x="${zh ? 183 : 368}" y="46" class="small">${label}</text>
  <g transform="translate(${zh ? 701 : 616} 31)">${checks}</g>
  <text x="830" y="47" text-anchor="end" class="strong" style="fill:#087a66">${receipt}</text>
  ${cards.map(([icon, app, first, second, action], i) => `<g transform="translate(${32 + i * 278} 74)">
    <rect y="4" width="244" height="157" rx="13" fill="#4651b0" opacity=".06"/>
    <rect width="244" height="157" rx="13" fill="#fff" stroke="#cedcf3"/>
    <g transform="translate(18 16)" fill="none" stroke="#4269dd" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">${icon}</g>
    <text x="50" y="34" class="strong">${app}</text>
    <path d="M0 51h244" stroke="#e5ebf6"/>
    <text x="18" y="80" class="small">${first}</text>
    <text x="18" y="111" class="value">${second}</text>
    <text x="18" y="140" class="small">${action}</text>
  </g>`).join('\n  ')}
  <path d="M284 153h18m-6-6 6 6-6 6M562 153h18m-6-6 6 6-6 6" fill="none" stroke="#5f7bc6" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="M37 277h790" stroke="url(#rail)" stroke-width="3" stroke-linecap="round" opacity=".45"/>
  <path d="${inputs.map(ms => 'M' + (37 + ms * 790 / row.totalMs).toFixed(1) + ' 269v16').join('')}" stroke="url(#rail)" stroke-width="3.2" stroke-linecap="round"/>
  <g class="head"><circle cx="37" cy="277" r="13" fill="#496bfc" opacity=".19"/><circle cx="37" cy="277" r="7" fill="#305df1" stroke="#fff" stroke-width="2.5"/></g>
  <text x="33" y="327" class="strong">0 s</text>
  <text x="432" y="327" text-anchor="middle" class="small">${count}  ·  ${zh ? '8 倍速回放' : '8× replay'}</text>
  <text x="830" y="327" text-anchor="end" class="strong">${total}</text>
</svg>
`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const lang of ['zh', 'en']) writeFileSync(new URL('../../docs/assets/handover.' + lang + '.svg', import.meta.url), handover(lang))
}
