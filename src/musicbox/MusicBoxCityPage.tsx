import { createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { EmptyMidiError, parseMidiFile } from '../core/midi/parser'
import type { MidiFile } from '../core/midi/types'
import { listRecents, type RecentMidi, readRecentMidi, rememberRecent } from '../core/recentMidi'
import { fetchSampleMidi, SAMPLES } from '../core/samples'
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
  const [score, setScoreSignal] = createSignal<DrumScore>(scoreFromMidi(createDemoWaltz()))
  const [source, setSource] = createSignal('demo')
  const [fileName, setFileName] = createSignal('')
  const [recents, setRecents] = createSignal<RecentMidi[]>([])
  const [loadingSong, setLoadingSong] = createSignal(false)
  const [dragging, setDragging] = createSignal(false)
  const [musicTime, setMusicTime] = createSignal(0)
  const [plucks, setPlucks] = createSignal(0)
  const [toast, setToast] = createSignal('')

  let fileInput!: HTMLInputElement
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

  function useScore(next: DrumScore): void {
    setScoreSignal(next)
    scene?.setScore(next)
    audio?.setScore(next, { restart: true })
  }

  function useMidi(midi: MidiFile, sourceId: string): void {
    const next = scoreFromMidi(midi)
    if (next.notes.length === 0) throw new EmptyMidiError()
    useScore(next)
    setSource(sourceId)
  }

  async function loadSource(id: string): Promise<void> {
    if (id === 'open') {
      fileInput.click()
      return
    }
    if (id === source() || loadingSong()) return
    setLoadingSong(true)
    try {
      if (id === 'demo') {
        useMidi(createDemoWaltz(), id)
      } else if (id.startsWith('sample:')) {
        const sample = SAMPLES.find((s) => `sample:${s.id}` === id)
        if (sample) useMidi(await fetchSampleMidi(sample), id)
      } else if (id.startsWith('recent:')) {
        const midi = await readRecentMidi(id.slice('recent:'.length))
        if (midi) useMidi(midi, id)
        else notify('That file is no longer in your recents.')
      }
    } catch (err) {
      console.error('Music Box City: could not load song', err)
      notify('That song could not be loaded.')
    } finally {
      setLoadingSong(false)
    }
  }

  async function loadFile(file: File): Promise<void> {
    if (!/\.(mid|midi)$/i.test(file.name)) {
      notify('Drop a .mid or .midi file to rebuild the city.')
      return
    }
    setLoadingSong(true)
    try {
      const midi = await parseMidiFile(file)
      const previous = fileName()
      // The option must exist before the select is pointed at it.
      setFileName(midi.name)
      try {
        useMidi(midi, 'file')
      } catch (err) {
        setFileName(previous)
        throw err
      }
      void rememberRecent(file, midi).then(refreshRecents)
    } catch (err) {
      console.error('Music Box City: could not parse MIDI', err)
      notify(
        err instanceof EmptyMidiError
          ? 'That MIDI has no notes a music box can play.'
          : "That file doesn't look like a valid MIDI.",
      )
    } finally {
      setLoadingSong(false)
    }
  }

  async function refreshRecents(): Promise<void> {
    setRecents(await listRecents())
  }

  // Drag-and-drop anywhere on the page. dragenter/leave fire per element,
  // hence the depth counter.
  let dragDepth = 0
  const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
  const onDragEnter = (e: DragEvent): void => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragDepth++
    setDragging(true)
  }
  const onDragOver = (e: DragEvent): void => {
    if (!hasFiles(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  }
  const onDragLeave = (e: DragEvent): void => {
    if (!hasFiles(e)) return
    dragDepth = Math.max(0, dragDepth - 1)
    if (dragDepth === 0) setDragging(false)
  }
  const onDrop = (e: DragEvent): void => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragDepth = 0
    setDragging(false)
    const file = e.dataTransfer?.files[0]
    if (file) void loadFile(file)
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
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    void refreshRecents()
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
    window.removeEventListener('dragenter', onDragEnter)
    window.removeEventListener('dragover', onDragOver)
    window.removeEventListener('dragleave', onDragLeave)
    window.removeEventListener('drop', onDrop)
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
        <select
          id="mbc-source"
          class="mbc-select"
          aria-label="Song"
          aria-busy={loadingSong()}
          value={source()}
          onChange={(e) => {
            const id = e.currentTarget.value
            // Keep showing the current song until the new one has loaded.
            e.currentTarget.value = source()
            void loadSource(id)
          }}
        >
          <option value="demo">Music Box Waltz (demo)</option>
          <Show when={fileName()}>
            <option value="file">{fileName()}</option>
          </Show>
          <optgroup label="Samples">
            <For each={SAMPLES}>
              {(sample) => <option value={`sample:${sample.id}`}>{sample.displayName}</option>}
            </For>
          </optgroup>
          <Show when={recents().length > 0}>
            <optgroup label="Recent files">
              <For each={recents()}>
                {(r) => <option value={`recent:${r.id}`}>{r.displayName}</option>}
              </For>
            </optgroup>
          </Show>
          <option value="open">Open a .mid file…</option>
        </select>
        <input
          ref={fileInput}
          id="mbc-file"
          type="file"
          accept=".mid,.midi,audio/midi,audio/x-midi"
          hidden
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void loadFile(file)
          }}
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

      <Show when={dragging()}>
        <div class="mbc-drop">Drop a MIDI file to rebuild the city</div>
      </Show>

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
