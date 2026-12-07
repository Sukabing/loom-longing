const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' })

export function statusText(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/\s+/gu, ' ').trim()
}

const SHORT_MAX = 28
const SHORT_BOUNDARY = new Set(['，', '。', '、', '；', '：', '！', '？', '·', '…', '—', '-', '/'])

/** 在预算内截断：优先断在标点边界（且保留至少约四成内容），断不了就按字形硬截。 */
function takeWithinBoundary(segs, budget) {
  if (budget <= 0) return []
  if (segs.length <= budget) return segs
  let cut = budget
  for (let i = budget - 1; i >= Math.ceil(budget * 0.4); i--) {
    if (SHORT_BOUNDARY.has(segs[i])) { cut = i; break }
  }
  const out = segs.slice(0, cut)
  while (out.length && SHORT_BOUNDARY.has(out[out.length - 1])) out.pop()
  return out.length ? out : segs.slice(0, budget)
}

// 2026-12-07：上限从 10 字放宽到 28 字（含「-」），地点先保短段（至多 12 字、活动短时可多占），
// 任务超额时优先断在完整词组边界，别再从一句话中间切出「卧室-谷时画一张：敞」这种半截。
export function shortStatus(location, task) {
  const chars = (value) => Array.from(segmenter.segment(statusText(value).replace(/\s+/gu, '')), part => part.segment)
  const place = chars(location)
  const work = chars(task)
  if (!place.length || !work.length) {
    const only = place.length ? place : work
    return takeWithinBoundary(only, SHORT_MAX).join('') || '暂无状态'
  }
  let placeTake = Math.min(place.length, 12)
  if (place.length > 12 && work.length < SHORT_MAX - 1 - 12) {
    placeTake = Math.min(place.length, SHORT_MAX - 1 - work.length)
  }
  const placeSegs = place.length > placeTake ? takeWithinBoundary(place, placeTake) : place
  const taskBudget = SHORT_MAX - 1 - placeSegs.length
  const workSegs = takeWithinBoundary(work, Math.max(0, taskBudget))
  return placeSegs.join('') + '-' + workSegs.join('')
}

export function resolveConsoleStatus({ environment, schedule, taskOverride, legacyScene }) {
  const current = schedule?.current
  const apartment = statusText(environment?.room?.name)
  const plannedLocation = statusText(current?.location) || statusText(current?.scene)
  const fallback = statusText(legacyScene)
  const location = apartment || plannedLocation || fallback
  const task = statusText(taskOverride) || statusText(current?.activity)
  const outfit = statusText(environment?.outfit?.name) || statusText(current?.outfitLabel)
  return {
    location,
    locationSource: apartment ? 'apartment' : plannedLocation ? 'schedule' : fallback ? 'longing' : null,
    outfit,
    task,
    taskOverride: Boolean(statusText(taskOverride)),
    short: shortStatus(location, task),
  }
}
