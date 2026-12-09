// 2.1.2-beta.2 · 剩余价值 (ledger/model.ts) and the 估算海报 maths (ledger/estimate.ts).
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const mem = new Map()
globalThis.window = globalThis
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
}

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} ≠ ${b}`)
try {
  const L = await server.ssrLoadModule('/src/pages/ledger/model.ts')
  const E = await server.ssrLoadModule('/src/pages/ledger/estimate.ts')
  const at = new Date(2026, 11, 7) // 2026-12-07, local
  const day = (y, m, d) => new Date(y, m - 1, d, 12).toISOString()
  const node = (name, o) => ({ uuid: name, name, ...o })

  /* pro rata: price × remaining calendar days ÷ cycle days, own currency */
  let r = L.remainingValue(
    node('Osaka', { price: 15, currency: '¥', billing_cycle: 30, expired_at: day(2026, 12, 26) }),
    at,
  )
  assert.equal(r.days, 19)
  assert.equal(r.cycleDays, 30)
  assert.equal(r.currency, '¥')
  close(r.amount, 9.5, 'monthly')
  r = L.remainingValue(node('Tokyo', { price: 48, billing_cycle: 365, expired_at: day(2027, 2, 25) }), at)
  assert.equal(r.days, 80)
  assert.equal(r.currency, '$', "Komari's default currency")
  close(r.amount, (48 * 80) / 365, 'yearly')
  r = L.remainingValue(
    node('HK', { price: 88, currency: 'cny', billing_cycle: '92', expired_at: day(2027, 1, 21) }),
    at,
  )
  assert.equal(r.currency, 'CNY', 'letter codes upper-cased like the ledger')
  close(r.amount, (88 * 45) / 92, 'odd cycle as entered')
  /* several cycles paid ahead are all worth something */
  r = L.remainingValue(node('Ahead', { price: 10, billing_cycle: 30, expired_at: day(2027, 3, 7) }), at)
  close(r.amount, (10 * 90) / 30, 'prepaid')
  /* a later trade date leaves less */
  r = L.remainingValue(
    node('Osaka', { price: 15, billing_cycle: 30, expired_at: day(2026, 12, 26) }),
    new Date(2026, 11, 20),
  )
  assert.equal(r.days, 6)

  const none = o =>
    L.remainingValue(node('x', { billing_cycle: 30, expired_at: day(2026, 12, 26), ...o }), at)
  assert.equal(none({ price: -1 }), null, 'free')
  assert.equal(none({ price: 0 }), null, 'unpriced')
  assert.equal(none({ price: 5, billing_cycle: -1 }), null, 'one-time')
  assert.equal(none({ price: 5, billing_cycle: 0 }), null, 'no cycle')
  assert.equal(none({ price: 5, expired_at: '' }), null, 'no expiry')
  assert.equal(none({ price: 5, expired_at: '0001-01-01T00:00:00Z' }), null, 'Komari long-term')
  assert.equal(none({ price: 5, expired_at: day(2026, 12, 7) }), null, 'expires today')
  assert.equal(none({ price: 5, expired_at: day(2026, 12, 1) }), null, 'expired')
  assert.equal(none({ price: 5, expired_at: day(2099, 12, 31) }), null, 'placeholder far future')
  assert.ok(none({ price: 5, expired_at: day(2036, 12, 1) }), 'ten years ahead still counts')

  /* the ledger carries it per row and totals it per currency, never converted */
  const rows = [
    node('A', { price: 15, currency: '¥', billing_cycle: 30, expired_at: day(2026, 12, 26) }),
    node('B', { price: 30, currency: '¥', billing_cycle: 30, expired_at: day(2026, 12, 22) }),
    node('C', { price: 48, billing_cycle: 365, expired_at: day(2027, 2, 25) }),
    node('D', { price: -1 }),
  ].map(n => L.ledgerRow(n, at))
  const s = L.summarize(rows, L.projectRenewals(rows, at), at)
  close(s.remaining['¥'], 9.5 + 15, 'yen total')
  close(s.remaining.$, (48 * 80) / 365, 'dollar total')
  assert.equal(s.remainingNodes, 3)
  assert.equal(rows[3].remaining, null)
  assert.equal(L.remainingMoney(rows[0].remaining), '¥9.50')
  assert.equal(L.remainingMoney({ ...rows[0].remaining, amount: 1234.4 }), '¥1234', 'whole units from 1000')
  assert.equal(L.remainingFormula(rows[0].remaining), '剩余价值 = ¥15 × 剩余 19 天 ÷ 周期 30 天')

  /* poster estimate: typed rate, asking price, premium */
  const osaka = node('Osaka', { price: 15, currency: '¥', billing_cycle: 30, expired_at: day(2026, 12, 26) })
  let e = E.estimate(osaka, { at, to: '', rate: null, ask: null })
  assert.equal(e.shown, '¥')
  close(e.value, 9.5, 'no rate')
  assert.equal(e.premium, null)
  e = E.estimate(osaka, { at, to: 'CNY', rate: 7.1, ask: 50 })
  assert.equal(e.shown, 'CNY')
  close(e.value, 67.45, 'converted')
  close(e.premium, 50 - 67.45, 'premium below value')
  close(e.premiumPct, ((50 - 67.45) / 67.45) * 100, 'premium percent')
  e = E.estimate(osaka, { at, to: 'CNY', rate: 0, ask: 12 })
  assert.equal(e.shown, '¥', 'a zero rate is ignored')
  close(e.premium, 2.5, 'ask in the node currency')
  assert.equal(E.signed('¥', 2.5), '+¥2.50')
  assert.equal(E.signed('CNY', -17.45), '−CNY 17.45')

  const why = o =>
    E.estimate(node('x', { billing_cycle: 30, expired_at: day(2026, 12, 26), ...o }), {
      at,
      to: '',
      rate: null,
      ask: 9,
    })
  assert.equal(why({ price: -1 }).why, '免费节点，没有剩余价值')
  assert.equal(why({ price: 0 }).why, '后台没有填写价格')
  assert.equal(why({ price: 5, billing_cycle: -1 }).why, '一次性付费，不按周期折算')
  assert.equal(why({ price: 5, expired_at: '' }).why, '没有到期日（长期）')
  assert.equal(why({ price: 5, expired_at: day(2026, 12, 4) }).why, '已于 2026-12-04 到期，没有剩余时间')
  assert.equal(why({ price: 5, expired_at: day(2099, 1, 1) }).why, '到期日在十年以后，按长期处理')
  assert.equal(why({ price: -1 }).premium, null, 'no value, no premium')
  console.log('Poster: remaining value, ledger totals, rate, premium and reasons passed.')
} finally {
  await server.close()
}
