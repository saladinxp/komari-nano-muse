/* 2.1.2-beta.15 · the mini curves in the detail page's readout cells. They draw the history the
   charts below have already loaded, reduced to a few dozen columns. */

export type SparkPt = [number, number | null]

/** At most `cols` equal time slices, each holding its highest sample (a CPU spike stays a spike);
    a slice without samples is null. Fewer than two usable times → nothing to draw. */
export function sparkBuckets(pts: SparkPt[], cols = 60): (number | null)[] {
  const ok = pts.filter(p => Number.isFinite(p[0]))
  if (ok.length < 2) return []
  const t0 = ok[0][0],
    span = ok[ok.length - 1][0] - t0
  if (!(span > 0)) return []
  const n = Math.max(2, Math.min(cols, ok.length)),
    out: (number | null)[] = new Array(n).fill(null)
  for (const [t, v] of ok) {
    if (v == null || !Number.isFinite(v)) continue
    const i = Math.min(n - 1, Math.floor(((t - t0) / span) * n))
    if (out[i] == null || v > out[i]) out[i] = v
  }
  return out
}

/** SVG path data on a w × h box: `line` through the values and `area` closed to the floor.
    One empty slice is bridged (samples rarely fall one per slice); two or more break the line. */
export function sparkPaths(
  values: (number | null)[],
  max: number,
  w: number,
  h: number,
): { line: string; area: string } {
  const n = values.length,
    top = max > 0 ? max : 1,
    f = (v: number) => (Math.round(v * 10) / 10).toString()
  let line = '',
    area = '',
    run: [number, number][] = [],
    gap = 0
  const flush = () => {
    if (run.length > 1) {
      const d = run.map(([x, y], i) => (i ? 'L' : 'M') + f(x) + ' ' + f(y)).join('')
      line += d
      area += d + `L${f(run[run.length - 1][0])} ${f(h)}L${f(run[0][0])} ${f(h)}Z`
    }
    run = []
  }
  for (let i = 0; i < n; i++) {
    const v = values[i]
    if (v == null) {
      if (++gap >= 2) flush()
      continue
    }
    gap = 0
    const x = n > 1 ? (i / (n - 1)) * w : 0,
      y = h - 1 - (Math.max(0, Math.min(top, v)) / top) * (h - 2)
    run.push([x, y])
  }
  flush()
  return { line, area }
}
