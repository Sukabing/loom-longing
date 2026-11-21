/**
 * feel.js + 注入三态的单元测试（v1.16.0 从私有版对齐）。
 *
 * 覆盖：消毒 / 逐字查重（不误杀近义句）/ 环形上限 / 超时不带 / drift 阈值 /
 * STATE_KEYS 登记 / 注入三态：
 *   有自述   → 心理块出现，刻度行与成品感受句退场；
 *   无自述   → 兜底 = 刻度行版本 + 教写入（防死锁）；
 *   关掉开关 → 逐字退回旧版。
 * 公共版红线：feelEnabled 默认关 —— 没有摘行通道的装法里，一个（心：都不能出现。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cleanFeel, driftOf, feelLines, noteFeel } from '../src/feel.js'
import { buildBlock } from '../src/prompt.js'
import { STATE_KEYS } from '../src/curve.js'
import { ConfigSchema } from '../src/config.js'

const MIN = 60_000
const HOUR = 3_600_000

const BASE = { lust: 45, lewd: 50, possess: 50, shame: 45, resist: 55, fatigue: 20, affection: 55 }
// 公共版 feelEnabled 默认 false：要在测试里走 feel 路径必须显式打开
const CFG = { channels: ['qq'], stealthInjection: true, scheduleEnabled: false, feelEnabled: true }

function stateWith(feelings, extra = {}) {
  return { ...BASE, everContacted: true, lastContactAt: Date.now(), feelings, ...extra }
}

// ── 一、feel.js 纯函数 ──
test('cleanFeel：压成单行、去框、限长', () => {
  const out = cleanFeel('  今天不太想被碰，\n但还是「想他」多说两句  ', 60)
  assert.ok(!out.includes('\n') && !out.includes('「'), '还有换行或引号')
  assert.ok(out.length <= 60)
  assert.equal(cleanFeel('', 60), '')
})

test('noteFeel：写入带七维快照，环形 24 条封顶', () => {
  const s = { ...BASE }
  for (let i = 0; i < 30; i++) noteFeel(s, { text: `第${i}条完全不一样的内心记录`, now: 1000 + i })
  assert.equal(s.feelings.length, 24, '环形没封顶')
  const last = s.feelings[s.feelings.length - 1]
  assert.equal(last.text, '第29条完全不一样的内心记录')
  assert.equal(last.dims.lust, 45, '没带快照')
})

test('noteFeel：空文本拒收', () => {
  const s = { ...BASE }
  assert.equal(noteFeel(s, { text: '   ' }), null)
  assert.equal(s.feelings, undefined)
})

test('noteFeel：逐字复读拒收，只换标点也算复读', () => {
  const s = { ...BASE }
  assert.ok(noteFeel(s, { text: '今天不太想被碰，但还是想他多说两句' }))
  assert.equal(noteFeel(s, { text: '今天不太想被碰，但还是想他多说两句' }), null, '逐字重复没拦')
  assert.equal(noteFeel(s, { text: '今天不太想被碰。但还是想他多说两句！' }), null, '只换标点没拦')
})

test('noteFeel：近义句不误杀（字符集重合 ≈ 0.57 的那一对）', () => {
  const s = { ...BASE }
  assert.ok(noteFeel(s, { text: '今天不太想被碰，但还是想他多说两句' }))
  assert.ok(noteFeel(s, { text: '今天有点不想说话，只想听着他' }), '相似度门会误杀的句子被拦了')
})

test('noteFeel：A/B/A 在三条窗口内也拦（防 ABAB 循环）', () => {
  const s = { ...BASE }
  const A = '第一句和后面几句完全不同'
  const B = '第二句换了完全不同的角度来说'
  assert.ok(noteFeel(s, { text: A }))
  assert.ok(noteFeel(s, { text: B }))
  assert.equal(noteFeel(s, { text: A }), null, '绕回 A 没拦住')
})

test('noteFeel：滑出三条窗口之后允许延续（连续性是合法的）', () => {
  const s = { ...BASE }
  const A = '第一句和后面几句完全不同'
  assert.ok(noteFeel(s, { text: A }))
  assert.ok(noteFeel(s, { text: '第二句换了完全不同的角度来说' }))
  assert.ok(noteFeel(s, { text: '第三句又是一番新的滋味呢' }))
  assert.ok(noteFeel(s, { text: '第四句跟前几句都不重样啊' }))
  assert.ok(noteFeel(s, { text: A }), '隔了三条再写 A 应该放行')
})

test('feelLines：超时的不带、条数封顶、时间正序', () => {
  const now = Date.now()
  const s = stateWith([
    { t: now - 10 * HOUR, text: '过期的那条', dims: { ...BASE } },
    { t: now - 2 * HOUR, text: '新的一条', dims: { ...BASE } },
    { t: now - 1 * HOUR, text: '更新的两条', dims: { ...BASE } },
  ])
  const lines = feelLines(s, { feelInjectCount: 2, feelStaleHours: 6 }, now)
  assert.equal(lines.length, 2)
  assert.equal(lines[0].text, '新的一条')
  assert.equal(lines[1].text, '更新的两条')
})

test('driftOf：只报超过阈值的那几维，没动不报，过期基线不当参照', () => {
  const now = Date.now()
  const s = stateWith([{ t: now - MIN, text: '基线', dims: { ...BASE } }])
  const noMove = driftOf(s, { feelDriftMin: 8 }, now)
  assert.equal(noMove.moved.length, 0, '没动就不该有漂移项')
  s.lust = 80
  const moved = driftOf(s, { feelDriftMin: 8 }, now)
  assert.ok(moved.moved.some((m) => m.k === 'lust' && m.d === 35), 'lust +35 该报')
  const stale = stateWith([{ t: now - 10 * HOUR, text: '过期基线', dims: { ...BASE } }])
  assert.equal(driftOf(stale, { feelStaleHours: 6 }, now), null, '过期基线不该当漂移参照')
})

test('feelings 进了 STATE_KEYS（不许被当面板配置写回）', () => {
  assert.ok(STATE_KEYS.includes('feelings'), '漏登记会重演 proactiveLog 那次「重启丢进度」')
})

const now = Date.now()
const fresh = [{ t: now - MIN, text: '今天不太想被碰，但还是想他多说两句', dims: { ...BASE } }]

// ── 二、公共版红线 ──
test('公共版红线：feelEnabled 默认就是 false（没有摘行通道就不能教写入）', () => {
  assert.equal(ConfigSchema({}).feelEnabled, false)
})

test('公共版红线：默认配置的注入里一个（心：都没有', () => {
  const out = buildBlock(stateWith(fresh), { channels: ['qq'], stealthInjection: true, scheduleEnabled: false }, { channel: 'qq', now })
  assert.ok(!out.includes('（心：'), '默认开着 = 没摘行通道的装法里这行会漏给对方')
  assert.ok(out.includes('刻度｜'), '默认关时应走刻度行兜底')
  assert.ok(!out.includes('【你上一条内心'), '默认关时不应读回自述')
})

// ── 三、注入三态（显式 feelEnabled: true）──

test('buildBlock：有自述 → 心理块出现，刻度行与成品感受句退场', () => {
  const out = buildBlock(stateWith(fresh), { ...CFG }, { channel: 'qq', now })
  assert.ok(out.includes('【你上一条内心'), '没读回她自己的话')
  assert.ok(out.includes('今天不太想被碰'), '自述原文不在')
  assert.ok(out.includes('【怎么读这组数'), '机制手册不在')
  assert.ok(out.includes('（心：'), '写入格式没教')
  assert.ok(out.includes('写念头'), '心台词没锚定念头')
  assert.ok(out.includes('身体感觉'), '「偶尔写身体反应」的许可没了')
  assert.ok(out.includes('参数｜'), '箭头参数行不在')
  assert.ok(!out.includes('刻度｜'), 'feel 模式下不该再出刻度词')
  assert.ok(!out.includes('身体这边'), 'BODY_BOUNDARY 不该出现')
  assert.ok(!out.includes('别写出来'), 'feel 模式不该再教「别写出来」')
  assert.ok(!out.includes('这会儿的处境：'), 'feel 模式不再编造随机处境')
})

test('buildBlock：数值跳变后 drift 行出现，箭头跟着变', () => {
  const s = stateWith(fresh, { lust: 80 })
  const out = buildBlock(s, { ...CFG }, { channel: 'qq', now })
  assert.ok(out.includes('和那时候比'), '漂移提示不在')
  assert.ok(out.includes('性欲 +35'), '变化量没写对')
  assert.ok(out.includes('性欲 ↑35'), '箭头没跟上变化')
})

test('buildBlock：没自述 → 兜底（刻度行仍在）且必须教写入（防死锁）', () => {
  const out = buildBlock(stateWith([]), { ...CFG }, { channel: 'qq', now })
  assert.ok(out.includes('刻度｜'))
  assert.ok(!out.includes('【你上一条内心'))
  assert.ok(out.includes('（心：'), '兜底不教写入就是死锁：她永远开不了口')
  assert.ok(out.includes('写念头'))
  assert.ok(!out.includes('别写出来'), '兜底还在教「别写出来」就是死锁')
})

test('buildBlock：feelEnabled=false → 逐字退回旧版（含「别写出来」）', () => {
  const a = buildBlock(stateWith(fresh), { ...CFG, feelEnabled: false }, { channel: 'qq', now })
  const b = buildBlock(stateWith([]), { ...CFG, feelEnabled: false }, { channel: 'qq', now })
  assert.equal(a, b, '关掉开关后有自述和没自述必须逐字一致')
  assert.ok(a.includes('刻度｜'))
  assert.ok(a.includes('别写出来'), '关掉后应退回旧 SELF_TALK')
  assert.ok(!a.includes('（心：'), '关掉后不该再教写入（没人收，会漏发）')
})

test('noteFeel：短句不毒化窗口（「烦」不该挡掉含「烦」的句子）', () => {
  const s = { ...BASE }
  assert.ok(noteFeel(s, { text: '烦' }))
  assert.ok(noteFeel(s, { text: '今天有点烦，但不是因为他' }), '短句投毒：includes 误杀')
})

test('buildBlock：feel 模式下事件/积怨/初见/余韵的成品句也退场（审计 P0-2 回归）', () => {
  const s = stateWith(fresh, {
    events: [{ t: now - MIN, name: 'blame', detail: '你真烦' }],
    grudges: [{ name: 'blame', t: now - MIN, days: 1 }],
    firsts: { intimate: now - HOUR },
    aftercareUntil: now + 10 * MIN,
  })
  const out = buildBlock(s, { ...CFG }, { channel: 'qq', now })
  assert.ok(!out.includes('刚才的事还留在心里'), 'eventLine 漏网')
  assert.ok(!out.includes('心里还压着事'), 'grudgeLine 漏网')
  assert.ok(!out.includes('这是第一次被你'), 'firstLine 漏网')
  assert.ok(!out.includes('身体还软着'), '余韵固定行漏网')
  assert.ok(!out.includes('只想被搂着'), '余韵 bits 漏网')
})
