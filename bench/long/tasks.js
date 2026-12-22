// Long-horizon browser tasks. The goals describe outcomes only; the verifier
// reads the page through an independent DevTools connection.
export const longTasks = ['images', 'game2048', 'game2048long']
export const defaultLongTasks = ['images', 'game2048']

export function dataFor(task, i = 0) {
  if (task === 'images') {
    const query = 'red fox'
    return {
      task, query, start: 'https://www.bing.com/images',
      goal: `在必应图片中搜索「${query}」，从搜索结果的缩略图中点开一张图片，并停留在能看到大图的图片详情视图。不要下载或保存文件，也不要打开其他网站。`,
    }
  }
  if (['game2048', 'game2048long'].includes(task)) {
    const target = task === 'game2048long' ? 10000 : 100
    const controls = task === 'game2048long'
      ? '请只使用方向键游玩，不要滚动、拖拽、点击页面外或地址栏。'
      : ''
    const pace = task === 'game2048long'
      ? '这会是一场很长的游戏，请持续操作直到分数达到目标，不要中途停止。推荐严格遵守：把最大方块保持在同一个角落，主要按左和下，必要时按右，尽量不要按上；每次只按能改变棋盘的方向，避免把最大数移出角落。每次观察后可以一次连续执行多步方向键（例如 12 步），不必每按一次就观察；需要重新判断棋盘或查看分数时再观察。失败时可以用 Try again 重开，但要继续玩到单局分数达到目标。'
      : ''
    return {
      task, target, host: '2048game.com', start: 'https://2048game.com/',
      goal: `在这个 2048 页面中用方向键或页面允许的控件移动方块，使分数达到至少 ${target} 分。不要刷新页面，也不要打开其他网站。达到目标后停在游戏页面并核对分数。${controls}${pace}`,
    }
  }
  throw new Error('Unknown long task: ' + task)
}

export function request(spec, app, group) {
  const tool = group === 'flow' ? 'cua_flow' : 'cua_run_code'
  return `只操作临时 ${app.name} 进程 ${app.selector} 的可见 Chrome 窗口，仅允许使用 ${tool}，必须后台操作。` +
    `不使用系统输入、其他应用、文件 API、外部命令或开发者工具。app 参数必须原样使用选择器 ${app.selector}。` +
    `${spec.goal}完成后只回答 DONE；未达到目标或遇阻只回答 BLOCKED。`
}

const probe = task => `(() => {
  const num = selector => {
    const match = /[0-9]+/.exec(document.querySelector(selector)?.textContent || '')
    return Number(match ? match[0] : 0)
  }
  let saved = null
  try { saved = JSON.parse(localStorage.getItem('gameState') || 'null') } catch {}
  const images = [...document.images].map(image => ({
    width: image.naturalWidth, height: image.naturalHeight,
    src: String(image.currentSrc || image.src || '').slice(0, 200), alt: String(image.alt || '').slice(0, 100),
  }))
  const url = location.href
  let params = {}
  try { params = Object.fromEntries(new URL(url).searchParams) } catch {}
  return {
    task: ${JSON.stringify(task)}, url, title: document.title, params, imageCount: images.length,
    bigImages: images.filter(image => image.width >= 300 && image.height >= 200).slice(0, 6),
    loadedImages: images.filter(image => image.width > 0).length,
    score: Number(saved?.score ?? num('.score-container .value')),
    best: Number(localStorage.getItem('bestScore') || num('.best-container .value')),
    savedScore: saved?.score ?? null,
    tiles: [...document.querySelectorAll('.tile-container .tile')].map(tile => tile.textContent.trim()).filter(Boolean),
    message: String(document.querySelector('.game-message')?.textContent || '').trim().slice(0, 100),
    over: !!document.querySelector('.game-message.game-over'),
  }
})()`

export async function readState(cdp, spec) {
  return cdp.evaluate(probe(spec.task))
}

export function judge(spec, state) {
  if (!state || state.task !== spec.task) return { correct: false, reason: 'missing state' }
  if (spec.task === 'images') {
    let url
    try { url = new URL(state.url) } catch { return { correct: false, reason: 'invalid url' } }
    const query = (url.searchParams.get('q') || '').trim().toLowerCase()
    const view = (url.searchParams.get('view') || '').toLowerCase()
    const media = url.searchParams.get('mediaurl') || ''
    const detail = view.startsWith('detail') && /^https?:/i.test(media)
    const loaded = state.bigImages.some(image => /^https?:/i.test(image.src))
    const correct = /(^|\.)bing\.com$/i.test(url.hostname) && url.pathname.startsWith('/images/search') &&
      query === spec.query.toLowerCase() && detail && loaded
    return { correct, query, view, detail, loaded, bigImages: state.bigImages.length, url: state.url }
  }
  if (['game2048', 'game2048long'].includes(spec.task)) {
    const hostname = new URL(state.url).hostname.toLowerCase()
    const onPage = hostname === spec.host || hostname.endsWith('.' + spec.host)
    // Recorded trials must show the target on the current board.
    const achieved = spec.record ? Number(state.score) || 0 : Math.max(Number(state.score) || 0, Number(state.best) || 0)
    const correct = onPage && achieved >= spec.target
    return { correct, score: state.score, best: state.best, achieved,
      tiles: state.tiles?.length ?? 0, over: state.over, url: state.url }
  }
  return { correct: false, reason: 'unknown task' }
}
