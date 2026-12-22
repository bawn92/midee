import { createSignal, For, onMount, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { forgetRecent, listRecents, type RecentMidi } from '../core/recentMidi'
import { computeSparkline, fetchSampleMidi, SAMPLES, type Sample } from '../core/samples'
import { t } from '../i18n'
import { icons } from './icons'

// The set list: the user's recent uploads first, bundled samples backfilling
// the rest, one written line each. The pencil mark beside a title follows the
// piece's own note density, so two uploads with similar names still look
// different.
//
// Recents lead and can fill the list completely: once you have three files of
// your own, demos are noise. Storage keeps more than the list shows
// (`MAX_RECENTS`), so crossing one off promotes the next into view rather than
// handing the line back to a sample.

const BARS = 32
const TOTAL_SLOTS = 3

interface LineState {
  bars: readonly number[]
  duration: string
}

function placeholderBars(): readonly number[] {
  return Array.from({ length: BARS }, (_, i) => 0.28 + 0.22 * Math.sin((i / BARS) * Math.PI * 3))
}

function formatDuration(s: number): string {
  const m = Math.floor(s / 60)
  const sec = Math.round(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}

// The density curve as a quick pencil contour, 60 × 16.
function contour(bars: readonly number[]): string {
  const step = 60 / (bars.length - 1)
  return bars
    .map((h, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)} ${(15 - h * 13).toFixed(1)}`)
    .join(' ')
}

// ── Lines ─────────────────────────────────────────────────────────────────

interface LineProps {
  id: string
  title: string
  by: string
  recent: boolean
  state: () => LineState
  onSelect: () => void
  onForget?: (() => void) | undefined
  forgetLabel?: string | undefined
}

function SongLine(props: LineProps) {
  return (
    <li class="song" classList={{ 'song--recent': props.recent }}>
      <button
        class="song-pick"
        data-card-id={props.id}
        type="button"
        onClick={() => props.onSelect()}
      >
        <span class="song-title" title={props.title}>
          {props.title}
        </span>
        <span class="song-by">{props.by}</span>
        <svg class="song-contour" viewBox="0 0 60 16" aria-hidden="true">
          <path d={contour(props.state().bars)} />
        </svg>
        <span class="song-time">{props.state().duration}</span>
      </button>
      <Show when={props.onForget}>
        {(forget) => (
          <button
            class="song-forget"
            type="button"
            aria-label={props.forgetLabel ?? ''}
            title={props.forgetLabel ?? ''}
            onClick={() => forget()()}
            innerHTML={icons.close(11)}
          />
        )}
      </Show>
    </li>
  )
}

function SampleLine(props: { sample: Sample; onSelect: (id: string) => void }) {
  const [state, setState] = createSignal<LineState>({ bars: placeholderBars(), duration: '' })

  // Hydrate per line rather than in one pass over every sample: only mounted
  // lines fetch, so the samples pushed out by recents never cost a request.
  // `fetchSampleMidi` caches module-level, so remounts are free.
  onMount(() => {
    void fetchSampleMidi(props.sample)
      .then((midi) => {
        setState({
          bars: computeSparkline(midi, BARS),
          duration: formatDuration(midi.duration),
        })
      })
      .catch((err) => {
        console.warn(`[SamplesGrid] hydrate failed for ${props.sample.id}`, err)
      })
  })

  return (
    <SongLine
      id={props.sample.id}
      recent={false}
      title={props.sample.title}
      by={props.sample.composer}
      state={state}
      onSelect={() => props.onSelect(props.sample.id)}
    />
  )
}

function RecentLine(props: {
  recent: RecentMidi
  onSelect: (id: string) => void
  onForget: (id: string) => void
}) {
  // No hydration step: the curve and duration were computed once at save time,
  // so a recent line paints complete on first frame.
  const state = (): LineState => ({
    bars: props.recent.sparkline.length === BARS ? props.recent.sparkline : placeholderBars(),
    duration: formatDuration(props.recent.durationS),
  })

  return (
    <SongLine
      id={props.recent.id}
      recent={true}
      title={props.recent.displayName}
      by={t('card.recent.tag')}
      state={state}
      onSelect={() => props.onSelect(props.recent.id)}
      onForget={() => props.onForget(props.recent.id)}
      forgetLabel={t('card.recent.forget', { name: props.recent.displayName })}
    />
  )
}

// ── Grid ──────────────────────────────────────────────────────────────────

interface GridProps {
  onSelectSample: (sampleId: string) => void
  onSelectRecent: (recentId: string) => void
  onContents: (kind: GridContents) => void
  registerRefresh: (fn: () => void) => void
}

function SamplesGridView(props: GridProps) {
  const [recents, setRecents] = createSignal<RecentMidi[]>([])

  // A fixed three lines so the page never reflows: recents
  // take what they need, samples fill whatever is left over.
  const visibleRecents = (): readonly RecentMidi[] => recents().slice(0, TOTAL_SLOTS)
  const visibleSamples = (): readonly Sample[] =>
    SAMPLES.slice(0, Math.max(0, TOTAL_SLOTS - visibleRecents().length))

  const refresh = (): void => {
    void listRecents().then((list) => {
      setRecents(list)
      // Report what the list actually ended up holding, not just how many
      // recents exist — a host that says "or explore a sample" would be lying
      // once recents have taken every line.
      props.onContents(
        visibleRecents().length === 0
          ? 'samples'
          : visibleSamples().length === 0
            ? 'recents'
            : 'mixed',
      )
    })
  }

  const forget = (id: string): void => {
    void forgetRecent(id).then(refresh)
  }

  onMount(() => {
    props.registerRefresh(refresh)
    refresh()
  })

  return (
    <ul class="songs">
      <For each={visibleRecents()}>
        {(recent) => (
          <RecentLine recent={recent} onSelect={props.onSelectRecent} onForget={forget} />
        )}
      </For>
      <For each={visibleSamples()}>
        {(sample) => <SampleLine sample={sample} onSelect={props.onSelectSample} />}
      </For>
    </ul>
  )
}

/** What the list is showing after a refresh. Hosts pick their section label from it. */
export type GridContents = 'samples' | 'mixed' | 'recents'

export interface SamplesGridOptions {
  onSelectSample: (sampleId: string) => void
  onSelectRecent: (recentId: string) => void
  /** Fired whenever recents are (re)loaded — hosts use it to swap their section label. */
  onContents?: (kind: GridContents) => void
}

export class SamplesGrid {
  private el: HTMLElement
  private disposeRoot: (() => void) | null = null
  private refreshFn: (() => void) | null = null

  constructor(opts: SamplesGridOptions) {
    this.el = document.createElement('div')
    this.el.style.display = 'contents'
    this.disposeRoot = render(
      () => (
        <SamplesGridView
          onSelectSample={opts.onSelectSample}
          onSelectRecent={opts.onSelectRecent}
          onContents={(kind) => opts.onContents?.(kind)}
          registerRefresh={(fn) => {
            this.refreshFn = fn
          }}
        />
      ),
      this.el,
    )
  }

  /**
   * Re-read recents from storage. Hosts call this when they become visible —
   * the grid is built once and long-lived, so a file opened since mount would
   * otherwise never show up.
   */
  refresh(): void {
    this.refreshFn?.()
  }

  get root(): HTMLElement {
    return this.el
  }

  dispose(): void {
    this.disposeRoot?.()
    this.disposeRoot = null
    this.el.remove()
  }
}
