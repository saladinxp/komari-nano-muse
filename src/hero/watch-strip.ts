import { S, thr, visible } from '../state'
import type { KomariNode } from '../types/komari'
import { $, daysLeft, esc } from '../utils/format'
import { metrics } from '../utils/metrics'
import { watchBreakdown, watchOrder, watchTag, type WatchKind } from './watch'

/* ── 待关注: the one line under the readouts, and the 需关注 readout itself ── */
interface WatchItem {
  n: KomariNode
  kind: WatchKind
  /** Beside the name: 离线, CPU 86%, 6 天后到期. */
  tag: string
  /** The longer wording, for the row's tooltip. */
  why: string
}
const RESOURCES: ['cpu' | 'ram' | 'disk', string][] = [
  ['cpu', 'CPU 高负载'],
  ['ram', '内存占用偏高'],
  ['disk', '磁盘占用偏高'],
]
function watchInfo(n: KomariNode): WatchItem | null {
  if (!S.lastSync) return null
  if (!S.online.has(n.uuid)) return { n, kind: 'offline', tag: watchTag('offline'), why: '信号中断' }
  const m = metrics(n)
  for (const [kind, why] of RESOURCES)
    if (m[kind] >= thr(kind)) return { n, kind, tag: watchTag(kind, m[kind]), why }
  const days = daysLeft(n.expired_at)
  if (days != null && days <= 15)
    return {
      n,
      kind: 'expiry',
      tag: watchTag('expiry', days),
      why: days < 0 ? '已超过到期时间' : '续费提醒',
    }
  return null
}
const needsAttention = (n: KomariNode): boolean => !!watchInfo(n)

/* More rows than the widest window shows on its one line; 「查看全部」 has the rest. */
const ROWS = 8
/* A row that would wrap past the strip's line (two lines on phones) is taken out whole, so no
   name is cut in half and no link sits out of sight for the keyboard to land on. */
function fitWatch() {
  const list = $('watchList')
  /* another page is showing: nothing to measure until the home page is back */
  if (!list || !list.clientHeight) return
  const rows = [...list.querySelectorAll<HTMLElement>('.ws-row')]
  rows.forEach(r => (r.hidden = false))
  const floor = list.clientHeight + 1
  rows.forEach(r => (r.hidden = r.offsetTop + r.offsetHeight > floor))
}
const rowTitle = (x: WatchItem) => x.n.name + ' · ' + x.why

function rWatch() {
  const list = $('watchList')
  if (!list) return
  const vis = visible(),
    ready = !!S.lastSync,
    items = vis
      .map(watchInfo)
      .filter(Boolean)
      .sort((a, b) => watchOrder(a.kind) - watchOrder(b.kind)),
    shown = items.slice(0, ROWS),
    signature = shown.map(x => x.n.uuid + ':' + x.kind).join('|') + ';' + ready + ';' + vis.length
  if (S._watchSignature !== signature) {
    S._watchSignature = signature
    list.innerHTML = shown.length
      ? shown
          .map(
            x =>
              `<a class="ws-row ${x.kind}" data-nav href="/detail/${encodeURIComponent(x.n.uuid)}" title="${esc(rowTitle(x))}"><span class="ws-name">${esc(x.n.name)}</span><span class="ws-tag">${esc(x.tag)}</span></a>`,
          )
          .join('')
      : `<span class="ws-empty">${!ready ? '等待首帧节点数据' : !vis.length ? '尚未添加节点' : '当前没有需要关注的节点'}</span>`
    fitWatch()
  } else {
    /* same nodes for the same reasons: refresh the readings without rebuilding the links */
    let moved = false
    list.querySelectorAll<HTMLElement>('.ws-row').forEach((el, i) => {
      const tag = el.querySelector<HTMLElement>('.ws-tag')
      if (tag.textContent === shown[i].tag) return
      tag.textContent = shown[i].tag
      el.title = rowTitle(shown[i])
      moved = true
    })
    if (moved) fitWatch()
  }
  S._watch = items.map(x => ({ uuid: x.n.uuid, name: x.n.name, kind: x.kind, tag: x.tag }))
  const all = $('watchAll')
  all.hidden = !items.length
  all.textContent = '查看全部 ' + items.length + ' 台 ↗'
  /* 需关注 readout: how many, and what kind */
  $('rWatch').innerHTML = ready ? items.length + '<small>台</small>' : '--'
  const cell = $('rWatchCell')
  cell.classList.toggle('alert', ready && items.some(x => x.kind === 'offline'))
  cell.classList.toggle('warn', ready && items.length > 0)
  /* break only between items, never inside 「2 到期」 */
  $('rWatchSub').innerHTML = !ready
    ? '等待节点上报'
    : items.length
      ? watchBreakdown(items.map(x => x.kind))
          .split(' · ')
          .map(t => '<span>' + esc(t) + '</span>')
          .join(' · ')
      : vis.length
        ? '全部正常'
        : '尚无节点'
}

/* The strip's width follows the window (and it measures nothing while another page shows). */
function bindWatch() {
  const list = $('watchList')
  if (list && 'ResizeObserver' in window) new ResizeObserver(fitWatch).observe(list)
}

export { bindWatch, needsAttention, rWatch }
