import { createSignal, onCleanup, onMount, Show } from 'solid-js'
import { render } from 'solid-js/web'
import bookUrl from '../assets/rooms/book.webp'
import keyUrl from '../assets/rooms/key.webp'
import { t } from '../i18n'
import type { MidiDeviceStatus } from '../midi/MidiInputManager'
import { icons } from './icons'
import { SamplesGrid } from './SamplesGrid'

export type LoadSource = 'drag' | 'picker'
type DropHandler = (file: File, source: LoadSource) => void
type SampleHandler = (sampleId: string) => void
type RecentHandler = (recentId: string) => void

function isMidiFile(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.endsWith('.mid') || lower.endsWith('.midi')
}

function getHomeMidiStatus(status: MidiDeviceStatus, deviceName: string): string {
  if (status === 'connected') return deviceName || t('home.midi.ready')
  if (status === 'blocked') return t('home.midi.blocked')
  if (status === 'unavailable') return t('home.midi.unavailable')
  return t('home.midi.disconnected')
}

function hasFiles(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files')
}

interface DropZoneProps {
  onDrop: DropHandler
  onLiveMode?: (() => void) | undefined
  onLearnMode?: (() => void) | undefined
  onSample?: SampleHandler | undefined
  onRecent?: RecentHandler | undefined
  onRoomSound?: (() => void) | undefined
  roomSound: () => boolean
  hidden: () => boolean
  midiStatus: () => { status: MidiDeviceStatus; deviceName: string }
  triggerFilePicker: (fn: () => void) => void
  registerRefreshGrid: (fn: () => void) => void
}

function DropZoneView(props: DropZoneProps) {
  let el!: HTMLDivElement
  let inputEl!: HTMLInputElement
  let samplesHost!: HTMLDivElement

  const [dragOver, setDragOver] = createSignal(false)
  const [coarse, setCoarse] = createSignal(
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(pointer: coarse)').matches
      : false,
  )
  let dragDepth = 0

  // Document-level drag listeners so any drop on the page (not just over the
  // dropzone) is interpreted as a file open. Using a per-window depth counter
  // handles dragenter/leave firing on child elements.
  const docDragEnter = (e: DragEvent): void => {
    if (!hasFiles(e)) return
    dragDepth++
    setDragOver(true)
  }
  const docDragLeave = (e: DragEvent): void => {
    if (!hasFiles(e)) return
    dragDepth = Math.max(0, dragDepth - 1)
    if (dragDepth === 0) setDragOver(false)
  }
  const docDragOver = (e: DragEvent): void => {
    e.preventDefault()
  }
  const docDrop = (e: DragEvent): void => {
    e.preventDefault()
    dragDepth = 0
    setDragOver(false)
    const file = e.dataTransfer?.files[0]
    if (file && isMidiFile(file.name)) props.onDrop(file, 'drag')
  }

  onMount(() => {
    document.addEventListener('dragenter', docDragEnter)
    document.addEventListener('dragleave', docDragLeave)
    document.addEventListener('dragover', docDragOver)
    document.addEventListener('drop', docDrop)

    // Mirror coarse-pointer state so CSS can swap to a touch-optimised
    // layout on the dropzone root.
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(pointer: coarse)')
      const onChange = (ev: MediaQueryListEvent): void => {
        setCoarse(ev.matches)
      }
      mq.addEventListener('change', onChange)
      onCleanup(() => mq.removeEventListener('change', onChange))
    }

    const samples = new SamplesGrid({
      onSelectSample: (id) => props.onSample?.(id),
      onSelectRecent: (id) => props.onRecent?.(id),
    })
    samplesHost.appendChild(samples.root)
    // The dropzone is hidden rather than unmounted between sessions, so the
    // grid must re-read recents each time Home comes back into view.
    props.registerRefreshGrid(() => samples.refresh())
    onCleanup(() => samples.dispose())

    // Expose openFilePicker up to the imperative class shell.
    props.triggerFilePicker(() => inputEl.click())
  })

  onCleanup(() => {
    document.removeEventListener('dragenter', docDragEnter)
    document.removeEventListener('dragleave', docDragLeave)
    document.removeEventListener('dragover', docDragOver)
    document.removeEventListener('drop', docDrop)
  })

  return (
    <div
      id="dropzone"
      ref={el}
      classList={{
        'dz--hidden': props.hidden(),
        'drag-over': dragOver(),
        'dropzone--touch': coarse(),
      }}
    >
      {/* What is lying on the piano. The painting behind it is the room itself,
          drawn on the canvas. */}
      <div class="piano-top">
        <section class="setlist">
          <h1 class="setlist-title">{t('home.setlist.title')}</h1>
          <p class="setlist-sub">{t('home.setlist.sub')}</p>
          <div class="setlist-songs" ref={samplesHost} />
          <button class="setlist-own" id="home-open" type="button" onClick={() => inputEl.click()}>
            {t('home.setlist.own')}
          </button>
        </section>

        <div class="piano-things">
          <Show when={props.onLiveMode}>
            {(cb) => (
              <button class="thing thing--key" id="home-live" type="button" onClick={() => cb()()}>
                <img src={keyUrl} alt="" width="1045" height="519" draggable={false} />
                <span class="thing-writing">
                  <span class="thing-name">{t('home.cta.playLive')}</span>
                  <span class="thing-note">{t('home.key.note')}</span>
                </span>
              </button>
            )}
          </Show>
          <Show when={props.onLearnMode}>
            {(cb) => (
              <button
                class="thing thing--book"
                id="home-learn"
                type="button"
                onClick={() => cb()()}
              >
                <img src={bookUrl} alt="" width="936" height="547" draggable={false} />
                <span class="thing-writing">
                  <span class="thing-name">{t('home.cta.learn.title')}</span>
                </span>
              </button>
            )}
          </Show>
        </div>

        <div class="home-aside">
          <div
            class="home-midi-status"
            id="home-midi-status"
            data-midi-status={props.midiStatus().status}
          >
            {getHomeMidiStatus(props.midiStatus().status, props.midiStatus().deviceName)}
          </div>
          <div class="home-drop-hint" innerHTML={t('home.dropHint.html')} />
          <button
            class="home-sound"
            id="home-sound"
            type="button"
            aria-pressed={props.roomSound() ? 'true' : 'false'}
            onClick={() => props.onRoomSound?.()}
          >
            {props.roomSound() ? t('home.sound.on') : t('home.sound.off')}
          </button>
          <nav class="home-meta-links" aria-label={t('home.metaLinks.aria')}>
            <a
              href="/blog/"
              class="home-meta-link"
              aria-label={t('home.metaLink.blog')}
              data-tip={t('home.metaLink.blog')}
              innerHTML={icons.blog()}
            />
            <a
              href="/music-box-city/"
              class="home-meta-link"
              aria-label={t('home.metaLink.musicBoxCity')}
              data-tip={t('home.metaLink.musicBoxCity')}
              innerHTML={icons.musicBox()}
            />
            <a
              href="https://github.com/aayushdutt/midee"
              class="home-meta-link"
              aria-label={t('home.metaLink.github')}
              data-tip={t('home.metaLink.github')}
              target="_blank"
              rel="noopener noreferrer"
              innerHTML={icons.github()}
            />
            <a
              href="https://discord.gg/UaH5qWSNdy"
              class="home-meta-link"
              aria-label={t('home.metaLink.discord')}
              data-tip={t('home.metaLink.discord')}
              target="_blank"
              rel="noopener noreferrer"
              innerHTML={icons.discord()}
            />
          </nav>
        </div>
        <input
          type="file"
          id="midi-input"
          ref={inputEl}
          accept=".mid,.midi"
          style={{ display: 'none' }}
          onChange={() => {
            const file = inputEl.files?.[0]
            if (file && isMidiFile(file.name)) props.onDrop(file, 'picker')
            inputEl.value = ''
          }}
        />
      </div>
    </div>
  )
}

export class DropZone {
  private disposeRoot: (() => void) | null = null
  private wrapper: HTMLDivElement | null = null
  private hiddenSetter!: (v: boolean) => void
  private roomSoundSetter!: (v: boolean) => void
  private statusSetter!: (v: { status: MidiDeviceStatus; deviceName: string }) => void
  private filePicker: (() => void) | null = null
  private refreshGrid: (() => void) | null = null

  constructor(
    container: HTMLElement,
    onDrop: DropHandler,
    onLiveMode?: () => void,
    onSample?: SampleHandler,
    onLearnMode?: () => void,
    onRecent?: RecentHandler,
    onRoomSound?: () => void,
  ) {
    const [hidden, setHidden] = createSignal(false)
    const [roomSound, setRoomSound] = createSignal(false)
    this.roomSoundSetter = setRoomSound
    const [status, setStatus] = createSignal<{
      status: MidiDeviceStatus
      deviceName: string
    }>({ status: 'disconnected', deviceName: '' })
    this.hiddenSetter = setHidden
    this.statusSetter = setStatus

    const wrapper = document.createElement('div')
    container.appendChild(wrapper)
    this.wrapper = wrapper
    this.disposeRoot = render(
      () => (
        <DropZoneView
          onDrop={onDrop}
          onLiveMode={onLiveMode}
          onLearnMode={onLearnMode}
          onSample={onSample}
          onRecent={onRecent}
          onRoomSound={onRoomSound}
          roomSound={roomSound}
          hidden={hidden}
          midiStatus={status}
          triggerFilePicker={(fn) => {
            this.filePicker = fn
          }}
          registerRefreshGrid={(fn) => {
            this.refreshGrid = fn
          }}
        />
      ),
      wrapper,
    )
  }

  updateMidiStatus(status: MidiDeviceStatus, deviceName: string): void {
    this.statusSetter({ status, deviceName })
  }

  setRoomSound(on: boolean): void {
    this.roomSoundSetter(on)
  }

  openFilePicker(): void {
    this.filePicker?.()
  }

  show(): void {
    this.hiddenSetter(false)
    // Coming back Home after opening a file: that file is now a recent.
    this.refreshGrid?.()
  }

  hide(): void {
    this.hiddenSetter(true)
  }

  dispose(): void {
    this.disposeRoot?.()
    this.disposeRoot = null
    this.wrapper?.remove()
    this.wrapper = null
  }
}
