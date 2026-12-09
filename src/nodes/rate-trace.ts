/* 探针 · 实时速率 (2.1.2-beta.4, the 1.3-style rate lines). One direction of one node as a
   small filled line. With a metric store the window is the past hour: its buckets (the batch
   星核 already reads) and, after the last bucket, the live frames this page has seen, averaged
   to about a pixel each so a 2.5 s stream does not turn into scribble. The newest frame ends
   the line, so its right end is the number printed beside it. Without a metric store the
   window is the ten minutes of frames kept. Gaps over three minutes stay gaps. Each line has
   its own scale with an 8 KiB/s floor, so an idle node stays flat instead of magnifying noise.
   Pure: no DOM, no state, tested in qa/test-rate-trace.mjs. */
export type RatePoint = [number, number]
export const RATE_HOUR = 3_600_000
export const RATE_LIVE = 600_000
const W = 120,
  H = 14,
  GAP = 180_000,
  FLOOR = 8192

const valid = ([t, v]: RatePoint) =>
  Number.isFinite(t) && typeof v === 'number' && Number.isFinite(v) && v >= 0

/** History buckets, then the live frames after the last bucket (averaged per window ÷ 120). */
export function mergeRates(
  history: RatePoint[],
  live: RatePoint[],
  now: number,
  window: number,
): RatePoint[] {
  const start = now - window,
    inside = (p: RatePoint) => valid(p) && p[0] >= start && p[0] <= now + 60_000
  const h = history.filter(inside).sort((a, b) => a[0] - b[0]),
    after = h.length ? h[h.length - 1][0] : -Infinity,
    tail = live.filter(p => inside(p) && p[0] > after).sort((a, b) => a[0] - b[0])
  if (!tail.length) return h
  const step = window / W,
    out: RatePoint[] = []
  let bucket = NaN,
    sum = 0,
    at = 0,
    n = 0
  for (const [t, v] of tail.slice(0, -1)) {
    const b = Math.floor(t / step)
    if (b !== bucket && n) {
      out.push([at / n, sum / n])
      sum = at = n = 0
    }
    bucket = b
    sum += v
    at += t
    n++
  }
  if (n) out.push([at / n, sum / n])
  return [...h, ...out, tail[tail.length - 1]]
}

export function ratePeak(points: RatePoint[]): number {
  return points.reduce((m, p) => (valid(p) && p[1] > m ? p[1] : m), 0)
}

/** The line and the area under it; '' when there is nothing to draw (CSS shows a dashed base). */
export function rateSvg(points: RatePoint[], now: number, window: number, label = ''): string {
  const start = now - window,
    pts = points.filter(p => valid(p) && p[0] >= start && p[0] <= now + 60_000)
  if (!pts.length) return ''
  const max = Math.max(FLOOR, ratePeak(pts)),
    x = (t: number) => Math.max(0, Math.min(W, ((t - start) / window) * W)),
    y = (v: number) => H - 1 - (v / max) * (H - 2.5)
  const segs: RatePoint[][] = []
  let last = -Infinity
  for (const p of pts) {
    if (!segs.length || p[0] - last > GAP) segs.push([])
    segs[segs.length - 1].push(p)
    last = p[0]
  }
  let line = '',
    area = ''
  for (const s of segs) {
    const xy = s.map(([t, v]) => x(t).toFixed(1) + ',' + y(v).toFixed(1))
    if (s.length === 1) {
      const x0 = x(s[0][0])
      xy.push((x0 >= W - 1 ? x0 - 1 : x0 + 1).toFixed(1) + ',' + y(s[0][1]).toFixed(1))
    }
    line += 'M' + xy.join('L')
    area += `M${x(s[0][0]).toFixed(1)},${H}L${xy.join('L')}L${xy[xy.length - 1].split(',')[0]},${H}Z`
  }
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${label ? '<title>' + label + '</title>' : ''}<path class="pb-area" d="${area}"/><path class="pb-stroke" d="${line}"/></svg>`
}

/** The offline joke's made-up hour, deterministic per seed: an attack floods in over the last
    third, an overload stays choppy and low. Ends at the printed value. */
export function jokeRates(seed: number, value: number, attack: boolean, now: number): RatePoint[] {
  let s = seed >>> 0 || 1
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296,
    count = 48,
    out: RatePoint[] = []
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1),
      t = now - RATE_HOUR + f * RATE_HOUR,
      base = attack
        ? f < 0.62
          ? 0.04 + rnd() * 0.06
          : Math.min(1, 0.25 + (f - 0.62) * 2.4) * (0.7 + rnd() * 0.3)
        : 0.35 + rnd() * 0.65
    out.push([t, i === count - 1 ? value : value * base])
  }
  return out
}
