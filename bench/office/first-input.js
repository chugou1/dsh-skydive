import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const data = JSON.parse(readFileSync(new URL('natural-static-result.json', import.meta.url), 'utf8'))

// Both bars start at zero and use the same scale. Use unrounded times for the delta.
export function firstInputChart(lang) {
  const { builtin, flow } = data.all
  const base = builtin.firstMs.median
  const current = flow.firstMs.median
  const n = builtin.firstMs.n
  if (n !== flow.firstMs.n || n !== builtin.trials || n !== flow.trials) {
    throw new Error('First input chart requires an input in every paired trial')
  }
  const zh = lang === 'zh'
  const seconds = ms => (ms / 1000).toFixed(2) + (zh ? ' 秒' : ' s')
  const change = ((current / base - 1) * 100).toFixed(1).replace('-', '−') + '%'
  const title = zh ? '首动作等待时间' : 'Time to first input'
  const sample = zh ? '中位数 · 每组 ' + n + ' 次' : 'Median · ' + n + ' trials per tool'
  const name = zh ? 'DSH 内置' : 'DSH built-in'
  const width = ms => Math.round(420 * ms / Math.max(current, base))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 174" width="960" height="232" role="img" aria-labelledby="title description">
  <title id="title">${title} · ${sample}</title>
  <desc id="description">${name} ${seconds(base)}, Skydive ${seconds(current)} (${change})</desc>
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif; font-size: 18px; fill: #1b2232 }
    .panel { fill: #f6f8fc; stroke: #e1e6ef }
    .muted { fill: #58677d; font-size: 16px }
    .accent { fill: #2458ca }
    .base { fill: #a7b4c7 }
    @media (prefers-color-scheme: dark) {
      text { fill: #f0f3fa }
      .panel { fill: #161d28; stroke: #30394a }
      .muted { fill: #b4bfd0 }
      .accent { fill: #8fb8ff }
      .base { fill: #73829a }
    }
  </style>
  <defs>
    <linearGradient id="flow">
      <stop stop-color="#2cc9d8"/>
      <stop offset=".65" stop-color="#438bff"/>
      <stop offset="1" stop-color="#625af4"/>
    </linearGradient>
  </defs>
  <rect class="panel" x=".5" y=".5" width="719" height="173" rx="14"/>
  <text x="26" y="37" font-weight="600">${title}</text>
  <text x="694" y="37" class="muted" text-anchor="end">${sample}</text>
  <text x="26" y="86">${name}</text>
  <rect class="base" x="146" y="70" width="${width(base)}" height="18" rx="5"/>
  <text x="${162 + width(base)}" y="86" font-weight="600">${seconds(base)}</text>
  <text x="26" y="134" font-weight="600">Skydive</text>
  <rect fill="url(#flow)" x="146" y="118" width="${width(current)}" height="18" rx="5"/>
  <text x="${162 + width(current)}" y="134" font-weight="600">${seconds(current)}<tspan dx="14" class="accent">${change}</tspan></text>
</svg>
`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const lang of ['zh', 'en']) {
    writeFileSync(new URL('../../docs/assets/first-input.' + lang + '.svg', import.meta.url), firstInputChart(lang))
  }
}
