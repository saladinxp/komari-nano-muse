import { redrawAll } from '../charts/chart'
import { S } from '../state'
import { $, store } from '../utils/format'
import { bindBrandMotion } from './brand'
import { bootChar } from './link'

/* ══ colour mode ══ */
const mq = matchMedia('(prefers-color-scheme: dark)')
const MODE_ICON = {
  auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>',
  light:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
}
function setMode(m, save = true) {
  if (!['auto', 'light', 'dark'].includes(m)) m = 'auto'
  document.documentElement.dataset.mode = m
  document.documentElement.dataset.theme = m === 'dark' || (m === 'auto' && mq.matches) ? 'dark' : 'light'
  $('modeBtn').innerHTML =
    MODE_ICON[m] + '<span>' + { auto: '自动', light: '浅色', dark: '深色' }[m] + '</span>'
  $('modeBtn').title = '配色：' + { auto: '跟随系统', light: '浅色', dark: '深色' }[m]
  if (save) store.set('mode', m)
  paintPalette()
  requestAnimationFrame(redrawAll)
}

/* ══ 2.2.0 · HUD palettes ══
   With 界面风格 = HUD the colour button steps through six palettes (three looks × light /
   dark) instead of auto / light / dark. A visitor's pick is kept in nm-pal; without one, the
   admin's 「HUD 默认配色」 look is used, light or dark by the colour mode (the visitor's
   nm-mode, else 「默认配色」; auto follows the system). index.html applies the same rule before
   the first paint from what the last visit cached in nm-adm. */
const LOOKS = ['ice', 'rose', 'white'] as const
const PALETTES = [
  { skin: 'hud-light', look: 'ice', name: '冰蓝' },
  { skin: 'hud-light', look: 'rose', name: '玫瑰金' },
  { skin: 'hud-light', look: 'white', name: '纯白' },
  { skin: 'hud', look: 'ice', name: '深海蓝' },
  { skin: 'hud', look: 'rose', name: '酒红' },
  { skin: 'hud', look: 'white', name: '石墨银' },
] as const
let hudSkin = document.documentElement.dataset.skin != null
const hudOn = () => hudSkin
function palIndex(): number {
  const i = parseInt(store.get('pal', ''), 10)
  if (i >= 0 && i < PALETTES.length) return i
  const look = Math.max(0, LOOKS.indexOf((S.ts.hud_palette || 'ice') as (typeof LOOKS)[number])),
    m = store.get('mode', null) || S.ts.default_mode || 'auto',
    dark = m === 'dark' || (m === 'auto' && mq.matches)
  return look + (dark ? 3 : 0)
}
/** Put the palette on <html> and on the button; with the classic look, take it off. */
function paintPalette() {
  const root = document.documentElement
  if (!hudSkin) {
    delete root.dataset.skin
    delete root.dataset.aesthetic
    return
  }
  const p = PALETTES[palIndex()],
    dark = p.skin === 'hud'
  root.dataset.skin = p.skin
  root.dataset.aesthetic = p.look
  root.dataset.theme = dark ? 'dark' : 'light'
  const b = $('modeBtn')
  b.innerHTML = MODE_ICON[dark ? 'dark' : 'light'] + '<span>' + p.name + '</span>'
  b.title = `配色：${p.name} · ${dark ? '深色' : '浅色'}（点按切换，共六套）`
}
let tipTimer = 0
function cyclePalette() {
  const i = (palIndex() + 1) % PALETTES.length
  store.set('pal', String(i))
  paintPalette()
  requestAnimationFrame(redrawAll)
  let tip = document.querySelector<HTMLElement>('.nm-pal-tip')
  if (!tip) {
    tip = document.createElement('div')
    tip.className = 'nm-pal-tip'
    tip.setAttribute('role', 'status')
    document.body.append(tip)
  }
  const r = $('modeBtn').getBoundingClientRect()
  tip.style.top = Math.round(r.bottom + 8) + 'px'
  tip.style.right = Math.max(8, Math.round(innerWidth - r.right)) + 'px'
  tip.textContent = `PALETTE · ${PALETTES[i].name} · ${PALETTES[i].skin === 'hud' ? '深色' : '浅色'}`
  tip.classList.add('is-on')
  clearTimeout(tipTimer)
  tipTimer = window.setTimeout(() => tip.classList.remove('is-on'), 1400)
}
/** From applySettings: the admin's 界面风格, remembered for the next visit's first paint. */
function setSkin(hud: boolean) {
  hudSkin = hud
  const ts = S.ts
  store.set(
    'adm',
    JSON.stringify({
      skin: hud ? 'hud' : 'classic',
      pal: ts.hud_palette || 'ice',
      mode: ts.default_mode || 'auto',
      hero: ts.hero_style === 'compact' ? 'compact' : 'big',
      boot: ts.boot_screen || 'session',
      char: bootChar(ts),
    }),
  )
  setMode(document.documentElement.dataset.mode || 'auto', false)
}

/* Motion preference applies to the real theme as well as the preview. The icon says the state:
   a signal trace while things move, a pause sign while they are still (2.2.0). */
const MOTION_ON = '<path d="M2 10h2l2-5 3 10 3-10 2 5h4" stroke-width="1.3" />'
const MOTION_OFF = '<path d="M7 5v10M13 5v10" stroke-width="2" stroke-linecap="square" />'
const motionQuery = matchMedia('(prefers-reduced-motion:reduce)')
function setMotion(value, save = true) {
  const enabled = value !== 'off' && !motionQuery.matches
  document.documentElement.dataset.motion = enabled ? 'on' : 'off'
  const b = $('motionBtn')
  b.setAttribute('aria-pressed', String(enabled))
  b.querySelector<HTMLElement>('span').textContent = enabled ? '动效' : '静止'
  b.querySelector('svg').innerHTML = enabled ? MOTION_ON : MOTION_OFF
  b.title = motionQuery.matches ? '已按系统减少动态偏好暂停' : enabled ? '暂停背景动效' : '开启背景动效'
  if (save) store.set('motion', value)
}

/* Event wiring, called once from main after the views are mounted. */
function bindPreferences() {
  bindBrandMotion()
  $('modeBtn').addEventListener('click', () => {
    if (hudOn()) return cyclePalette()
    const o = ['auto', 'light', 'dark']
    setMode(o[(o.indexOf(document.documentElement.dataset.mode) + 1) % 3])
  })
  mq.addEventListener('change', () => {
    if (document.documentElement.dataset.mode === 'auto') setMode('auto', false)
  })
  $('motionBtn').addEventListener('click', () =>
    setMotion(document.documentElement.dataset.motion === 'on' ? 'off' : 'on'),
  )
  motionQuery.addEventListener('change', () =>
    setMotion(store.get('motion', S.ts.background_motion || 'on'), false),
  )
}

export { bindPreferences, hudOn, setMode, setMotion, setSkin }
