/* 估算海报 · HUD skin. Same data and maths as drawPoster in poster.ts; only the drawing
   differs: a bracketed instrument frame, tick rulers, a lock-on reticle on the character,
   a segmented time-left bar and a gauge. Colours come from the page's HUD tokens, so each
   of the six palettes (three looks × light / dark) gives its own poster. */
import { ASSETS, S, VERSION } from '../state'
import { regionName } from '../data/places'
import { fB, fDate, osShort, regionCode, validDate } from '../utils/format'
import { parseTags } from '../utils/tags'
import type { KomariNode } from '../types/komari'
import { cycleOf, currencyOf, money, monthlyOf, priceKind, priceMoney, withCurrency } from './ledger/model'
import { signed, type Estimate, type PosterInput } from './ledger/estimate'

const W = 1920,
  H = 1080

interface Hud {
  dark: boolean
  bg0: string
  bg1: string
  ink: string
  ink2: string
  ink3: string
  hl: string
  rgb: string
  good: string
  warn: string
  bad: string
  fm: string
  fs: string
  fo: string
}
function hud(): Hud {
  const cs = getComputedStyle(document.documentElement),
    v = (k: string, d: string) => cs.getPropertyValue(k).trim() || d,
    dark = document.documentElement.dataset.skin === 'hud'
  return {
    dark,
    bg0: dark ? v('--void-1', '#050813') : v('--bg-0', '#e8eff6'),
    bg1: dark ? v('--deep-0', '#0f1a2c') : v('--bg-1', '#ffffff'),
    ink: v('--fg-0', dark ? '#eef4f8' : '#1a2a36'),
    ink2: v('--fg-1', dark ? '#c9d6df' : '#2a4a5e'),
    ink3: v('--fg-2', dark ? '#8aa0ae' : '#4a6a7e'),
    hl: v('--hl', '#7eb8e0'),
    rgb: v('--hl-rgb', '126, 184, 224'),
    good: v('--signal-good', '#4d9d75'),
    warn: v('--signal-warn', '#d99054'),
    bad: v('--signal-bad', '#c85a4f'),
    fm: v('--font-mono', 'monospace'),
    fs: v('--font-sans', 'sans-serif'),
    fo: 'Orbitron, ' + v('--font-display', 'sans-serif'),
  }
}

type Ctx = CanvasRenderingContext2D
function fit(ctx: Ctx, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}
function sized(ctx: Ctx, text: string, max: number, size: number, min: number, font: (s: number) => string) {
  for (let s = size; s >= min; s -= 2) {
    ctx.font = font(s)
    if (ctx.measureText(text).width <= max) return text
  }
  return fit(ctx, text, max)
}
/** letterSpacing where the browser has it; a no-op elsewhere. */
function track(ctx: Ctx, em: number) {
  if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = em ? em + 'em' : '0px'
}
/** L-shaped corners round a box. */
function corners(ctx: Ctx, x: number, y: number, w: number, h: number, len: number, th: number) {
  for (const [cx, cy, dx, dy] of [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x, y + h, 1, -1],
    [x + w, y + h, -1, -1],
  ]) {
    ctx.fillRect(dx > 0 ? cx : cx - len, dy > 0 ? cy : cy - th, len, th)
    ctx.fillRect(dx > 0 ? cx : cx - th, dy > 0 ? cy : cy - len, th, len)
  }
}
/** A tick ruler along [x, x + w]: short every `step`, long every fifth. */
function ruler(ctx: Ctx, x: number, y: number, w: number, step: number, down: boolean, p: Hud, a = 0.32) {
  ctx.fillStyle = `rgba(${p.rgb}, ${a})`
  for (let i = 0, cx = x; cx <= x + w; i++, cx += step) {
    const h = i % 5 ? 4 : 10
    ctx.fillRect(Math.round(cx), down ? y : y - h, 1, h)
  }
}
function dashed(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, dash = [4, 5]) {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.setLineDash(dash)
  ctx.beginPath()
  ctx.moveTo(x0 + 0.5, y0 + 0.5)
  ctx.lineTo(x1 + 0.5, y1 + 0.5)
  ctx.stroke()
  ctx.restore()
}
/** A small framed tag, as on the page's section heads; returns its width. */
function tag(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  p: Hud,
  color = p.hl,
  fill = `rgba(${p.rgb}, 0.1)`,
) {
  ctx.font = `500 16px ${p.fm}`
  track(ctx, 0.16)
  const w = ctx.measureText(text).width + 28
  ctx.fillStyle = fill
  ctx.fillRect(x, y - 22, w, 32)
  ctx.strokeStyle = color
  ctx.globalAlpha = 0.6
  ctx.lineWidth = 1
  ctx.strokeRect(x + 0.5, y - 21.5, w - 1, 31)
  ctx.globalAlpha = 1
  ctx.fillStyle = color
  ctx.fillText(text, x + 14, y)
  track(ctx, 0)
  return w
}

const TRAFFIC_TYPE: Record<string, string> = {
  max: '上下行取大',
  min: '上下行取小',
  sum: '上下行合计',
  up: '只计上行',
  down: '只计下行',
}

interface Cell {
  k: string
  v: string
  sub?: string
  tone?: string
}

export function drawHudPoster(
  cv: HTMLCanvasElement,
  n: KomariNode,
  input: PosterInput,
  est: Estimate,
  art: HTMLImageElement | null,
) {
  const ctx = cv.getContext('2d')
  if (!ctx) return
  const p = hud(),
    A = (a: number) => `rgba(${p.rgb}, ${a})`,
    fo = (s: number, w = 700) => `${w} ${s}px ${p.fo}`,
    fm = (s: number, w = 400) => `${w} ${s}px ${p.fm}`,
    fs = (s: number, w = 500) => `${w} ${s}px ${p.fs}`
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  /* ── ground: deep field, a glow behind her, fine and major grid, scanlines ── */
  const g0 = ctx.createLinearGradient(0, 0, W * 0.4, H * 1.1)
  g0.addColorStop(0, p.bg1)
  g0.addColorStop(1, p.bg0)
  ctx.fillStyle = g0
  ctx.fillRect(0, 0, W, H)
  for (const [cx, cy, r, a] of [
    [0.78, 0.3, 900, p.dark ? 0.2 : 0.16],
    [0.06, 0.95, 700, p.dark ? 0.08 : 0.07],
  ]) {
    const g = ctx.createRadialGradient(cx * W, cy * H, 0, cx * W, cy * H, r)
    g.addColorStop(0, A(a))
    g.addColorStop(1, A(0))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
  ctx.fillStyle = A(p.dark ? 0.035 : 0.05)
  for (let x = 28; x < W - 28; x += 24) ctx.fillRect(x, 28, 1, H - 56)
  for (let y = 28; y < H - 28; y += 24) ctx.fillRect(28, y, W - 56, 1)
  ctx.fillStyle = A(p.dark ? 0.07 : 0.09)
  for (let x = 28; x < W - 28; x += 120) ctx.fillRect(x, 28, 1, H - 56)
  for (let y = 28; y < H - 28; y += 120) ctx.fillRect(28, y, W - 56, 1)
  /* plus marks on the major grid, right half only */
  ctx.fillStyle = A(p.dark ? 0.35 : 0.3)
  for (let x = 1108; x < W - 60; x += 240)
    for (let y = 148; y < H - 60; y += 240) (ctx.fillRect(x - 6, y, 13, 1), ctx.fillRect(x, y - 6, 1, 13))

  const code = regionCode(n.region),
    place = code === '--' ? '' : regionName(code)

  /* text column backing, under everything else: a soft veil so the grid does not fight the type */
  const L = 112,
    R = 1000,
    COL = R - L
  const back = ctx.createLinearGradient(29, 0, R + 140, 0)
  back.addColorStop(0, p.dark ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.55)')
  back.addColorStop(0.78, p.dark ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.36)')
  back.addColorStop(1, p.dark ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0)')
  ctx.fillStyle = back
  ctx.fillRect(29, 29, R + 111, H - 58)

  /* ── character: right-aligned, faded into the text column and the bottom edge, with
     scanlines and a light tint on the figure only ── */
  /* ── signal halo round her head, behind her: a dotted ring, lit arcs, a fan of ticks ── */
  const halo = (fx: number, fy: number) => {
    ctx.save()
    ctx.beginPath()
    ctx.rect(29, 29, W - 58, H - 58)
    ctx.clip()
    ctx.strokeStyle = A(0.45)
    ctx.setLineDash([2, 8])
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(fx, fy, 286, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.strokeStyle = p.hl
    ctx.shadowColor = A(0.6)
    ctx.shadowBlur = p.dark ? 10 : 0
    for (const [a0, a1, wd, r] of [
      [-112, -68, 3, 316],
      [-20, 18, 2, 316],
      [150, 206, 2, 316],
      [62, 118, 1.5, 330],
    ]) {
      ctx.lineWidth = wd
      ctx.globalAlpha = wd > 2 ? 0.9 : 0.55
      ctx.beginPath()
      ctx.arc(fx, fy, r, (a0 * Math.PI) / 180, (a1 * Math.PI) / 180)
      ctx.stroke()
    }
    ctx.shadowBlur = 0
    /* ticks on the upper-left quarter of the outer ring */
    for (let i = 0; i <= 30; i++) {
      const t = ((182 + i * 3) * Math.PI) / 180,
        long = i % 5 === 0,
        r0 = 340,
        r1 = r0 + (long ? 16 : 7)
      ctx.globalAlpha = 0.25 + 0.5 * Math.sin((i / 30) * Math.PI)
      ctx.lineWidth = long ? 2 : 1
      ctx.beginPath()
      ctx.moveTo(fx + Math.cos(t) * r0, fy + Math.sin(t) * r0)
      ctx.lineTo(fx + Math.cos(t) * r1, fy + Math.sin(t) * r1)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    ctx.restore()
  }

  let face = { x: 1500, y: 330 }
  if (!art || !art.naturalWidth) halo(face.x, face.y)
  if (art && art.naturalWidth) {
    const builtIn = art.src.endsWith(ASSETS.awake),
      sw = art.naturalWidth,
      sh = art.naturalHeight,
      scale = builtIn ? H / sh : Math.min((H - 56) / sh, 860 / sw),
      w = Math.round(sw * scale),
      h = Math.round(sh * scale),
      ax = builtIn ? W - 48 - Math.round(w * 0.915) : W - 28 - w,
      ay = H - h
    if (builtIn) face = { x: ax + w * 0.676, y: ay + h * 0.3 }
    halo(face.x, face.y)
    const off = document.createElement('canvas')
    off.width = w
    off.height = h
    const o = off.getContext('2d')
    if (o) {
      o.drawImage(art, 0, 0, sw, sh, 0, 0, w, h)
      o.globalCompositeOperation = 'source-atop'
      const tint = o.createLinearGradient(0, 0, 0, h)
      tint.addColorStop(0, A(0))
      tint.addColorStop(1, A(p.dark ? 0.22 : 0.16))
      o.fillStyle = tint
      o.fillRect(0, 0, w, h)
      o.fillStyle = A(p.dark ? 0.07 : 0.06)
      for (let y = 0; y < h; y += 4) o.fillRect(0, y, w, 1)
      o.globalCompositeOperation = 'destination-in'
      const mx = o.createLinearGradient(1010 - ax, 0, 1180 - ax, 0)
      mx.addColorStop(0, 'rgba(0,0,0,0)')
      mx.addColorStop(1, 'rgba(0,0,0,1)')
      o.fillStyle = mx
      o.fillRect(0, 0, w, h)
      const my = o.createLinearGradient(0, H - 260 - ay, 0, H - 40 - ay)
      my.addColorStop(0, 'rgba(0,0,0,1)')
      my.addColorStop(1, 'rgba(0,0,0,0)')
      o.fillStyle = my
      o.fillRect(0, 0, w, h)
      ctx.save()
      ctx.beginPath()
      ctx.rect(28, 28, W - 56, H - 56)
      ctx.clip()
      ctx.shadowColor = A(p.dark ? 0.35 : 0.14)
      ctx.shadowBlur = p.dark ? 60 : 36
      ctx.drawImage(off, ax, ay)
      ctx.restore()
    }
  }

  /* ── right ruler: ticks down the right edge, numbered every 100 px ── */
  ctx.fillStyle = A(0.35)
  for (let y = 140, i = 0; y <= H - 150; y += 10, i++) {
    const w = i % 10 === 0 ? 16 : i % 5 === 0 ? 10 : 5
    ctx.fillRect(W - 60 - w, y, w, 1)
    if (i % 10 === 0) {
      ctx.font = fm(11)
      ctx.textAlign = 'right'
      ctx.fillText(String(i * 10).padStart(3, '0'), W - 82, y + 4)
      ctx.textAlign = 'left'
    }
  }

  /* ── frame: hairline, strong corners, tick bands along top and bottom ── */
  ctx.strokeStyle = A(p.dark ? 0.28 : 0.32)
  ctx.lineWidth = 1
  ctx.strokeRect(28.5, 28.5, W - 57, H - 57)
  ctx.fillStyle = p.hl
  corners(ctx, 28, 28, W - 56, H - 56, 72, 3)
  ruler(ctx, 140, 29, W - 280, 12, true, p, 0.28)
  ruler(ctx, 140, H - 29, W - 280, 12, false, p, 0.28)
  ctx.fillStyle = p.hl
  for (const y of [H / 2 - 30, H / 2 + 22]) (ctx.fillRect(28, y, 6, 8), ctx.fillRect(W - 34, y, 6, 8))

  /* ── left column ── */
  /* header band: mark, brand, site · valuation date, a ruler under it */
  ctx.save()
  ctx.fillStyle = p.hl
  ctx.shadowColor = A(0.8)
  ctx.shadowBlur = 12
  ctx.fillRect(L, 76, 14, 14)
  ctx.restore()
  ctx.fillStyle = p.ink
  ctx.font = fo(20, 700)
  track(ctx, 0.3)
  ctx.fillText('NANOMUSE', L + 30, 90)
  const bw = ctx.measureText('NANOMUSE').width
  track(ctx, 0.08)
  ctx.fillStyle = p.ink3
  ctx.font = fm(16)
  ctx.fillText(fit(ctx, '/  ' + (S.site || 'Komari'), COL - bw - 340), L + 30 + bw + 14, 89)
  ctx.textAlign = 'right'
  ctx.fillStyle = p.ink2
  ctx.fillText('VALUATION · ' + fDate(input.at), R, 89)
  ctx.textAlign = 'left'
  track(ctx, 0)
  ruler(ctx, L, 112, COL, 8, false, p, 0.4)
  ctx.fillStyle = A(0.4)
  ctx.fillRect(L, 112, COL, 1)

  /* kicker tag and serial */
  const tw = tag(ctx, '◆ 剩余价值估算 · RESIDUAL VALUE', L, 170, p)
  ctx.fillStyle = p.ink3
  ctx.font = fm(15)
  track(ctx, 0.14)
  ctx.fillText('REF NM-' + (n.uuid || '').replace(/-/g, '').slice(0, 6).toUpperCase(), L + tw + 18, 170)
  track(ctx, 0)

  /* node name, glowing on dark */
  ctx.save()
  ctx.fillStyle = p.ink
  if (p.dark) {
    ctx.shadowColor = A(0.55)
    ctx.shadowBlur = 26
  }
  track(ctx, 0.04)
  const nm = sized(ctx, n.name || n.uuid, COL, 92, 48, s => fo(s, 700))
  ctx.fillText(nm, L - 4, 274)
  track(ctx, 0)
  ctx.restore()

  /* meta line: region / group / system, a status chip, two tags */
  const on = S.online.has(n.uuid),
    stTone = S.lastSync ? (on ? p.good : p.bad) : p.ink3,
    stText = S.lastSync ? (on ? '● ONLINE 在线' : '● OFFLINE 离线') : '○ 未连接'
  let mx = L
  ctx.font = fm(19)
  const metas = [
    place ? `${code} ${place}` : '',
    n.group && n.group !== place ? n.group : '',
    osShort(n.os) || '',
    ...parseTags(n.tags)
      .slice(0, 2)
      .map(t => t.text),
  ].filter(Boolean)
  metas.slice(0, 3).forEach(t => {
    const w = ctx.measureText(t).width
    if (mx + w > R - 220) return
    ctx.fillStyle = p.ink2
    ctx.fillText(t, mx, 326)
    mx += w + 14
    ctx.fillStyle = A(0.6)
    ctx.fillText('/', mx, 326)
    mx += ctx.measureText('/').width + 14
  })
  mx += tag(ctx, stText, mx, 326, p, stTone, 'rgba(0,0,0,0)') + 14
  ctx.font = fm(19)
  metas.slice(3).forEach(t => {
    const w = ctx.measureText(t).width
    if (mx + w > R) return
    ctx.fillStyle = p.ink3
    ctx.fillText('#' + t, mx, 326)
    mx += w + 34
  })

  /* spec: four bracketed cells */
  const specs: Cell[] = [
    {
      k: 'CPU',
      v: n.cpu_cores ? n.cpu_cores + ' 核' : '—',
      sub: [n.cpu_name, n.virtualization].filter(Boolean).join(' · '),
    },
    {
      k: 'MEM 内存',
      v: n.mem_total ? fB(n.mem_total) : '—',
      sub: n.swap_total ? 'SWAP ' + fB(n.swap_total) : '',
    },
    { k: 'DISK 磁盘', v: n.disk_total ? fB(n.disk_total) : '—', sub: n.arch || '' },
    {
      k: 'NET 流量',
      v: n.traffic_limit > 0 ? fB(n.traffic_limit, 0) : '不限',
      sub: n.traffic_limit > 0 ? TRAFFIC_TYPE[n.traffic_limit_type] || '' : 'UNMETERED',
    },
  ]
  const gap = 14,
    cw = (COL - gap * 3) / 4,
    sy = 362
  specs.forEach((c, i) => {
    const x = L + i * (cw + gap)
    ctx.fillStyle = A(p.dark ? 0.06 : 0.07)
    ctx.fillRect(x, sy, cw, 112)
    ctx.fillStyle = A(0.75)
    corners(ctx, x, sy, cw, 112, 12, 2)
    ctx.fillStyle = p.hl
    ctx.font = fm(14, 500)
    track(ctx, 0.16)
    ctx.fillText(fit(ctx, c.k, cw - 36), x + 18, sy + 30)
    track(ctx, 0)
    ctx.fillStyle = p.ink
    ctx.fillText(
      sized(ctx, c.v, cw - 36, 34, 22, s => fs(s, 600)),
      x + 18,
      sy + 72,
    )
    if (c.sub) {
      ctx.fillStyle = p.ink3
      ctx.font = fm(14)
      ctx.fillText(fit(ctx, c.sub, cw - 36), x + 18, sy + 98)
    }
  })

  /* ── the value panel ── */
  const PY = 512,
    PH = 316,
    kind = priceKind(n),
    cur = currencyOf(n),
    cyc = cycleOf(n.billing_cycle),
    monthly = monthlyOf(n),
    expiry = validDate(n.expired_at)
  ctx.fillStyle = p.dark ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.55)'
  ctx.fillRect(L, PY, COL, PH)
  ctx.fillStyle = A(0.06)
  ctx.fillRect(L, PY, COL, PH)
  ctx.strokeStyle = A(0.3)
  ctx.lineWidth = 1
  ctx.strokeRect(L + 0.5, PY + 0.5, COL - 1, PH - 1)
  ctx.fillStyle = p.hl
  corners(ctx, L, PY, COL, PH, 22, 3)
  /* its label sits on the top edge */
  ctx.fillStyle = p.dark ? p.bg1 : p.bg0
  ctx.font = fm(15, 500)
  track(ctx, 0.18)
  const lab = 'REMAINING VALUE · 剩余价值',
    lw = ctx.measureText(lab).width
  ctx.fillRect(L + 34, PY - 12, lw + 24, 24)
  ctx.fillStyle = p.hl
  ctx.fillText(lab, L + 46, PY + 6)
  track(ctx, 0)

  const GX = R - 140,
    GY = PY + 150,
    GR = 92,
    BX = L + 36,
    BW = GX - GR - 58 - BX
  const share = est.r ? Math.max(0, Math.min(1, est.r.days / est.r.cycleDays)) : 0

  /* gauge: 60 ticks lit up to the share left, an arc, the percentage */
  ctx.save()
  for (let i = 0; i < 60; i++) {
    const t = -Math.PI / 2 + (i / 60) * Math.PI * 2,
      lit = est.r && (i + 0.5) / 60 <= share,
      long = i % 5 === 0
    ctx.strokeStyle = lit ? p.hl : A(0.2)
    ctx.lineWidth = long ? 3 : 2
    ctx.beginPath()
    ctx.moveTo(GX + Math.cos(t) * (GR - (long ? 14 : 9)), GY + Math.sin(t) * (GR - (long ? 14 : 9)))
    ctx.lineTo(GX + Math.cos(t) * GR, GY + Math.sin(t) * GR)
    ctx.stroke()
  }
  ctx.strokeStyle = A(0.25)
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(GX, GY, GR + 12, 0, Math.PI * 2)
  ctx.stroke()
  if (est.r) {
    ctx.strokeStyle = p.hl
    ctx.lineWidth = 3
    if (p.dark) {
      ctx.shadowColor = A(0.8)
      ctx.shadowBlur = 14
    }
    ctx.beginPath()
    ctx.arc(GX, GY, GR + 12, -Math.PI / 2, -Math.PI / 2 + share * Math.PI * 2)
    ctx.stroke()
    ctx.shadowBlur = 0
  }
  ctx.textAlign = 'center'
  ctx.fillStyle = p.ink
  ctx.font = fo(40, 700)
  ctx.fillText(est.r ? Math.round(share * 100) + '%' : '—', GX, GY + 10)
  ctx.fillStyle = p.hl
  ctx.font = fm(13, 500)
  track(ctx, 0.24)
  ctx.fillText(est.r ? 'CYCLE LEFT' : 'NO CYCLE', GX + 2, GY + 36)
  track(ctx, 0)
  ctx.fillStyle = p.ink3
  ctx.font = fm(16)
  ctx.fillText(est.r ? `${est.r.days} / ${est.r.cycleDays} 天` : '', GX, GY + GR + 48)
  ctx.textAlign = 'left'
  ctx.restore()

  if (est.r && est.value != null) {
    const r = est.r
    /* currency small, the figure large and lit */
    const num = est.value.toFixed(2),
      full = withCurrency(est.shown, num),
      at = full.lastIndexOf(num),
      pre = full.slice(0, at).trim(),
      post = full.slice(at + num.length).trim()
    ctx.font = fs(40, 500)
    const pw = pre ? ctx.measureText(pre).width + 16 : 0,
      postW = post ? ctx.measureText(post).width + 16 : 0
    const big = sized(ctx, num, BW + 40 - pw - postW, 150, 64, s => fo(s, 700))
    const nw = ctx.measureText(big).width
    ctx.save()
    const ng = ctx.createLinearGradient(0, PY + 60, 0, PY + 200)
    ng.addColorStop(0, p.dark ? p.ink : p.hl)
    ng.addColorStop(1, p.dark ? p.hl : p.ink2)
    ctx.fillStyle = ng
    ctx.shadowColor = A(p.dark ? 0.6 : 0.25)
    ctx.shadowBlur = p.dark ? 36 : 18
    ctx.fillText(big, BX + pw, PY + 200)
    ctx.restore()
    ctx.fillStyle = p.ink2
    ctx.font = fs(40, 500)
    if (pre) ctx.fillText(pre, BX, PY + 200)
    if (post) ctx.fillText(post, BX + pw + nw + 16, PY + 200)

    /* time left: segmented, lit from the left */
    const seg = 10,
      sg = 4,
      count = Math.floor((BW + sg) / (seg + sg))
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = (i + 0.5) / count <= share ? p.hl : A(0.16)
      ctx.fillRect(BX + i * (seg + sg), PY + 228, seg, 12)
    }
    ctx.fillStyle = p.ink3
    ctx.font = fm(15)
    track(ctx, 0.06)
    ctx.fillText('NOW ' + fDate(input.at), BX, PY + 264)
    ctx.textAlign = 'right'
    ctx.fillText('EXP ' + fDate(r.expiry), BX + count * (seg + sg) - sg, PY + 264)
    ctx.textAlign = 'left'
    ctx.fillStyle = p.ink2
    ctx.font = fm(18)
    ctx.fillText(
      fit(
        ctx,
        `${priceMoney(r.currency, r.price)} × ${r.days} ÷ ${r.cycleDays} = ${money(r.currency, r.amount)}` +
          (input.rate != null && input.rate > 0 ? `  ·  1 ${r.currency} = ${input.rate} ${est.shown}` : ''),
        BW + 40,
      ),
      BX,
      PY + 296,
    )
    track(ctx, 0)
  } else {
    ctx.fillStyle = p.ink2
    ctx.fillText(
      sized(ctx, est.why, BW + 40, 44, 26, s => fs(s, 500)),
      BX,
      PY + 170,
    )
    const count = Math.floor((BW + 4) / 14)
    ctx.fillStyle = A(0.16)
    for (let i = 0; i < count; i++) ctx.fillRect(BX + i * 14, PY + 228, 10, 12)
    ctx.fillStyle = p.ink3
    ctx.font = fs(16, 400)
    ctx.fillText(
      fit(ctx, '只有按周期付费、还没到期的节点才折算剩余价值：价格 × 剩余天数 ÷ 周期天数', R - 24 - BX),
      BX,
      PY + 284,
    )
  }

  /* ── terms: price, cycle, monthly, ask or expiry ── */
  const terms: Cell[] = [
    { k: 'PRICE 续费', v: kind === 'free' ? '免费' : kind === 'paid' ? priceMoney(cur, n.price) : '未填写' },
    {
      k: 'CYCLE 周期',
      v: cyc ? (cyc.oneTime ? '一次性' : cyc.label) : '未填写',
      sub: cyc && !cyc.oneTime ? `${cyc.days} 天${n.auto_renewal === true ? ' · 自动续费' : ''}` : '',
    },
    { k: 'MONTHLY 月均', v: monthly != null ? money(cur, monthly) : '—' },
  ]
  if (est.premium != null && input.ask != null)
    terms.push({
      k: 'ASK 出价',
      v: money(est.shown, input.ask),
      sub:
        '溢价 ' +
        signed(est.shown, est.premium) +
        (est.premiumPct != null
          ? ` · ${est.premiumPct >= 0 ? '+' : '−'}${Math.abs(est.premiumPct).toFixed(1)}%`
          : ''),
      tone: est.premium > 0 ? p.warn : p.good,
    })
  else terms.push({ k: 'EXPIRY 到期', v: expiry ? fDate(expiry) : '长期' })
  const TY = 862,
    wts = terms[3].k.startsWith('ASK') ? [1, 0.95, 0.9, 1.45] : [1, 1, 1, 1],
    unit = COL / wts.reduce((a, b) => a + b, 0)
  dashed(ctx, L, TY, R, TY, A(0.45))
  let tx = L
  terms.forEach((c, i) => {
    const x = tx,
      tcw = wts[i] * unit,
      pad = i ? 22 : 0
    tx += tcw
    if (i) dashed(ctx, x, TY + 14, x, TY + 96, A(0.35), [3, 4])
    ctx.fillStyle = c.tone || p.hl
    ctx.font = fm(14, 500)
    track(ctx, 0.14)
    ctx.fillText(fit(ctx, c.k, tcw - pad - 12), x + pad, TY + 36)
    track(ctx, 0)
    ctx.fillStyle = c.tone || p.ink
    ctx.fillText(
      sized(ctx, c.v, tcw - pad - 12, 28, 18, s => fs(s, 600)),
      x + pad,
      TY + 74,
    )
    if (c.sub) {
      ctx.fillStyle = c.tone || p.ink3
      ctx.font = fm(14)
      ctx.fillText(fit(ctx, c.sub, tcw - pad - 12), x + pad, TY + 98)
    }
  })

  /* ── footer: the rule on the left, a barcode and the build on the right ── */
  dashed(ctx, L, 984, R, 984, A(0.3), [2, 4])
  ctx.fillStyle = p.ink3
  ctx.font = fm(14)
  ctx.fillText(fit(ctx, '剩余价值 = 价格 × 剩余天数 ÷ 周期天数 · 按日历日计 · 仅供参考', COL), L, 1014)
  const id = (n.uuid || n.name || 'nanomuse').replace(/[^0-9a-z]/gi, '')
  let bx = W - 112 - 260
  ctx.fillStyle = A(0.7)
  for (let i = 0; bx < W - 112; i++) {
    const c = id.charCodeAt(i % id.length) + i * 7,
      w = (c % 3) + 1
    ctx.fillRect(bx, 982, w, 22)
    bx += w + ((c >> 2) % 3) + 2
  }
  ctx.textAlign = 'right'
  ctx.fillStyle = p.ink3
  ctx.font = fm(13)
  track(ctx, 0.2)
  ctx.fillText(`NANOMUSE ${VERSION} · ${fDate(new Date())}`, W - 112, 1024)
  track(ctx, 0)
  ctx.textAlign = 'left'
}
