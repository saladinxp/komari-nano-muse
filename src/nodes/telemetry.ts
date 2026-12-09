/* One batched hour of throughput for all cards (星核 traces, 探针 rate lines). The view owns
   no animation loop. Null buckets remain gaps; requests finish into the cache, never a
   departed view. The live frames of the last ten minutes are kept per node, so the 探针 lines
   reach the present between metric buckets, and work without a metric store. */
import { hasMetricStore, queryMetrics } from '../api/client'
import { S, visible } from '../state'
import type { MetricSeries } from '../types/komari'
import { metrics } from '../utils/metrics'
import { mergeRates, RATE_HOUR, RATE_LIVE, type RatePoint } from './rate-trace'

let at = 0
let epoch = 0
let pending: Promise<void> | null = null
let series: MetricSeries[] = []
let failed = false
/** null until the server has been asked; false: no metric store, the lines show live frames only */
let store: boolean | null = null
let changed = () => {}
const tail = new Map<string, { up: RatePoint[]; down: RatePoint[] }>()
const traced = () => S.page === 'dashboard' && (S.view === 'large' || S.view === 'probe')

export function onTelemetryChange(fn: () => void) {
  changed = fn
}
export function resetNodeTelemetry() {
  epoch++
  at = 0
  series = []
  failed = false
  pending = null
}
export function loadNodeTelemetry(): Promise<void> {
  if (pending) return pending
  if (!traced() || !S._loaded || document.hidden) return Promise.resolve()
  if (Date.now() - at < 60_000) return Promise.resolve()
  const request = epoch
  const job = (async () => {
    at = Date.now()
    try {
      store = await hasMetricStore()
      if (!store) {
        if (request === epoch) series = []
        return
      }
      const rows = await queryMetrics(['net.in.rate', 'net.out.rate'], { hours: 1, max: 48 })
      const ids = new Set(visible().map(n => n.uuid))
      if (request !== epoch) return
      series = rows.filter(s => ids.has(s.entity_id))
      failed = false
    } catch {
      if (request === epoch) failed = true
    }
  })().finally(() => {
    if (pending === job) pending = null
    if (request === epoch && traced()) changed()
  })
  pending = job
  return job
}

export function throughputTrace(uuid: string, now = Date.now()): string {
  const rows = series.filter(s => s.entity_id === uuid)
  const values = rows
    .flatMap(s => (s.points || []).map(p => p.value))
    .filter(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  if (!values.length) return '<span class="net-history-empty">1H 暂无网速历史</span>'
  const start = now - 3_600_000,
    max = Math.max(1, ...values)
  const paths = rows
    .map(s => {
      let pen = false,
        d = '',
        last = 0
      for (const p of [...(s.points || [])].sort((a, b) => +new Date(a.time) - +new Date(b.time))) {
        const t = +new Date(p.time),
          v = p.value
        if (
          !Number.isFinite(t) ||
          t < start ||
          t > now + 60_000 ||
          v == null ||
          !Number.isFinite(v) ||
          v < 0
        ) {
          pen = false
          continue
        }
        if (t - last > 180_000) pen = false
        d +=
          (pen ? 'L' : 'M') +
          (((t - start) / 3_600_000) * 200).toFixed(1) +
          ',' +
          (24 - (v / max) * 21).toFixed(1)
        pen = true
        last = t
      }
      return `<path class="${s.metric_key === 'net.out.rate' ? 'trace-up' : 'trace-down'}" d="${d}"/>`
    })
    .join('')
  return `<svg viewBox="0 0 200 26" preserveAspectRatio="none" role="img" aria-label="最近一小时网速，紫色上传、青色下载${failed ? '，更新失败保留旧样本' : ''}">${paths}</svg><span class="net-history-label">1H${failed ? ' · 旧样本' : ''}</span>`
}

/** Called with every live frame: keeps ten minutes of up / down per online node. */
export function noteRates(at = Date.now()) {
  const cut = at - RATE_LIVE
  for (const n of S.nodes) {
    if (!S.online.has(n.uuid)) continue
    const m = metrics(n)
    if (!m.hasNetwork) continue
    let t = tail.get(n.uuid)
    if (!t) tail.set(n.uuid, (t = { up: [], down: [] }))
    t.up.push([at, m.up])
    t.down.push([at, m.down])
    while (t.up.length && t.up[0][0] < cut) {
      t.up.shift()
      t.down.shift()
    }
  }
}
/** One direction of one node: the metric hour plus the live tail, or the live ten minutes. */
export function nodeRates(uuid: string, dir: 'up' | 'down', now = Date.now()) {
  const window = store === false ? RATE_LIVE : RATE_HOUR,
    key = dir === 'up' ? 'net.out.rate' : 'net.in.rate'
  const history: RatePoint[] = series
    .filter(s => s.entity_id === uuid && s.metric_key === key)
    .flatMap(s => (s.points || []).map(p => [+new Date(p.time), p.value] as RatePoint))
  return { window, failed, points: mergeRates(history, tail.get(uuid)?.[dir] || [], now, window) }
}
