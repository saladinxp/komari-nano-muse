import { needsAttention } from '../hero/watch-strip'
import { nav } from '../router'
import { echoCard, loadEcho, syncEchoGroup, updateEchoCaption, updateEchoLive, syncEchoTrends } from './echo'
import { echoState, renderEchoTrend } from './echo-trend'
import { S, thr, visible } from '../state'
import { parseTags, tagStyle } from '../utils/tags'
import {
  $,
  daysLeft,
  esc,
  fB,
  fBp,
  fClock,
  fDate,
  fMs,
  fS,
  fUp,
  osShort,
  p2,
  pct,
  regionCode,
  store,
  validDate,
} from '../utils/format'
import { metrics } from '../utils/metrics'
import type { KomariNode } from '../types/komari'
import type { NodeView } from '../types/state'
import { bindCoreCrew, coreCrew, coreCrewEnabled, updateCoreControls, updateCoreCrew } from './crew'
import { usageBlock, usageOf, updateUsageBlocks } from '../utils/usage'
import {
  customTasks,
  echoGroup,
  echoTaskName,
  presetBindings,
  presetRows,
  syncEchoPresetControls,
} from './echo-presets'
import { loadNodeTelemetry, nodeRates, onTelemetryChange, throughputTrace } from './telemetry'
import { jokeRates, RATE_HOUR, ratePeak, rateSvg } from './rate-trace'
import { jokeHash, jokeOf } from './joke'
import { remainingFormula, remainingMoney, remainingValue } from '../pages/ledger/model'

export const NODE_SORTS = [
  'default',
  'name',
  'cpu',
  'ram',
  'disk',
  'load',
  'speed',
  'traffic',
  'expiry',
] as const
type Sort = (typeof NODE_SORTS)[number]
let sort: Sort = NODE_SORTS.includes(store.get('node-sort', 'default'))
  ? store.get('node-sort', 'default')
  : 'default'
let sortedAt = 0
let currentLayout = ''
const lvl = (v, k) => (v >= thr(k) ? 'h' : v >= thr(k) * 0.75 ? 'w' : '')
/** 'h' if any level is 'h', else 'w' if any is 'w', else ''. */
export const worstLevel = (levels: string[]): string =>
  levels.includes('h') ? 'h' : levels.includes('w') ? 'w' : ''
const defaultOrder = (a: KomariNode, b: KomariNode) =>
  (a.weight || 0) - (b.weight || 0) || S.nodes.indexOf(a) - S.nodes.indexOf(b)

export function sortNodes(nodes: KomariNode[], by: Sort = sort): KomariNode[] {
  const value = (n: KomariNode): number | null => {
    if (by === 'expiry') return validDate(n.expired_at)?.getTime() ?? null
    if (by === 'traffic') return usageOf(n).total
    if (!S.lastSync || !S.online.has(n.uuid)) return null
    const m = metrics(n)
    if (by === 'load') return m.hasLoad ? m.load1 : null
    if (by === 'speed') return m.hasNetwork ? m.up + m.down : null
    const known = by === 'cpu' ? m.hasCpu : by === 'ram' ? m.hasMemory : m.hasDisk
    return known ? (m[by] ?? null) : null
  }
  return [...nodes].sort((a, b) => {
    if (by === 'default') return defaultOrder(a, b)
    if (by === 'name') return a.name.localeCompare(b.name, 'zh-Hans', { numeric: true }) || defaultOrder(a, b)
    const av = value(a),
      bv = value(b)
    if (av == null || bv == null) return av == null && bv == null ? defaultOrder(a, b) : av == null ? 1 : -1
    return (by === 'expiry' ? av - bv : bv - av) || defaultOrder(a, b)
  })
}
function filtered() {
  const q = S.q.toLowerCase()
  return sortNodes(
    visible().filter(
      n =>
        (S.status === 'all' ||
          (S.status === 'attention' && needsAttention(n)) ||
          (S.lastSync && (S.status === 'online' ? S.online.has(n.uuid) : !S.online.has(n.uuid)))) &&
        (S.group === 'ALL' || n.group === S.group) &&
        (!q ||
          [
            n.name,
            n.region,
            regionCode(n.region),
            n.os,
            parseTags(n.tags)
              .map(t => t.text)
              .join(' '),
          ].some(s => (s || '').toLowerCase().includes(q))),
    ),
  )
}
function rGroups() {
  const gs = [
    ...new Set(
      visible()
        .map(n => n.group)
        .filter(Boolean),
    ),
  ]
  if (S.group !== 'ALL' && !gs.includes(S.group)) S.group = 'ALL'
  const html = ['ALL', ...gs]
    .map(
      g =>
        `<button data-g="${esc(g)}" class="${g === S.group ? 'on' : ''}">${g === 'ALL' ? '全部' : esc(g)}</button>`,
    )
    .join('')
  if ($('groupTabs').innerHTML !== html) $('groupTabs').innerHTML = html
  $('groupTabs').style.display = gs.length ? '' : 'none'
}

/** The same loaded observations serve Array, Core, Echo and the home scene. */
function nodeProbes(uuid: string) {
  const tasks = S.echo.entries[uuid]?.tasks || []
  const ids = Object.values(presetBindings())
  return ids.length
    ? presetRows(tasks, uuid).map(row => row.task || { name: row.name, last: null, avg: null, loss: null })
    : tasks.slice(0, 1)
}
function probeText(t): string {
  if (!t?.last) return '等待采样'
  if (Date.now() - t.last.t > 300_000) return '旧样本'
  return t.last.timeout || t.last.loss === 1 ? '超时' : t.avg == null ? '—' : fMs(t.avg)
}
function probeSummary(n: KomariNode, full = false): string {
  const entry = S.echo.entries[n.uuid],
    tasks = nodeProbes(n.uuid)
  if (!tasks.length)
    return (
      '<span class="probe-empty">' +
      (entry?.error
        ? '拨测读取失败'
        : entry?.configured
          ? '拨测等待采样'
          : entry
            ? '未配置拨测'
            : '拨测等待读取') +
      '</span>'
    )
  if (!full) return tasks.map(t => esc(probeText(t))).join(' / ')
  return tasks
    .map(
      t =>
        `<span class="core-probe${t.last?.timeout || t.last?.loss === 1 ? ' bad' : ''}" title="${esc(t.name)} · 1H 应答均值 / 丢包"><i>${esc(t.name)}</i><b>${esc(probeText(t))}</b><em>${t.loss == null ? '—' : t.loss.toFixed(1) + '%'} </em></span>`,
    )
    .join('')
}
/* 探针 · one row per network, the 回声 row pressed to ~17 px (2.1.2-beta.3): short name, the
   latest sample (cyan; amber when stale or lossy; coral on a timeout or ≥ 5 % loss — echoState,
   the same rule 回声 uses), the hour's loss, and the hour's heartbeat strip. The group is the one
   「家」 and 回声 show: the four default lines, or the visitor's custom targets. Four rows at most. */
function probeLines(n: KomariNode): string {
  const tasks = S.echo.entries[n.uuid]?.tasks || [],
    group = echoGroup()
  const rows: { name: string; full: string; task?: any; message?: string }[] =
    group === 'preset'
      ? presetRows(tasks, n.uuid).map(r => ({
          name: r.name.split(' · ')[0],
          full: r.name + (r.target ? ' · ' + r.target : ''),
          task: r.task,
          message: r.message,
        }))
      : customTasks(tasks).map(t => ({ name: echoTaskName(t.name), full: t.fullName || t.name, task: t }))
  if (!rows.length) return `<div class="pb-line idle"><i>延迟</i>${probeSummary(n)}</div>`
  const shown = rows.slice(0, 4),
    more = rows.length - shown.length,
    now = Date.now()
  const row = (r: (typeof rows)[number]) => {
    const t = r.task
    if (!t)
      return `<div class="pb-line idle" title="${esc(r.full + ' · ' + (r.message || '没有数据'))}"><i>${esc(r.name)}</i><b>—</b><em>${esc(r.message || '没有数据')}</em></div>`
    const st = echoState(t, now)
    const tip = `${r.full} · ${st.age} · 1H 均值 ${fMs(t.avg)} · 1H 丢包 ${st.loss}${st.hint ? ' · ' + st.hint : ''}`
    return `<div class="pb-line${st.tone ? ' ' + st.tone : ''}" title="${esc(tip)}"><i>${esc(r.name)}</i><b>${esc(st.value)}</b><em>${st.loss}</em><span class="echo-trend pb-trend">${renderEchoTrend(t, 135, now)}</span></div>`
  }
  return shown.map(row).join('') + (more ? `<div class="pb-more">另 ${more} 条 · 链路页查看</div>` : '')
}
function expiry(n: KomariNode): string {
  const date = validDate(n.expired_at),
    dl = daysLeft(n.expired_at)
  return date
    ? `<span class="${dl <= 15 ? 'nc-exp' : ''}">${dl < 0 ? '已过期 ' : '到期 '}${fDate(date)}</span>`
    : ''
}
function price(n: KomariNode): string {
  if (n.price === -1) return '免费'
  if (!Number.isFinite(n.price) || n.price <= 0) return ''
  const days = Number(n.billing_cycle)
  return `${n.currency || '$'}${n.price}${days > 0 ? ' / ' + days + '天' : ''}`
}
function age(n: KomariNode): string {
  const t = +new Date(metrics(n).at || '')
  if (!Number.isFinite(t)) return '<span class="data-age stale">上报时间 —</span>'
  const old = Date.now() - t > 60_000 || !S.online.has(n.uuid)
  return `<span class="data-age${old ? ' stale' : ''}" title="${esc(new Date(t).toLocaleString())}">${old ? '旧数据 ' : '上报 '}${fClock(new Date(t))}</span>`
}
function resource(n: KomariNode, k: 'cpu' | 'ram' | 'disk', lab: string): string {
  const m = metrics(n),
    on =
      !!S.lastSync && S.online.has(n.uuid) && (k === 'cpu' ? m.hasCpu : k === 'ram' ? m.hasMemory : m.hasDisk)
  const capacity =
    k === 'cpu'
      ? n.cpu_cores
        ? n.cpu_cores + ' vCPU'
        : '核数 —'
      : (on ? fB(k === 'ram' ? m.memU : m.diskU).replace(' ', '\u00a0') : '—') +
        ' / ' +
        (k === 'ram' ? (m.memT ? fB(m.memT) : '—') : m.diskT ? fB(m.diskT) : '—').replace(' ', '\u00a0')
  return `<div class="resource"><span class="resource-label">${lab}</span><b data-v="${k}">${on ? Math.round(m[k]) + '<small>%</small>' : '—'}</b><div class="thin"><i data-k="${k}" class="${on ? lvl(m[k], k) : ''}" style="width:${on ? Math.max(0, Math.min(100, m[k])) : 0}%"></i></div><small class="resource-cap">${capacity}</small></div>`
}
function state(n: KomariNode): string {
  const m = metrics(n),
    on = S.online.has(n.uuid),
    alert = m.cpu >= thr('cpu') || m.ram >= thr('ram') || m.disk >= thr('disk')
  return `<span class="nc-status${on && alert ? ' warn' : ''}"><i class="dot${S.lastSync && !on ? ' off' : ''}"></i>${!S.lastSync ? '等待连接' : !on ? '离线' : alert ? '负载告警' : '在线'}</span><span>UP <span data-v="upt">${S.lastSync && on ? fUp(m.uptime) : '—'}</span></span>`
}
function coreReadings(n: KomariNode): string {
  const m = metrics(n),
    on = !!S.lastSync && S.online.has(n.uuid)
  const loads =
    on && m.hasLoad ? [m.load1, m.load5, m.load15].map(v => v.toFixed(2)).join(' / ') : '— / — / —'
  const loadWarn = on && m.hasLoad && n.cpu_cores && m.load1 > n.cpu_cores
  return `<div class="core-facts"><span>负载 1 / 5 / 15</span><b class="${loadWarn ? 'nc-exp' : ''}" title="按 ${n.cpu_cores || '未知'} 核理解负载">${loads}</b><span>TCP / UDP · 进程</span><b>${on && m.hasConnections ? m.tcp + ' / ' + m.udp : '— / —'} · ${on && m.hasProcess ? m.proc : '—'}</b>${m.swapT > 0 ? `<span>Swap</span><b>${on && m.hasSwap ? fB(m.swapU) : '—'} / ${fB(m.swapT)}${on && m.hasSwap ? ' · ' + pct(m.swapU, m.swapT).toFixed(0) + '%' : ''}</b>` : ''}</div>`
}
function net(n: KomariNode): string {
  const m = metrics(n),
    on = !!S.lastSync && S.online.has(n.uuid) && m.hasNetwork
  return `<span class="u"><em>↑ 上行</em><span data-v="up">${on ? fS(m.up) : '—'}</span></span><span class="d"><em>↓ 下行</em><span data-v="down">${on ? fS(m.down) : '—'}</span></span>`
}
function header(n: KomariNode): string {
  return `<div class="nc-h"><span class="flag">${esc(regionCode(n.region))}</span>${S.view === 'large' && coreCrewEnabled() ? coreCrew(n.uuid) : ''}<span class="nc-n" title="${esc(n.name)}">${esc(n.name)}</span><span class="nc-arrow" aria-hidden="true">↗</span></div>`
}
function arrayCard(n: KomariNode): string {
  const spec = [
    osShort(n.os),
    n.cpu_cores ? n.cpu_cores + ' vCPU' : '',
    n.mem_total ? fB(n.mem_total, 0) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return `${header(n)}<div class="nc-os" title="${esc(spec)}">${esc(spec) || '规格未提供'}</div><div class="nc-b" data-resources></div><div class="array-signal" data-array-signal></div><div class="nc-net" data-network></div>${usageBlock(n)}<div class="nc-foot" data-node-state></div><div class="array-expiry">${expiry(n)}</div>`
}
function coreQuota(n: KomariNode): string {
  const u = usageOf(n)
  if (!u.known) return '<div class="usage-line"><span>累计计数</span><b>等待上报</b></div>'
  if (!u.limit) return '<div class="usage-line"><span>累计 ' + fB(u.total) + '</span><b>未设配额</b></div>'
  return `<div class="usage-line"><span>配额 ${u.used == null ? '—' : fB(u.used)} / ${fB(u.limit, 0)}</span><b>${u.used == null ? '计量口径未知' : u.over ? '超出 ' + fB(u.over) : '剩余 ' + fB(u.remaining)}</b></div><div class="thin usage-bar"><i class="${u.percent >= 90 ? 'h' : u.percent >= 75 ? 'w' : ''}" style="width:${Math.max(0, Math.min(100, u.percent || 0))}%"></i></div>`
}
function coreCard(n: KomariNode): string {
  const spec = [
    osShort(n.os),
    n.cpu_name || (n.cpu_cores ? n.cpu_cores + ' vCPU' : ''),
    n.arch,
    n.virtualization,
    n.mem_total ? fB(n.mem_total, 0) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const tags = parseTags(n.tags)
  return `${header(n)}<div class="nc-os" title="${esc(spec)}">${esc(spec) || '规格未提供'}</div>${tags.length ? '<div class="core-tags" title="' + esc(tags.map(t => t.text).join(' · ')) + '">' + tags.map(t => (t.color ? `<span class="tag-c" style="${tagStyle(t)}">` : '<span>') + esc(t.text) + '</span>').join('') + '</div>' : ''}<div class="nc-b" data-resources></div><div data-core-facts></div><div class="core-network"><div class="nc-net" data-network></div><div class="net-history" data-net-history></div></div><div class="core-transfer" data-core-transfer></div><div class="core-quota" data-core-quota title="按节点累计计数对照配额，不等于本月账单"></div><div class="core-probes" data-core-pings></div><div class="nc-foot" data-node-state></div><div class="core-meta"><span>${expiry(n)}${validDate(n.expired_at) && price(n) ? ' · ' : ''}${esc(price(n))}</span><span data-node-age></span></div>`
}
/* ── 探针 · 1.3-style dense card (2.1.2-beta.1) ──
   Users missed 1.3's probe page: 「好看直观，显示要素多，紧凑」. Same information budget as the
   1.3.1 card (health ring, plan strip, three bars with capacities, system block, rates and
   connections, uptime) in the 2.x surfaces; offline nodes may put on 1.3's joke act (joke.ts). */
const jokeOn = () => S.ts.offline_joke !== 'off'
/** Offline joke only once live data has arrived and the node is really missing from it. */
const joking = (n: KomariNode) => jokeOn() && !!S.lastSync && !S.online.has(n.uuid)
const ring = (v: number | null, label: string, tone: string) => {
  const C = 2 * Math.PI * 26
  return `<svg viewBox="0 0 60 60" aria-hidden="true"><circle class="tr" cx="30" cy="30" r="26"/><circle class="fg ${tone}" cx="30" cy="30" r="26" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - (v == null ? 0 : Math.max(0, Math.min(100, v))) / 100)).toFixed(1)}"/></svg><b>${v == null ? '--' : Math.round(v)}</b><small>${label}</small>`
}
function probeCard(n: KomariNode): string {
  const tags = parseTags(n.tags),
    dl = daysLeft(n.expired_at),
    p = price(n),
    rv = remainingValue(n, new Date())
  const plan =
    tags
      .map(
        t => (t.color ? `<span class="tag-c" style="${tagStyle(t)}">` : '<span>') + esc(t.text) + '</span>',
      )
      .join('') +
    (p ? `<em class="pb-price">${esc(p)}</em>` : '') +
    (validDate(n.expired_at)
      ? `<b class="pb-left ${dl < 0 || dl <= 7 ? 'h' : dl <= 30 ? 'w' : ''}" title="${esc('到期 ' + fDate(validDate(n.expired_at)) + (rv ? '\n' + remainingFormula(rv) + ' = ' + remainingMoney(rv) : ''))}">${dl < 0 ? '已过期 ' + -dl + ' 天' : '余 ' + dl + ' 天'}</b>`
      : '')
  return `<div class="pb-top"><span class="pb-state" data-pb-state></span><span class="pb-badge" data-pb-badge></span></div><div class="nc-h"><span class="flag">${esc(regionCode(n.region))}</span><span class="nc-n" title="${esc(n.name)}">${esc(n.name)}</span>${n.group ? `<span class="pb-group">${esc(n.group)}</span>` : ''}<span class="nc-arrow" aria-hidden="true">↗</span></div><div class="pb-spec" data-pb-spec></div><div class="pb-plan">${plan || '<span class="pb-none">未填写套餐</span>'}</div><div class="pb-main"><div class="pb-ring" data-pb-ring></div><div class="pb-bars" data-pb-bars></div></div><div class="pb-net"><div class="pb-rate"><div class="pb-net-h"><span>实时速率</span><span class="pb-conn" data-pb-conn></span></div>${(['up', 'down'] as const).map(d => `<div class="pb-rate-r ${d === 'up' ? 'u' : 'd'}"><i>${d === 'up' ? '↑' : '↓'}</i><span class="pb-spark" data-pb-spark="${d}"></span><b data-pb-rate="${d}"></b></div>`).join('')}</div><div class="pb-total" data-pb-total></div>${Number(n.traffic_limit) > 0 ? '<div class="pb-quota" data-pb-quota></div>' : ''}</div><div class="pb-ping" data-pb-lines></div><div class="pb-foot" data-pb-foot></div>`
}
/* one 实时速率 line: the act's made-up hour when joking, else the metric hour + live frames */
function probeSpark(n: KomariNode, dir: 'up' | 'down', joke = joking(n) ? jokeOf(n.uuid) : null): string {
  const now = Date.now(),
    name = dir === 'up' ? '上传' : '下载'
  if (joke)
    return rateSvg(
      jokeRates(jokeHash(n.uuid) + (dir === 'up' ? 1 : 2), joke[dir], joke.attack, now),
      now,
      RATE_HOUR,
      '趣味模式：虚构的' + name + '曲线',
    )
  const r = nodeRates(n.uuid, dir, now)
  return rateSvg(
    r.points,
    now,
    r.window,
    `${r.window === RATE_HOUR ? '最近 1 小时' : '最近 10 分钟'}${name} · 峰值 ${fS(ratePeak(r.points))}${r.failed ? ' · 更新失败，保留旧样本' : ''}`,
  )
}
function updateProbe(el: HTMLElement, n: KomariNode) {
  const on = !!S.lastSync && S.online.has(n.uuid),
    joke = joking(n) ? jokeOf(n.uuid) : null,
    m = metrics(n),
    u = usageOf(n)
  const alert = on && (m.cpu >= thr('cpu') || m.ram >= thr('ram') || m.disk >= thr('disk'))
  el.classList.toggle('off', !!S.lastSync && !on)
  el.classList.toggle('alert', alert)
  el.classList.toggle('joke', !!joke)
  el.classList.toggle('attack', !!joke?.attack)
  el.classList.toggle('overload', !!joke && !joke.attack)
  patchHTML(
    el,
    '[data-pb-state]',
    `<i class="dot${S.lastSync && !on ? ' off' : ''}"></i>${!S.lastSync ? '等待连接' : joke ? (joke.attack ? '离线 · 遭受攻击' : '离线 · 过载') : !on ? '离线' : alert ? '在线 · 负载告警' : '在线 · 链路正常'}`,
  )
  patchHTML(
    el,
    '[data-pb-badge]',
    !S.lastSync ? 'WAIT' : joke ? (joke.attack ? 'UNDER ATTACK' : 'OVERLOAD') : on ? 'ONLINE' : 'OFFLINE',
  )
  /* readings: real when online, the act when joking, dashes otherwise */
  const val = (k: 'cpu' | 'ram' | 'disk'): number | null =>
    joke
      ? joke[k]
      : on && (k === 'cpu' ? m.hasCpu : k === 'ram' ? m.hasMemory : m.hasDisk)
        ? Math.max(0, Math.min(100, m[k]))
        : null
  const cpu = val('cpu'),
    ram = val('ram'),
    disk = val('disk')
  const health = on && cpu != null && ram != null && disk != null ? 100 - (cpu + ram + disk) / 3 : null
  /* 2.1.2-beta.14: the ring takes the tone of the worst of the three bars beside it. It used
     to turn amber under 60 points, so a machine at 40 % on all three — every bar normal, the
     header saying 链路正常 — wore a warning ring; half of an ordinary fleet did. */
  const tone = health == null ? '' : worstLevel([lvl(cpu, 'cpu'), lvl(ram, 'ram'), lvl(disk, 'disk')])
  patchHTML(el, '[data-pb-ring]', joke ? ring(null, 'LINK LOST', 'h') : ring(health, '健康', tone))
  const cap = (k: 'cpu' | 'ram' | 'disk') =>
    joke
      ? k === 'cpu'
        ? joke.cores + ' 核'
        : fB(k === 'ram' ? joke.mem : joke.diskTotal, 0)
      : k === 'cpu'
        ? n.cpu_cores
          ? n.cpu_cores + ' 核'
          : '— 核'
        : (k === 'ram' ? m.memT : m.diskT)
          ? fB(k === 'ram' ? m.memT : m.diskT, 0)
          : '—'
  const pair = (used: number | null, total: number | null) =>
    `${used == null ? '—' : fB(used)} / ${total ? fB(total) : '—'}`
  const tip = {
    cpu: joke ? joke.cpuModel : n.cpu_name || '',
    ram: joke
      ? '已用 ' + pair((joke.mem * joke.ram) / 100, joke.mem)
      : '已用 ' +
        pair(on && m.hasMemory ? m.memU : null, m.memT) +
        (m.swapT > 0 ? ' · 交换 ' + pair(on && m.hasSwap ? m.swapU : null, m.swapT) : ''),
    disk: joke
      ? '已用 ' + pair((joke.diskTotal * joke.disk) / 100, joke.diskTotal)
      : '已用 ' + pair(on && m.hasDisk ? m.diskU : null, m.diskT),
  }
  const bar = (k: 'cpu' | 'ram' | 'disk', label: string, v: number | null) =>
    `<div class="pb-bar"${tip[k] ? ` title="${esc(label + ' ' + tip[k])}"` : ''}><span>${label}</span><div class="thin"><i class="${joke ? 'h' : v == null ? '' : lvl(v, k)}" style="width:${v == null ? 0 : v}%"></i></div><b>${v == null ? '—' : Math.round(v) + '%'}</b><em>${esc(cap(k))}</em></div>`
  patchHTML(
    el,
    '[data-pb-bars]',
    bar('cpu', 'CPU', cpu) + bar('ram', '内存', ram) + bar('disk', '磁盘', disk),
  )
  const loads = joke ? joke.load : on && m.hasLoad ? [m.load1, m.load5, m.load15] : null
  /* 系统 · CPU on one line under the name (2.1.2-beta.5); memory and disk used / total live in
     the bar tooltips, load in the footer, the remaining value in the 「余 N 天」 tooltip */
  const spec = joke
    ? [joke.os, joke.cpuModel]
    : [osShort(n.os), n.cpu_name || (n.cpu_cores ? n.cpu_cores + ' vCPU' : '')].filter(Boolean)
  patchHTML(el, '[data-pb-spec]', esc(spec.join(' · ') || '规格未提供'))
  ;(el.querySelector('[data-pb-spec]') as HTMLElement).title = joke
    ? '趣味模式：虚构的规格'
    : [n.os, n.cpu_name, n.arch, n.virtualization].filter(Boolean).join(' · ')
  const netOn = on && m.hasNetwork,
    conn = on && m.hasConnections
  /* 实时速率 lines + 累计流量 (2.1.2-beta.4); the totals left the table for this box */
  for (const d of ['up', 'down'] as const) {
    patchHTML(el, `[data-pb-rate="${d}"]`, joke ? fS(joke[d]) : netOn ? fS(m[d]) : '—')
    patchHTML(el, `[data-pb-spark="${d}"]`, probeSpark(n, d, joke))
  }
  const total = (v: number | null) => (v == null ? '—' : fBp(v))
  patchHTML(
    el,
    '[data-pb-total]',
    `<span class="pb-net-h">累计流量</span><div class="u"><i>↑</i><b>${total(u.up)}</b></div><div class="d"><i>↓</i><b>${total(u.down)}</b></div>`,
  )
  if (u.limit)
    patchHTML(
      el,
      '[data-pb-quota]',
      `<span>配额</span><div class="thin"><i class="${u.percent >= 90 ? 'h' : u.percent >= 75 ? 'w' : ''}" style="width:${Math.max(0, Math.min(100, u.percent || 0))}%"></i></div><b>${u.used == null ? '—' : fB(u.used)} / ${fB(u.limit, 0)}${u.percent == null ? '' : ' · ' + Math.round(u.percent) + '%'}</b>`,
    )
  patchHTML(
    el,
    '[data-pb-conn]',
    `TCP <b>${joke ? joke.tcp : conn ? m.tcp : '—'}</b> · UDP <b>${joke ? joke.udp : conn ? m.udp : '—'}</b> · 进程 <b>${joke ? joke.proc : on && m.hasProcess ? m.proc : '—'}</b>`,
  )
  patchHTML(el, '[data-pb-lines]', probeLines(n))
  patchHTML(
    el,
    '[data-pb-foot]',
    joke
      ? `<span class="pb-alarm" title="趣味模式：离线节点的读数是虚构的演出，后台「离线趣味模式」可关闭">⚠ ${joke.attack ? '遭受攻击' : '负载过高'} · 链路中断</span><span>LINK LOST</span>`
      : `<span>UP ${on ? fUp(m.uptime) : '—'}</span><span class="pb-load" title="1 / 5 / 15 分钟平均负载">负载 ${loads ? loads.map(v => v.toFixed(2)).join(' ') : '—'}</span>${age(n)}`,
  )
}
function card(n: KomariNode, i: number): string {
  if (S.view === 'list') return echoCard(n, i)
  return `<a class="nc${S.view === 'probe' ? ' pb' : ''}" href="/detail/${encodeURIComponent(n.uuid)}" data-nav data-u="${esc(n.uuid)}">${S.view === 'large' ? coreCard(n) : S.view === 'probe' ? probeCard(n) : arrayCard(n)}</a>`
}
function patchHTML(el: Element, selector: string, html: string) {
  const target = el.querySelector(selector)
  if (target && target.innerHTML !== html) target.innerHTML = html
}
function updateCard(el: HTMLElement, n: KomariNode) {
  const on = S.online.has(n.uuid),
    m = metrics(n),
    u = usageOf(n)
  el.classList.toggle('off', !!S.lastSync && !on)
  el.classList.toggle(
    'alert',
    !!S.lastSync && on && (m.cpu >= thr('cpu') || m.ram >= thr('ram') || m.disk >= thr('disk')),
  )
  patchHTML(
    el,
    '[data-resources]',
    resource(n, 'cpu', 'CPU') + resource(n, 'ram', 'MEMORY') + resource(n, 'disk', 'DISK'),
  )
  patchHTML(el, '[data-network]', net(n))
  patchHTML(el, '[data-node-state]', state(n))
  patchHTML(
    el,
    '[data-array-signal]',
    `<span>负载 ${on && m.hasLoad ? m.load1.toFixed(2) : '—'}</span><span data-node-ping>${probeSummary(n)}</span>`,
  )
  patchHTML(el, '[data-core-facts]', coreReadings(n))
  patchHTML(el, '[data-core-quota]', coreQuota(n))
  patchHTML(
    el,
    '[data-core-transfer]',
    `<span>累计 ↑ ${u.up == null ? '—' : fB(u.up)}</span><span>↓ ${u.down == null ? '—' : fB(u.down)}</span>`,
  )
  patchHTML(el, '[data-node-age]', age(n))
  patchHTML(el, '[data-core-pings]', probeSummary(n, true))
}
export function updateNodeSignals() {
  if (S.page !== 'dashboard' || S.view === 'list') return
  document.querySelectorAll<HTMLElement>('#nodes .nc').forEach(el => {
    const n = S.nodes.find(n => n.uuid === el.dataset.u)
    if (!n) return
    patchHTML(el, '[data-core-pings]', probeSummary(n, true))
    patchHTML(el, '[data-node-ping]', probeSummary(n))
    patchHTML(el, '[data-pb-lines]', probeLines(n))
  })
}
function updateTraces() {
  if (S.page !== 'dashboard') return
  if (S.view === 'probe')
    document.querySelectorAll<HTMLElement>('#nodes .nc[data-u]').forEach(el => {
      const n = S.nodes.find(x => x.uuid === el.dataset.u)
      if (n)
        for (const d of ['up', 'down'] as const) patchHTML(el, `[data-pb-spark="${d}"]`, probeSpark(n, d))
    })
  if (S.view !== 'large') return
  document.querySelectorAll<HTMLElement>('[data-net-history]').forEach(el => {
    const html = throughputTrace(el.closest<HTMLElement>('[data-u]').dataset.u)
    if (el.innerHTML !== html) el.innerHTML = html
  })
}
function reconcile(forceSort = false) {
  const list = filtered(),
    layout = S.view + '|' + coreCrewEnabled()
  let grid = $('nodes').querySelector<HTMLElement>('.grid')
  if (!grid || layout !== currentLayout) {
    $('nodes').innerHTML = `<div class="grid nodes-${S.view}"></div>`
    grid = $('nodes').firstElementChild as HTMLElement
    currentLayout = layout
    forceSort = true
  }
  const wanted = new Set(list.map(n => n.uuid)),
    existing = new Map([...grid.children].map(e => [(e as HTMLElement).dataset.u, e as HTMLElement]))
  existing.forEach((el, id) => {
    if (!wanted.has(id)) el.remove()
  })
  const move =
    forceSort || Date.now() - sortedAt >= 10_000 || sort === 'default' || sort === 'name' || sort === 'expiry'
  list.forEach((n, i) => {
    let el = existing.get(n.uuid)
    const signature = JSON.stringify(n)
    if (!el || el.dataset.spec !== signature) {
      const template = document.createElement('template')
      template.innerHTML = card(n, i)
      const next = template.content.firstElementChild as HTMLElement
      next.dataset.spec = signature
      if (el) el.replaceWith(next)
      el = next
    }
    if (!el.parentElement || (move && grid.children[i] !== el))
      grid.insertBefore(el, grid.children[i] || null)
    if (S.view === 'probe') updateProbe(el, n)
    else if (S.view !== 'list') updateCard(el, n)
  })
  if (move) sortedAt = Date.now()
  if (!list.length)
    $('nodes').innerHTML =
      '<div class="empty">' +
      (!S._loaded ? '载入中…' : !S.nodes.length ? '暂无节点' : '没有匹配的节点') +
      '</div>'
  $('nCount').textContent = p2(list.length)
  updateUsageBlocks()
  updateCoreCrew()
}
function rNodes() {
  rGroups()
  $<HTMLSelectElement>('nodeSort').value = sort
  $('viewCaption').textContent = {
    medium: 'STAR ARRAY / 核心资源巡航',
    large: 'STELLAR CORE / 完整遥测',
    list: 'SIGNAL ECHO / 最近1小时拨测',
    probe: 'PROBE / 紧凑全要素探针',
  }[S.view]
  $('echoControls').hidden = S.view !== 'list'
  syncEchoPresetControls()
  updateCoreControls()
  document.querySelectorAll<HTMLElement>('#viewSeg button').forEach(b => {
    b.classList.toggle('on', b.dataset.v === S.view)
    b.setAttribute('aria-pressed', String(b.dataset.v === S.view))
  })
  reconcile(true)
  syncEchoTrends()
  updateTraces()
  if (S.view === 'list') {
    syncEchoGroup()
    updateEchoLive()
    updateEchoCaption()
  }
  if (S._loaded) {
    void loadEcho()
    void loadNodeTelemetry()
  }
}
function uNodes() {
  reconcile()
  if (S.view === 'list') updateEchoLive()
}
/** The node list filtered to what needs a look, scrolled into view: 「查看全部」 in the home head
    and NanoMuse's notebook in 值班室 both land here. */
function showAttention() {
  S.status = 'attention'
  S.group = 'ALL'
  S.q = ''
  $<HTMLInputElement>('search').value = ''
  $<HTMLSelectElement>('statusFilter').value = 'attention'
  rNodes()
  $('nodes').scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
    block: 'start',
  })
}
function bindNodeList() {
  bindCoreCrew(rNodes)
  onTelemetryChange(updateTraces)
  $('nodeSort').addEventListener('change', e => {
    sort = (e.target as HTMLSelectElement).value as Sort
    store.set('node-sort', sort)
    rNodes()
  })
  $('groupTabs').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button')
    if (!b) return
    S.group = b.dataset.g
    store.set('group', S.group)
    rNodes()
  })
  $('viewSeg').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button')
    if (!b || !['large', 'medium', 'list', 'probe'].includes(b.dataset.v)) return
    S.view = b.dataset.v as NodeView
    store.set('view', S.view)
    rNodes()
  })
  $('search').addEventListener('input', e => {
    S.q = (e.target as HTMLInputElement).value.trim()
    rNodes()
  })
  $('statusFilter').addEventListener('change', e => {
    S.status = (e.target as HTMLSelectElement).value
    rNodes()
  })
  document.addEventListener('click', e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('tr[data-href]')
    if (row) nav(row.dataset.href)
  })
  $('watchAll').addEventListener('click', showAttention)
}
export { bindNodeList, filtered, lvl, rNodes, showAttention, uNodes }
