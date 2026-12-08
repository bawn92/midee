import { createSignal, onCleanup, onMount, Show } from 'solid-js'
import { icons } from '../ui/icons'
import { createDemoWaltz } from './demoWaltz'
import type { MusicBoxAudio, VoiceId } from './MusicBoxAudio'
import type { CameraMode, MusicBoxSceneHandle } from './scene/MusicBoxScene'
import { type DrumScore, scoreFromMidi } from './score'

const QUALITY: Record<string, number> = { low: 0, medium: 1, high: 2 }

export function MusicBoxCityPage() {
  let stage!: HTMLDivElement
  const [status, setStatus] = createSignal<'loading' | 'ready' | 'error'>('loading')
  const [playing, setPlaying] = createSignal(false)
  const [audioBusy, setAudioBusy] = createSignal(false)
  const [tempo, setTempo] = createSignal(1)
  const [drumSpeed, setDrumSpeed] = createSignal(1)
  const [voice, setVoice] = createSignal<VoiceId>('musicbox')
  const [voiceBusy, setVoiceBusy] = createSignal(false)
  const [muted, setMuted] = createSignal(false)
  const [camera, setCamera] = createSignal<CameraMode>('orbit')
  const [score] = createSignal<DrumScore>(scoreFromMidi(createDemoWaltz()))
  const [musicTime, setMusicTime] = createSignal(0)
  const [plucks, setPlucks] = createSignal(0)
  const [toast, setToast] = createSignal('')

  let scene: MusicBoxSceneHandle | null = null
  let audio: MusicBoxAudio | null = null
  let audioPromise: Promise<MusicBoxAudio> | null = null
  let disposed = false
  let toastTimer = 0

  const reducedMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  function notify(message: string): void {
    setToast(message)
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => setToast(''), 4200)
  }

  // Tone (and its AudioContext) is only touched from a user gesture.
  function ensureAudio(): Promise<MusicBoxAudio> {
    audioPromise ??= (async () => {
      setAudioBusy(true)
      try {
        const { MusicBoxAudio } = await import('./MusicBoxAudio')
        const a = await MusicBoxAudio.create()
        if (disposed) {
          a.dispose()
          throw new Error('disposed')
        }
        a.setScore(score())
        a.setTempo(tempo())
        a.setMuted(muted())
        audio = a
        return a
      } finally {
        setAudioBusy(false)
      }
    })()
    audioPromise.catch(() => {
      audioPromise = null
    })
    return audioPromise
  }

  async function togglePlay(): Promise<void> {
    if (audio?.playing) {
      audio.pause()
      setPlaying(false)
      return
    }
    try {
      const a = await ensureAudio()
      a.play()
      setPlaying(true)
    } catch (err) {
      if (!disposed) {
        console.error('Music Box City: audio failed to start', err)
        notify('Audio could not start in this browser.')
      }
    }
  }

  function onTempo(v: number): void {
    setTempo(v)
    audio?.setTempo(v)
  }

  function onDrumSpeed(v: number): void {
    setDrumSpeed(v)
    scene?.setDrumSpeed(v)
  }

  async function onVoice(next: VoiceId): Promise<void> {
    if (next === voice() || voiceBusy()) return
    setVoiceBusy(true)
    try {
      const a = await ensureAudio()
      await a.setVoice(next)
      setVoice(next)
    } catch (err) {
      console.error('Music Box City: voice switch failed', err)
      notify('The piano samples could not load.')
    } finally {
      setVoiceBusy(false)
    }
  }

  function onMute(): void {
    const next = !muted()
    setMuted(next)
    audio?.setMuted(next)
  }

  function onCamera(next: CameraMode): void {
    setCamera(next)
    scene?.setCameraMode(next)
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
    const el = e.target as HTMLElement | null
    if (el?.closest('input, select, textarea, button, a, [contenteditable="true"]')) return
    e.preventDefault()
    void togglePlay()
  }

  onMount(async () => {
    window.addEventListener('keydown', onKeyDown)
    const readout = window.setInterval(() => {
      if (!audio) return
      setMusicTime(audio.musicTime())
      setPlucks(audio.plucks)
    }, 200)
    onCleanup(() => clearInterval(readout))
    try {
      const { createMusicBoxScene } = await import('./scene/MusicBoxScene')
      if (disposed) return
      scene = createMusicBoxScene({
        container: stage,
        musicTime: () => audio?.musicTime() ?? 0,
        reducedMotion,
        ...qualityOverride(),
      })
      scene.setScore(score())
      setStatus('ready')
    } catch (err) {
      console.error('Music Box City failed to start', err)
      setStatus('error')
    }
  })

  onCleanup(() => {
    disposed = true
    window.removeEventListener('keydown', onKeyDown)
    clearTimeout(toastTimer)
    scene?.dispose()
    scene = null
    audio?.dispose()
    audio = null
  })

  return (
    <div
      class="mbc"
      classList={{ 'mbc--playing': playing() }}
      data-scene={status()}
      data-playing={playing() ? 'true' : 'false'}
      data-music-time={musicTime().toFixed(2)}
      data-plucks={plucks()}
    >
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
        <div class="mbc-now">{score().name}</div>
      </div>

      <div class="mbc-dock" role="toolbar" aria-label="Music box controls">
        <button
          id="mbc-play"
          type="button"
          class="mbc-play"
          aria-label={playing() ? 'Pause' : 'Play'}
          aria-busy={audioBusy()}
          disabled={status() !== 'ready'}
          onClick={() => void togglePlay()}
          innerHTML={playing() ? icons.pause(16) : icons.play(16)}
        />
        <div class="mbc-divider" />
        <label class="mbc-slider" title="Tempo">
          <span>Tempo</span>
          <input
            id="mbc-tempo"
            type="range"
            min="0.5"
            max="1.5"
            step="0.05"
            value={tempo()}
            style={{ '--fill': `${(tempo() - 0.5) * 100}%` }}
            onInput={(e) => onTempo(Number(e.currentTarget.value))}
          />
          <output>{Math.round(tempo() * 100)}%</output>
        </label>
        <label
          class="mbc-slider"
          title="How fast the drum turns. Slower packs more of the piece onto it."
        >
          <span>Drum</span>
          <input
            id="mbc-drum"
            type="range"
            min="0.5"
            max="2"
            step="0.05"
            value={drumSpeed()}
            style={{ '--fill': `${((drumSpeed() - 0.5) / 1.5) * 100}%` }}
            onInput={(e) => onDrumSpeed(Number(e.currentTarget.value))}
          />
          <output>×{drumSpeed().toFixed(2)}</output>
        </label>
        <div class="mbc-divider" />
        <fieldset class="mbc-group" aria-label="Voice">
          <button
            type="button"
            class="mbc-btn"
            aria-pressed={voice() === 'musicbox'}
            onClick={() => void onVoice('musicbox')}
          >
            Music box
          </button>
          <button
            id="mbc-piano"
            type="button"
            class="mbc-btn"
            aria-pressed={voice() === 'piano'}
            aria-busy={voiceBusy()}
            onClick={() => void onVoice('piano')}
          >
            Piano
          </button>
        </fieldset>
        <button
          id="mbc-mute"
          type="button"
          class="mbc-btn mbc-btn--icon"
          aria-label={muted() ? 'Unmute' : 'Mute'}
          aria-pressed={muted()}
          onClick={onMute}
          innerHTML={muted() ? icons.volumeMuted(16) : icons.volume(16)}
        />
        <div class="mbc-divider" />
        <fieldset class="mbc-group" aria-label="Camera">
          <button
            type="button"
            class="mbc-btn"
            aria-pressed={camera() === 'orbit'}
            onClick={() => onCamera('orbit')}
          >
            Orbit
          </button>
          <button
            id="mbc-street"
            type="button"
            class="mbc-btn"
            aria-pressed={camera() === 'street'}
            onClick={() => onCamera('street')}
          >
            Street
          </button>
        </fieldset>
      </div>

      <Show when={toast()}>
        <div class="mbc-toast" role="status">
          {toast()}
        </div>
      </Show>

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
