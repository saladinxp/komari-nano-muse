import { rWatch } from './watch-strip'
import { rOrbit } from './halo'
import { rStage } from './stage'
import { S, visible } from '../state'
import { $, fB, fBp, fS } from '../utils/format'
import { metrics } from '../utils/metrics'

/* ── summary: the readouts ──
   2.1.2-beta.10: 平均负载 (a fleet-wide CPU mean) gave way to 需关注, drawn by rWatch.
   2.1.2-beta.14: the sync line under the head is gone; the header's connection chip says when
   data last arrived (api/live.ts). */
function rSummary() {
  const vis = visible(),
    on = vis.filter(n => S.online.has(n.uuid))
  let tu = 0,
    td = 0,
    up = 0,
    dn = 0
  vis.forEach(n => {
    const m = metrics(n)
    tu += m.tu
    td += m.td
    if (S.online.has(n.uuid)) {
      up += m.up
      dn += m.down
    }
  })
  const off = vis.length - on.length,
    ready = !!S.lastSync
  $('rOn').innerHTML = ready
    ? on.length + '<small>/ ' + vis.length + '</small>'
    : '--<small>/ ' + vis.length + '</small>'
  /* one square per node under the count (cyan online, coral offline), at most 60 */
  const dots = ready ? vis.map(n => (S.online.has(n.uuid) ? 1 : 0)) : [],
    dotSig = dots.join('')
  if (S._dotsSig !== dotSig) {
    S._dotsSig = dotSig
    const el = $('rOnDots')
    el.innerHTML =
      dots
        .slice(0, 60)
        .map(d => `<i class="${d ? 'on' : 'off'}"></i>`)
        .join('') + (dots.length > 60 ? `<em>+${dots.length - 60}</em>` : '')
    el.parentElement.title = ready ? '在线 ' + on.length + ' 台 · 离线 ' + off + ' 台' : ''
  }
  $('rNet').innerHTML = ready
    ? '<span style="color:var(--blue)">↑</span>' +
      fS(up) +
      '<br><span style="color:var(--cyan)">↓</span>' +
      fS(dn)
    : '--'
  $('rTraffic').innerHTML = ready ? fBp(tu + td) : '--'
  $('rTrafficSub').textContent = ready ? '↑ ' + fB(tu) + ' · ↓ ' + fB(td) : ''
  S._sum = { ready, on: on.length, all: vis.length, up, dn, tu, td }
  rWatch()
  rOrbit()
  rStage()
}

export { rSummary }
