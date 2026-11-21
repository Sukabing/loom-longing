/**
 * 她自己的第一人称记录（2026-11-18 新增）。
 *
 * 为什么有这个文件：注入层此前是**纯只读**的 —— 代码读数值、读日记、拼句子，
 * 模型没有任何路径把自己的心理写回状态。于是每一轮她都要重新被喂一遍结论，
 * 没有积累、没有连续性：同一组数值永远出同一段「内心」。人类不是这样运作的 ——
 * 人的感觉是「上次我觉得是这样，现在不一样了，因为……」。缺的就是「上一次」。
 *
 * 分工（对应 docs/DESIGN.md 16.1）：
 *   - 七维数值是传感器读数；这里只存**她自己写下的命名**，代码不替她翻译；
 *   - 所以这个文件里没有任何感受词，只有存（noteFeel）、取（feelLines）、
 *     比差值（driftOf）三个动作；
 *   - 写入通道在通道插件（dsh-qq-onebot 出站摘「（心：…）」行），读回在 prompt.js。
 *
 * 查重口径（2026-11-18 定）：**只拦逐字复读**，不做字面相似度门。
 * 「今天不太想被碰」和「今天有点不想说话」字符集重合 ≈ 0.57，按 0.6 的相似度门
 * 会被误杀 —— 同一组数值没事件的时候，内心就该差不多，那是真实不是故障。
 * 「要换角度」的压力只来自 driftOf：数值动了才提示改写，没动就允许保持原样。
 */

import { DIMS } from './curve.js'

/** 注入用的维度中文名（与 mood.js 刻度行的叫法一致）。 */
export const DIM_NAMES = {
  lust: '性欲',
  lewd: '界限',
  possess: '占有',
  shame: '羞耻',
  resist: '理智',
  fatigue: '疲劳',
  affection: '亲近',
}

const RING_MAX = 24

/** 查重前先把标点抹掉：只看字面本身。 */
const PUNCT = /[\s，。、！？!?.,;；:：·「」『』【】\[\]（）()'"“”\-—–…~～]/g
const norm = (s) => String(s ?? '').replace(PUNCT, '')

/** 清洗：单行、去框、限长。她写的东西要进状态文件，先消毒。 */
export function cleanFeel(text, max = 60) {
  const cap = Math.max(10, Math.min(200, Math.round(Number(max) || 60)))
  return String(text ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[「」『』【】\[\]<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, cap)
}

/** 和最近几条比：逐字（或近乎逐字）一样才算复读。窗口 3 条，防 ABAB 循环。 */
function isRepeat(text, prev, window = 3) {
  const a = norm(text)
  if (!a) return false
  return prev.slice(-window).some((f) => {
    const b = norm(f?.text)
    if (!b) return false
    if (b === a) return true
    // 短句（<4 字）只做全等：一个「烦」不该挡掉窗口里所有含「烦」的内心（审计 P3-1）
    if (a.length < 4 || b.length < 4) return false
    return b.includes(a) || a.includes(b)
  })
}

/**
 * 写一条她自己的内心。返回落盘的那条（带七维快照），空文本或复读返回 null 不写。
 * 不抛错 —— 写入通道挂在出站链路上，绝不能因为它挡住发送。
 */
export function noteFeel(state, { text, now = Date.now(), scene = '', kind = 'inline', max = 60 } = {}) {
  const t = cleanFeel(text, max)
  if (!t) return null
  const prev = Array.isArray(state?.feelings) ? state.feelings : []
  if (isRepeat(t, prev)) return null
  const dims = {}
  for (const k of DIMS) dims[k] = Math.round((Number(state?.[k]) || 0) * 100) / 100
  const line = {
    t: Number(now) || Date.now(),
    text: t,
    dims,
    scene: String(scene || '').slice(0, 40),
    kind: kind === 'tool' ? 'tool' : 'inline',
  }
  state.feelings = [...prev, line].slice(-RING_MAX)
  return line
}

/** 取要注入的几条：超时不带（陈旧心理不冒充当下），最多 n 条，时间正序。 */
export function feelLines(state, cfg = {}, now = Date.now()) {
  const n = Math.max(1, Math.min(5, Math.round(Number(cfg?.feelInjectCount) || 2)))
  const stale = Math.max(0.1, Number(cfg?.feelStaleHours) || 6) * 3_600_000
  const arr = Array.isArray(state?.feelings) ? state.feelings : []
  return arr.filter((f) => f && String(f.text ?? '') && now - Number(f.t) < stale).slice(-n)
}

/**
 * 上次自述到现在，哪个维度动了、动了多少 —— 「和刚才不一样了」的依据。
 * 基线只取**还没过期**的最后一条：过期条目和当前数值的差是时间衰减不是变化，
 * 拿它提示「不一样了」是在骗她。
 */
export function driftOf(state, cfg = {}, now = Date.now()) {
  const fresh = feelLines(state, cfg, now)
  const last = fresh[fresh.length - 1]
  if (!last?.dims) return null
  const min = Math.max(1, Number(cfg?.feelDriftMin) || 8)
  const moved = []
  for (const k of DIMS) {
    const d = (Number(state?.[k]) || 0) - (Number(last.dims[k]) || 0)
    if (Math.abs(d) >= min) moved.push({ k, d: Math.round(d) })
  }
  return { last, moved }
}
