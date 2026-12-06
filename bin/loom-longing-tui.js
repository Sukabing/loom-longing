#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emitKeypressEvents } from 'node:readline'
import { DIMS } from '../src/curve.js'
import { DIM_NAMES } from '../src/feel.js'
import { formatDay } from '../src/diary.js'
import { stateDir } from '../tools/_paths.mjs'

const usage = '用法：loom-longing-tui [--status] [本机 DSH 地址] [令牌文件]'
const args = process.argv.slice(2)
const statusOnly = args[0] === '--status'
if (statusOnly) args.shift()
if (process.argv.includes('--help')) {
  console.log(usage + '\n默认地址 http://127.0.0.1:3080/dsh-longing，可用 DSH_LONGING_URL 覆盖。')
  process.exit(0)
}

const { stdin: input, stdout: output } = process
if (!statusOnly && (!input.isTTY || !output.isTTY)) {
  console.error(usage + '\n请在交互式终端运行。')
  process.exit(1)
}

let base, token
try {
  base = new URL(args[0] || process.env.DSH_LONGING_URL || 'http://127.0.0.1:3080')
  if (!['http:', 'https:'].includes(base.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)
    || base.username || base.password || base.search || base.hash) {
    throw new Error('请填写本机 DSH Web 的 HTTP(S) 地址。')
  }
  base.pathname = base.pathname.replace(/\/+$/, '') || '/dsh-longing'
  const file = args[1] || join(stateDir(), '面板令牌.txt')
  token = (await readFile(file, 'utf8')).trim()
  if (!token) throw new Error('面板令牌文件为空。')
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

async function api(route, body) {
  const path = new URL(base.pathname + '/api/' + route, base)
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'x-desire-token': token,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json', Origin: base.origin }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  })
  if (route === 'status' && response.ok && response.headers.get('content-type')?.startsWith('text/plain')) {
    return response.text()
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || data?.error || data?.ok === false || data === null) {
    const error = new Error(data?.hint || data?.error || (response.status === 401
      ? '令牌无效，请检查面板令牌文件。' : 'Longing 返回 HTTP ' + response.status))
    error.status = response.status
    throw error
  }
  return data
}

if (statusOnly) {
  try {
    console.log(await api('status'))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
  process.exit()
}

const tabs = ['总览', '情绪', '历史', '日记', '个人与设置', 'Life Core', '日程表', '虚拟公寓']
const routes = ['life', 'state', 'history', 'diary?days=30', 'config', 'plugins/life-core', 'plugins/daily-schedule', 'plugins/apartment']
const [LIFE, MOOD, HISTORY, DIARY, SETTINGS, LIFE_CORE, SCHEDULE, APARTMENT] = routes.keys()
const pluginKey = (index) => routes[index].split('/')[1]
let installed = null
const visibleTabs = () => tabs.map((_, index) => index).filter(index =>
  index < LIFE_CORE || installed?.[pluginKey(index)] === true)
const scheduleSettings = {
  enabled: { label: '启用日程', type: 'boolean' },
  generateAt: { label: '自动生成时间', type: 'text', maxLength: 5, help: '24 小时制 HH:MM。' },
  timeZone: { label: '时区', type: 'text', maxLength: 80, help: '例如 Asia/Shanghai。留空时使用宿主时区。' },
  injectEnabled: { label: '注入日程提示', type: 'boolean' },
  upcoming: { label: '预告条数', min: 0, max: 8, step: 1, integer: true },
}
const historyFields = [['l', 'lust'], ['d', 'lewd'], ['p', 'possess'], ['a', 'affection']]
const ranges = [12, 48, 144, 288]
let settingsFilter = ''
const settings = {
  personaName: { label: '显示名称', help: '面板和日记使用的称呼。', type: 'text' },
  personaNote: { label: '人设补充', help: '会注入到角色提示。', type: 'text' },
  channels: { label: '启用通道', help: '用逗号分隔通道名，例如 web, qq。清空可取消全部。', type: 'channels' },
  debugMode: { label: '调试模式', help: '打开后可以直接调整状态页上的七个数值。', type: 'boolean' },
  decayPerHour: { label: '每小时衰减', help: '每小时随时间自然下降的幅度。', min: 0, max: 30, step: 1 },
  couplingRate: { label: '联动速度', help: '1 为默认速度，0.5 为一半，0 只保留时间衰减。', min: 0, max: 3, step: 0.1 },
  curveEnabled: { label: '网页曲线', help: '控制原网页面板是否显示曲线。', type: 'boolean' },
  diaryDays: { label: '网页日记天数', help: '原网页面板默认打开的日记天数。', min: 1, max: 30, step: 1, integer: true },
  pauseEnabled: { label: '允许暂停', help: '开启后可以在状态页设置暂停时长。', type: 'boolean' },
}
const cooldownLabels = {
  proactiveCooldownMin: '主动搭话冷却（分钟）',
  cooldownMin: '通用冷却（分钟）',
  urgeRepeatMin: '高唤起档冷却（分钟）',
  idleTriggerMin: '冷场等待（分钟）',
  proactivePerHour: '每小时主动次数',
  proactiveMaxPerDay: '每日主动次数',
}

function loadSettingsFields(fields) {
  if (!fields) return
  for (const [key, spec] of Object.entries(fields)) {
    const previous = settings[key]
    const help = spec.description || previous?.help || key
    const field = { label: cooldownLabels[key] || previous?.label || help, help }
    if (spec.type === 'number') {
      const step = spec.step ?? previous?.step ?? 1
      Object.assign(field, { min: spec.min ?? -Infinity, max: spec.max ?? Infinity, step })
    } else if (spec.type === 'boolean') field.type = 'boolean'
    else if (spec.type === 'array') field.type = key === 'channels' ? 'channels' : 'list'
    else Object.assign(field, { type: 'text', maxLength: 12000 })
    settings[key] = field
  }
}

const views = tabs.map(() => ({ data: null, cursor: 0, detailTop: 0, detailOnly: false }))
let tab = 0
let range = 1
let sample = 0
let editor = null
let notice = ''
let busy = false
let stopped = false

const current = () => views[tab]
const clean = (value) => String(value ?? '').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ')
const time = (value) => value > 0 ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'
const shown = (value) => typeof value === 'number' ? String(Math.round(value * 100) / 100) : '—'
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const columns = () => Math.max(1, (output.columns || 80) - 1)
const rows = () => output.rows || 24
const wide = () => columns() >= 76 && rows() >= 12
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' })

function cells(char) {
  return /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(char) ? 2 : 1
}

function wrap(text, width) {
  return clean(text).split('\n').flatMap((line) => {
    const result = ['']
    let used = 0
    for (const { segment } of segmenter.segment(line)) {
      const count = cells(segment)
      if (count > width) continue
      if (used + count > width) {
        result.push('')
        used = 0
      }
      result[result.length - 1] += segment
      used += count
    }
    return result
  })
}

function fit(text, width) {
  const line = wrap(text, width)[0]
  const used = Array.from(segmenter.segment(line)).reduce((sum, { segment }) => sum + cells(segment), 0)
  return line + ' '.repeat(width - used)
}

function options() {
  const { data } = current()
  if (!data) return []
  if (tab === LIFE) {
    return [{ key: 'task', title: '当前任务' }]
  }
  if (tab === LIFE_CORE) {
    return [
      { key: 'cycle', title: '调整感知周期' },
      ...(data.sessionId ? [{ key: 'sleep', title: '安排休息' }] : []),
      ...(data.sleep ? [{ key: 'wake', title: '结束休息' }] : []),
    ]
  }
  if (tab === SCHEDULE) {
    return [
      { key: 'today', title: '今日安排' },
      ...Object.entries(scheduleSettings).map(([key, field]) => ({ key, title: field.label })),
    ]
  }
  if (tab === APARTMENT) {
    const world = data.world
    if (!world) return []
    const items = world.items ?? []
    return [
      ...(world.exits ?? []).map(room => ({ key: 'move', title: '移动到 ' + room.name, target: room.id })),
      ...(world.outfits ?? []).filter(outfit => outfit.id !== world.outfit?.id)
        .map(outfit => ({ key: 'wear', title: '换上 ' + outfit.name, target: outfit.id })),
      ...items.filter(item => item.location === world.room?.id)
        .map(item => ({ key: 'take', title: '拿取 ' + item.name, target: item.id })),
      ...items.filter(item => item.location === 'carried')
        .map(item => ({ key: 'drop', title: '放下 ' + item.name, target: item.id })),
    ]
  }
  if (tab === MOOD) {
    return [...DIMS.map((key) => ({ key, title: DIM_NAMES[key] + '  ' + shown(data[key]) })),
      { key: 'scene', title: '当前场景' }, { key: 'pause', title: '设置暂停时长' }, { key: 'resume', title: '恢复运行' }]
  }
  if (tab === HISTORY) return historyFields.map(([key, dim]) => ({ key, title: DIM_NAMES[dim] }))
  if (tab === DIARY) return (data.days || []).map((day) => ({ title: day.date, day }))
  return Object.entries(settings).filter(([key, field]) => Object.hasOwn(data, key) &&
    [key, field.label, field.help].some(text => text?.toLowerCase().includes(settingsFilter)))
    .sort(([a], [b]) => Number(Object.hasOwn(cooldownLabels, b)) - Number(Object.hasOwn(cooldownLabels, a))).map(([key, field]) => {
    const value = data[key]
    return { key, title: field.label + '  ' + (typeof value === 'boolean' ? value ? '开' : '关' : '') }
  })
}

function chart(points, key, width, height) {
  if (!points.length) return '暂无历史采样'
  const index = clamp(points.length - 1 - sample, 0, points.length - 1)
  const selected = points[index]
  const count = Math.min(points.length, clamp(width - 5, 1, 72))
  const plot = Array.from({ length: height }, () => Array(count).fill(' '))
  const position = (n) => Math.round(n * (count - 1) / Math.max(points.length - 1, 1))
  const rowOf = (value) => Math.round((100 - clamp(Number(value) || 0, 0, 100)) * (height - 1) / 100)
  for (const [i, point] of points.entries()) plot[rowOf(point[key])][position(i)] = '·'
  plot[rowOf(selected[key])][position(index)] = '●'
  return [
    ...plot.map((line, i) => (i === 0 ? '100 ' : i === height - 1 ? '  0 ' : '    ') + '│' + line.join('')),
    `采样 ${index + 1}/${points.length}  数值 ${shown(selected[key])}`,
    time(selected.t),
  ].join('\n')
}

function detail(item, width, bodyHeight) {
  const { data } = current()
  if (!data) return busy ? '正在读取…' : '暂无数据。按 r 重试。'
  if (tab === LIFE) {
    const status = data.status
    if (!status) return '当前 DSH 尚未加载总控台接口。'
    const lines = [
      status.short,
      '地点 ' + (status.location || '未知'),
      '穿着 ' + (status.outfit || '未知'),
      (status.taskOverride ? '手动任务 ' : '当前任务 ') + (status.task || '暂无'),
    ]
    if (item) lines.push('', 'Enter 编辑任务')
    return lines.join('\n')
  }
  if (tab === LIFE_CORE) {
    return [
      '感知周期 ' + data.cycleMinutes + ' 分钟',
      '上次唤醒 ' + time(Date.parse(data.lastWakeAt)),
      '下次单独安排 ' + time(Date.parse(data.nextScheduledAt)),
      data.sleep ? '休息至 ' + time(Date.parse(data.sleep.until)) : '暂无睡眠计划',
      data.sleep?.reason ?? '',
      data.sessionId ? '' : '尚未绑定主会话',
    ].filter(Boolean).join('\n')
  }
  if (tab === SCHEDULE) {
    if (item?.key === 'today') {
      const today = data.today
      if (!today) return data.enabled ? '暂无今日安排' : '日程已关闭'
      return [today.date + ' · ' + today.timeZone, ...(today.items ?? []).map(entry => [
        entry.start === today.current?.start ? '▶' : ' ',
        entry.start + '–' + entry.end, entry.activity, entry.location || entry.scene,
      ].filter(Boolean).join(' '))].join('\n')
    }
    const field = scheduleSettings[item?.key]
    if (!field) return ''
    const value = data[item.key]
    return [field.label, field.type === 'boolean' ? (value ? '开' : '关') : String(value || (item.key === 'timeZone' ? '宿主时区' : value)),
      field.help, 'Enter 编辑'].filter(Boolean).join('\n')
  }
  if (tab === APARTMENT) {
    if (!data.bound) return '虚拟公寓已安装。请将它和 Longing 绑定到同一个会话。'
    return [
      '房间 ' + data.world.room.name,
      '服装 ' + data.world.outfit.name,
      '携带 ' + ((data.world.items ?? []).filter(item => item.location === 'carried').map(item => item.name).join('、') || '无'),
      item?.title,
    ].filter(Boolean).join('\n')
  }
  if (tab === MOOD) {
    const heading = [`档位 ${data.urge ?? '—'} · ${data.mode ?? '—'}`,
      data.paused ? '暂停至 ' + time(data.pausedUntil) : '运行中',
      data.scene ? '场景 ' + data.scene : ''].filter(Boolean)
    const lines = []
    if (DIMS.includes(item?.key)) {
      const { key } = item
      const barWidth = clamp(width - 2, 1, 24)
      const filled = Math.round(clamp(Number(data[key]) || 0, 0, 100) / 100 * barWidth)
      lines.push(DIM_NAMES[key], `当前 ${shown(data[key])} / 上限 ${shown(data.caps?.[key])}`,
        '█'.repeat(filled) + '░'.repeat(barWidth - filled),
        data.debug ? 'Enter 修改数值' : 'Enter 可先开启调试模式')
    } else {
      lines.push(item?.key === 'pause' ? 'Enter 设置暂停分钟数' : 'Enter 确认恢复运行')
    }
    return [...lines, '', ...heading, '', '更新 ' + time(data.updatedAt)].join('\n')
  }
  if (tab === HISTORY) {
    const points = data.slice(-ranges[range])
    return item ? chart(points, item.key, width, clamp(bodyHeight - 3, 2, 11)) : '暂无历史'
  }
  if (tab === DIARY) return item ? formatDay(item.day) : '暂无日记。按 N 写一条。'
  if (!item) return '暂无可用设置'
  const field = settings[item.key]
  const value = data[item.key]
  const shownValue = typeof value === 'boolean' ? value ? '开启' : '关闭'
    : Array.isArray(value) ? value.join(', ') || '未选择' : value ?? '—'
  return [field.label, '', '当前值 ' + shownValue, field.help, '', 'Enter 编辑'].join('\n')
}

function editorContent() {
  const { field, label, value, help, error } = editor
  const display = field.type === 'boolean' || field.type === 'confirm'
    ? (value === true ? '开启' : value === false ? '关闭' : '—')
    : value
  return [
    label, '', help || '',
    field.min === undefined ? '' : `允许范围 ${field.min}–${field.max}`,
    field.type === 'confirm' ? '' : '  › ' + display + (editor.typing ? '▏' : ''),
    error || '',
  ].filter((line, i) => line || i < 2).join('\n')
}

function render() {
  if (stopped) return
  const width = columns()
  const { cursor, detailOnly, detailTop } = current()
  const tabsLine = visibleTabs().map(i => i === tab ? `[${tabs[i]}]` : tabs[i]).join('  ')
  const missing = installed ? tabs.filter((_, i) => i >= LIFE_CORE && !installed[pluginKey(i)]) : []
  const footer = editor
    ? [
      editor.field.type === 'boolean' ? '空格 / ←→ 切换'
        : editor.field.min !== undefined ? '←→ 微调 · ± 大步 · 输数字'
          : editor.field.type === 'confirm' ? '' : 'Ctrl+U 清空',
      editor.field.type === 'confirm' ? 'Enter 确认 · Esc 取消' : 'Enter 保存 · Esc 取消',
    ].filter(Boolean).join(wide() ? ' · ' : '\n')
    : [
      columns() < 36 ? 'Tab 切页 · ↑↓ 选择\nEnter 操作' : 'Tab 切页 · ↑↓ 选择 · Enter 操作',
      detailOnly && !wide() ? 'Esc 返回列表 · PgUp/PgDn 滚动'
        : tab === SETTINGS ? '/ 搜索设置' : tab === HISTORY ? '←→ 采样 · T 采样范围' : tab === DIARY ? 'N 写日记 · PgUp/PgDn 滚动' : 'PgUp/PgDn 滚动详情',
      columns() < 28 ? 'R 刷新 ? 帮助 Q 退出' : 'R 刷新 · ? 帮助 · Q 退出',
    ].join(wide() ? '  ' : '\n')
  const header = wrap((views[LIFE].data?.profile?.name || 'Longing') + ' · 个人总控台  ' + tabsLine, width)
  const footerLines = wrap(footer, width)
  const status = [
    ...(missing.length ? wrap('未安装插件 · ' + missing.join('、'), width).slice(0, 2) : []),
    ...(notice ? wrap(notice, width).slice(0, 2) : []),
  ]
  const height = Math.max(1, rows() - header.length - footerLines.length - status.length - 3)
  let body
  if (editor) {
    const lines = wrap(editorContent(), width)
    body = lines.length <= height ? lines : [...lines.slice(0, Math.max(0, height - 2)), ...lines.slice(-Math.min(2, height))]
  } else {
    const items = options()
    const selected = items[cursor]
    const split = wide()
    const listWidth = split ? Math.min(31, Math.floor(width * 0.37)) : width
    const asideWidth = split ? width - listWidth - 3 : width
    const listHeight = split ? height : Math.min(6, Math.max(1, Math.floor(height / 3)))
    const start = clamp(cursor - Math.floor(listHeight / 2), 0, Math.max(0, items.length - listHeight))
    const labels = items.slice(start, start + listHeight).map((item, i) =>
      (start + i === cursor ? '› ' : '  ') + item.title)
    const details = wrap(detail(selected, asideWidth, split || detailOnly ? height : height - labels.length - 1), asideWidth)
    const detailHeight = split || detailOnly ? height : Math.max(1, height - labels.length - 1)
    current().detailTop = clamp(detailTop, 0, Math.max(0, details.length - detailHeight))
    const visible = details.slice(current().detailTop, current().detailTop + detailHeight)
    if (split) {
      body = Array.from({ length: Math.max(labels.length, visible.length) }, (_, i) =>
        fit(labels[i] || '', listWidth) + ' │ ' + (visible[i] || ''))
    } else {
      const position = items.length > labels.length ? `─ ${cursor + 1}/${items.length} ` : ''
      const divider = fit(position + '─'.repeat(width), width)
      body = detailOnly || !labels.length ? visible : [...labels.map((line) => fit(line, width)), divider, ...visible]
    }
  }
  output.write('\x1b[H\x1b[2J' + [...header, '', ...body.slice(0, height), '', ...status, ...footerLines]
    .slice(0, rows()).join('\n'))
}

async function refreshView() {
  try {
    installed = await api('plugins')
  } catch (error) {
    if (error.status !== 404) throw error
    installed = {}
  }
  if (!visibleTabs().includes(tab)) tab = LIFE
  const response = await api(routes[tab])
  if (tab === SETTINGS) loadSettingsFields((await api('config/meta')).fields)
  if (tab < LIFE_CORE) {
    current().data = response
  } else if (response.installed) {
    current().data = response.data
  } else {
    views[tab].data = null
    installed[pluginKey(tab)] = false
    tab = LIFE
    current().data = await api(routes[LIFE])
  }
}

async function refresh({ action, quiet = false } = {}) {
  if (busy || stopped) return
  busy = true
  if (action) notice = '正在保存…'
  render()
  try {
    if (action) await action()
    await refreshView()
    current().cursor = clamp(current().cursor, 0, Math.max(0, options().length - 1))
    if (!quiet) notice = action ? '已保存' : ''
  } catch (error) {
    notice = error.message
  } finally {
    busy = false
    render()
  }
}

function openEditor(field, value, save, label = field.label, help = field.help) {
  editor = { field, value, save, label, help, typing: false, error: '' }
  notice = ''
}

function editDimension(key) {
  const state = views[0].data
  const title = key === 'scene' ? '当前场景' : '调整' + DIM_NAMES[key]
  const edit = () => openEditor(key === 'scene' ? { type: 'text', maxLength: 40 } : { min: 0, max: 100, step: 1 },
    key === 'scene' ? String(state.scene ?? '') : shown(state[key]),
    (value) => api('state', { [key]: value }), title, '显示的上限会随其他维度变化。')
  if (state.debug) return edit()
  openEditor({ type: 'confirm' }, '', async () => {
    await api('config', { debugMode: true })
    edit()
  }, '开启调试模式', '需要开启调试模式才能直接改数值。之后可在设置页关闭。')
}

function activate() {
  const item = options()[current().cursor]
  if (!item) return
  if (tab === LIFE) {
    openEditor({ type: 'text', maxLength: 80 }, current().data.task ?? '',
      (task) => api('life', { action: 'task', task }), '当前任务', '清空后恢复自动任务。')
    return
  }
  if (tab >= LIFE_CORE) {
    const route = routes[tab]
    const send = async (input) => {
      const result = await api(route, input)
      if (!result.installed) {
        await refreshView()
        throw new Error('插件已卸载')
      }
    }
    if (tab === LIFE_CORE) {
      if (item.key === 'wake') {
        openEditor({ type: 'confirm' }, '', () => send({ action: 'wake' }), item.title)
      } else {
        const cycle = item.key === 'cycle'
        openEditor({ min: cycle ? 5 : 1, max: cycle ? 1440 : 10080, step: 5, integer: true },
          String(cycle ? current().data.cycleMinutes : 60),
          (minutes) => send({ action: item.key, minutes }), item.title, '单位是分钟。')
      }
    } else if (tab === SCHEDULE) {
      if (item.key === 'today') {
        current().detailOnly = !current().detailOnly
        current().detailTop = 0
      } else {
        const field = scheduleSettings[item.key]
        const value = current().data[item.key]
        openEditor(field, field.type === 'boolean' ? value : String(value ?? ''),
          (next) => send({ action: 'configure', key: item.key, value: next }))
      }
    } else {
      openEditor({ type: 'confirm' }, '', () => send({ action: item.key, target: item.target }), item.title)
    }
    return
  }
  if (tab === MOOD) {
    if (item.key === 'pause') {
      openEditor({ min: 1, max: 1440, step: 5, integer: true }, '30',
        (minutes) => api('pause', { minutes }), '暂停时长', '单位是分钟。')
    } else if (item.key === 'resume') {
      openEditor({ type: 'confirm' }, '', () => api('resume', {}), '恢复运行', '这会立即结束暂停。')
    } else editDimension(item.key)
  } else if (tab === SETTINGS) {
    const field = settings[item.key]
    const value = current().data[item.key]
    openEditor(field, field.type === 'boolean' ? value : Array.isArray(value) ? value.join(', ') : String(value ?? ''),
      (next) => api('config', { [item.key]: next }))
  } else if (!wide()) {
    current().detailOnly = !current().detailOnly
    current().detailTop = 0
  } else {
    notice = tab === HISTORY ? '←→ 查看采样，T 切换采样范围。' : 'PgUp / PgDn 滚动日记正文。'
  }
}

function inputValue(field, value) {
  if (field.min !== undefined) {
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) throw new Error('请输入数字。')
    const number = Number(value)
    if (number < field.min || number > field.max || (field.integer && !Number.isInteger(number))) {
      throw new Error(`请输入 ${field.min}–${field.max} 之间的${field.integer ? '整数' : '数字'}。`)
    }
    return number
  }
  if (field.type === 'list') return value.split(/[,，、;；]+/).map(part => part.trim()).filter(Boolean)
  if (field.type === 'channels') {
    const names = value.split(/[,，\s]+/).filter(Boolean)
    if (names.length > 8 || names.some((name) => !/^[a-z0-9_-]{1,16}$/i.test(name))) {
      throw new Error('最多 8 个通道名，只能用英文字母、数字、横线或下划线。')
    }
    return names
  }
  if (field.type === 'diary' && !value.trim()) throw new Error('请填写日记正文。')
  return value
}

async function execute(line) {
  const [, name, args = ''] = /^(\S+)(?:\s+([\s\S]*))?$/.exec(line.trim()) || []
  if (name === 'resume') return api('resume', {})
  if (name === 'pause') return api('pause', { minutes: inputValue({ min: 1, max: 1440, integer: true }, args) })
  if (name === 'diary') return api('diary', { text: inputValue({ type: 'diary' }, args) })
  if (name === 'set') {
    const [, key, raw] = /^(\S+)\s+([\s\S]+)$/.exec(args) || []
    if (!Object.hasOwn(settings, key)) throw new Error('请使用设置页中对应的配置键。')
    return api('config', { [key]: JSON.parse(raw) })
  }
  throw new Error('命令有 pause、resume、diary、set。日常修改可直接在面板按 Enter。')
}

async function saveEditor() {
  const draft = editor
  busy = true
  draft.error = ''
  notice = '正在保存…'
  render()
  try {
    await draft.save(inputValue(draft.field, draft.value))
    if (editor === draft) editor = null
    notice = '已保存'
    try {
      await refreshView()
    } catch (error) {
      notice = '已保存，刷新失败 · ' + error.message
    }
  } catch (error) {
    draft.error = error.message
    notice = ''
  } finally {
    busy = false
    render()
  }
}

function editKey(char, key) {
  const { field } = editor
  editor.error = ''
  if (key.name === 'escape') editor = null
  else if (key.name === 'return') void saveEditor()
  else if (field.type === 'boolean') {
    if (['space', 'left', 'right'].includes(key.name)) editor.value = !editor.value
  } else if (field.type !== 'confirm') {
    if (field.min !== undefined && (['left', 'right', 'up', 'down'].includes(key.name) || ['+', '-', '='].includes(char))) {
      const direction = ['left', 'down'].includes(key.name) || char === '-' ? -1 : 1
      const step = field.step * (key.shift || ['+', '-', '='].includes(char) ? 5 : 1)
      const start = Number.isFinite(Number(editor.value)) ? Number(editor.value) : field.min
      editor.value = String(Number(clamp(start + direction * step, field.min, field.max).toPrecision(12)))
      editor.typing = false
    } else if (key.ctrl && key.name === 'u') {
      editor.value = ''
      editor.typing = true
    } else if (key.name === 'backspace') {
      editor.value = Array.from(editor.value).slice(0, -1).join('')
      editor.typing = true
    } else if (char && !key.ctrl && !key.meta && (field.min === undefined || /^[\d.-]$/.test(char))) {
      const maxLength = field.maxLength ?? (field.min === undefined ? field.type === 'diary' ? 4000 : 400 : 12)
      const next = field.min !== undefined && !editor.typing ? char : editor.value + char
      editor.value = clean(next).replace(/\n/g, ' ').slice(0, maxLength)
      editor.typing = true
    }
  }
}

function stop() {
  if (stopped) return
  stopped = true
  input.setRawMode(false)
  output.write('\x1b[?25h\x1b[?1049l')
  process.exit(0)
}

process.on('SIGINT', stop)
process.on('SIGTERM', stop)
output.on('resize', render)
emitKeypressEvents(input)
input.setRawMode(true)
output.write('\x1b[?1049h\x1b[?25l')
input.on('keypress', (char, key = {}) => {
  const letter = char?.toLowerCase()
  if ((key.ctrl && key.name === 'c') || (!editor && letter === 'q')) return stop()
  if (busy) return
  if (editor) {
    editKey(char, key)
    return render()
  }
  const view = current()
  if (key.name === 'tab') {
    const visible = visibleTabs()
    tab = visible[(visible.indexOf(tab) + (key.shift ? visible.length - 1 : 1)) % visible.length]
    notice = ''
    void refresh()
  } else if (key.name === 'return') activate()
  else if (key.name === 'escape' && view.detailOnly) view.detailOnly = false
  else if (key.name === 'up' || key.name === 'down') {
    const delta = key.name === 'up' ? -1 : 1
    if (view.detailOnly && !wide()) view.detailTop += delta
    else {
      view.cursor = clamp(view.cursor + delta, 0, Math.max(0, options().length - 1))
      view.detailTop = 0
    }
  } else if (key.name === 'pageup' || key.name === 'pagedown') {
    view.detailTop += (key.name === 'pageup' ? -1 : 1) * Math.max(1, rows() - 10)
  } else if (tab === HISTORY && ['left', 'right'].includes(key.name)) {
    sample = clamp(sample + (key.name === 'left' ? 1 : -1), 0, Math.max(0, Math.min(ranges[range], view.data?.length || 0) - 1))
    view.detailTop = 0
  } else if (tab === HISTORY && letter === 't') {
    range = (range + 1) % ranges.length
    sample = view.detailTop = 0
    notice = `显示最近 ${ranges[range]} 个采样`
  } else if (tab === DIARY && letter === 'n') {
    openEditor({ type: 'diary' }, '', (text) => api('diary', { text }), '写日记', '输入想记下的内容。')
  } else if (tab === SETTINGS && char === '/') {
    openEditor({ type: 'text' }, settingsFilter, (query) => {
      settingsFilter = query.trim().toLowerCase()
      current().cursor = current().detailTop = 0
    }, '搜索设置', '可搜索参数名或描述，清空显示全部。')
  } else if (char === ':') openEditor({ type: 'text' }, '', execute, '输入命令', 'pause 分钟 / resume / diary 正文 / set 键 JSON值')
  else if (letter === 'r') void refresh()
  else if (char === '?') notice = '方向键选一项，再按 Enter。竖屏日记可按 Enter 展开，Esc 返回。'
  render()
})
input.resume()
setInterval(() => {
  if ((tab === LIFE || tab === MOOD || tab >= LIFE_CORE) && !editor) void refresh({ quiet: true })
}, 5000)
await refresh()
