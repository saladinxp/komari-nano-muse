import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
const code = ts.transpileModule(
  fs
    .readFileSync('src/nodes/rate-trace.ts', 'utf8')
    .replace(/^export type .*$/gm, '')
    .replace(/^export /gm, ''),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
).outputText
const c = vm.createContext({})
vm.runInContext(
  code + '\n;globalThis.out = { mergeRates, ratePeak, rateSvg, jokeRates, RATE_HOUR, RATE_LIVE }',
  c,
)
const { mergeRates, ratePeak, rateSvg, jokeRates, RATE_HOUR, RATE_LIVE } = c.out
const now = Date.UTC(2026, 11, 7, 12),
  KB = 1024

// history buckets (75 s) for the hour, then live frames after the last bucket
const history = Array.from({ length: 47 }, (_, i) => [now - RATE_HOUR + i * 75_000, 20 * KB])
const lastBucket = history.at(-1)[0]
const live = Array.from({ length: 60 }, (_, i) => [now - 150_000 + i * 2_500, i === 59 ? 99 * KB : 40 * KB])
const merged = mergeRates(history, live, now, RATE_HOUR)
assert.equal(merged.slice(0, 47).length, 47, 'every bucket kept')
assert.ok(
  merged.slice(47).every(p => p[0] > lastBucket),
  'live frames only after the last bucket',
)
assert.ok(merged.length - 47 < 10, 'a 2.5 s stream is averaged to about a pixel (30 s) each')
assert.deepEqual(
  [...merged.at(-1)],
  [now - 150_000 + 59 * 2_500, 99 * KB],
  'the newest frame ends the line as is',
)
assert.equal(ratePeak(merged), 99 * KB)

// frames older than the last bucket, outside the window, negative or NaN are dropped
assert.equal(mergeRates(history, [[lastBucket - 1000, 5 * KB]], now, RATE_HOUR).length, 47)
assert.equal(
  mergeRates(
    [
      [now - 2 * RATE_HOUR, 1],
      [now - 10, -1],
      [now - 5, NaN],
    ],
    [],
    now,
    RATE_HOUR,
  ).length,
  0,
)
// no metric store: ten minutes of frames, 5 s steps
const tenMin = Array.from({ length: 240 }, (_, i) => [now - RATE_LIVE + i * 2_500, 30 * KB])
const lv = mergeRates([], tenMin, now, RATE_LIVE)
assert.ok(lv.length > 100 && lv.length <= 122, 'live-only window keeps ~one point per 5 s: ' + lv.length)

// drawing
assert.equal(rateSvg([], now, RATE_HOUR), '', 'nothing to draw → empty (dashed base in CSS)')
const svg = rateSvg(merged, now, RATE_HOUR, 'x')
assert.match(
  svg,
  /^<svg viewBox="0 0 120 14" preserveAspectRatio="none"><title>x<\/title><path class="pb-area" d="M/,
)
const strokeD = svg.match(/class="pb-stroke" d="([^"]+)"/)[1]
assert.equal(strokeD.split('M').length - 1, 1, 'continuous data is one segment')
const ys = [...strokeD.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map(m => +m[2])
assert.equal(Math.min(...ys), 1.5, 'peak reaches the top')
// a gap over three minutes splits the line
const gapped = [
  [now - 1_800_000, 10 * KB],
  [now - 1_740_000, 10 * KB],
  [now - 600_000, 10 * KB],
  [now - 540_000, 10 * KB],
]
assert.equal(
  rateSvg(gapped, now, RATE_HOUR)
    .match(/class="pb-stroke" d="([^"]+)"/)[1]
    .split('M').length - 1,
  2,
)
// idle node: the 8 KiB/s floor keeps 1 KB/s near the base instead of full height
const idle = rateSvg(
  [
    [now - 600_000, 1 * KB],
    [now, 1.2 * KB],
  ],
  now,
  RATE_HOUR,
)
const idleY = [...idle.match(/class="pb-stroke" d="([^"]+)"/)[1].matchAll(/[ML]([\d.]+),([\d.]+)/g)].map(
  m => +m[2],
)
assert.ok(Math.min(...idleY) > 11, 'idle stays low: ' + idleY)
// a single point still draws a tick
assert.match(
  rateSvg([[now, 50 * KB]], now, RATE_HOUR),
  /class="pb-stroke" d="M120\.0,1\.5L119\.0,1\.5"/,
  'a lone newest frame ticks inwards',
)
assert.match(
  rateSvg([[now - 1_800_000, 50 * KB]], now, RATE_HOUR),
  /class="pb-stroke" d="M60\.0,1\.5L61\.0,1\.5"/,
)

// the joke's hour: deterministic, ends at the printed value; an attack floods in late
const a1 = jokeRates(42, 500 * 1048576, true, now),
  a2 = jokeRates(42, 500 * 1048576, true, now)
assert.deepEqual(JSON.stringify(a1), JSON.stringify(a2))
assert.equal(a1.length, 48)
assert.equal(a1.at(-1)[1], 500 * 1048576)
const early = a1.slice(0, 25).reduce((s, p) => s + p[1], 0) / 25,
  late = a1.slice(-10).reduce((s, p) => s + p[1], 0) / 10
assert.ok(late > early * 5, 'attack floods in over the last third')
const o = jokeRates(7, 20 * KB, false, now)
assert.ok(
  o.every(p => p[1] >= 20 * KB * 0.35 - 1 && p[1] <= 20 * KB),
  'overload stays choppy around its value',
)
console.log(
  'Rate trace: hour + live tail, pixel averaging, newest frame, dropped junk, live-only window, one-segment line, gaps, idle floor, single point and the joke hour passed.',
)
