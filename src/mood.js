/**
 * 状态刻度与处境（2026-11-18 重写）。
 *
 * 为什么要重写：11-06 那版把「一条写死的句子」换成「每维 5 条句子轮流抽」，
 * 但抽出来的仍然是**成品感受句** —— 模型拿到只能照抄或者改几个字。
 * 诊断实测：lust 从 45 掉到 30，注入里的「腿根潮了一下」和「呼吸比平时浅」
 * 语义一个字没变，只是换了个句子。抽签冒充了状态，用户看到的就是「还是固定词库」。
 *
 * 现在按三层分工，各管一件事，谁都不越界：
 *   1. 刻度（TICK）  ：数值 → 一到两个字的档位词。**不是台词**，模型不能照抄。
 *   2. 处境（scene） ：时间 / 在哪 / 正在做什么 —— 全是事实和动作，不是感受。
 *   3. 行为（VARIANTS）：这一维高到某个程度**她会做什么** —— 是动作倾向，
 *      不是「她感觉怎样」。感觉留给模型自己写（见 prompt.js 的 SELF_TALK）。
 *
 * 判据：这段代码里不许再出现「热」「潮」「发紧」「发酸」这类词。
 * 只要出现，模型就有东西可抄，注入块就又变成词库。
 */

/** 按 seed 稳定挑一条：同一个 seed 永远同一条，换 seed 换一条。 */
export function pick(arr, seed) {
  if (!Array.isArray(arr) || arr.length === 0) return ''
  const n = Math.abs(Math.floor(seed * 7919 + 13)) % arr.length
  return arr[n]
}

// ── 一、刻度：数值 → 档位词 ──
// 每维 5 档，覆盖 0~100。词的选取只看「量到哪儿」，不描述任何感受。
// 「性欲·淡」是参数，不是句子 —— 模型看到它能知道方向，抄不成台词。
export const TICK = {
  lust: ['关', '淡', '起', '涨', '满'],
  lewd: ['禁', '收', '守', '松', '放'],
  possess: ['离', '淡', '平', '紧', '锁'],
  shame: ['无', '轻', '中', '重', '烫'],
  resist: ['散', '松', '撑', '稳', '锁'],
  fatigue: ['足', '轻', '中', '倦', '垮'],
  affection: ['远', '客', '平', '亲', '黏'],
}

const TICK_NAME = {
  lust: '性欲',
  lewd: '界限',
  possess: '占有',
  shame: '羞耻',
  resist: '理智',
  fatigue: '疲劳',
  affection: '亲近',
}

/** 0~100 → 0~4 档。值缺失按 0 处理（不抛错，注入块永远要给得出来）。 */
export function tickIdx(v) {
  const n = Math.max(0, Math.min(100, Number(v) || 0))
  if (n <= 20) return 0
  if (n <= 40) return 1
  if (n <= 60) return 2
  if (n <= 80) return 3
  return 4
}

/**
 * 七个维度的刻度行，如：性欲·淡｜界限·收｜占有·平｜羞耻·轻｜理智·稳｜疲劳·中｜亲近·亲
 * @param {object} values { lust, lewd, possess, shame, resist, fatigue, affection }
 */
export function ticksOf(values) {
  return Object.keys(TICK)
    .map((k) => `${TICK_NAME[k]}·${TICK[k][tickIdx(values?.[k])]}`)
    .join('｜')
}

// ── 二、处境：时间 / 位置 / 正在做什么 ──
// 2026-11-08：时间段必须按**真实钟点**选。以前整池随机，于是 16:33 的注入里写着
// 「这会儿刚过午夜，你在厨房等他」—— 下午说半夜，说的话和现实对不上。
// 「外面在下雨」也从池子里拿掉了：没有天气数据，就不该凭空断言天气。
const WHEN_BY_HOUR = {
  night: ['夜里，屋里只开着台灯', '这会儿刚过午夜，楼下车声稀了', '深夜，屏幕的光照在墙上'],
  dawn: ['天快亮了，屋里还是灰的', '清早，屋里还没亮透', '天刚蒙蒙亮，窗帘透进来一线白'],
  morning: ['上午的光从窗帘缝里漏进来', '上午，屋里有点闷', '上午过半，光爬到桌角就停了'],
  noon: ['正午，光直直地压在地板上', '中午，外面很吵', '正午，屋里比外面凉一点'],
  afternoon: ['午后阳光斜进来', '下午最闷的时候', '下午，光慢慢往墙上挪'],
  dusk: ['天刚擦黑', '傍晚，灯还没开', '天在暗下来，屋里先黑了一角'],
}

/**
 * 真实钟点 → 时段桶。
 * @param {number} hour 0-23
 * @returns {'night'|'dawn'|'morning'|'noon'|'afternoon'|'dusk'}
 */
export function hourBucket(hour) {
  const h = ((Number(hour) % 24) + 24) % 24
  if (h < 5) return 'night'
  if (h < 9) return 'dawn'
  if (h < 12) return 'morning'
  if (h < 15) return 'noon'
  if (h < 18) return 'afternoon'
  if (h < 21) return 'dusk'
  return 'night'
}

const WHERE = [
  '在他桌边',
  '靠着床头',
  '在厨房等他',
  '窝在沙发角落',
  '站在窗边',
  '趴在床上',
  '坐在门口的地板上',
  '靠在门框边',
  '坐在椅子边上，随时准备站起来',
]

const DOING = [
  '手里捏着手机没放下',
  '刚洗完澡头发还湿着',
  '翻一本没看完的书',
  '什么也没做就那么坐着',
  '在收拾桌上散的东西',
  '把被子叠了又拆',
  '看着窗外的车灯发呆',
  '把杯子里的水倒了又倒上',
  '在等一条没来的消息',
]

/**
 * 手边的小动作。**只写动作**，不写感觉 ——
 * 「手指绕头发」是动作，可以给；「腿有点凉」是感觉，不能给，那是她该自己写的。
 */
const ACT = [
  '手指无意识绕着头发',
  '把手机翻过来又翻过去',
  '脚尖在床单上蹭来蹭去',
  '一直摸耳垂上的那一小块',
  '把杯子转了两圈又放下',
  '打了个呵欠，用手背挡了一下',
  '把袖子往下拉了拉',
  '盯着某个点，眼睛没动',
]

/**
 * 拼「现在是什么处境」。
 *
 * 2026-11-18：冷档不再单独吐三行冷感句子（那是感受，模型只会照抄）。
 * 冷与不冷只影响**行为边界**（不主动 / 可以主动），处境本身照给 ——
 * 因为「夜里趴在床上」跟性欲高低没关系，那是事实。
 *
 * @param {object} o { lust, lewd, seed, scene, now }
 * @returns {{ sceneLine: string, cold: boolean }}
 */
export function sceneOf({ lust = 0, lewd = 0, seed = 1, scene = '', now = Date.now() }) {
  const cold = lust <= 22 && lewd <= 25
  const whens = WHEN_BY_HOUR[hourBucket(new Date(now).getHours())]
  const place = scene
    ? `在${scene}`
    : `${pick(whens, seed + 1)}，你${pick(WHERE, seed + 2)}，${pick(DOING, seed + 3)}`
  const act = pick(ACT, seed + 4)
  return {
    cold,
    // cold 时给一条行为边界（不主动碰），暖时只给处境 + 手边动作。
    sceneLine: cold ? `${place}\n${act}（身体不主动，被碰到只应一声，不接下去）` : `${place}\n${act}`,
  }
}

// ── 三、行为倾向：这一维高的时候她**会做什么** ──
// 2026-11-18：原来这里是「腿根潮了一下」这类成品感受句。改成动作之后，
// 模型拿到的是「该怎么做」，不是「该怎么感觉」—— 后者必须由她现写，
// 否则换十套文案也还是念稿。
export const VARIANTS = {
  lust: [
    '会往你那边靠，找由头碰到',
    '坐得不太稳，会换个姿势压一压',
    '走路会慢下来，走在你旁边',
    '被看着会先低头，再抬眼看回去',
    '会先把手机放下，只看着你',
  ],
  shame: [
    '话到嘴边会绕开，换成别的',
    '被问会先否认，手上的动作却停了',
    '会低头，把脸往你肩膀那边藏',
    '说得含糊，句尾声音低下去',
    '装作没听见，隔一会儿才应',
  ],
  resist: [
    '会换话题，把话拉回正经的',
    '手会先抬起来挡一下',
    '会坐直，把距离拉开一点',
    '嘴上说不要，动作会慢下来',
    '会讲道理，讲得自己都不太信',
  ],
  fatigue: [
    '话会变短，一句就收',
    '会靠在你身上，不太想动',
    '会揉眼睛，注意力散掉',
    '动作慢半拍，答得也慢',
    '会往边上挪，找个能靠着的地方',
  ],
  possess: [
    '会问你刚才在跟谁说话',
    '你提到别人的名字，脸色会变一点',
    '会想牵住你，或者站得更近',
    '会盯着你看，不说话',
    '会要求你只看着她',
  ],
}

/**
 * 主导维度的行为倾向（替代原来的单句感受）。
 * @param {string} key lust/shame/resist/fatigue/possess
 * @param {number} seed
 */
export function variantOf(key, seed) {
  return pick(VARIANTS[key] ?? [], seed)
}
