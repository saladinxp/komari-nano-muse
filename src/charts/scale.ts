/* 2.1.2-beta.12 · the detail page's CPU axis follows the data instead of a fixed 0–100 %.
   Steps whose quarters read cleanly (the chart labels four gridlines: 2.5 / 5 / 10 / 15 …), none below 10 %
   so a near-idle machine's noise is not blown up into a sawtooth. */

const STEPS = [10, 20, 40, 60, 100]

/** The smallest of 10 / 20 / 40 / 60 / 100 % that leaves ~15 % headroom above the peak;
    100 when there are no samples. */
export function pctCeil(pts: [number, number | null][]): number {
  let peak = -Infinity
  for (const p of pts) if (p[1] != null && Number.isFinite(p[1]) && p[1] > peak) peak = p[1]
  if (!Number.isFinite(peak)) return 100
  return STEPS.find(s => s >= peak * 1.15) ?? 100
}

/* 2.1.2-beta.14 · round gridlines for the charts that have no fixed top (throughput, connections,
   latency). The top used to be the peak rounded to half a power of ten and then cut in four, which
   read 38 / 75 / 113 / 150, and for byte rates 60M / 119M / 179M / 238M (a decimal round number
   shown in binary units). */

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

/** An axis from 0 with 2–5 equal steps of 1, 2 or 5 × a power of ten, the smallest that clears
    the peak by 8 %. `bytes` counts in the 1024-based unit the top falls in (so 0 / 50 / 100 MB/s);
    `integer` keeps the step whole (connections). `unit` is that unit's size, 1 otherwise. */
export function niceAxis(
  peak: number,
  opt: { bytes?: boolean; integer?: boolean } = {},
): { max: number; step: number; unit: number } {
  const target = (Number.isFinite(peak) && peak > 0 ? peak : opt.bytes ? 1024 : 1) * 1.08
  let unit = 1
  if (opt.bytes) while (target >= unit * 1024 && unit < 1024 ** 4) unit *= 1024
  const v = target / unit,
    whole = opt.integer || (opt.bytes && unit === 1)
  // a whole-number axis never looks below a step of 1
  const tenth = Math.max(whole ? 0.1 : 0, 10 ** (Math.floor(Math.log10(v)) - 1))
  for (const m of [1, 2, 5, 10, 20, 50, 100]) {
    const step = m * tenth
    if (whole && (step < 1 || !Number.isInteger(step))) continue
    // at least two steps: a whole-number axis over a peak below 1 would otherwise be 0 – 1
    const n = Math.max(2, Math.ceil(v / step - 1e-9))
    if (n <= 5) return { max: n * step * unit, step: step * unit, unit }
  }
  return { max: target, step: target / 4, unit }
}

/** A byte-rate axis label in the axis' own unit: 「50 MB/s」, or 「50M」 where there is no room. */
export function rateLabel(v: number, unit: number, compact = false): string {
  if (!v) return '0'
  const n = Math.round((v / unit) * 10) / 10,
    name = UNITS[Math.round(Math.log(unit) / Math.log(1024))] || 'B'
  return compact ? n + (name === 'B' ? '' : name[0]) : n + ' ' + name + '/s'
}
