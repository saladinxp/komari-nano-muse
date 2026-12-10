/* 2.2.0 · HUD 首屏「大展示」: the full-screen stage at the top of 总览, built like the boot
   screen of the owner's blog (LUME v0.7.35): the character on the right (eyes closed while a node
   is offline, open when every node is online, the same rule as the classic portrait), a date
   block, the title, four readouts, the first 待关注 node in the corner and a ticker.

   Shown only with 界面风格 = HUD and 首屏样式 = big; with compact the classic head is restyled
   instead (styles/24-hud.css) and this stage is never built, so its two pictures never load.
   The readouts come from rSummary / rWatch (S._sum, S._watch), so the stage says exactly what
   the classic head says. The clock ticks once a second only while the stage is on screen. */
import { ASSETS, S, VERSION } from '../state'
import { $, esc, fB, fS } from '../utils/format'
import { watchBreakdown } from './watch'

let hx: HTMLElement | null = null
let seen = true
let tickAt = 0
let tickSig = ''
const t0 = Date.now()
const pad = (n: number) => (n < 10 ? '0' : '') + n
const TAG: Record<string, string> = { offline: 'sl-bad' }

/** "34.8 MB/s" → ["34.8", "MB/s"] */
const split = (s: string): [string, string] => {
  const i = s.lastIndexOf(' ')
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]
}

function markup(closed: string, open: string, title: string, kicker: string, acro: boolean): string {
  return (
    '<div class="nb-stage"><div class="nb-bg"></div><div class="nb-hex"></div><div class="nb-wm" aria-hidden="true">MUSE</div>' +
    `<div class="nb-char"><img class="nb-char-closed" src="${esc(closed)}" alt="" decoding="async"><img class="nb-char-open" src="${esc(open)}" alt="" decoding="async"></div>` +
    '<div class="nb-shade"></div><div class="nb-scan"></div>' +
    '<div class="nb-top"><span class="nb-sys"><i class="nb-led"></i><b class="nb-sys-t">SYSTEM ONLINE</b></span>' +
    '<span class="nb-top-mid">OBSERVATORY <em>|</em> NODES <b class="hx-nodes">--</b> <em>|</em> SESSION <b class="nx-up">00:00:00</b></span>' +
    '<span class="nb-clock nx-clock"></span></div>' +
    '<div class="nb-ticker"><div class="nb-ticker-in hx-tick"></div></div>' +
    '<i class="nb-cn nb-cn-tl"></i><i class="nb-cn nb-cn-tr"></i><i class="nb-cn nb-cn-bl"></i><i class="nb-cn nb-cn-br"></i>' +
    '<div class="nb-side nb-side-l" aria-hidden="true">SYSTEM // NODE OBSERVATORY</div><div class="nb-side nb-side-r" aria-hidden="true">SIGNAL ARCHIVE // 0x4E4D</div>' +
    '<div class="nb-main">' +
    '<div class="nb-date"><b class="nx-day">00</b><span>// <em class="nx-month">00</em> / <em class="nx-year">00</em></span></div>' +
    `<div class="nb-kicker">${kicker}</div>` +
    `<div class="nb-titlewrap"><div class="nb-title">${esc(title)}</div>` +
    (acro
      ? '<ul class="nb-acro"><li><b>N</b>odes</li><li><b>U</b>ptime</li><li><b>S</b>ignal</li><li><b>E</b>cho</li></ul>'
      : '') +
    '</div>' +
    '<div class="nb-stats">' +
    '<div class="nb-stat"><small>ONLINE</small><b class="hx-on">--</b><i class="hx-dots"></i></div>' +
    '<div class="nb-stat hx-watch"><small>WATCH</small><b class="hx-w">--</b><em class="hx-sub hx-w-sub"></em></div>' +
    '<div class="nb-stat hx-netc"><small>UP / DOWN</small><b class="hx-net">--</b><em class="hx-sub hx-net-sub"></em></div>' +
    '<div class="nb-stat"><small>TRAFFIC</small><b class="hx-tr">--</b><em class="hx-sub hx-tr-sub"></em></div>' +
    '</div></div>' +
    '<a class="nb-foot nx-latest hx-latest" data-nav href="/"><div class="nb-load"><span>▸▸ WATCH LIST · 待关注</span><b class="hx-lt">--</b></div>' +
    '<div class="nx-latest-t"><em class="hx-tag">--</em><span class="hx-lx">--</span></div><div class="nb-bar"><i></i></div></a>' +
    `<div class="nb-br"><div class="hx-phase">PHASE · --</div><div class="hx-net2">--</div><div class="hx-ver">NANOMUSE ${esc(VERSION)} · <b>HUD</b></div></div>` +
    '</div>'
  )
}

/** Build, rebuild or remove the stage after the settings are applied. */
function mountStage() {
  const root = document.documentElement,
    ts = S.ts,
    want = root.dataset.skin != null && ts.hero_style !== 'compact'
  root.dataset.hx = ts.hero_style === 'compact' ? 'compact' : 'big'
  if (!want) {
    hx?.remove()
    hx = null
    return
  }
  const off = ts.show_char === 'off',
    closed = ts.char_url || ASSETS.sleep,
    open = ts.char_awake_url || ts.char_url || ASSETS.awake,
    raw = (ts.hero_title || '').trim(),
    title = !raw || raw.replace(/\s+/g, '').toLowerCase() === 'nanomuse' ? 'NANO MUSE' : raw,
    sub = (ts.hero_subtitle || '').trim() || '静默观测，信号常在',
    kicker = `<span>${esc(S.site)}</span><i></i>${esc(sub)}`,
    sig = [closed, open, title, kicker, off].join('|')
  if (hx && hx.dataset.sig === sig) return
  hx?.remove()
  hx = document.createElement('section')
  hx.className = 'nm-hx'
  hx.dataset.sig = sig
  hx.setAttribute('aria-label', '总览首屏')
  hx.innerHTML = markup(closed, open, title, kicker, title === 'NANO MUSE')
  hx.classList.toggle('no-char', off)
  const main = document.querySelector('main')
  main.insertBefore(hx, main.firstChild)
  tickSig = ''
  tickAt = 0
  rStage()
  const el = hx
  /* the character fades in once its picture is decoded, never half drawn */
  const img = el.querySelector<HTMLImageElement>(
    el.classList.contains('is-sleep') ? '.nb-char-closed' : '.nb-char-open',
  )
  const ready = () => el.classList.add('is-ready')
  requestAnimationFrame(() => el.classList.add('is-in'))
  if (off) ready()
  else img.decode().then(ready, ready)
  if ('IntersectionObserver' in window)
    new IntersectionObserver(([e]) => {
      seen = e.isIntersecting
      el.classList.toggle('is-off', !seen)
    }).observe(el)
}

function set(sel: string, html: string) {
  const e = hx?.querySelector<HTMLElement>(sel)
  if (e && e.innerHTML !== html) e.innerHTML = html
}

function clock() {
  const now = new Date(),
    s = Math.floor((Date.now() - t0) / 1000)
  set('.nx-day', pad(now.getDate()))
  set('.nx-month', pad(now.getMonth() + 1))
  set('.nx-year', String(now.getFullYear()).slice(2))
  set(
    '.nx-clock',
    `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
  )
  set('.nx-up', `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`)
}

/** Readouts, the character's eyes, the corner card and (every 15 s, or when the list changes)
    the ticker. Called by rSummary on every data tick. */
function rStage() {
  if (!hx) return
  clock()
  const m = S._sum || { ready: false, on: 0, all: 0, up: 0, dn: 0, tu: 0, td: 0 },
    w = S._watch || [],
    ready = m.ready
  set('.hx-on', (ready ? m.on : '--') + `<span class="hx-u">/ ${m.all}</span>`)
  set('.hx-nodes', (ready ? m.on : '--') + ' / ' + m.all)
  set('.hx-dots', ready ? $('rOnDots')?.innerHTML || '' : '')
  set('.hx-w', ready ? w.length + '<span class="hx-u">台</span>' : '--')
  set(
    '.hx-w-sub',
    !ready
      ? '等待节点上报'
      : w.length
        ? esc(watchBreakdown(w.map(x => x.kind)))
        : m.all
          ? '全部正常'
          : '尚无节点',
  )
  hx.querySelector('.hx-watch').classList.toggle('is-warn', ready && w.length > 0)
  const [uv, uu] = split(fS(m.up)),
    [dv, du] = split(fS(m.dn)),
    [tv, tu] = split(fB(m.tu + m.td))
  set('.hx-net', ready ? `<span class="hx-u hx-pre">↑</span>${uv}<span class="hx-u">${uu}</span>` : '--')
  set('.hx-net-sub', ready ? `↓ ${dv} ${du}` : '')
  set('.hx-net2', ready ? `↑ ${uv} ${uu} · ↓ ${dv} ${du}` : 'AWAITING SIGNAL')
  set('.hx-tr', ready ? `${tv}<span class="hx-u">${tu}</span>` : '--')
  set('.hx-tr-sub', ready ? `↑ ${fB(m.tu)} · ↓ ${fB(m.td)}` : '')

  /* eyes: closed while any node is offline (or before the first frame) */
  const all = ready && m.all > 0 && m.on === m.all,
    phase = all ? 'RESONANCE' : 'LISTENING'
  hx.classList.toggle('is-sleep', !all)
  set('.hx-phase', `PHASE · <b>${phase}</b> · ${ready ? m.all - m.on : '--'} OFFLINE`)

  const lt = hx.querySelector<HTMLAnchorElement>('.hx-latest'),
    tag = hx.querySelector<HTMLElement>('.hx-tag')
  set('.hx-lt', !ready ? '--' : w.length ? w.length + ' 台' : 'CLEAR')
  if (ready && w.length) {
    lt.setAttribute('href', '/detail/' + encodeURIComponent(w[0].uuid))
    tag.textContent = w[0].tag
    tag.className = 'hx-tag ' + (TAG[w[0].kind] || 'sl-warn')
    hx.querySelector('.hx-lx').textContent = w[0].name
  } else {
    lt.setAttribute('href', '/')
    tag.textContent = ready ? 'OK' : '--'
    tag.className = 'hx-tag'
    hx.querySelector('.hx-lx').textContent = !ready
      ? '等待首帧节点数据'
      : m.all
        ? '全部节点正常'
        : '尚未添加节点'
  }

  const listSig = w.map(x => x.uuid + x.kind).join('|')
  if (listSig !== tickSig || Date.now() - tickAt > 15000) {
    tickSig = listSig
    tickAt = Date.now()
    const items = w.map(
      x =>
        `<span><a data-nav href="/detail/${encodeURIComponent(x.uuid)}">WATCH · ${esc(x.name)} · <i class="${TAG[x.kind] || 'sl-warn'}">${esc(x.tag)}</i></a></span>`,
    )
    items.push(
      `<span>SIGNAL · ${phase}</span><span>NODES · ${ready ? m.on : '--'} / ${m.all}</span>` +
        (ready
          ? `<span>THROUGHPUT · ↑ ${uv} ${uu} ↓ ${dv} ${du}</span><span>TRAFFIC · ${tv} ${tu}</span>`
          : '') +
        '<span>ECHO · 60S</span>',
    )
    const h = items.join('')
    set('.hx-tick', h + h)
  }
}

/* the clock ticks only while the stage is on screen, on 总览, in a visible tab */
setInterval(() => {
  if (hx && seen && S.page === 'dashboard' && document.visibilityState === 'visible') clock()
}, 1000)

export { mountStage, rStage }
