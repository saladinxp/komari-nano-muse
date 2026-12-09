import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
const code = ts.transpileModule(
  fs
    .readFileSync('src/hero/watch.ts', 'utf8')
    .replace(/^export type .*$/gm, '')
    .replace(/^export /gm, ''),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
).outputText
const c = vm.createContext({})
vm.runInContext(code + '\n;globalThis.out = { watchBreakdown, watchOrder, watchTag }', c)
const { watchBreakdown, watchOrder, watchTag } = c.out

// 需关注 breakdown, in a fixed order
assert.equal(watchBreakdown([]), '')
assert.equal(
  watchBreakdown(['expiry', 'offline', 'cpu', 'expiry', 'ram']),
  '1 离线 · 1 负载 · 1 内存 · 2 到期',
)
assert.equal(watchBreakdown(['disk']), '1 磁盘')

// the strip lists a dead link first, then a resource over its threshold, then a bill coming due
assert.deepEqual(
  ['expiry', 'disk', 'offline', 'ram', 'cpu'].sort((a, b) => watchOrder(a) - watchOrder(b)),
  ['offline', 'cpu', 'ram', 'disk', 'expiry'],
)

// the reason beside each name
assert.equal(watchTag('offline'), '离线')
assert.equal(watchTag('cpu', 86.4), 'CPU 86%')
assert.equal(watchTag('ram', 84), '内存 84%')
assert.equal(watchTag('disk', 99.6), '磁盘 100%')
assert.equal(watchTag('expiry', 6), '6 天后到期')
assert.equal(watchTag('expiry', 0), '今日到期')
assert.equal(watchTag('expiry', -3), '已到期')

console.log('Watch: the 需关注 breakdown, the strip order and the reason beside each name passed.')
