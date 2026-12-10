// Theme cover and the README home screenshot, both from the offline preview (mock data).
//   preview.jpg            the cover: the card in Komari's theme manager and the first image in the README.
//                          A 1600×900 poster laid out in qa/cover.html (title, character with the radar
//                          halo, and two pieces of the real UI: the duty room and one node card).
//   preview-dashboard.jpg  the home page as it is, 1600×1000, for the README.
// 2.2: both in the HUD look, 深海蓝 by default; LOOK=light gives 冰蓝 (cover.html?light, palette 0).
// Run `npm run build` first; re-run when the home page, a node card or the duty room changes look.
// Needs the network for the theme's web fonts (Google Fonts); it says so when they did not load.
// Usage: [LOOK=light] node qa/cover.mjs [cover=preview.jpg] [home=preview-dashboard.jpg]
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')

const [cover = 'preview.jpg', home = 'preview-dashboard.jpg'] = process.argv.slice(2)
const preview = 'file://' + resolve('preview/NanoMuse-preview.html')
const CARD = 'Tokyo 01' // the node card on the cover: a healthy one, the alert colours fight the poster
const FONTS = ['NanoMuse Title', 'Orbitron', 'JetBrains Mono', 'Noto Sans SC']
const LIGHT = process.env.LOOK === 'light'

// The scenes follow the visitor's clock: pick the time zone where it is 10 in the morning right now.
const behind = (new Date().getUTCHours() - 10 + 24) % 24
const timezoneId = 'Etc/GMT' + (behind <= 12 ? '+' + behind : '-' + (24 - behind))

const browser = await chromium.launch()
const errors = []
async function open(url, viewport, deviceScaleFactor = 1) {
  const page = await browser.newPage({ viewport, deviceScaleFactor, colorScheme: 'light', timezoneId })
  page.on('pageerror', e => errors.push(e.message))
  /* the HUD palette (3 深海蓝 / 0 冰蓝) and no boot screen */
  await page.addInitScript(
    pal => {
      localStorage.setItem('nm-pal', pal)
      sessionStorage.setItem('nm-booted', '1')
    },
    LIGHT ? '0' : '3',
  )
  await page.goto(url)
  return page
}
const settle = page => page.evaluate(() => document.fonts.ready)
/* the sticky header would sit over the top of an element shot */
const noHeader = page => page.addStyleTag({ content: 'header.top{visibility:hidden!important}' })

// 1. the pieces of the real UI, at 2× so they stay sharp when the poster scales them down
const ui = await open(preview + '#/duty', { width: 1440, height: 900 }, 2)
await ui.waitForTimeout(6000) // the room's art loads on demand, then the crew sit down
await settle(ui)
await noHeader(ui)
const duty = await ui.locator('#dutyCanvas').screenshot()
await ui.goto(preview + '#/')
await ui.waitForTimeout(4000)
await settle(ui)
const cards = ui.locator('#nodes .nc')
const named = cards.filter({ hasText: CARD })
if (!(await named.count())) console.warn(`cover: no node card named "${CARD}", using the first card`)
const card = await ((await named.count()) ? named : cards).first().screenshot()
await ui.close()

// 2. the poster
const poster = await open('file://' + resolve('qa/cover.html') + (LIGHT ? '?light' : ''), {
  width: 1600,
  height: 900,
})
await poster.evaluate(
  async shots => {
    for (const [id, src] of Object.entries(shots)) document.getElementById(id).src = src
    await Promise.all([...document.images].map(img => img.decode()))
    await document.fonts.ready
  },
  {
    shotDuty: 'data:image/png;base64,' + duty.toString('base64'),
    shotCard: 'data:image/png;base64,' + card.toString('base64'),
  },
)
await poster.waitForTimeout(500)
const loaded = await poster.evaluate(() =>
  [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),
)
const missing = FONTS.filter(name => !loaded.some(family => family.includes(name)))
if (missing.length) console.warn('cover: fonts not loaded, the text uses fallbacks: ' + missing.join(', '))
await poster.screenshot({ path: cover, type: 'jpeg', quality: 90 })
await poster.close()
console.log('saved', cover)

// 3. the home page
const page = await open(preview + '#/', { width: 1600, height: 1000 })
await page.waitForTimeout(5000)
await page.evaluate(() => document.querySelector('.demo-banner')?.remove())
await settle(page)
await page.evaluate(() => window.scrollTo(0, 0))
await page.waitForTimeout(1500)
await page.screenshot({ path: home, type: 'jpeg', quality: 86 })
console.log('saved', home)

await browser.close()
if (errors.length) {
  console.error('page errors:', errors)
  process.exit(1)
}
