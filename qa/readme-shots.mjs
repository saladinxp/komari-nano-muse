// The README's 截图 gallery, from the offline preview (mock data), HUD look:
//   screenshots/home-light.jpg the home page in 冰蓝 (light): the big hero and the first row of probe cards
//   screenshots/home-dark.jpg  the same in 深海蓝 (dark)
//   screenshots/boot.jpg       the 「建立链路」 boot screen mid-scan, 深海蓝, 1600×900
//   screenshots/palettes.jpg   the big home hero in all six palettes, a 3 × 2 sheet laid out in qa/readme-montage.html
//   screenshots/traffic.jpg    流量 · 节点明细, the table with its data bars
//   screenshots/stability.jpg  链路 · 拨测矩阵
//   screenshots/poster.jpg     the HUD 估算海报 (one ledger row), 1600×900
//   screenshots/mobile.jpg     three phone screens (boot, home, probe cards), sheet in qa/readme-montage.html
//   screenshots/classic.jpg    the classic look (界面风格 = classic) for comparison
// The preview's 「设计预览」 banner is hidden. Run `npm run build` first; re-run when these pages change look.
// Needs the network for the theme's web fonts (Google Fonts); it says so when they did not load.
// Usage: node qa/readme-shots.mjs [only=boot,palettes,...]
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')

const preview = 'file://' + resolve('preview/NanoMuse-preview.html')
const montage = 'file://' + resolve('qa/readme-montage.html')
const OUT = resolve('screenshots')
const RAW = mkdtempSync(join(tmpdir(), 'nm-shots-'))
const FONTS = ['Orbitron', 'JetBrains Mono', 'Noto Sans SC']
const JPEG = { type: 'jpeg', quality: 84 }
mkdirSync(OUT, { recursive: true })
const only = process.argv[2]?.split(',')
const want = name => !only || only.includes(name)

const browser = await chromium.launch()
const errors = []
const missing = new Set()
/** A page of the preview: HUD palette `pal` (null = the default), the boot screen only when `boot`. */
async function open({ w = 1600, h = 1000, pal = '3', q = '', hash = '#/', boot = false, phone = false }) {
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    ...(phone ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}),
    colorScheme: 'light',
  })
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(
    ([pal, boot]) => {
      if (pal != null) localStorage.setItem('nm-pal', pal)
      if (!boot) sessionStorage.setItem('nm-booted', '1')
      document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style')
        s.textContent = '.demo-banner{display:none!important}'
        document.head.appendChild(s)
      })
    },
    [pal, boot],
  )
  await page.goto(preview + q + hash)
  return page
}
/** Wait for the fonts and note any that did not load. */
async function settle(page) {
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family)
  })
  for (const name of FONTS) if (!loaded.some(f => f.includes(name))) missing.add(name)
}
const done = page => page.context().close()
/** The top and bottom of an element in page coordinates. */
const span = (page, sel) =>
  page
    .locator(sel)
    .first()
    .evaluate(e => {
      const r = e.getBoundingClientRect()
      return [r.top + scrollY, r.bottom + scrollY]
    })
async function sheet(mode, file) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 600 } })
  await page.goto(`${montage}?m=${mode}&dir=${encodeURIComponent('file://' + RAW + '/')}`)
  await page.evaluate(async () => {
    await Promise.all([...document.images].map(img => img.decode()))
    await document.fonts.ready
  })
  await page.screenshot({ path: join(OUT, file), fullPage: true, ...JPEG })
  await page.close()
}

if (want('home')) {
  for (const [pal, file] of [
    ['0', 'home-light.jpg'],
    ['3', 'home-dark.jpg'],
  ]) {
    const page = await open({ pal })
    await page.waitForTimeout(3500)
    await settle(page)
    const [, bottom] = await span(page, '#nodes .nc') // down to the end of the first row of cards
    const clip = { x: 0, y: 0, width: 1600, height: bottom + 30 }
    await page.screenshot({ path: join(OUT, file), fullPage: true, clip, ...JPEG })
    await done(page)
  }
}
if (want('boot')) {
  const page = await open({ w: 1600, h: 900, boot: true })
  await page.waitForTimeout(1300) // the scan line about two thirds down
  await page.screenshot({ path: join(OUT, 'boot.jpg'), ...JPEG })
  await done(page)
}
if (want('palettes')) {
  for (const pal of ['0', '1', '2', '3', '4', '5']) {
    const page = await open({ w: 1440, h: 900, pal })
    await page.waitForTimeout(3500)
    await settle(page)
    await page.screenshot({ path: join(RAW, `pal-${pal}.png`) })
    await done(page)
  }
  await sheet('pal', 'palettes.jpg')
}
if (want('traffic')) {
  const page = await open({ hash: '#/traffic' })
  await page.waitForTimeout(4000)
  await settle(page)
  const [top, bottom] = await span(page, '.traffic-sec')
  const clip = { x: 0, y: top - 20, width: 1600, height: bottom - top + 40 }
  await page.screenshot({ path: join(OUT, 'traffic.jpg'), fullPage: true, clip, ...JPEG })
  await done(page)
}
if (want('stability')) {
  const page = await open({ hash: '#/stability' })
  await page.waitForTimeout(4000)
  await settle(page)
  const [, bottom] = await span(page, '.tbl-wrap')
  const clip = { x: 0, y: 0, width: 1600, height: bottom + 60 }
  await page.screenshot({ path: join(OUT, 'stability.jpg'), fullPage: true, clip, ...JPEG })
  await done(page)
}
if (want('poster')) {
  const page = await open({ hash: '#/billing' })
  await page.waitForTimeout(4000)
  await page.locator('button.ledger-poster').nth(1).click() // the second row: one with a remaining value
  await page.waitForSelector('dialog[open] canvas')
  await page.waitForTimeout(2500)
  await settle(page)
  const url = await page.evaluate(() => {
    const src = document.querySelector('dialog[open] canvas')
    const cv = Object.assign(document.createElement('canvas'), { width: 1600, height: 900 })
    const g = cv.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(src, 0, 0, cv.width, cv.height)
    return cv.toDataURL('image/jpeg', 0.86)
  })
  writeFileSync(join(OUT, 'poster.jpg'), Buffer.from(url.split(',')[1], 'base64'))
  await done(page)
}
if (want('mobile')) {
  const page = await open({ w: 390, h: 844, boot: true, phone: true })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: join(RAW, 'm-boot.png') })
  await page.waitForTimeout(4000)
  await settle(page)
  await page.screenshot({ path: join(RAW, 'm-home.png') })
  await page.evaluate(() => {
    document.querySelector('#nodes .nc').scrollIntoView({ block: 'start' })
    scrollBy(0, -70)
  })
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(RAW, 'm-cards.png') })
  await done(page)
  await sheet('mob', 'mobile.jpg')
}
if (want('classic')) {
  const page = await open({ pal: null, q: '?skin=classic' })
  await page.waitForTimeout(3500)
  await settle(page)
  await page.screenshot({ path: join(OUT, 'classic.jpg'), ...JPEG })
  await done(page)
}

await browser.close()
if (missing.size)
  console.warn('readme-shots: fonts not loaded, the text uses fallbacks: ' + [...missing].join(', '))
if (errors.length) {
  console.error('readme-shots: page errors\n' + errors.join('\n'))
  process.exitCode = 1
} else console.log('readme-shots: wrote ' + OUT)
