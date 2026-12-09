/* 2.1.2-beta.15 · the mini curves in the detail page's readout cells (src/charts/spark.ts) */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
const code = ts.transpileModule(fs.readFileSync('src/charts/spark.ts', 'utf8').replace(/^export /gm, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
const c = vm.createContext({})
vm.runInContext(code + '\n;globalThis.out = { sparkBuckets, sparkPaths }', c)
const { sparkBuckets, sparkPaths } = c.out
const plain = v => JSON.parse(JSON.stringify(v))

/* buckets: nothing to draw without two different times */
assert.deepEqual(plain(sparkBuckets([])), [])
assert.deepEqual(plain(sparkBuckets([[5, 1]])), [], 'one sample')
assert.deepEqual(
  plain(
    sparkBuckets([
      [5, 1],
      [5, 2],
    ]),
  ),
  [],
  'no time span',
)
assert.deepEqual(
  plain(
    sparkBuckets([
      [NaN, 1],
      [5, 2],
    ]),
  ),
  [],
  'a bad time does not count',
)

/* one sample per slice when there are no more samples than columns */
assert.deepEqual(plain(sparkBuckets([0, 1, 2, 3, 4].map(t => [t, t * 10]))), [0, 10, 20, 30, 40])

/* more samples than columns: each slice keeps its highest, so a spike survives */
const dense = Array.from({ length: 600 }, (_, i) => [i, i === 301 ? 97 : 3])
const b = plain(sparkBuckets(dense, 60))
assert.equal(b.length, 60)
assert.equal(Math.max(...b), 97, 'the spike is not averaged away')
assert.equal(b.filter(v => v === 97).length, 1)
assert.ok(b.every(v => v === 3 || v === 97))

/* gaps: a sample that is missing or not a number leaves its slice empty */
assert.deepEqual(
  plain(
    sparkBuckets([
      [0, 1],
      [1, null],
      [2, NaN],
      [3, 4],
    ]),
  ),
  [1, null, null, 4],
)
assert.deepEqual(
  plain(
    sparkBuckets([
      [0, null],
      [10, null],
    ]),
  ),
  [null, null],
  'a window with no values',
)
assert.deepEqual(
  plain(
    sparkBuckets([
      [0, 5],
      [1, 7],
      [10, 2],
    ]),
  ),
  [7, null, 2],
  'uneven spacing',
)

/* paths: left to right across the box, one pixel kept clear at the top and the bottom */
assert.deepEqual(plain(sparkPaths([0, 50, 100], 100, 100, 10)), {
  line: 'M0 9L50 5L100 1',
  area: 'M0 9L50 5L100 1L100 10L0 10Z',
})
assert.equal(sparkPaths([200, -5], 100, 10, 10).line, 'M0 1L10 9', 'clamped to the box')
assert.equal(sparkPaths([0, 0], 0, 10, 10).line, 'M0 9L10 9', 'a zero top does not divide by zero')
assert.deepEqual(plain(sparkPaths([], 100, 10, 10)), { line: '', area: '' })
assert.deepEqual(plain(sparkPaths([null, null], 100, 10, 10)), { line: '', area: '' })
assert.deepEqual(plain(sparkPaths([40], 100, 10, 10)), { line: '', area: '' }, 'one point is not a line')

/* one empty slice is bridged, two break the line */
assert.equal(sparkPaths([10, null, 10], 100, 20, 10).line, 'M0 8.2L20 8.2')
const two = sparkPaths([10, 10, null, null, 10, 10], 100, 50, 10)
assert.equal(two.line.match(/M/g).length, 2, 'two runs')
assert.equal(two.area.match(/Z/g).length, 2, 'each run closes its own area')
assert.equal(
  sparkPaths([10, null, null, 10, null, null, 10], 100, 60, 10).line,
  '',
  'lone points draw nothing',
)

/* the page wires them up: a cell holds the curve, and the charts' history feeds it */
const detail = fs.readFileSync('src/pages/detail.ts', 'utf8')
assert.match(detail, /from '\.\.\/charts\/spark'/)
assert.match(detail, /class="dg-spark"/)
assert.match(detail, /setSpark\(uuid, hours, d\)/, 'drawn from the load history the charts fetched')
console.log('spark: ok')
