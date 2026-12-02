const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' })

export function statusText(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/\s+/gu, ' ').trim()
}

export function shortStatus(location, task) {
  const chars = (value) => Array.from(segmenter.segment(statusText(value).replace(/\s+/gu, '')), part => part.segment)
  const place = chars(location)
  const work = chars(task)
  if (!place.length || !work.length) return (place.length ? place : work).slice(0, 10).join('') || '暂无状态'
  const placeLength = Math.min(place.length, Math.max(4, 9 - work.length))
  return place.slice(0, placeLength).join('') + '-' + work.slice(0, 9 - placeLength).join('')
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
