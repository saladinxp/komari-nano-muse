/* 2.2.0 · 加载页「建立链路」. The probe's own boot screen, apart from the blog's (there the
   character wakes up; here she is scanned in as a hologram while a radar finds the nodes):
   读取配置 → 拉取节点 (each node a blip and a log line) → 实时通道 (each one marked online /
   offline), then a lock-on and it folds away.

   Pace (2.2.0-beta.5, the user: 「1 秒就完了，慢点，3-4 秒比较合适」): the scan has a pace of its
   own, head to toe in about 2.8 s, then a 0.6 s lock-on and the 0.46 s fold, so a fast load still
   shows ~3.9 s. It never runs ahead of the real load: the shown progress is the lower of the time
   curve and the real step, so on a slow line it waits at the step it has reached (the current
   step blinks) and then catches up at a faster pace rather than jumping. Blips, log lines and the
   three steps appear as the scan passes their share, not when the data lands. It plays once per
   browser session (「加载动画」 session), and a click or a key folds it at once.

   index.html decides before the first paint whether it shows (HUD look, 「加载动画」 not off,
   once per browser session unless 「每次」, no reduced-motion preference) and draws the empty
   radar, so nothing flashes before this module runs. Past 7 s it gives up waiting for the live
   channel (the page keeps trying on its own). */
import type { ThemeSettings } from '../types/komari'
import { ASSETS, S, visible } from '../state'
import { esc, store } from '../utils/format'

const root = document.documentElement
const box = () => document.getElementById('nmLink')
const on = () => root.dataset.boot === 'on' && !!box()
const T0 = performance.now()
/** head to toe, the lock-on beat, the longest it waits for the live channel */
const SCAN = 2800,
  HOLD = 600,
  CAP = 7000
const STEPS: [string, number][] = [
  ['cfg', 0.34],
  ['nodes', 0.67],
  ['live', 1],
]
type Mark = { uuid: string; up?: boolean; els: HTMLElement[]; shown?: boolean; told?: boolean }
let finished = false,
  locked = false,
  figure = false,
  live = false,
  /** how far the real load has got: connecting, settings + nodes in, first live frame */
  real = 0.2,
  shown = 0.08,
  last = T0,
  marks: Mark[] = []

/** What the boot screen shows as the figure: 'off', a custom picture, or '' for the built-in
    one. The open-eyed picture, as the 首屏 uses it, so both share one download. */
function bootChar(ts: ThemeSettings): string {
  return ts.show_char === 'off' ? 'off' : ts.char_awake_url || ts.char_url || ''
}

/** Put the figure in, once: a faint ghost of the whole picture, and the solid one in a window
    that the scan opens from the top (two counter-moving transforms, so no repaint per frame). */
function putChar(c: string) {
  if (figure || !on() || finished) return
  figure = true
  if (c === 'off') return
  const el = box().querySelector<HTMLElement>('.nl-char'),
    src = esc(c || ASSETS.awake)
  el.classList.toggle('is-raw', !!c)
  el.innerHTML = `<img class="nl-ghost" alt="" src="${src}"><div class="nl-win"><img class="nl-solid" alt="" src="${src}"></div><i class="nl-line"></i>`
  el.querySelector('img')
    .decode()
    .then(
      () => el.classList.add('is-ready'),
      () => (el.innerHTML = ''),
    )
}

/** A stable spot on the radar per node: angle from the UUID, distance from the name. */
function spot(id: string): [number, number] {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  const a = ((h >>> 0) % 360) * (Math.PI / 180),
    r = 0.22 + (((h >>> 9) % 1000) / 1000) * 0.68
  return [50 + Math.cos(a) * r * 50, 50 + Math.sin(a) * r * 50]
}

/** Settings and the node list are in: one blip and one log line per node, hidden until the scan
    gets to them. */
function linkNodes() {
  if (!on() || finished || marks.length) return
  const b = box(),
    list = visible(),
    radar = b.querySelector('.nl-radar'),
    log = b.querySelector('.nl-log')
  radar.insertAdjacentHTML(
    'beforeend',
    list
      .map(n => {
        const [x, y] = spot(n.uuid)
        return `<i class="nl-blip" data-u="${esc(n.uuid)}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%"></i>`
      })
      .join(''),
  )
  log.innerHTML = list
    .slice(0, 40)
    .map(n => `<li data-u="${esc(n.uuid)}"><span>LINK ▸ ${esc(n.name)}</span><b>···</b></li>`)
    .join('')
  marks = list.map(n => ({
    uuid: n.uuid,
    els: [...b.querySelectorAll<HTMLElement>(`[data-u="${CSS.escape(n.uuid)}"]`)],
  }))
  b.querySelector('.nl-count').textContent = list.length + ' NODES'
  real = Math.max(real, 0.67)
}

/** The first live frame: who answered is known; the scan marks them as it passes. */
function linkLive() {
  if (!on() || finished) return
  marks.forEach(m => (m.up = S.online.has(m.uuid)))
  live = true
  real = 1
}

/** One frame: move the scan, reveal what it has passed, lock on at the end. */
function frame(now: number) {
  if (finished) return
  const b = box(),
    dt = Math.min(64, now - last)
  last = now
  /* the time curve, never past the real load; behind it (a slow line), catch up at 2.5× pace */
  const want = Math.min(real, 0.08 + (0.92 * (now - T0)) / SCAN)
  shown = Math.min(want, shown + ((0.92 * dt) / SCAN) * 2.5)
  b.style.setProperty('--p', shown.toFixed(4))
  const pct = b.querySelector('.nl-pct'),
    txt = String(Math.floor(shown * 100 + 1e-6)).padStart(2, '0')
  if (pct.textContent !== txt) pct.textContent = txt
  let cur = false
  STEPS.forEach(([k, at]) => {
    const li = b.querySelector(`[data-k="${k}"]`),
      ok = shown >= at - 1e-6
    li.classList.toggle('ok', ok)
    li.classList.toggle('cur', !ok && !cur)
    if (!ok) cur = true
  })
  const n = marks.length
  marks.forEach((m, i) => {
    if (!m.shown && shown >= 0.34 + (0.33 * (i + 1)) / n) {
      m.shown = true
      m.els.forEach(e => e.classList.add('on'))
    }
    if (live && !m.told && shown >= 0.67 + (0.33 * (i + 1)) / n) {
      m.told = true
      m.els.forEach(e => {
        e.classList.add(m.up ? 'up' : 'down')
        const t = e.querySelector('b')
        if (t) t.textContent = m.up ? 'OK' : 'NO SIGNAL'
        /* the answered line comes in again at the bottom of the log, where the eye is */
        if (e.tagName === 'LI') e.parentElement.appendChild(e)
      })
    }
  })
  if (shown >= 1 && !locked) {
    locked = true
    b.classList.add('lock')
    const h = b.querySelector('.nl-head p')
    if (h) h.innerHTML = '<strong>LINK ESTABLISHED</strong><span>链路已建立 · 同步完成</span>'
    setTimeout(done, HOLD)
    return
  }
  requestAnimationFrame(frame)
}

/** Fold away: after the lock-on, or at once when skipped (a click, a key, the cap, the setting
    turned off since the last visit). */
function done() {
  if (finished || !on()) return
  finished = true
  try {
    sessionStorage.setItem('nm-booted', '1')
  } catch (e) {}
  const b = box()
  b.classList.add('out')
  setTimeout(() => {
    b.remove()
    delete root.dataset.boot
  }, 460)
}

function bindLink() {
  if (!on()) {
    box()?.remove()
    return
  }
  const b = box()
  b.addEventListener('click', () => done())
  addEventListener('keydown', () => done(), { once: true })
  /* the live channel may be slow or blocked; the page does not need to wait for it */
  setTimeout(done, CAP)
  /* the figure the admin chose, as the last visit cached it; on a first visit the settings
     decide (linkSetting), so a custom picture never has the built-in one flash before it */
  try {
    const a = JSON.parse(store.get('adm', 'null'))
    if (a && typeof a.char === 'string') putChar(a.char)
  } catch (e) {}
  const t = setInterval(() => {
    if (finished) return clearInterval(t)
    if (S.lastSync) {
      clearInterval(t)
      linkLive()
    }
  }, 80)
  requestAnimationFrame(frame)
}

/** From applySettings: the classic look or 「加载动画」 off since the last visit folds it away;
    otherwise the figure, if the cache did not already have it. */
function linkSetting(ts: ThemeSettings) {
  if (ts.ui_skin === 'classic' || ts.boot_screen === 'off') return done()
  putChar(bootChar(ts))
}

export { bindLink, bootChar, linkNodes, linkSetting }
