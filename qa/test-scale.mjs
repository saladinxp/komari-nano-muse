import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
const code = ts.transpileModule(fs.readFileSync('src/charts/scale.ts', 'utf8').replace(/^export /gm, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
const c = vm.createContext({})
vm.runInContext(code + '\n;globalThis.out = { pctCeil, niceAxis, rateLabel }', c)
const { pctCeil, niceAxis, rateLabel } = c.out
const pts = vs => vs.map((v, i) => [i, v])
assert.equal(pctCeil([]), 100, 'no samples')
assert.equal(pctCeil(pts([null, null])), 100, 'only gaps')
assert.equal(pctCeil(pts([0.4, 1.2, 0.8])), 10, 'idle machine: 10 %, not 5')
assert.equal(pctCeil(pts([3, 8.6])), 10)
assert.equal(pctCeil(pts([3, 8.8])), 20, '15 % headroom')
assert.equal(pctCeil(pts([30, null, 34])), 40)
assert.equal(pctCeil(pts([50])), 60)
assert.equal(pctCeil(pts([53])), 100)
assert.equal(pctCeil(pts([99, NaN])), 100)
for (const s of [10, 20, 40, 60, 100])
  assert.ok(Number.isInteger((s / 4) * 10), s + ' quarters need at most one decimal')

/* round gridlines for the charts without a fixed top */
const MB = 1024 ** 2,
  KB = 1024
const axis = (peak, opt) => {
  const a = niceAxis(peak, opt)
  return [a.max / a.unit, a.step / a.unit, a.unit]
}
assert.deepEqual(axis(150), [200, 50, 1], 'was 150 cut into 38 / 75 / 113')
assert.deepEqual(axis(100), [150, 50, 1])
assert.deepEqual(axis(92), [100, 20, 1])
assert.deepEqual(axis(32.3), [40, 10, 1], 'latency')
assert.deepEqual(axis(0.4), [0.5, 0.1, 1])
assert.deepEqual(axis(3, { integer: true }), [4, 1, 1], 'connections never step by 0.5')
assert.deepEqual(axis(0.3, { integer: true }), [2, 1, 1], 'never a single step')
assert.deepEqual(axis(1250, { integer: true }), [1500, 500, 1])
assert.deepEqual(axis(8.6 * MB, { bytes: true }), [10, 2, MB], '0 / 2 / … / 10 MB/s')
assert.deepEqual(axis(205 * MB, { bytes: true }), [250, 50, MB], 'was 60M / 119M / 179M / 238M')
assert.deepEqual(axis(600 * KB, { bytes: true }), [800, 200, KB])
assert.deepEqual(axis(1.3 * MB, { bytes: true }), [1.5, 0.5, MB])
assert.deepEqual(axis(300, { bytes: true }), [400, 100, 1], 'plain bytes stay whole')
assert.deepEqual(axis(0, { bytes: true }), [1.5, 0.5, KB], 'no traffic: a small axis, not NaN')
assert.deepEqual(axis(NaN), [1.5, 0.5, 1])
for (const peak of [0.07, 1, 4.9, 5, 9.99, 10, 37, 999, 1024, 5e6, 3e9])
  for (const opt of [{}, { integer: true }, { bytes: true }]) {
    const a = niceAxis(peak, opt),
      n = a.max / a.step
    assert.ok(a.max >= peak, `${peak} fits under ${a.max}`)
    assert.ok(
      Math.abs(n - Math.round(n)) < 1e-9 && Math.round(n) >= 2 && Math.round(n) <= 5,
      `${peak}: ${n} steps`,
    )
    if (opt.integer) assert.ok(Number.isInteger(a.step), `${peak}: whole step`)
  }
assert.equal(rateLabel(0, MB), '0')
assert.equal(rateLabel(50 * MB, MB), '50 MB/s')
assert.equal(rateLabel(1.5 * MB, MB), '1.5 MB/s')
assert.equal(rateLabel(200 * KB, KB), '200 KB/s')
assert.equal(rateLabel(50 * MB, MB, true), '50M')
assert.equal(rateLabel(300, 1, true), '300')
console.log(
  'Scale: detail CPU axis steps 10 / 20 / 40 / 60 / 100 % with headroom; round gridlines for rates, counts and latency passed.',
)
