import { ASSETS, S, VERSION, dutyOn, homeSceneOn, viewOf, viewSwitchOn, visible } from '../state'
import { setMode, setMotion, setSkin } from '../ui/preferences'
import { mountStage } from './stage'
import { linkSetting } from '../ui/link'
import { $, esc, isCJK, store } from '../utils/format'
import { brandAvatar, brandEmblem, needsSystemTitle } from '../ui/brand'

/* ── hero ── */

/* 1.3.x and 2.x share the theme id `NanoMuse`, so whatever Komari stored on a settings save
   survives upgrades: the version default of that day (e.g. "v1.3.1") and 1.3.1's footer text.
   A version-looking tag is such a leftover, so the footer shows the real version instead;
   any other text (e.g. "PROD") is the owner's own label and is kept. */
const OLD_FOOTER = 'SYSTEM MONITORING ACTIVE'
function versionTag(tag: unknown): string {
  const t = typeof tag === 'string' ? tag.trim() : ''
  return !t || /^v?\d+\.\d+/i.test(t) ? VERSION : t
}

function applySettings() {
  const ts = S.ts
  /* 2.2.0: HUD unless the admin keeps the 2.1 look */
  setSkin(ts.ui_skin !== 'classic')
  linkSetting(ts)
  const title = (ts.hero_title || '').trim() || S.site
  $('brandName').textContent = S.site
  $('brandName').classList.toggle('system-title', needsSystemTitle(S.site))
  $('brandIcon').innerHTML = ts.brand_icon === 'avatar' ? brandAvatar() : brandEmblem('header')
  $('brandIcon').hidden = ts.brand_icon === 'none'
  $('brandSub').textContent = ((ts.brand_sub || '').trim() || 'NANOMUSE · OBSERVATORY').toUpperCase()
  const h = $('heroTitle'),
    cjk = isCJK(title)
  h.classList.toggle('cjk', cjk)
  h.classList.toggle('system-title', needsSystemTitle(title))
  h.innerHTML = title === 'NanoMuse' ? 'Nano<em>Muse</em>' : esc(title)
  /* the name card is narrow: past ten Latin letters or six CJK characters the name steps down a
     size and may wrap */
  h.classList.toggle('long', title.length > (cjk ? 6 : 10))
  $('heroSub').textContent = (ts.hero_subtitle || '').trim() || '静默观测，信号常在。'
  $('notice').hidden = !ts.announce_text
  $('notice').textContent = ts.announce_text || ''
  $('fVer').textContent = versionTag(ts.version_tag)
  const foot = (ts.footer_text || '').trim()
  $('fText').textContent = foot && foot !== OLD_FOOTER ? foot : S.site + ' · 系统观测中'
  if (ts.default_mode && !store.get('mode', null)) setMode(ts.default_mode, false)
  $('portrait').style.display = ts.show_char === 'off' ? 'none' : ''
  $('orbit').classList.toggle('no-char', ts.show_char === 'off')
  document.documentElement.dataset.effects = ts.visual_effects === 'off' ? 'off' : 'on'
  setMotion(store.get('motion', ts.background_motion || 'on'), false)
  /* 2.1.2-beta.1: the admin picks the default node view; a visitor's own choice still wins.
     2.1.2-beta.6: unless the admin turns the view switch on, every visitor sees 探针 (the
     visitor's stored choice is kept for when it comes back on). */
  const view = viewOf(ts.default_view)
  if (!viewSwitchOn()) S.view = 'probe'
  else if (view && !viewOf(store.get('view', null))) S.view = view
  document.documentElement.dataset.viewSwitch = viewSwitchOn() ? 'on' : 'off'
  /* 2.1.2-beta.6: 值班室 off hides every link to it (CSS on a[href="/duty"]); the router
     sends /duty back to 总览 */
  document.documentElement.dataset.duty = dutyOn() ? 'on' : 'off'
  /* 2.1.2-beta.1: 「家」 off → compact detail page, no scene art, no canvas loop. */
  document.documentElement.dataset.homeScene = homeSceneOn() ? 'on' : 'off'
  uChar(true)
  mountStage()
}
/* character: awake art when every visible node is online */
function uChar(force = false) {
  const vis = visible(),
    all = vis.length > 0 && vis.every(n => S.online.has(n.uuid))
  const st = all ? 'awake' : 'sleep'
  $('phase').innerHTML = all
    ? 'SIGNAL · <b>RESONANCE</b> <span class="zh">共鸣</span>'
    : 'SIGNAL · <b>LISTENING</b> <span class="zh">聆听中</span>'
  if (!force && S._charSt === st) return
  S._charSt = st
  const ts = S.ts,
    box = $('portrait')
  const vid = all ? ts.bg_video_awake || ts.bg_video : ts.bg_video
  const img = all ? ts.char_awake_url || ts.char_url || ASSETS.awake : ts.char_url || ASSETS.sleep
  let el = box.firstElementChild as HTMLImageElement | HTMLVideoElement | null
  if (vid) {
    if (!el || el.tagName !== 'VIDEO') {
      box.innerHTML = '<video autoplay muted loop playsinline></video>'
      el = box.firstElementChild as HTMLVideoElement
    }
    if (el.getAttribute('src') !== vid) {
      el.src = vid
      el.style.opacity = String(parseFloat(ts.bg_video_opacity) || 1)
    }
    box.classList.add('in')
  } else {
    if (!el || el.tagName !== 'IMG') {
      box.innerHTML = '<img alt="NanoMuse 戴耳机静静聆听信号" decoding="async">'
      el = box.firstElementChild as HTMLImageElement
    }
    if (el.getAttribute('src') !== img) {
      const pre = new Image()
      pre.onload = () => {
        el.src = img
        box.classList.add('in')
      }
      pre.onerror = () => {
        const fb = ts.char_url || ASSETS.fallback
        if (img !== fb) {
          el.src = fb
          box.classList.add('in')
        }
      }
      pre.src = img
    }
  }
}

export { versionTag, applySettings, uChar }
