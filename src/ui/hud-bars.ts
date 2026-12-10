/* 2.2.0 · HUD 表格数据条: on a wide screen the 流量 / 链路 / 账本 tables were mostly empty
   width, so with the HUD look each number gets a thin bar under it, scaled within its column.
   Data, not decoration:
   · 流量: every count and rate column against its own largest value (↓ one shade lighter)
   · 链路: 均值 against the column's largest; 最小 / 最大 as a range on one scale; 丢包 on 0–20 %
   · 账本: 剩余价值 by the share of the cycle left (currencies differ, so amounts are not compared)
   The cells only get a class and a --v value; styles/24-hud.css draws the bars. The tables are
   re-rendered by their pages, so a MutationObserver per page redoes the bars once per frame
   after a render, and only while the HUD look is on. */

const UNIT: Record<string, number> = { B: 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4, P: 1024 ** 5 }
/** "1.2 TB", "297.0 KB/s" → bytes (or bytes per second); NaN when there is no number. */
export function bytesOf(text: string): number {
  const m = text.replace(/,/g, '').match(/(-?\d+(?:\.\d+)?)\s*([KMGTP]?)i?B/i)
  return m ? parseFloat(m[1]) * UNIT[(m[2] || 'B').toUpperCase()] : NaN
}
function setv(c: HTMLElement, k: string, v: string) {
  if (c.style.getPropertyValue(k) !== v) c.style.setProperty(k, v)
}
/** Each cell's share of the column's largest value, as --v, with the bar class. */
function bars(cells: HTMLElement[], read: (t: string) => number = bytesOf) {
  const vs = cells.map(c => read(c.textContent || '')),
    max = Math.max(0, ...vs.filter(Number.isFinite))
  cells.forEach((c, i) => {
    const ok = Number.isFinite(vs[i]) && max > 0
    c.classList.toggle('hx-db', ok)
    if (ok) setv(c, '--v', (vs[i] / max).toFixed(3))
  })
}
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]

function traffic() {
  for (const k of ['tu', 'td', 'du', 'dd', 'up', 'down']) {
    const cs = all(`#pg-traffic td[data-traffic-k="${k}"]`)
    bars(cs)
    cs.forEach(c => c.classList.toggle('hx-dn', k === 'td' || k === 'dd' || k === 'down'))
  }
}
function stability() {
  const rows = all('#pg-stability table.mx tbody tr')
  bars(rows.map(r => r.children[1] as HTMLElement).filter(Boolean), t => parseFloat(t))
  rows.forEach(r => {
    const c = r.children[3] as HTMLElement
    if (!c) return
    const v = parseFloat(c.textContent || ''),
      ok = Number.isFinite(v)
    c.classList.toggle('hx-db', ok)
    c.classList.toggle('hx-loss', ok)
    if (ok) setv(c, '--v', Math.max(0.015, Math.min(1, v / 20)).toFixed(3))
  })
  const mm = rows.map(r => r.querySelector<HTMLElement>('td.mm')).filter(Boolean),
    pr = mm.map(c => {
      const m = (c.textContent || '').match(/([\d.]+)\s*ms\s*\/\s*([\d.]+)\s*ms/)
      return m ? [+m[1], +m[2]] : null
    }),
    top = Math.max(0, ...pr.filter(Boolean).map(p => p[1]))
  mm.forEach((c, i) => {
    const p = pr[i],
      ok = !!p && top > 0
    c.classList.toggle('hx-rg', ok)
    if (ok) {
      setv(c, '--a', (p[0] / top).toFixed(3))
      setv(c, '--b', (p[1] / top).toFixed(3))
    }
  })
}
function ledger() {
  all('#pg-billing td.ledger-rv').forEach(c => {
    const t = c.lastElementChild?.textContent || '',
      m = t.match(/(\d+)\s*\/\s*(\d+)\s*天/),
      ok = !!m && +m[2] > 0
    c.classList.toggle('hx-db', ok)
    if (ok) setv(c, '--v', Math.min(1, +m[1] / +m[2]).toFixed(3))
  })
}

const PAGES: [string, () => void][] = [
  ['pg-traffic', traffic],
  ['pg-stability', stability],
  ['pg-billing', ledger],
]
export function bindHudBars() {
  const root = document.documentElement
  PAGES.forEach(([id, run]) => {
    const page = document.getElementById(id)
    if (!page) return
    let frame = 0
    const go = () => {
      frame = 0
      if (root.dataset.skin) run()
    }
    /* only child-list changes: the bars' own style / class writes do not wake it again */
    new MutationObserver(() => (frame ||= requestAnimationFrame(go))).observe(page, {
      childList: true,
      subtree: true,
    })
  })
  /* a palette or look switch after the tables were drawn */
  new MutationObserver(() => PAGES.forEach(([, run]) => root.dataset.skin && run())).observe(root, {
    attributes: true,
    attributeFilter: ['data-skin'],
  })
}
