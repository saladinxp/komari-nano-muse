/* 估算海报 (1.3.x 「导出估算海报」, back in 2.1.2-beta.2).

   1.3 rendered a hidden HTML poster and captured it with html2canvas from cdnjs, and
   converted currencies through open.er-api.com. Here the poster is drawn straight onto a
   canvas (no library, no CDN), and nothing is looked up: the visitor types the trade date,
   an optional exchange rate and an optional asking price, and none of it leaves the page.
   The rates typed for a currency are remembered in this browser only.

   Opened from any `[data-poster="<uuid>"]` button: the detail page header and the ledger
   rows. Colours come from the live theme tokens, so a dark page gives a dark poster. */
import { ASSETS, S } from '../state'
import { regionName } from '../data/places'
import { nodeBy } from '../router'
import { $, esc, fB, fDate, osShort, p2, regionCode, store, validDate } from '../utils/format'
import { parseTags } from '../utils/tags'
import type { KomariNode } from '../types/komari'
import { cycleOf, currencyOf, money, monthlyOf, priceKind, priceMoney, withCurrency } from './ledger/model'
import { estimate, signed, type Estimate, type PosterInput } from './ledger/estimate'
import { drawHudPoster } from './poster-hud'

const W = 1920,
  H = 1080

/* ── drawing ── */
interface Palette {
  bg: string
  bg2: string
  paper: string
  ink: string
  ink2: string
  ink3: string
  line: string
  blue: string
  cyan: string
  coral: string
  amber: string
  glow: string
  lilac: string
  ice: string
  fd: string
  fm: string
  fc: string
  dark: boolean
}
function palette(): Palette {
  const cs = getComputedStyle(document.documentElement),
    v = (k: string, d: string) => cs.getPropertyValue(k).trim() || d
  return {
    bg: v('--bg', '#f5f5fc'),
    bg2: v('--bg2', '#eeedfc'),
    paper: v('--paper', '#ffffff'),
    ink: v('--ink', '#292a43'),
    ink2: v('--ink2', '#515b76'),
    ink3: v('--ink3', '#68728c'),
    line: v('--line', '#dcddeb'),
    blue: v('--blue', '#6a48f5'),
    cyan: v('--cyan', '#0aa5c8'),
    coral: v('--coral', '#c25269'),
    amber: v('--amber', '#a56d19'),
    glow: v('--glow', 'rgba(106, 72, 245, 0.14)'),
    lilac: v('--nebula-lilac', 'rgba(143, 118, 255, 0.15)'),
    ice: v('--nebula-ice', 'rgba(37, 207, 238, 0.11)'),
    fd: v('--fd', 'sans-serif'),
    fm: v('--fm', 'monospace'),
    fc: v('--fc', 'sans-serif'),
    dark: document.documentElement.dataset.theme === 'dark',
  }
}
/** The brand's blue-violet-cyan run, left to right across a box. */
function brand(ctx: CanvasRenderingContext2D, x: number, w: number, p: Palette) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0)
  g.addColorStop(0, '#7653ef')
  g.addColorStop(0.55, '#4669eb')
  g.addColorStop(1, p.cyan)
  return g
}
/** Text cut with an ellipsis to fit `max` px in the current font. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}
/** Largest size from `size` down to `min` at which the text fits, else ellipsis at `min`. */
function sized(
  ctx: CanvasRenderingContext2D,
  text: string,
  max: number,
  size: number,
  min: number,
  font: (s: number) => string,
) {
  for (let s = size; s >= min; s -= 2) {
    ctx.font = font(s)
    if (ctx.measureText(text).width <= max) return text
  }
  return fit(ctx, text, max)
}

const TRAFFIC_TYPE: Record<string, string> = {
  max: '上下行取大',
  min: '上下行取小',
  sum: '上下行合计',
  up: '只计上行',
  down: '只计下行',
}

/** A hairline across [x, x + w] at y, in the line colour. */
function rule(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, p: Palette, alpha = 1) {
  ctx.fillStyle = p.line
  ctx.globalAlpha = alpha
  ctx.fillRect(x, Math.round(y), w, 1)
  ctx.globalAlpha = 1
}

interface Cell {
  k: string
  v: string
  sub?: string
  tone?: string
}
/** A row of label / value / note cells with hairline dividers, no boxes. */
function cells(
  ctx: CanvasRenderingContext2D,
  list: Cell[],
  x: number,
  y: number,
  w: number,
  p: Palette,
  size = 30,
  weights: number[] = [],
) {
  const wt = list.map((_, i) => weights[i] ?? 1),
    unit = w / wt.reduce((a, b) => a + b, 0)
  let cx = x
  list.forEach((c, i) => {
    const cw = wt[i] * unit,
      pad = i ? 26 : 0,
      room = cw - pad - 18
    if (i) {
      ctx.fillStyle = p.line
      ctx.fillRect(Math.round(cx), y - 26, 1, size + 82)
    }
    ctx.fillStyle = p.ink3
    ctx.font = `500 17px ${p.fc}`
    ctx.fillText(fit(ctx, c.k, room), cx + pad, y)
    ctx.fillStyle = c.tone || p.ink
    ctx.fillText(
      sized(ctx, c.v, room, size, Math.round(size * 0.66), s => `500 ${s}px ${p.fd}`),
      cx + pad,
      y + size + 14,
    )
    if (c.sub) {
      ctx.fillStyle = c.tone || p.ink3
      ctx.font = `400 16px ${p.fm}`
      ctx.fillText(fit(ctx, c.sub, room), cx + pad, y + size + 44)
    }
    cx += cw
  })
}

/** Text runs separated by thin dots; a run with a tone gets a dot of its colour in front.
    Stops before the first run that would pass `max`. */
function metaLine(
  ctx: CanvasRenderingContext2D,
  runs: [string, string?][],
  x: number,
  y: number,
  max: number,
  p: Palette,
) {
  ctx.font = `400 20px ${p.fm}`
  const sep = 34
  let cx = x
  runs.forEach(([text, tone], i) => {
    const w = ctx.measureText(text).width + (tone ? 18 : 0)
    if (cx + w > x + max) return (cx = Infinity)
    if (i) {
      ctx.fillStyle = p.ink3
      ctx.globalAlpha = 0.55
      ctx.fillRect(cx - sep / 2 - 1.5, y - 8, 3, 3)
      ctx.globalAlpha = 1
    }
    if (tone) {
      ctx.fillStyle = tone
      ctx.beginPath()
      ctx.arc(cx + 5, y - 7, 5, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = tone || p.ink2
    ctx.fillText(text, cx + (tone ? 18 : 0), y)
    cx += w + sep
  })
}

export function drawPoster(
  cv: HTMLCanvasElement,
  n: KomariNode,
  input: PosterInput,
  est: Estimate,
  art: HTMLImageElement | null,
) {
  /* 2.2.0: the HUD look gets its own poster (pages/poster-hud.ts) */
  if (document.documentElement.dataset.skin?.startsWith('hud')) return drawHudPoster(cv, n, input, est, art)
  const ctx = cv.getContext('2d')
  if (!ctx) return
  const p = palette(),
    fd = (s: number, w = 600) => `${w} ${s}px ${p.fd}`,
    fm = (s: number, w = 400) => `${w} ${s}px ${p.fm}`,
    fc = (s: number, w = 400) => `${w} ${s}px ${p.fc}`
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'

  /* ground: the page colour washed lilac → ice, nebulae (the strongest behind her), a grid */
  ctx.fillStyle = p.bg
  ctx.fillRect(0, 0, W, H)
  const wash = ctx.createLinearGradient(0, 0, W, H)
  wash.addColorStop(0, p.lilac)
  wash.addColorStop(1, p.ice)
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, W, H)
  for (const [cx, cy, r, c] of [
    [0.06, 0.08, 820, p.lilac],
    [0.76, 0.34, 760, p.ice],
    [0.76, 0.34, 520, p.ice],
    [0.6, 0.98, 640, p.glow],
  ] as [number, number, number, string][]) {
    const g = ctx.createRadialGradient(cx * W, cy * H, 0, cx * W, cy * H, r)
    g.addColorStop(0, c)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
  ctx.save()
  ctx.strokeStyle = p.line
  ctx.globalAlpha = p.dark ? 0.12 : 0.22
  ctx.beginPath()
  for (let x = 28; x < W; x += 48) (ctx.moveTo(x + 0.5, 28), ctx.lineTo(x + 0.5, H - 28))
  for (let y = 28; y < H; y += 48) (ctx.moveTo(28, y + 0.5), ctx.lineTo(W - 28, y + 0.5))
  ctx.stroke()
  ctx.restore()

  /* the signal halo behind her head, as on the home page: a ring, a dotted orbit, and a
     fan of ticks down her left side */
  const hx = 1440,
    hy = 360
  ctx.save()
  ctx.beginPath()
  ctx.rect(28, 28, W - 56, H - 56)
  ctx.clip()
  ctx.lineWidth = 1
  ctx.strokeStyle = p.line
  ctx.beginPath()
  ctx.arc(hx, hy, 272, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = p.cyan
  ctx.globalAlpha = 0.5
  ctx.setLineDash([2, 9])
  ctx.beginPath()
  ctx.arc(hx, hy, 352, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.strokeStyle = brand(ctx, hx - 340, 680, p)
  ctx.lineCap = 'butt'
  for (let i = 0; i <= 50; i++) {
    const t = (Math.PI * (140 + i * 3)) / 180,
      long = i % 5 === 0,
      r0 = 292,
      r1 = r0 + (long ? 24 : 11)
    ctx.globalAlpha = 0.25 + 0.5 * Math.sin((i / 50) * Math.PI)
    ctx.lineWidth = long ? 2 : 1.4
    ctx.beginPath()
    ctx.moveTo(hx + Math.cos(t) * r0, hy + Math.sin(t) * r0)
    ctx.lineTo(hx + Math.cos(t) * r1, hy + Math.sin(t) * r1)
    ctx.stroke()
  }
  ctx.restore()

  /* the text sits on a sheet of paper that casts a soft shadow, a brand line along its top */
  const PX = 72,
    PY = 72,
    PW = 968,
    PH = H - 144
  ctx.save()
  ctx.shadowColor = p.dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(70, 56, 160, 0.16)'
  ctx.shadowBlur = 56
  ctx.shadowOffsetY = 18
  ctx.fillStyle = p.paper
  ctx.globalAlpha = p.dark ? 0.8 : 0.88
  ctx.fillRect(PX, PY, PW, PH)
  ctx.restore()
  ctx.strokeStyle = p.line
  ctx.lineWidth = 1
  ctx.strokeRect(PX + 0.5, PY + 0.5, PW - 1, PH - 1)
  ctx.fillStyle = brand(ctx, PX, PW, p)
  ctx.fillRect(PX, PY, PW, 3)

  /* the site's character on the right, standing on the frame's bottom edge. The built-in
     cutout is a wide frame with the figure in its right two thirds: crop the empty left
     part; her hair fades out over the paper's right margin, before the text. Any other
     picture is fitted whole. */
  if (art && art.naturalWidth) {
    const builtIn = art.src.endsWith(ASSETS.awake),
      sx = builtIn ? Math.round(art.naturalWidth * 0.3) : 0,
      sw = art.naturalWidth - sx,
      sh = art.naturalHeight,
      scale = Math.min((H - 56) / sh, (builtIn ? 1100 : 820) / sw),
      w = Math.round(sw * scale),
      h = Math.round(sh * scale)
    const off = document.createElement('canvas')
    off.width = w
    off.height = h
    const o = off.getContext('2d')
    if (o) {
      o.drawImage(art, sx, 0, sw, sh, 0, 0, w, h)
      /* transparent up to the text column's edge, whole 160 px further on */
      const ax = W - 28 - w + (builtIn ? 40 : -60),
        mask = o.createLinearGradient(984 - ax, 0, 1144 - ax, 0)
      mask.addColorStop(0, 'rgba(0,0,0,0)')
      mask.addColorStop(1, 'rgba(0,0,0,1)')
      o.globalCompositeOperation = 'destination-in'
      o.fillStyle = mask
      o.fillRect(0, 0, w, h)
      ctx.save()
      ctx.beginPath()
      ctx.rect(28, 28, W - 56, H - 56)
      ctx.clip()
      ctx.shadowColor = p.dark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(70, 56, 160, 0.14)'
      ctx.shadowBlur = 40
      ctx.drawImage(off, ax, H - 28 - h)
      ctx.restore()
    }
  }

  /* frame: a brand-tinted line round the edge, strong corners */
  ctx.save()
  ctx.strokeStyle = brand(ctx, 28, W - 56, p)
  ctx.globalAlpha = p.dark ? 0.55 : 0.45
  ctx.lineWidth = 1.5
  ctx.strokeRect(28.75, 28.75, W - 57.5, H - 57.5)
  ctx.restore()
  ctx.fillStyle = brand(ctx, 28, W - 56, p)
  for (const [x, y, dx, dy] of [
    [28, 28, 1, 1],
    [W - 28, 28, -1, 1],
    [28, H - 28, 1, -1],
    [W - 28, H - 28, -1, -1],
  ]) {
    ctx.fillRect(dx > 0 ? x : x - 48, dy > 0 ? y : y - 4, 48, 4)
    ctx.fillRect(dx > 0 ? x : x - 4, dy > 0 ? y : y - 48, 4, 48)
  }

  const L = 120,
    COL = 860,
    R = L + COL

  /* header: site and valuation date */
  ctx.fillStyle = brand(ctx, L, 12, p)
  ctx.fillRect(L, 113, 12, 12)
  ctx.fillStyle = p.ink2
  ctx.font = fm(19, 500)
  ctx.fillText(fit(ctx, S.site || 'Komari', COL - 300), L + 26, 125)
  ctx.textAlign = 'right'
  ctx.fillStyle = p.ink3
  ctx.font = fm(18)
  ctx.fillText('估算日 ' + fDate(input.at), R, 125)
  ctx.textAlign = 'left'

  /* title: kicker, node name, one line of place / group / system / state / tags */
  ctx.fillStyle = p.blue
  ctx.font = fc(21, 500)
  ctx.fillText('剩余价值估算', L, 198)
  const kw = ctx.measureText('剩余价值估算').width
  ctx.fillStyle = p.ink3
  ctx.font = fm(15)
  ctx.fillText('VALUATION  ·  SERVER PROFILE', L + kw + 18, 197)
  ctx.fillStyle = p.ink
  ctx.fillText(
    sized(ctx, n.name || n.uuid, COL, 78, 46, s => fd(s, 600)),
    L,
    278,
  )
  const code = regionCode(n.region),
    place = code === '--' ? '' : regionName(code),
    on = S.online.has(n.uuid)
  const runs: [string, string?][] = [
    ...(place ? [[`${code} ${place}`] as [string]] : []),
    ...(n.group && n.group !== place ? [[n.group] as [string]] : []),
    ...(osShort(n.os) ? [[osShort(n.os)] as [string]] : []),
    [S.lastSync ? (on ? '在线' : '离线') : '未连接', S.lastSync ? (on ? p.cyan : p.coral) : p.ink3],
    ...parseTags(n.tags)
      .slice(0, 2)
      .map(t => [t.text] as [string]),
  ]
  metaLine(ctx, runs, L, 326, COL, p)

  /* spec: four cells */
  rule(ctx, L, 362, COL, p)
  const cores = n.cpu_cores ? n.cpu_cores + ' 核' : '—'
  cells(
    ctx,
    [
      { k: 'CPU', v: cores, sub: [n.cpu_name, n.virtualization].filter(Boolean).join(' · ') },
      {
        k: '内存',
        v: n.mem_total ? fB(n.mem_total) : '—',
        sub: n.swap_total ? '交换 ' + fB(n.swap_total) : '',
      },
      { k: '磁盘', v: n.disk_total ? fB(n.disk_total) : '—', sub: n.arch || '' },
      {
        k: '流量',
        v: n.traffic_limit > 0 ? fB(n.traffic_limit, 0) : '不限',
        sub: n.traffic_limit > 0 ? TRAFFIC_TYPE[n.traffic_limit_type] || '' : '',
      },
    ],
    L,
    402,
    COL,
    p,
  )
  rule(ctx, L, 508, COL, p)

  /* remaining value: label, the figure, time left as a bar, the working */
  const kind = priceKind(n),
    cur = currencyOf(n),
    cyc = cycleOf(n.billing_cycle),
    monthly = monthlyOf(n),
    expiry = validDate(n.expired_at)
  ctx.fillStyle = p.ink2
  ctx.font = fc(21, 500)
  ctx.fillText('剩余价值', L, 556)
  if (est.r && est.value != null) {
    const r = est.r
    ctx.textAlign = 'right'
    ctx.fillStyle = p.ink3
    ctx.font = fm(18)
    ctx.fillText(`剩余 ${r.days} 天 / 周期 ${r.cycleDays} 天`, R, 556)
    ctx.textAlign = 'left'

    /* currency small and quiet, the number large in the brand run */
    const num = est.value.toFixed(2),
      full = withCurrency(est.shown, num),
      at = full.lastIndexOf(num),
      pre = full.slice(0, at).trim(),
      post = full.slice(at + num.length).trim()
    ctx.font = fd(40, 500)
    const pw = pre ? ctx.measureText(pre).width + 14 : 0
    const big = sized(ctx, num, COL - pw - 40, 136, 64, s => fd(s, 600))
    const nw = ctx.measureText(big).width
    ctx.fillStyle = brand(ctx, L + pw, nw, p)
    ctx.fillText(big, L + pw, 678)
    ctx.fillStyle = p.ink2
    ctx.font = fd(40, 500)
    if (pre) ctx.fillText(pre, L, 678)
    if (post) ctx.fillText(post, L + pw + nw + 12, 678)

    /* time left: the share of the cycle still paid for */
    const share = Math.max(0, Math.min(1, r.days / r.cycleDays))
    ctx.fillStyle = p.line
    ctx.fillRect(L, 706, COL, 4)
    ctx.fillStyle = brand(ctx, L, COL, p)
    ctx.fillRect(L, 706, Math.max(4, Math.round(COL * share)), 4)
    ctx.fillStyle = p.ink3
    ctx.font = fm(16)
    ctx.fillText(`今天 ${fDate(input.at)}`, L, 740)
    ctx.textAlign = 'right'
    ctx.fillText(`到期 ${fDate(r.expiry)}`, R, 740)
    ctx.textAlign = 'left'

    ctx.fillStyle = p.ink2
    ctx.font = fm(19)
    ctx.fillText(
      fit(
        ctx,
        `${priceMoney(r.currency, r.price)} × ${r.days} ÷ ${r.cycleDays} = ${money(r.currency, r.amount)}` +
          (input.rate != null && input.rate > 0 ? `   按 1 ${r.currency} = ${input.rate} ${est.shown}` : ''),
        COL,
      ),
      L,
      782,
    )
  } else {
    /* no figure: the reason takes its place, the rule it would follow underneath */
    ctx.fillStyle = p.ink2
    ctx.fillText(
      sized(ctx, est.why, COL, 44, 28, s => fc(s, 500)),
      L,
      660,
    )
    ctx.fillStyle = p.line
    ctx.fillRect(L, 706, COL, 4)
    ctx.fillStyle = p.ink3
    ctx.font = fc(18)
    ctx.fillText(
      fit(ctx, '只有按周期付费、还没到期的节点才折算剩余价值：价格 × 剩余天数 ÷ 周期天数', COL),
      L,
      748,
    )
  }

  /* terms: price, cycle, monthly, and the asking price when one was typed */
  rule(ctx, L, 816, COL, p)
  const terms: Cell[] = [
    { k: '续费价格', v: kind === 'free' ? '免费' : kind === 'paid' ? priceMoney(cur, n.price) : '未填写' },
    {
      k: '计费周期',
      v: cyc ? (cyc.oneTime ? '一次性' : cyc.label) : '未填写',
      sub: cyc && !cyc.oneTime ? `${cyc.days} 天${n.auto_renewal === true ? ' · 自动续费' : ''}` : '',
    },
    { k: '月均', v: monthly != null ? money(cur, monthly) : '—' },
  ]
  if (est.premium != null && input.ask != null)
    terms.push({
      k: '出价',
      v: money(est.shown, input.ask),
      sub:
        '溢价 ' +
        signed(est.shown, est.premium) +
        (est.premiumPct != null
          ? ` · ${est.premiumPct >= 0 ? '+' : '−'}${Math.abs(est.premiumPct).toFixed(1)}%`
          : ''),
      tone: est.premium > 0 ? p.amber : p.cyan,
    })
  else terms.push({ k: '到期', v: expiry ? fDate(expiry) : '长期' })
  cells(ctx, terms, L, 858, COL, p, 26, terms[3].k === '出价' ? [1, 1, 0.9, 1.4] : [])

  /* footer */
  ctx.fillStyle = p.ink3
  ctx.font = fm(15)
  ctx.globalAlpha = 0.9
  ctx.fillText(
    fit(
      ctx,
      `剩余价值 = 价格 × 剩余天数 ÷ 周期天数 · 按日历日计 · 仅供参考 · NanoMuse ${fDate(new Date())}`,
      COL,
    ),
    L,
    970,
  )
  ctx.globalAlpha = 1
}

/* ── character art: the admin's picture when the browser may read it, else the built-in one ── */
let artCache: { src: string; img: HTMLImageElement | null } | null = null
function loadImage(src: string, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image()
    if (cors) img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}
async function characterArt(): Promise<HTMLImageElement | null> {
  const custom = S.ts.char_awake_url || S.ts.char_url || ''
  const src = custom || ASSETS.awake
  if (artCache?.src === src) return artCache.img
  let img: HTMLImageElement | null = null
  if (custom) {
    /* A cross-origin picture without CORS would taint the canvas and block the download. */
    const same = new URL(custom, location.href).origin === location.origin
    img = await loadImage(custom, !same)
  }
  img ||= await loadImage(ASSETS.awake, false)
  artCache = { src, img }
  return img
}

/* ── dialog ── */
let dlg: HTMLDialogElement | null = null
let current: KomariNode | null = null
let art: HTMLImageElement | null = null
let frame = 0

const today = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}
const isoDay = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
function readInput(): PosterInput {
  const f = $('pstForm') as HTMLFormElement,
    get = (k: string) => (f.elements.namedItem(k) as HTMLInputElement).value.trim(),
    num = (k: string) => {
      const v = parseFloat(get(k))
      return Number.isFinite(v) && v >= 0 ? v : null
    }
  const [y, m, d] = get('at').split('-').map(Number)
  const at = y && m && d ? new Date(y, m - 1, d) : today()
  return { at, to: get('to'), rate: num('rate'), ask: num('ask') }
}
/** The rate typed for a currency, remembered per source currency in this browser. */
const rateKey = (cur: string) => 'pst-rate-' + cur
function savedRate(cur: string): { to: string; rate: string } {
  try {
    const v = JSON.parse(store.get(rateKey(cur), 'null'))
    if (v && typeof v.to === 'string' && typeof v.rate === 'string') return v
  } catch {}
  return { to: '', rate: '' }
}

function summary(n: KomariNode, input: PosterInput, est: Estimate): string {
  const row = (k: string, v: string, cls = '') => `<dt>${k}</dt><dd class="${cls}">${v}</dd>`
  if (!est.r) return row('剩余价值', '—') + row('原因', esc(est.why))
  const r = est.r
  return (
    row('剩余天数', `${r.days} 天 <small>到 ${fDate(r.expiry)}</small>`) +
    row(
      '剩余价值',
      `${esc(money(r.currency, r.amount))} <small>${esc(priceMoney(r.currency, r.price))} × ${r.days} ÷ ${r.cycleDays}</small>`,
    ) +
    (input.rate > 0 ? row('换算后', esc(withCurrency(est.shown, est.value.toFixed(2)))) : '') +
    (est.premium != null
      ? row(
          '溢价',
          `${esc(signed(est.shown, est.premium))}${est.premiumPct != null ? ` <small>${est.premiumPct >= 0 ? '+' : '−'}${Math.abs(est.premiumPct).toFixed(1)}%</small>` : ''}`,
          est.premium > 0 ? 'up' : 'down',
        )
      : '')
  )
}

function redraw() {
  frame = 0
  if (!dlg?.open || !current) return
  const input = readInput(),
    est = estimate(current, input)
  drawPoster($('pstCv') as HTMLCanvasElement, current, input, est, art)
  $('pstSum').innerHTML = summary(current, input, est)
  const cur = currencyOf(current),
    f = $('pstForm') as HTMLFormElement
  store.set(
    rateKey(cur),
    JSON.stringify({
      to: (f.elements.namedItem('to') as HTMLInputElement).value.trim(),
      rate: (f.elements.namedItem('rate') as HTMLInputElement).value.trim(),
    }),
  )
}
const schedule = () => (frame ||= requestAnimationFrame(redraw))

function fileName(n: KomariNode, at: Date): string {
  return `NanoMuse-${(n.name || n.uuid).replace(/[\\/:*?"<>|\s]+/g, '_')}-估算-${isoDay(at)}.png`
}
function toBlob(cv: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    cv.toBlob(b => (b ? resolve(b) : reject(new Error('empty'))), 'image/png'),
  )
}
function say(text: string) {
  $('pstMsg').textContent = text
}
async function exportPng(copy: boolean) {
  if (!current) return
  redraw()
  const cv = $('pstCv') as HTMLCanvasElement
  try {
    if (copy) {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        say('这个浏览器不能复制图片，请用下载')
        return
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(cv) })])
      say('已复制到剪贴板')
      return
    }
    const url = URL.createObjectURL(await toBlob(cv)),
      a = document.createElement('a')
    a.href = url
    a.download = fileName(current, readInput().at)
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    say('已生成 ' + a.download)
  } catch (e) {
    say(copy ? '复制失败：浏览器没有允许写入剪贴板' : '生成失败：' + (e as Error).message)
  }
}

function build(): HTMLDialogElement {
  const d = document.createElement('dialog')
  d.className = 'pst'
  d.setAttribute('aria-labelledby', 'pstTitle')
  d.innerHTML = `<div class="pst-head"><div><span class="kicker"><i></i>ESTIMATE</span><h2 id="pstTitle">估算海报</h2><p id="pstSub"></p></div><button class="pst-x" type="button" data-act="close" aria-label="关闭">✕</button></div><div class="pst-body"><div class="pst-view"><canvas id="pstCv" width="${W}" height="${H}" role="img" aria-label="估算海报预览"></canvas></div><form class="pst-form" id="pstForm" autocomplete="off"><label><span>估算日期</span><input type="date" name="at" required></label><fieldset><legend>换算（可选）</legend><label><span>换算成</span><input name="to" maxlength="8" placeholder="如 CNY 或 ¥"></label><label><span id="pstFrom">1 $ =</span><input name="rate" type="number" step="any" min="0" inputmode="decimal" placeholder="汇率"></label><p class="pst-hint">汇率自己填，不联网查询；只记在这个浏览器里。</p></fieldset><label><span>出价（可选）</span><input name="ask" type="number" step="any" min="0" inputmode="decimal" placeholder="打算转手的价格"></label><dl class="pst-sum" id="pstSum"></dl><div class="pst-act"><button type="button" class="pst-btn primary" data-act="png">下载 PNG</button><button type="button" class="pst-btn" data-act="copy">复制图片</button></div><p class="pst-msg" id="pstMsg" role="status"></p></form></div>`
  document.body.append(d)
  d.addEventListener('input', schedule)
  d.addEventListener('submit', e => e.preventDefault())
  d.addEventListener('click', e => {
    const t = e.target as HTMLElement,
      act = t.closest<HTMLElement>('[data-act]')?.dataset.act
    if (act === 'close' || t === d) d.close()
    else if (act === 'png') void exportPng(false)
    else if (act === 'copy') void exportPng(true)
  })
  return d
}

export async function openPoster(uuid: string) {
  const n = nodeBy(uuid)
  if (!n) return
  dlg ||= build()
  current = n
  const cur = currencyOf(n),
    f = $('pstForm') as HTMLFormElement,
    saved = savedRate(cur)
  ;(f.elements.namedItem('at') as HTMLInputElement).value = isoDay(today())
  ;(f.elements.namedItem('to') as HTMLInputElement).value = saved.to
  ;(f.elements.namedItem('rate') as HTMLInputElement).value = saved.rate
  ;(f.elements.namedItem('ask') as HTMLInputElement).value = ''
  $('pstFrom').textContent = `1 ${cur} =`
  $('pstSub').textContent = n.name
  say('')
  if (!dlg.open) dlg.showModal()
  redraw()
  await document.fonts?.ready
  art = await characterArt()
  if (current === n) redraw()
}

/** Any `[data-poster]` button opens the dialog; captured first so a ledger row does not navigate. */
export function bindPoster() {
  document.addEventListener(
    'click',
    e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-poster]')
      if (!b || !b.dataset.poster) return
      e.preventDefault()
      e.stopPropagation()
      void openPoster(b.dataset.poster)
    },
    true,
  )
}
