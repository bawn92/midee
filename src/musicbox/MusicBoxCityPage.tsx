import { createSignal, onCleanup, onMount, Show } from 'solid-js'
import { createDemoWaltz } from './demoWaltz'
import type { MusicBoxSceneHandle } from './scene/MusicBoxScene'
import { scoreFromMidi } from './score'

export function MusicBoxCityPage() {
  let stage!: HTMLDivElement
  const [status, setStatus] = createSignal<'loading' | 'ready' | 'error'>('loading')
  let scene: MusicBoxSceneHandle | null = null
  let disposed = false

  onMount(async () => {
    try {
      const { createMusicBoxScene } = await import('./scene/MusicBoxScene')
      if (disposed) return
      scene = createMusicBoxScene({
        container: stage,
        musicTime: () => 0,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        ...qualityOverride(),
      })
      scene.setScore(scoreFromMidi(createDemoWaltz()))
      setStatus('ready')
    } catch (err) {
      console.error('Music Box City failed to start', err)
      setStatus('error')
    }
  })

  onCleanup(() => {
    disposed = true
    scene?.dispose()
  })

  return (
    <div class="mbc" data-scene={status()}>
      <div class="mbc-stage" ref={stage} />
      <header class="mbc-header">
        <a href="/" class="mbc-brand" aria-label="midee home">
          <BrandMark />
          <span>midee</span>
        </a>
        <nav class="mbc-nav" aria-label="Site">
          <a href="/">App</a>
          <a href="/blog/">Blog</a>
          <a href="https://github.com/aayushdutt/midee" rel="noopener">
            GitHub
          </a>
        </nav>
      </header>
      <div class="mbc-title">
        <h1>Music Box City</h1>
        <p>Every note is a pin, every pin a tower. Turn the drum and the city plays the comb.</p>
      </div>
      <div class="mbc-veil" classList={{ 'mbc-veil--gone': status() === 'ready' }}>
        <div class="mbc-veil__inner">
          <Show when={status() === 'error'} fallback={<div class="mbc-spinner" />}>
            <h2>The music box won't open</h2>
            <p>This page needs WebGL. Try another browser, or head back to midee.</p>
          </Show>
        </div>
      </div>
    </div>
  )
}

const QUALITY: Record<string, number> = { low: 0, medium: 1, high: 2 }

function qualityOverride(): { quality?: number } {
  const q = QUALITY[new URLSearchParams(location.search).get('quality') ?? '']
  return q === undefined ? {} : { quality: q }
}

function BrandMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="8" width="7" height="20" rx="2" fill="#f97316" />
      <rect x="13" y="2" width="7" height="26" rx="2" fill="#f97316" />
      <rect x="23" y="6" width="7" height="16" rx="2" fill="#f97316" opacity=".6" />
    </svg>
  )
}
