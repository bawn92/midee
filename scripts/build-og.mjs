// Renders the Open Graph banners (1200×630 PNG) with @resvg/resvg-js and the
// app's real fonts (Sorts Mill Goudy, Public Sans from @fontsource).
//
//   dist/og.png            default site banner (wordmark + tagline)
//   dist/og/<slug>.png     one per content page, with that page's title;
//                          build-content.mjs writes dist/og-pages.json and
//                          points each page's og:image at its banner.
//
// The banner is composed here in JS rather than kept as a static SVG so
// per-page titles can be wrapped.
// Runs during postbuild after build-content.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, resolve } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { woffToTtf } from './woff-to-ttf.mjs'

const root = process.cwd()
const distDir = resolve(root, 'dist')

// ── Fonts ───────────────────────────────────────────────────────────────
// resvg only loads sfnt (ttf/otf) fonts and @fontsource only ships woff/woff2,
// so unpack the woff files to a scratch dir first. Without this every <text>
// silently rendered as nothing (loadSystemFonts is off).
const FS = resolve(root, 'node_modules/@fontsource')
const woffFiles = [
  `${FS}/sorts-mill-goudy/files/sorts-mill-goudy-latin-400-normal.woff`,
  `${FS}/sorts-mill-goudy/files/sorts-mill-goudy-latin-400-italic.woff`,
  `${FS}/public-sans/files/public-sans-latin-400-normal.woff`,
  `${FS}/public-sans/files/public-sans-latin-500-normal.woff`,
]
const fontDir = resolve(tmpdir(), 'midee-og-fonts')
mkdirSync(fontDir, { recursive: true })
const fontFiles = woffFiles.map((woff) => {
  const ttf = resolve(fontDir, basename(woff).replace(/\.woff$/, '.ttf'))
  writeFileSync(ttf, woffToTtf(readFileSync(woff)))
  return ttf
})

// ── Palette ─────────────────────────────────────────────────────────────
const ACCENT = '#e0a458'
const INK = '#f4e4c8'
const INK_SOFT = '#cdb996'
const INK_DIM = '#a18c6d'

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// ── Text wrapping ───────────────────────────────────────────────────────
// resvg can't measure text, so estimate advance widths per glyph class.
// Tuned by eye against renders; a few px of error is invisible at this size.
function textWidth(str, size, font) {
  let w = 0
  for (const ch of str) {
    let u
    if (font === 'serif') {
      u = /[ilj.,'’:;!|]/.test(ch) ? 0.24 : /[tfrs-]/.test(ch) ? 0.34 : /[mwMW]/.test(ch) ? 0.8 : /[A-Z]/.test(ch) ? 0.66 : ch === ' ' ? 0.25 : 0.47
    } else {
      u = /[iljtf.,'’:;!|]/.test(ch) ? 0.3 : /[mwMW]/.test(ch) ? 0.85 : /[A-Z]/.test(ch) ? 0.66 : ch === ' ' ? 0.28 : 0.55
    }
    w += u * size
  }
  return w
}

function wrap(str, size, font, maxWidth, maxLines) {
  const words = str.split(/\s+/)
  const lines = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (textWidth(next, size, font) <= maxWidth || !line) line = next
    else {
      lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) return null
  return lines
}

// Wrap, and if the text needs more than `maxLines`, keep the first lines and
// end the last one with an ellipsis at a word boundary.
function clamp(str, size, font, maxWidth, maxLines) {
  const all = wrap(str, size, font, maxWidth, 99)
  if (all.length <= maxLines) return all
  const kept = all.slice(0, maxLines)
  let last = kept[maxLines - 1]
  while (last && textWidth(`${last}…`, size, font) > maxWidth) last = last.replace(/\s*\S+$/, '')
  kept[maxLines - 1] = `${last.replace(/[.,;:]$/, '')}…`
  return kept
}

// Try progressively smaller sizes until the title fits in `maxLines`.
function fitTitle(str, sizes, font, maxWidth, maxLines) {
  for (const size of sizes) {
    const lines = wrap(str, size, font, maxWidth, maxLines)
    if (lines) return { size, lines }
  }
  const size = sizes[sizes.length - 1]
  return { size, lines: wrap(str, size, font, maxWidth, 99).slice(0, maxLines) }
}

// ── The club (every banner except the music box) ────────────────────────
// A crop of src/assets/rooms/club.webp; resvg can't decode WebP. The left side
// is taken down so cream lettering reads over it.
const CLUB = readFileSync(resolve(root, 'scripts/og-club.jpg')).toString('base64')

// Stage light coming down over the tables: [x, bottom, height, width, color].
const BEAMS = [
  [742, 300, 190, 9, '#f4b254'],
  [806, 424, 250, 11, '#f4b254'],
  [858, 214, 120, 8, '#e0643c'],
  [928, 372, 300, 11, '#e0643c'],
  [1004, 262, 170, 9, '#f4b254'],
  [1066, 452, 230, 11, '#f4b254'],
  [1122, 330, 150, 8, '#e0643c'],
]

function clubScene() {
  const beams = BEAMS.map(([x, bottom, h, w, color]) => {
    const id = color === '#f4b254' ? 'beamAmber' : 'beamEmber'
    return (
      `<rect x="${x - w}" y="${bottom - h}" width="${w * 3}" height="${h}" fill="url(#${id})" opacity="0.4" filter="url(#blur8)"/>` +
      `<rect x="${x}" y="${bottom - h}" width="${w}" height="${h}" rx="${w / 2}" fill="url(#${id})"/>`
    )
  }).join('\n')
  return `<image href="data:image/jpeg;base64,${CLUB}" width="1200" height="630"/>
<rect width="1200" height="630" fill="url(#shade)"/>
${beams}`
}

// ── Music-box scene (app pages with `scene: 'musicbox'`) ─────
// A brass drum seen from slightly above, a steel comb along its back and a
// little city of lit towers standing on it. Orthographic: a point at angle φ
// from the silhouette (0) towards the viewer sits at y = cy − R·cos φ, and a
// tower of height h standing there rises h·cos φ on screen.
const DRUM = { x0: 704, x1: 1112, cy: 392, r: 150 }

function seeded(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function musicBoxScene() {
  const { x0, x1, cy, r } = DRUM
  const rand = seeded(7)
  const out = []
  out.push(`<ellipse cx="${(x0 + x1) / 2}" cy="${cy - 40}" rx="330" ry="210" fill="url(#mbGlow)" filter="url(#blur28)"/>`)

  // Comb bridge and teeth behind the crown.
  const combY = cy - r - 46
  out.push(`<rect x="${x0 - 18}" y="${combY - 16}" width="${x1 - x0 + 36}" height="18" rx="3" fill="url(#mbSteel)"/>`)
  const teeth = 34
  const pitch = (x1 - x0) / teeth
  const lit = new Set([9, 10, 21, 27])
  for (let i = 0; i < teeth; i++) {
    const tx = x0 + pitch * (i + 0.5)
    const len = 44 - (i / teeth) * 10
    const on = lit.has(i)
    out.push(`<rect x="${(tx - pitch * 0.32).toFixed(1)}" y="${combY + 2}" width="${(pitch * 0.64).toFixed(1)}" height="${len.toFixed(1)}" rx="1.5" fill="${on ? '#fff1d6' : 'url(#mbTooth)'}" opacity="${on ? 0.95 : 0.85}"/>`)
    if (on) out.push(`<ellipse cx="${tx.toFixed(1)}" cy="${(combY + len).toFixed(1)}" rx="14" ry="9" fill="url(#hit)" filter="url(#blur8)"/>`)
  }

  // Drum body, end cap and band rings.
  out.push(`<rect x="${x0 - 8}" y="${cy - r + 10}" width="${x1 - x0 + 30}" height="${2 * r + 6}" rx="40" fill="#000" opacity="0.55" filter="url(#blur8)"/>`)
  out.push(`<path d="M${x0},${cy - r} H${x1} A36,${r} 0 0 1 ${x1},${cy + r} H${x0} A36,${r} 0 0 1 ${x0},${cy - r} Z" fill="url(#mbBrass)"/>`)
  out.push(`<ellipse cx="${x1}" cy="${cy}" rx="36" ry="${r}" fill="url(#mbCap)"/>`)
  out.push(`<ellipse cx="${x1}" cy="${cy}" rx="10" ry="${r * 0.28}" fill="#6b3a12" opacity="0.8"/>`)
  out.push(`<g fill="none" stroke="#4a250a" stroke-opacity="0.55" stroke-width="2">`)
  for (let i = 1; i < 5; i++) {
    const bx = x0 + ((x1 - x0) / 5) * i
    out.push(`<path d="M${bx.toFixed(1)},${cy - r} A30,${r} 0 0 1 ${bx.toFixed(1)},${cy + r}"/>`)
  }
  out.push(`</g>`)
  out.push(`<rect x="${x0}" y="${cy - r + 26}" width="${x1 - x0}" height="3" fill="#ffe2b0" opacity="0.35"/>`)

  // Towers, back (φ≈0) to front.
  const towers = []
  for (let i = 0; i < 38; i++) {
    const phi = 0.1 + rand() * 1.12
    const x = x0 + 16 + rand() * (x1 - x0 - 44)
    const h = 22 + rand() * 52
    const w = 11 + rand() * 9
    towers.push({ phi, x, h, w, roof: rand(), glow: rand() })
  }
  towers.sort((a, b) => a.phi - b.phi)
  for (const t of towers) {
    const base = cy - r * Math.cos(t.phi)
    const rise = t.h * Math.cos(t.phi)
    const top = base - rise
    const hot = t.phi < 0.32
    out.push(`<rect x="${(t.x - 2).toFixed(1)}" y="${(base - 3).toFixed(1)}" width="${(t.w + 8).toFixed(1)}" height="6" rx="3" fill="#000" opacity="0.35"/>`)
    out.push(`<rect x="${t.x.toFixed(1)}" y="${top.toFixed(1)}" width="${t.w.toFixed(1)}" height="${rise.toFixed(1)}" fill="url(#mbTower)"/>`)
    const roofH = Math.min(20, t.w * 0.9) * Math.cos(t.phi)
    const roofFill = t.roof < 0.45 ? '#8a3c26' : t.roof < 0.75 ? '#2f5d5b' : '#b5803a'
    out.push(`<path d="M${(t.x - 1.5).toFixed(1)},${top.toFixed(1)} L${(t.x + t.w / 2).toFixed(1)},${(top - roofH).toFixed(1)} L${(t.x + t.w + 1.5).toFixed(1)},${top.toFixed(1)} Z" fill="${roofFill}"/>`)
    const cols = Math.max(1, Math.floor((t.w - 4) / 5))
    const rows = Math.max(1, Math.floor((rise - 6) / 7))
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (rand() < 0.28) continue
        const wx = t.x + 3 + col * 5
        const wy = top + 4 + row * 7
        const on = hot || t.glow > 0.5 || rand() < 0.35
        out.push(`<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="2.6" height="3.4" fill="${on ? '#ffd08a' : '#5a3a3a'}" opacity="${on ? 0.95 : 0.6}"/>`)
      }
    }
    if (hot) {
      out.push(`<ellipse cx="${(t.x + t.w / 2).toFixed(1)}" cy="${(top + rise / 2).toFixed(1)}" rx="${t.w}" ry="${(rise / 2 + 10).toFixed(1)}" fill="url(#hit)" opacity="0.45" filter="url(#blur8)"/>`)
    }
  }

  // Dust motes.
  for (let i = 0; i < 40; i++) {
    const mx = 660 + rand() * 500
    const my = 70 + rand() * 470
    out.push(`<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="${(0.8 + rand() * 1.8).toFixed(1)}" fill="#ffdcaa" opacity="${(0.15 + rand() * 0.5).toFixed(2)}"/>`)
  }
  return out.join('\n')
}

const SCENES = { club: clubScene, musicbox: musicBoxScene }

// ── Defs shared by every banner ─────────────────────────────────────────
const DEFS = `
<defs>
  <linearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="#0c0805" stop-opacity="0.94"/>
    <stop offset="46%" stop-color="#0c0805" stop-opacity="0.78"/>
    <stop offset="78%" stop-color="#0c0805" stop-opacity="0.12"/>
  </linearGradient>
  <linearGradient id="beamAmber" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#f4b254" stop-opacity="0"/>
    <stop offset="100%" stop-color="#ffd896"/>
  </linearGradient>
  <linearGradient id="beamEmber" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#e0643c" stop-opacity="0"/>
    <stop offset="100%" stop-color="#f58f62"/>
  </linearGradient>
  <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#1a110b"/>
    <stop offset="100%" stop-color="#0c0805"/>
  </linearGradient>
  <radialGradient id="vignette" cx="50%" cy="50%" r="72%">
    <stop offset="55%" stop-color="#000" stop-opacity="0"/>
    <stop offset="100%" stop-color="#000" stop-opacity="0.6"/>
  </radialGradient>
  <radialGradient id="hit" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#ffd9b8" stop-opacity="0.8"/>
    <stop offset="100%" stop-color="${ACCENT}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="mbGlow" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#ff9d4a" stop-opacity="0.32"/>
    <stop offset="60%" stop-color="#a0303e" stop-opacity="0.12"/>
    <stop offset="100%" stop-color="#a0303e" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="mbBrass" gradientUnits="userSpaceOnUse" x1="0" y1="${DRUM.cy - DRUM.r}" x2="0" y2="${DRUM.cy + DRUM.r}">
    <stop offset="0%" stop-color="#8a4c1a"/>
    <stop offset="10%" stop-color="#f6cf8a"/>
    <stop offset="28%" stop-color="#c7863a"/>
    <stop offset="62%" stop-color="#5e300d"/>
    <stop offset="100%" stop-color="#160903"/>
  </linearGradient>
  <linearGradient id="mbCap" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#e8b36a"/>
    <stop offset="100%" stop-color="#4a250c"/>
  </linearGradient>
  <linearGradient id="mbSteel" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#e6e9ee"/>
    <stop offset="100%" stop-color="#6c7280"/>
  </linearGradient>
  <linearGradient id="mbTooth" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#9aa1ad"/>
    <stop offset="100%" stop-color="#d9dde4"/>
  </linearGradient>
  <linearGradient id="mbTower" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="#4a3346"/>
    <stop offset="100%" stop-color="#241826"/>
  </linearGradient>
  <filter id="blur28" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="28"/></filter>
  <filter id="blur8" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="8"/></filter>
</defs>`

const FRAME = (body, art = clubScene()) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
${DEFS}
<rect width="1200" height="630" fill="url(#bg)"/>
${art}
<rect width="1200" height="630" fill="url(#vignette)"/>
${body}
<rect x="80" y="562" width="1040" height="1" fill="#fff" opacity="0.07"/>
<text x="80" y="596" font-family="Sorts Mill Goudy" font-size="15" font-weight="500" fill="${INK_DIM}" letter-spacing="0.5">midee.app</text>
<text x="1120" y="596" font-family="Public Sans" font-size="14" font-weight="500" fill="${INK_DIM}" text-anchor="end">Free · Open source · No upload</text>
</svg>`

const eyebrow = (label, y) =>
  `<text x="80" y="${y}" font-family="Sorts Mill Goudy" font-style="italic" font-size="21" fill="${ACCENT}">${esc(label)}</text>`

// Default banner: the wordmark.
function defaultBanner() {
  return FRAME(`
${eyebrow('MIDI visualizer', 172)}
<text x="74" y="318" font-family="Sorts Mill Goudy" font-size="176" fill="${INK}" letter-spacing="-3">midee</text>
<text x="80" y="380" font-family="Public Sans" font-size="28" font-weight="400" fill="${INK}">Bring a MIDI file and hear it in the room.</text>
<text x="80" y="422" font-family="Public Sans" font-size="18" font-weight="400" fill="${INK_SOFT}">Free, runs entirely in your browser, nothing uploaded.</text>
<text x="80" y="448" font-family="Public Sans" font-size="18" font-weight="400" fill="${INK_SOFT}">Play live, practise, export MP4 up to 4K.</text>`)
}

// Per-page banner: brand row, big title, one-line description.
function pageBanner({ label, title, description, scene: art = 'club' }) {
  const { size, lines } = fitTitle(title, [88, 76, 66, 58], 'serif', 540, 3)
  const lineH = size * 1.02
  const descLines = clamp(description, 19, 'sans', 550, 2)

  // Lay the block out from y=0, then shift it so its middle sits at the
  // canvas's optical centre. Baselines: brand → eyebrow → title → description.
  const brandY = 0
  const eyebrowY = brandY + 44
  const titleY = eyebrowY + 24 + size * 0.78
  const titleLast = titleY + (lines.length - 1) * lineH
  const descY = titleLast + 50
  const descLast = descY + (descLines.length - 1) * 28
  const top = brandY - 32
  const bottom = descLast + 6
  const shift = 318 - (top + bottom) / 2

  const titleSvg = lines
    .map((l, i) => `<text x="76" y="${(shift + titleY + i * lineH).toFixed(0)}" font-family="Sorts Mill Goudy" font-size="${size}" fill="${INK}" letter-spacing="-0.8">${esc(l)}</text>`)
    .join('\n')
  const descSvg = descLines
    .map((l, i) => `<text x="80" y="${(shift + descY + i * 28).toFixed(0)}" font-family="Public Sans" font-size="19" font-weight="400" fill="${INK_SOFT}">${esc(l)}</text>`)
    .join('\n')
  return FRAME(
    `
<text x="78" y="${(shift + brandY).toFixed(0)}" font-family="Sorts Mill Goudy" font-size="44" fill="${INK}" letter-spacing="-1">midee</text>
${eyebrow(label, shift + eyebrowY)}
${titleSvg}
${descSvg}`,
    SCENES[art](),
  )
}

// ── Render ──────────────────────────────────────────────────────────────
function render(svg, outPath) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Public Sans' },
    background: '#0c0805',
  })
  const png = resvg.render().asPng()
  writeFileSync(outPath, png)
  return png.byteLength
}

const defaultSvg = defaultBanner()
const kb = (render(defaultSvg, resolve(distDir, 'og.png')) / 1024).toFixed(1)
writeFileSync(resolve(distDir, 'og.svg'), defaultSvg)
console.log(`[build-og] wrote dist/og.png (${kb} KB, 1200×630) + dist/og.svg`)

const manifestPath = resolve(distDir, 'og-pages.json')
if (existsSync(manifestPath)) {
  const pages = JSON.parse(readFileSync(manifestPath, 'utf8'))
  mkdirSync(resolve(distDir, 'og'), { recursive: true })
  for (const p of pages) {
    render(pageBanner(p), resolve(distDir, 'og', `${p.slug}.png`))
  }
  console.log(`[build-og] wrote ${pages.length} page banners to dist/og/`)
}
