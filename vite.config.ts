/// <reference types="vitest" />
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import solid from 'vite-plugin-solid'

// Preload the home screen's two faces so the woff2 fetch starts in parallel
// with HTML parse, not after CSS is parsed. Saves ~100-200 ms on LCP for
// first-time visitors. Other weights and `latin-ext` load lazily via
// @font-face when the CSS resolves: they're not above the fold.
const preloadFonts = (): Plugin => ({
  name: 'preload-fonts',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      const bundle = ctx.bundle
      if (!bundle) return html
      const faces = Object.values(bundle).filter(
        (c) =>
          c.type === 'asset' &&
          /(^|\/)(public-sans|sorts-mill-goudy)-latin-400-normal-[^/]+\.woff2$/.test(c.fileName),
      )
      const tags = faces.map(
        (c) =>
          `    <link rel="preload" as="font" type="font/woff2" crossorigin href="/${c.fileName}">\n`,
      )
      return html.replace('</head>', `${tags.join('')}</head>`)
    },
  },
})

// Standalone pages built as their own HTML entries, so their heavy deps (three.js
// for Music Box City) never touch the app bundle. Prod serves `/music-box-city/`
// from dist/music-box-city/index.html and vercel.json redirects the slashless
// form; dev/preview would otherwise SPA-fallback `/music-box-city` to the app.
const APP_PAGES = ['music-box-city']

const appPageRedirects = (): Plugin => {
  const redirect = (
    req: { url?: string },
    res: { statusCode: number; setHeader(k: string, v: string): void; end(): void },
    next: () => void,
  ): void => {
    const [path, query] = (req.url ?? '').split('?')
    const page = path?.slice(1)
    if (page && APP_PAGES.includes(page)) {
      res.statusCode = 301
      res.setHeader('Location', `/${page}/${query ? `?${query}` : ''}`)
      res.end()
      return
    }
    next()
  }
  return {
    name: 'app-page-redirects',
    configureServer(server) {
      server.middlewares.use(redirect)
    },
    configurePreviewServer(server) {
      server.middlewares.use(redirect)
    },
  }
}

export default defineConfig({
  plugins: [solid(), preloadFonts(), appPageRedirects()],
  // Pre-bundle deps reached only via dynamic `import()` from the export path. Lazy
  // discovery can re-run the dep optimizer while the tab still references old
  // `node_modules/.vite/deps/*` URLs → 504 (Outdated Optimize Dep) + failed dynamic
  // import. Mediabunny → `import('./export/VideoExporter')`; its AAC extension → WASM
  // fallback in `export/aacEncoder.ts`; lamejs → MP3 audio export.
  optimizeDeps: {
    include: ['mediabunny', '@mediabunny/aac-encoder', '@breezystack/lamejs'],
  },
  resolve: {
    alias: {
      // @tonejs/piano's MidiInput module imports Node's 'events' — polyfill for browser
      events: 'events',
    },
  },
  build: {
    // 'hidden' emits .map files next to the .js bundles but omits the
    // `//# sourceMappingURL=` comment, so prod users never download maps and
    // their stack traces stay opaque from devtools. The PostHog CLI
    // (`scripts/upload-sourcemaps.mjs`) reads those .map files at upload
    // time, injects a chunk-id, and ships them to PostHog where they're paired
    // with caught errors at view time.
    sourcemap: 'hidden',
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        ...Object.fromEntries(
          APP_PAGES.map((p) => [p, fileURLToPath(new URL(`./${p}/index.html`, import.meta.url))]),
        ),
      },
      output: {
        // Force every pixi.js module into a single `pixi` chunk.
        //
        // Why: pixi's `Application.init()` dynamic-imports its renderer
        // (`./gl/WebGLRenderer.mjs` etc. — see autoDetectRenderer.mjs).
        // When rolldown's chunk-graph optimizer kicks in (any time pixi
        // is shared between two dynamic boundaries — e.g. the main entry
        // and a lazy LearnController), it splits the renderer into a
        // separate chunk AND emits a top-level `new BaseClass()` in
        // CanvasRenderer that depends on a class living in a sibling
        // chunk. The two chunks form a circular dep at module-eval time
        // → TDZ crash: `Uncaught TypeError: _ is not a constructor`.
        //
        // Bundling all of pixi into one chunk makes those dynamic
        // imports same-chunk (transparent) and removes the cycle.
        // Single 'pixi' chunk is fetched in parallel with the entry
        // (Vite auto-preloads it as a static dep of index), so
        // first-paint latency is effectively the same as inlining,
        // with the bonus that the chunk stays cached across reloads
        // even when the app shell changes.
        //
        // Vite's `__vitePreload` helper is pinned to its own chunk: left
        // alone, rolldown hoists it into `pixi` (pixi has dynamic imports
        // too), and every page that lazy-loads anything — including the
        // pixi-free /music-box-city/ — would then download all of pixi.
        codeSplitting: {
          groups: [
            { name: 'preload-helper', test: /vite\/preload-helper/, priority: 2 },
            { name: 'pixi', test: /node_modules[\\/]pixi\.js/, priority: 1 },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      // Advisory only — no thresholds yet. `npm run test:coverage` prints a
      // text summary and writes an HTML report to coverage/. Provider is v8
      // (@vitest/coverage-v8) to match the installed vitest major.
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/test/**',
        'src/**/*.d.ts',
      ],
    },
  },
})
