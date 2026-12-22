import { Metronome } from './audio/Metronome'
import { INSTRUMENTS, type InstrumentId, SynthEngine } from './audio/SynthEngine'
import { APP_NAME, APP_SLUG } from './brand'
import { MasterClock } from './core/clock/MasterClock'
import { getHandPractice, subscribeHandPractice } from './core/handPractice'
import { type BusNoteEvent, InputBus } from './core/input/InputBus'
import {
  adoptControllerNote,
  getKeyboardRange,
  isControllerCalibrateArmed,
  type KeyboardRangePrefs,
  mapControllerPitch,
  setControllerCalibrateArmed,
  setKeyboardRange,
  shiftRangeToInclude,
  subscribeKeyboardRange,
} from './core/keyboardRange'
import { lazyHandle } from './core/lazyHandle'
import { parseMidiFileWithStats } from './core/midi/parser'
import type { MidiFile } from './core/midi/types'
import { detectChord } from './core/music/ChordDetector'
import {
  createLivePerformanceBus,
  type LivePerformanceBus,
} from './core/performance/LivePerformanceBus'
import { booleanPersisted, idPersisted, numberPersisted } from './core/persistence'
import { forgetRecent, listRecents, readRecentMidi, rememberRecent } from './core/recentMidi'
import { fetchSampleMidi, getSample } from './core/samples'
import type { AppServices } from './core/services'
import {
  type PracticePick,
  pickForBars,
  pickFromIds,
  practiceTimes,
  rememberDeadmau5,
  resolvePractice,
  STROBE_SAMPLE_ID,
  selectionAfterClick,
} from './deadmau5/sections'
import {
  armCountIn,
  bindDeadmau5,
  bumpPracticePass,
  disarmCountIn,
  notifyRoute,
  practicePick,
  setPasses,
  setPhase,
  setPractice,
  takeCountIn,
} from './deadmau5/session'
// VideoExporter pulls Mediabunny; OfflineAudioRenderer pulls Tone + instruments.
// Both are dynamic-imported from startExport(). Import order matters: load the
// offline-audio module first when audio is needed — do not block Tone on the
// heavy VideoExporter chunk (see Promise.all removal below).
import { downloadBlob } from './export/download'
import { encoderPrewarmMs, prewarmVideoEncoder } from './export/encoderWarmup'
import {
  exportFraming,
  pitchSignature,
  resolveExportBitrate,
  resolveExportRender,
  trimAudioBuffer,
} from './export/exportMath'
// Dependency-free (no Mediabunny): the boot sweep and the storage error type.
import {
  ExportStorageError,
  type MemorySinkReason,
  type OutputSinkKind,
  sweepExportFiles,
} from './export/opfsExports'
import type { ExportStage, VideoExporter } from './export/VideoExporter'
import { audioBufferToWav } from './export/wav'
import { setLocale, t } from './i18n'
import {
  bootRoute,
  type Deadmau5Route,
  deadmau5Href,
  type LandingRoute,
  markStarted,
  modeHref,
  normalizePath,
  parseRoute,
  readLastSong,
  readStarted,
  rememberLastSong,
} from './landing/route'
import { bindPlayKeyLights } from './midi/bindPlayKeyLights'
import { CaptureFanout } from './midi/CaptureFanout'
import { ComputerKeyboardInput } from './midi/ComputerKeyboardInput'
import { KeyLights } from './midi/KeyLights'
import { LiveLooper, type LiveLooperState } from './midi/LiveLooper'
import { LiveNoteStore } from './midi/LiveNoteStore'
import type { CapturedEvent } from './midi/MidiEncoding'
import { encodeCapturedEvents, midiFileToBytes, triggerMidiDownload } from './midi/MidiEncoding'
import { MidiInputManager } from './midi/MidiInputManager'
import { noticePianoMNote } from './midi/pianoM'
import { SessionRecorder } from './midi/SessionRecorder'
import { sessionToMidiFile } from './midi/SessionToMidi'
import type { LearnController } from './modes/LearnController'
import { setNextLiveOpts } from './modes/LiveMode'
import { MODE_CAPTURES_LIVE, type ModeContext } from './modes/ModeController'
import {
  focusPitchWindow,
  keyboardFocusEnabled,
  subscribeKeyboardFocus,
} from './renderer/keyboardFocus'
import { PianoRollRenderer } from './renderer/PianoRollRenderer'
import {
  ALL_PARTICLE_STYLES,
  displayParticle,
  PARTICLE_STYLES,
  type ParticleStyle,
} from './renderer/particleStyles'
import { finishRangeAdjust } from './renderer/rangeOverlay'
import { applySceneClass } from './renderer/scenes'
import { adoptSceneLook, primeSceneLook, rememberSceneParticle } from './renderer/scenes/sceneLook'
import { accentCSS, readStoredThemeId, THEMES, type Theme, type ThemeId } from './renderer/theme'
import type { AppMode, AppStore } from './store/state'
import { watch } from './store/watch'
import {
  categorizeMidiDevice,
  clearExportInflight,
  consumeInterruptedExport,
  markExportInflight,
  midiLoadErrorType,
  track,
  trackActivation,
  trackEvent,
  trackEventSettled,
  trackMidiLoaded,
  trackMidiLoadFailed,
  webglRendererName,
} from './telemetry'
import { ChordOverlay } from './ui/ChordOverlay'
import { Controls } from './ui/Controls'
import { CustomizeMenu } from './ui/CustomizeMenu'
import { DropZone } from './ui/DropZone'
// Modal classes that the user only reaches on demand (Record button, file
// picker, post-session card) are dynamic-imported in ensureXModal() helpers
// below so their JSX stays out of the initial bundle. The static side keeps
// the type imports for signatures.
import type { ExportSettings } from './ui/ExportModal'
import { THROUGHPUT_KEY, throughputFrom } from './ui/exportSettings'
import { FingerGuide } from './ui/FingerGuide'
import { InstrumentMenu } from './ui/InstrumentMenu'
import { KeyboardRangeBand, KeyboardRangeControl } from './ui/KeyboardRangeControl'
import { KeyboardResizer } from './ui/KeyboardResizer'
import { closeModePopovers } from './ui/modeChrome'
import { overlayRoot } from './ui/overlayRoot'
import { mountPhoneDock } from './ui/PhoneDock'
import { PianoMGuide } from './ui/PianoMGuide'
import type { SessionAction } from './ui/PostSessionModal'
import { PEDAL_HIDDEN, type PedalIndicatorState, pedalIndicatorState } from './ui/pedalIndicator'
import { SongGuideController } from './ui/SongGuide'
import { showError, showSuccess } from './ui/Toast'
import { TrackPanel } from './ui/TrackPanel'
import { installTooltips } from './ui/tooltips'
import { installViewportClassSync } from './ui/utils'
import {
  crossfadeModes,
  enterLiveView,
  isModeCrossfade,
  leaveLiveView,
  prefersReducedMotion,
  releaseViewTransition,
} from './ui/viewTransition'
import { whenIdle } from './whenIdle'

// Total note count across all tracks — the content-size signal attached to
// midi_loaded so we can tie which pieces drive retention. Structurally typed
// to avoid coupling this helper to the MidiFile import.
function countNotes(midi: { tracks: ReadonlyArray<{ notes: ReadonlyArray<unknown> }> }): number {
  return midi.tracks.reduce((n, t) => n + t.notes.length, 0)
}

export class App {
  private clock = new MasterClock()
  private renderer = new PianoRollRenderer()
  private synth = new SynthEngine()
  private inputBus = new InputBus()
  midiInput!: MidiInputManager
  private keyLights!: KeyLights
  keyboardInput!: ComputerKeyboardInput
  private liveNotes = new LiveNoteStore()
  private loopNotes = new LiveNoteStore()
  private liveLooper!: LiveLooper
  private metronome = new Metronome()
  private sessionRec!: SessionRecorder
  private capture!: CaptureFanout
  // Lazy modals: race-safe lazy initialisation via lazyHandle — each is
  // constructed at most once, even under concurrent get() calls.
  private postSessionHandle = lazyHandle(() =>
    import('./ui/PostSessionModal').then(({ PostSessionModal }) => {
      const m = new PostSessionModal(this.overlay)
      m.onAction = (action) => void this.handleSessionAction(action)
      return m
    }),
  )
  private pendingSession: { events: CapturedEvent[]; duration: number } | null = null
  private instrumentMenu!: InstrumentMenu
  private activeMouseNote: number | null = null
  dropzone!: DropZone
  private midiPickerHandle = lazyHandle(() =>
    import('./ui/MidiPickerModal').then(({ MidiPickerModal }) => {
      const m = new MidiPickerModal(this.overlay)
      return m
    }),
  )
  private controls!: Controls
  trackPanel!: TrackPanel
  private exportHandle = lazyHandle(() =>
    import('./ui/ExportModal').then(({ ExportModal }) => {
      const m = new ExportModal(this.overlay, {
        pieceDuration: () => this.store.state.loadedMidi?.duration ?? 0,
        canvasSize: () => this.renderer.canvasSize,
        piece: () => this.store.state.loadedMidi,
        instrumentName: () => t(INSTRUMENTS[this.instrumentIndex]!.nameKey),
        // One real frame at the chosen size/framing, a quarter into the piece
        // so there are notes on screen.
        renderPreview: (settings, maxWidth) => {
          const midi = this.store.state.loadedMidi
          if (!midi) return Promise.resolve(null)
          // Same fixed-logical-stage plan the real export uses, so the
          // preview's proportions match the file the user gets.
          const plan = resolveExportRender(settings.resolution, {
            width: window.innerWidth,
            height: window.innerHeight,
            resolution: this.renderer.canvasSize.resolution,
          })
          return this.renderer.renderPreview({
            width: plan.logicalWidth,
            height: plan.logicalHeight,
            // Layout depends only on the logical size, so render no denser
            // than the thumbnail needs — a 4K preview is a 640px picture.
            resolution: Math.min(plan.resolution, maxWidth / plan.logicalWidth),
            time: midi.duration * 0.25,
            maxWidth,
            ...exportFraming(settings, midi),
          })
        },
      })
      m.onStart = (settings) => void this.startExport(settings)
      m.onCancel = () => this.cancelExport()
      return m
    }),
  )
  // Captured in init() so the lazy ensureXModal() helpers can construct
  // without re-querying the DOM.
  private overlay!: HTMLElement
  private kbdResizer!: KeyboardResizer
  private kbdRange!: KeyboardRangeControl
  private kbdRangeBand!: KeyboardRangeBand
  private pianoMGuide!: PianoMGuide
  private songGuide!: SongGuideController
  // Hardware note-on pitch → the transposed pitch we actually sounded, so
  // note-off releases that pitch even if the range moves while the key is held.
  private mappedMidi = new Map<number, number>()
  private lowerLeft: HTMLElement | null = null
  private chordOverlay!: ChordOverlay
  private customizeMenu!: CustomizeMenu
  // Shared handles passed into subsystems (Controls today, mode controllers and
  // exercises in follow-up tasks). Assembled once in init() from this.clock,
  // this.synth, etc. so the constructor list stays authoritative.
  // Public so `createApp()` can thread `services`/`store` into AppCtx.
  services!: AppServices
  readonly store: AppStore

  constructor(store: AppStore) {
    this.store = store
  }
  // Learn owns enough lifecycle state (hub, runner, overlay layer) that a
  // long-lived instance is cheapest. But constructing it pulls the entire
  // Learn module graph (LearnHub, ExerciseRunner, IntervalsEngine, …) into
  // the bundle, so we defer construction to first use. The mode context is
  // captured at boot so the lazy constructor doesn't need to re-derive it.
  private learnControllerHandle = lazyHandle(() =>
    import('./modes/LearnController').then(({ LearnController }) => {
      const c = new LearnController(this.modeContext)
      return c
    }),
  )
  private modeContext!: ModeContext
  private loadingEl: HTMLElement | null = null
  private currentExporter: VideoExporter | null = null
  // Throttle chord recomputation: only run when at least this many ms have
  // passed since the last call, OR the active-pitch set materially changed.
  private chordLastRunMs = 0
  private chordLastSig = ''
  private chordOverlayOn = false
  private noteLabelsOn = false

  private themeIndex = indexOfId(THEMES, themeStore.load())
  private instrumentIndex = indexOfId(INSTRUMENTS, instrumentStore.load())
  private particleIndex = indexOfId(PARTICLE_STYLES, particleStore.load())
  private audioPrimed = false
  // Analytics one-shot flags. Reset when a new file is loaded so a user
  // who opens MIDI A then MIDI B gets `first_play` events for both.
  private firstPlayLogged = false
  private firstLiveNoteLogged = false
  private firstPedalLogged = false
  // Last state pushed to the top-strip pedal chip; `syncPedalIndicator`
  // recomputes on every clock tick and only touches the UI on a change.
  private pedalShown: PedalIndicatorState = PEDAL_HIDDEN
  private playbackMilestones = new Set<number>()
  // Loop station one-shots, scoped to the page session. We want to know
  // whether users ever reach each step in the loop funnel, not count every
  // state flip — the state machine toggles rapidly during overdub.
  private loopArmedLogged = false
  private loopRecordedLogged = false
  private prevLooperState: LiveLooperState = 'idle'
  // Sustain pedal state managed by LivePerformanceBus — keyboard OR MIDI
  // sources merged with an OR. The bus owns sustained-pitches bookkeeping,
  // repress-release logic, and subscriber fan-out.
  private performanceBus!: LivePerformanceBus
  private onVisibilityChange = (): void => {
    if (document.hidden) this.releaseAllLiveNotes()
  }
  private onWindowBlur = (): void => this.releaseAllLiveNotes()
  private onFirstPointerDown = (): void => this.primeInteractiveAudio()
  private onFirstKeyDown = (): void => this.primeInteractiveAudio()
  // Unsubscribe closures from every Signal.subscribe() in init(). Invoked from
  // dispose() so each Signal's listener set is cleared — otherwise the
  // captured `this` leaks for the lifetime of the surrounding signals.
  private unsubs: Array<() => void> = []

  async init(): Promise<void> {
    // If the previous session died mid-export (OOM, tab kill), its in-flight
    // marker is still in localStorage — surface it as export_interrupted so
    // silent export deaths show up in the funnel.
    const interrupted = consumeInterruptedExport()
    if (interrupted) {
      trackEvent('export_interrupted', {
        stage: interrupted.stage,
        pct: Math.round(interrupted.pct * 100) / 100,
        output: interrupted.output,
        resolution: interrupted.resolution,
        fps: interrupted.fps,
        age_s: Math.max(0, Math.round((Date.now() - interrupted.ts) / 1000)),
        output_sink: interrupted.sink ?? null,
      })
    }

    const canvas = document.querySelector<HTMLCanvasElement>('#pianoroll')!
    const overlay = document.querySelector<HTMLElement>('#ui-overlay')!
    this.overlay = overlay
    const layer = overlayRoot()
    this.unsubs.push(installTooltips())

    // Flip `body.is-touch` / `body.is-narrow` so CSS can adapt (bottom-sheet
    // popovers, touch-friendly hit targets, etc.).
    installViewportClassSync()

    await this.renderer.init(canvas)
    this.renderer.attachClock(this.clock)
    this.renderer.setLiveNoteStore(this.liveNotes)
    this.renderer.setLoopNoteStore(this.loopNotes)
    this.applyKeyboardRange(getKeyboardRange())
    this.unsubs.push(subscribeKeyboardRange((prefs) => this.applyKeyboardRange(prefs)))
    this.unsubs.push(subscribeKeyboardFocus(() => this.applyKeyboardRange(getKeyboardRange())))
    this.applyHandPractice(getHandPractice())
    this.unsubs.push(subscribeHandPractice((prefs) => this.applyHandPractice(prefs)))

    this.midiInput = new MidiInputManager(this.clock)
    this.keyLights = new KeyLights(this.clock)
    this.midiInput.setLightOutput(this.keyLights.settings.value.outputId)
    this.unsubs.push(
      this.keyLights.settings.subscribe((settings) =>
        this.midiInput.setLightOutput(settings.outputId),
      ),
      this.midiInput.midiAccess.subscribe((access) => this.keyLights.setAccess(access)),
      bindPlayKeyLights(this.keyLights, this.store, () => this.synth.getDisabledTrackIds()),
    )
    // Space is the sustain pedal only in Live; Play and Learn own it as the
    // transport / exercise key.
    this.keyboardInput = new ComputerKeyboardInput(
      this.clock,
      () => this.store.state.mode === 'live',
    )

    this.liveLooper = new LiveLooper(
      this.clock,
      {
        onPlaybackNoteOn: (pitch, velocity, ctxTime) => {
          // Audio is sample-accurately scheduled via the AudioContext clock.
          this.synth.scheduleNoteOn(pitch, velocity, ctxTime)
          // Visuals and session capture fire at ~wall time by deferring the
          // work until ctxTime arrives. setTimeout jitter (~1–4 ms) is
          // imperceptible vs. audio, whereas drawing now (up to 150 ms early)
          // would visibly desync the falling notes.
          this.deferToCtxTime(ctxTime, () => {
            this.loopNotes.press(pitch, velocity, this.clock.currentTime)
            this.sessionRec.captureNoteOn(pitch, velocity, this.clock.currentTime)
          })
        },
        onPlaybackNoteOff: (pitch, ctxTime) => {
          this.synth.scheduleNoteOff(pitch, ctxTime)
          this.deferToCtxTime(ctxTime, () => {
            this.loopNotes.release(pitch, this.clock.currentTime)
            this.sessionRec.captureNoteOff(pitch, this.clock.currentTime)
          })
        },
      },
      // Bar-snap when the metronome is running — rounds loop length to the
      // nearest whole bar at the metronome's BPM (4/4, like its click). The
      // looper only runs in Live mode, where the click is the only pulse the
      // player hears; a file that happens to be loaded is not playing and
      // must not define the bar. Off → freeform length.
      (raw) => {
        if (!this.metronome.running.value) return raw
        const secPerBar = (60 / this.metronome.bpm.value) * 4
        const bars = Math.max(1, Math.round(raw / secPerBar))
        return bars * secPerBar
      },
    )

    this.sessionRec = new SessionRecorder(this.clock)

    // Fan-out that routes capture events to both looper and sessionRec in
    // a single call. Eliminates the duplicated call pairs below.
    this.capture = new CaptureFanout(this.liveLooper, this.sessionRec)

    // LivePerformanceBus owns pedal merge (keyboard OR MIDI), sustained-pitch
    // bookkeeping, and subscriber fan-out for live performance events.
    this.performanceBus = createLivePerformanceBus()

    this.services = {
      store: this.store,
      clock: this.clock,
      synth: this.synth,
      metronome: this.metronome,
      renderer: this.renderer,
      input: this.inputBus,
      keyLights: this.keyLights,
    }

    // Wire the LivePerformanceBus fan-out sinks. Audio and visual-key
    // feedback fire unconditionally (every mode). Capture-mode sinks
    // (looper + session + particles) gate on MODE_CAPTURES_LIVE.
    this.unsubs.push(
      this.performanceBus.subscribeNotes(
        // Audio + visual: always fire so every key-press is heard and seen.
        (evt) => {
          this.synth.liveNoteOn(evt.pitch, evt.velocity)
          this.liveNotes.press(evt.pitch, evt.velocity, evt.clockTime)
        },
        (evt) => {
          this.synth.liveNoteOff(evt.pitch)
        },
      ),
      // Capture-mode note-off subscriber: looper + session recorder capture
      // every note-off (including pedal-sustained releases). Mode-gated so
      // Learn-mode practice doesn't pollute recordings.
      this.performanceBus.subscribeNotes(
        () => {},
        (evt) => {
          if (!MODE_CAPTURES_LIVE[this.store.state.mode]) return
          // Synthetic pedal-up uses clockTime -1; SessionRecorder needs wall times.
          const t = evt.clockTime >= 0 ? evt.clockTime : this.clock.currentTime
          this.capture.captureNoteOff(evt.pitch, t)
        },
      ),
    )

    // Dropzone is shared across modes; its callbacks dispatch by the active
    // mode so Learn keeps its MIDI isolated from Play's.
    this.dropzone = new DropZone(
      overlay,
      (file, source) => {
        if (this.store.state.mode === 'learn') {
          void this.ensureLearnController().then((c) => c.loadMidiFromFile(file, source))
        } else if (this.store.state.mode !== 'club') {
          void this.loadMidi(file, source)
        }
      },
      () => this.enterLiveMode(),
      (sampleId) => {
        if (this.store.state.mode === 'learn') {
          void this.ensureLearnController().then((c) => c.loadSample(sampleId))
        } else if (this.store.state.mode !== 'club') {
          void this.loadSample(sampleId)
        }
      },
      () => this.store.setState('mode', 'learn'),
      (recentId) => {
        if (this.store.state.mode === 'learn') {
          void this.ensureLearnController().then((c) => c.loadRecent(recentId))
        } else if (this.store.state.mode !== 'club') {
          void this.loadRecent(recentId)
        }
      },
    )

    this.controls = new Controls({
      container: overlay,
      services: this.services,
      onSeek: (t) => {
        const span = this.practiceSpan()
        const next = span ? Math.min(span.end - 0.001, Math.max(span.start, t)) : t
        if (next !== t) this.clock.seek(next)
        this.synth.seek(next)
        this.liveNotes.reset()
      },
      onZoom: (pps) => this.renderer.setZoom(pps),
      onTranspose: (semitones) => this.applyTranspose(semitones),
      onThemeCycle: () => this.cycleTheme(),
      onMidiConnect: () => void this.connectMidi(),
      onOpenTracks: () => this.trackPanel.toggle(),
      onRecord: () => {
        // First-time vs repeat opens are the same event. Callers that care
        // about the first open can count it themselves.
        track('export_opened', { has_midi: this.store.state.loadedMidi !== null })
        void this.openExportModal()
      },
      onOpenFile: () => this.openFilePicker(),
      onModeRequest: (mode) => this.requestMode(mode),
      onLearnThis: () => this.enterLearnWithCurrentMidi(),
      onHome: () => this.enterHomeMode(),
      onInstrumentCycle: () => this.cycleInstrument(),
      onParticleCycle: () => this.cycleParticleStyle(),
      onLoopToggle: (method) => {
        trackEvent('live_action', { action: 'loop_toggle', method })
        this.liveLooper.toggle()
      },
      onLoopClear: (method) => {
        trackEvent('live_action', { action: 'loop_clear', method })
        const layers = this.liveLooper.layerCount.value
        this.liveLooper.clear()
        if (layers > 0) track('loop_cleared', { layers })
      },
      onLoopSave: () => void this.saveLoopAsMidi(),
      onLoopUndo: (method) => {
        trackEvent('live_action', { action: 'loop_undo', method })
        const before = this.liveLooper.layerCount.value
        this.liveLooper.undo()
        if (before > 0) track('loop_undone', { layers_before: before })
      },
      onMetronomeToggle: (method) => {
        trackEvent('live_action', { action: 'metronome', method })
        this.metronome.toggle()
        trackEvent('metronome_toggled', { on: this.metronome.running.value })
      },
      onMetronomeBpmChange: (bpm) => {
        this.metronome.setBpm(bpm)
        metronomeBpmStore.save(this.metronome.bpm.value)
        trackEventSettled('tempo_changed', { bpm: this.metronome.bpm.value })
      },
      onSessionToggle: (method) => {
        trackEvent('live_action', { action: 'record', method })
        this.toggleSessionRecord()
      },
      onChordToggle: () => this.toggleChordOverlay(),
      onOctaveShift: (delta) => {
        if (delta < 0) this.keyboardInput.shiftOctaveDown()
        else this.keyboardInput.shiftOctaveUp()
      },
    })

    const pushLoop = (): void =>
      this.controls.updateLoopState(this.liveLooper.state.value, this.liveLooper.layerCount.value)
    this.unsubs.push(
      this.liveLooper.state.subscribe((s) => {
        this.trackLoopTransition(s)
        pushLoop()
      }),
      this.liveLooper.layerCount.subscribe(pushLoop),
    )
    pushLoop()

    this.metronome.setBpm(metronomeBpmStore.load())
    const pushMetronome = (): void =>
      this.controls.updateMetronome(this.metronome.running.value, this.metronome.bpm.value)
    this.unsubs.push(
      this.metronome.running.subscribe(pushMetronome),
      this.metronome.bpm.subscribe(pushMetronome),
      this.metronome.beatCount.subscribe((count) => {
        if (count === 0) return
        const isDownbeat = (count - 1) % 4 === 0
        this.controls.pulseMetronomeBeat(isDownbeat)
      }),
    )
    pushMetronome()

    const pushSession = (): void =>
      this.controls.updateSessionRecording(
        this.sessionRec.recording.value,
        this.sessionRec.elapsed.value,
      )
    this.unsubs.push(
      this.sessionRec.recording.subscribe(pushSession),
      this.sessionRec.elapsed.subscribe(pushSession),
      this.liveLooper.progress.subscribe((p) => this.controls.updateLoopProgress(p)),
    )
    pushSession()

    this.trackPanel = new TrackPanel(
      layer,
      this.renderer,
      (id, enabled) => {
        this.synth.setTrackEnabled(id, enabled)
        this.keyLights.setTrackEnabled(id, enabled)
        trackEvent('track_toggled', { enabled })
      },
      () => this.openFilePicker(),
      (id) => !this.synth.getDisabledTrackIds().has(id),
    )
    this.trackPanel.setTrigger(this.controls.tracksButton)

    this.instrumentMenu = new InstrumentMenu(this.controls.instrumentSlot, layer)
    this.instrumentMenu.onSelect = (id) => this.setInstrumentById(id)
    this.unsubs.push(
      this.synth.loadingInstrument.subscribe((id) => {
        this.instrumentMenu.setLoading(id)
        this.controls.setInstrumentLoading(id !== null)
      }),
    )
    this.instrumentMenu.setLoading(this.synth.loadingInstrument.value)
    this.controls.setInstrumentLoading(this.synth.loadingInstrument.value !== null)

    // ExportModal / PostSessionModal / MidiPickerModal are constructed lazily
    // (see ensureXModal helpers further down) — none of them are visible at
    // boot, and keeping them out of the initial chunk shaves ~835 LOC of JSX
    // off the first-paint bundle.

    this.kbdResizer = new KeyboardResizer(
      overlay,
      () => this.renderer.currentKeyboardHeight,
      (px) => this.renderer.setKeyboardHeight(px),
    )
    this.kbdResizer.restoreSaved()
    // Shortcuts card and keyboard-range control share the lower-left corner.
    // One column stacks the range bar above the card so they can't overlap.
    const lowerLeft = document.createElement('div')
    lowerLeft.id = 'lower-left'
    overlay.appendChild(lowerLeft)
    this.lowerLeft = lowerLeft
    const keyHint = overlay.querySelector('#key-hint')
    if (keyHint) lowerLeft.appendChild(keyHint)
    this.kbdRange = new KeyboardRangeControl(lowerLeft, this.store)
    this.kbdRangeBand = new KeyboardRangeBand(overlay, this.store, {
      rect: (start, end) => this.renderer.keyBandRect(start, end),
      pitchAt: (clientX) => this.renderer.pitchFromClientX(clientX),
    })
    this.pianoMGuide = new PianoMGuide(overlay, this.store, this.midiInput, this.keyLights)
    new FingerGuide(overlay, this.clock, () => ({
      midi: this.currentPiece(),
      theme: THEMES[this.themeIndex] ?? THEMES[0]!,
      keyboardHeight: this.renderer.currentKeyboardHeight,
    }))
    this.songGuide = new SongGuideController(overlay, this.store, this.clock, this.synth, (pitch) =>
      this.renderer.keyClientBox(pitch),
    )
    this.unsubs.push(mountPhoneDock(overlay))

    this.chordOverlay = new ChordOverlay(this.controls.chordSlot)
    this.chordOverlayOn = chordOverlayStore.load()
    this.applyChordOverlayVisibility()
    // File mode actively plays a MIDI — the chord chip would just narrate
    // what the user is already hearing without contributing to "play along"
    // affordances. Keep it scoped to live/home where it confirms what the
    // player is sounding.
    this.unsubs.push(
      watch(
        () => this.store.state.mode,
        () => this.applyChordOverlayVisibility(),
      ),
    )

    // Customization popover bundles theme / particles / chord toggle -
    // collapses three topbar pills into a single trigger.
    this.customizeMenu = new CustomizeMenu(
      this.controls.customizeSlot,
      layer,
      THEMES,
      PARTICLE_STYLES,
      {
        onSelectTheme: (idx) => this.setThemeByIndex(idx, 'menu'),
        onSelectParticle: (idx) => this.setParticleByIndex(idx, 'menu'),
        onToggleChord: () => this.toggleChordOverlay(),
        onToggleNoteLabels: () => this.toggleNoteLabels(),
        // Locale change is rare, and almost every part of the UI was built
        // with the previous locale baked in via template literals. Reload
        // is the simplest correct path: persistence happens in setLocale,
        // boot picks it up, the next paint is fully translated. No stale
        // strings, no in-place re-render machinery to maintain.
        onSelectLocale: (code) => {
          void setLocale(code).then(() => window.location.reload())
        },
        volume: () => this.store.state.volume,
        onVolume: (value) => this.store.setState('volume', value),
        rollSpeed: () => 200 / Math.max(40, this.renderer.currentPixelsPerSecond),
        onRollSpeed: (seconds) => this.renderer.setZoom(200 / Math.max(0.5, seconds)),
        metroOn: () => this.metronome.running.value,
        onMetro: () => this.metronome.toggle(),
      },
      { lights: this.keyLights, midiInput: this.midiInput },
    )
    this.customizeMenu.setChord(this.chordOverlayOn)
    const onPaint = (): void => {
      const theme = THEMES[this.themeIndex]
      if (theme) this.renderer.setTheme(theme)
    }
    window.addEventListener('midee-paint', onPaint)
    this.unsubs.push(() => window.removeEventListener('midee-paint', onPaint))

    const bootLook = primeSceneLook(THEMES[this.themeIndex]?.id ?? 'golden-hour')
    if (bootLook) this.applyLookParticle(bootLook.particle)
    this.noteLabelsOn = noteLabelsStore.load()
    this.renderer.setNoteLabels(this.noteLabelsOn)
    this.customizeMenu.setNoteLabels(this.noteLabelsOn)

    this.applyTheme(THEMES[this.themeIndex]!)
    this.applyInstrument()
    this.applyParticleStyle()

    // Idle-time warmups. None of these affect first paint — they trade
    // background bandwidth for "feels instant" on first-click flows. All
    // share the default deadline; on a typical browser they fire in the
    // same idle frame ~150-300 ms after boot, kicking off network fetches
    // in parallel.
    //   • synth piano samples → first-note latency
    //   • @tonejs/midi → sample-card click + record-export
    //   • modal chunks → first export / file-picker / post-session click
    //   • LearnController (only when Learn is enabled) → first Learn entry
    whenIdle(() => this.synth.preloadDefault())
    whenIdle(() => void import('@tonejs/midi'))
    // Chunk-only prefetch: failures are harmless (the click path goes through
    // lazyHandle, which retries or reloads a stale tab), so swallow them
    // rather than surfacing unhandled rejections.
    const prefetch = (p: Promise<unknown>) => p.catch(() => {})
    whenIdle(() => {
      prefetch(import('./ui/ExportModal'))
      prefetch(import('./ui/PostSessionModal'))
      prefetch(import('./ui/MidiPickerModal'))
    })
    whenIdle(() => prefetch(import('./modes/LearnController')))
    // Other sessions' stale OPFS export files (killed tabs, old downloads).
    // Never rejects; a no-op where OPFS export isn't available.
    whenIdle(() => void sweepExportFiles())

    this.controls.updateMidiStatus(this.midiInput.status.value, '')
    this.dropzone.updateMidiStatus(this.midiInput.status.value, '')

    this.unsubs.push(
      this.clock.subscribe((t) => {
        // Export drives this same clock via seek() at frame cadence — those
        // emissions are the encoder sweeping the timeline, not the user
        // watching. Without this gate a load→export flow logs the 30/60/120s
        // milestones (and the playback_30s activation) for a piece nobody
        // played back.
        if (this.store.state.status === 'exporting') return
        this.syncPedalIndicator(t)
        // Engagement milestones are mode-agnostic (watched ≥30s counts as
        // a real user regardless of where the clock was ticking).
        for (const m of [30, 60, 120]) {
          if (t >= m && !this.playbackMilestones.has(m)) {
            this.playbackMilestones.add(m)
            track('playback_milestone', { seconds: m, mode: this.store.state.mode })
            if (m === 30) trackActivation('playback_30s')
          }
        }
        this.maybeUpdateChordOverlay(t)
        this.wrapPracticeLoop(t)
      }),
    )
    this.unsubs.push(
      watch(
        () => this.store.state.status,
        (status) => {
          // Drives the synth for Play/Live only. Learn runs its own status
          // signal on `LearnState` and drives the synth from `LearnController`
          // so the two modes never race for control of the scheduler.
          const mode = this.store.state.mode
          if (mode === 'play' && status === 'playing') {
            if (this.beginPracticeCountIn()) return
            setPhase(practicePick()?.active ? 'playing' : 'idle')
            void this.synth.play(this.clock.currentTime)
            if (!this.firstPlayLogged) {
              this.firstPlayLogged = true
              const midi = this.store.state.loadedMidi
              track('first_play', {
                mode,
                duration_s: midi ? Math.round(midi.duration) : null,
              })
            }
          } else if (status === 'paused') {
            this.synth.pause()
            if (mode === 'live') {
              this.liveNotes.releaseAll(this.clock.currentTime)
              this.synth.liveReleaseAll()
            }
          }
        },
      ),
      watch(
        () => this.store.state.volume,
        (v) => this.synth.setVolume(v),
      ),
      // Pedal chip: a mode switch or a new piece changes which holds apply;
      // the player's own pedal fires straight from the bus. Time-driven
      // changes ride the clock tick above.
      watch(
        () => [this.store.state.mode, this.store.state.loadedMidi] as const,
        () => this.syncPedalIndicator(),
      ),
      this.performanceBus.subscribePedal(() => this.syncPedalIndicator()),
      watch(
        () => this.store.state.speed,
        (s) => {
          this.clock.speed = s
          this.synth.setSpeed(s)
        },
      ),
    )

    // ── Live input wiring (MIDI device + computer keyboard) ───────────────
    // Each source re-publishes into the shared InputBus so downstream
    // consumers (the live-note handler here, and later exercise runners)
    // see one fan-out point instead of three. Pedal sources are kept
    // per-source because the bus merges them with an OR.
    this.unsubs.push(
      this.midiInput.noteOn.subscribe((evt) => {
        if (!evt) return
        noticePianoMNote(evt.pitch)
        this.inputBus.emitNoteOn({ ...evt, pitch: this.takeMidiPitch(evt.pitch, true) }, 'midi')
      }),
      this.midiInput.noteOff.subscribe((evt) => {
        if (!evt) return
        this.inputBus.emitNoteOff({ ...evt, pitch: this.takeMidiPitch(evt.pitch, false) }, 'midi')
      }),
      this.midiInput.pedal.subscribe((down) => {
        this.inputBus.emitPedal(down, 'midi')
        if (down) {
          this.performanceBus.routePedalDown('midi')
          if (!this.firstPedalLogged) {
            this.firstPedalLogged = true
            track('pedal_used', { source: 'midi' })
          }
        } else {
          this.performanceBus.routePedalUp('midi')
        }
      }),
      this.keyboardInput.noteOn.subscribe((evt) => {
        if (evt) this.inputBus.emitNoteOn(evt, 'keyboard')
      }),
      this.keyboardInput.noteOff.subscribe((evt) => {
        if (evt) this.inputBus.emitNoteOff(evt, 'keyboard')
      }),
      this.keyboardInput.pedal.subscribe((down) => {
        this.inputBus.emitPedal(down, 'keyboard')
        if (down) {
          this.performanceBus.routePedalDown('keyboard')
          if (!this.firstPedalLogged) {
            this.firstPedalLogged = true
            track('pedal_used', { source: 'keyboard' })
          }
        } else {
          this.performanceBus.routePedalUp('keyboard')
        }
      }),
      this.keyboardInput.octave.subscribe((o) => this.controls.updateOctave(o)),
      this.inputBus.noteOn.subscribe((evt) => {
        if (evt) this.handleLiveNoteOn(evt)
      }),
      this.inputBus.noteOff.subscribe((evt) => {
        if (evt) this.handleLiveNoteOff(evt)
      }),
    )

    // Mouse/touch on the on-screen keyboard — down to press, move to slide
    // between keys (glissando), up/cancel/leave to release.
    canvas.addEventListener('pointerdown', this.onCanvasPointerDown)
    canvas.addEventListener('pointermove', this.onCanvasPointerMove)
    canvas.addEventListener('pointerup', this.onCanvasPointerUp)
    canvas.addEventListener('pointercancel', this.onCanvasPointerUp)
    canvas.addEventListener('pointerleave', this.onCanvasPointerUp)

    // Update MIDI button whenever either status or device name changes.
    // Reading the *other* signal's current value avoids a stale-name flash.
    this.unsubs.push(
      this.midiInput.status.subscribe((status) => {
        this.controls.updateMidiStatus(status, this.midiInput.deviceName.value)
        this.dropzone.updateMidiStatus(status, this.midiInput.deviceName.value)
        this.syncPedalIndicator()
        if (status === 'connected') {
          // Vendor enum instead of raw device name — cardinality-friendly and
          // avoids leaking user-customised device labels.
          track('midi_device_connected', {
            vendor: categorizeMidiDevice(this.midiInput.deviceName.value),
          })
        }
      }),
      this.midiInput.deviceName.subscribe((name) => {
        this.controls.updateMidiStatus(this.midiInput.status.value, name)
        this.dropzone.updateMidiStatus(this.midiInput.status.value, name)
      }),
    )

    // Release all held notes when the page loses focus (prevents stuck notes)
    document.addEventListener('visibilitychange', this.onVisibilityChange)
    window.addEventListener('blur', this.onWindowBlur)
    window.addEventListener('pointerdown', this.onFirstPointerDown, { passive: true })
    window.addEventListener('keydown', this.onFirstKeyDown, { passive: true })

    this.modeContext = {
      services: this.services,
      overlay,
      trackPanel: this.trackPanel,
      dropzone: this.dropzone,
      keyboardInput: this.keyboardInput,
      midiInput: this.midiInput,
      resetInteractionState: () => this.resetInteractionState(),
      openFilePicker: () => this.openFilePicker(),
      primeInteractiveAudio: () => this.primeInteractiveAudio(),
      setLearnFileName: (name) => {
        this.controls.updateLearnFileName(name)
        // Learn's piece lives on LearnState, outside the store watch below.
        this.syncPedalIndicator()
      },
      takePendingLearnAddress: () => this.takePendingLearnAddress(),
      onLearnAddress: (id) => this.onLearnAddress(id),
      onLearnMiss: (id) => this.onLearnMiss(id),
    }

    // Start in home. <HomeMode/>'s onMount handles the side effects.
    // A deep link to /play, /live, or /learn replaces that before Solid paints.
    this.services.store.enterHome()
    this.installModeRoutes()
    void this.autoConnectMidi()
  }

  // The address bar follows the mode. Popstate applies the URL without
  // pushing a second entry on top of the one the browser just restored.
  // The first write of a deep link replaces; later clicks push.
  private urlQuiet = false
  private urlReplace = false
  private routeToken = 0
  private practiceGen = 0
  private practiceWrapping = false
  private watchedMode: AppMode = 'home'
  // Play and Learn remember their own piece so a header switch does not
  // copy one mode's song onto the other's URL, and coming back does not
  // fetch it again.
  private playSong: string | null = null
  private learnSong: string | null = null
  private pendingLearnAddress: string | null = null

  private installModeRoutes(): void {
    const boot = bootRoute(location.pathname, location.search, location.hash, readStarted())
    const here = `${normalizePath(location.pathname)}${location.search}${location.hash}`
    if (boot.replace && boot.replace !== here) {
      const mode = boot.route.kind === 'mode' ? boot.route.mode : 'home'
      history.replaceState({ mode }, '', boot.replace)
    }
    this.unsubs.push(
      watch(
        () => this.store.state.mode,
        (mode) => {
          const prev = this.watchedMode
          this.watchedMode = mode
          // Leaving Learn drops its address. The history entry still has it,
          // so Back loads that piece again instead of the hub.
          if (prev === 'learn' && mode !== 'learn') this.learnSong = null
          this.writeModeUrl(mode)
        },
      ),
    )
    window.addEventListener('popstate', this.onModePopState)
    this.unsubs.push(() => window.removeEventListener('popstate', this.onModePopState))
    this.urlReplace = true
    this.bindPracticeActions()
    this.openInitialRoute(boot.route)
  }

  private openInitialRoute(route: LandingRoute): void {
    if (route.kind === 'deadmau5') {
      this.routeToken++
      void this.openDeadmau5(route)
      return
    }
    if (route.kind === 'hero' || route.kind === 'home') {
      this.urlReplace = false
      return
    }
    if (route.mode === 'live') {
      this.requestMode('live', true)
      this.urlReplace = false
      return
    }
    if (route.mode === 'club') {
      this.requestMode('club', true)
      this.urlReplace = false
      return
    }
    if (route.mode === 'learn') {
      this.deliverLearn(route.song, true)
      if (!route.song) this.urlReplace = false
      return
    }
    const seq = ++this.routeToken
    // Home has to mount and show the song grid before the piece arrives,
    // so the card-to-roll transition still runs on a deep link.
    requestAnimationFrame(() => {
      void this.settlePlayAddress(route.song, seq)
    })
  }

  private writeModeUrl(mode: AppMode): void {
    if (this.urlQuiet) return
    const path = normalizePath(location.pathname)
    if (mode === 'home' && (path === '/' || path === '/welcome')) return
    if ((mode === 'home' || mode === 'live' || mode === 'club') && practicePick()?.active) {
      this.clearPractice()
    }
    const song = mode === 'play' ? this.playSong : mode === 'learn' ? this.learnSong : null
    const pick = practicePick()
    const next =
      (mode === 'play' || mode === 'learn') && pick?.active
        ? deadmau5Href(
            pick.ids.join(','),
            `${pick.startBar}-${pick.endBar}`,
            location.search,
            location.hash,
          )
        : modeHref(mode, song, location.search, location.hash)
    const current = `${path}${location.search}${location.hash}`
    if (current === next) return
    // A history write during an active view transition throws and cancels
    // the mode change that was about to run. Skip the old transition first.
    releaseViewTransition()
    const state = { mode }
    try {
      if (this.urlReplace) history.replaceState(state, '', next)
      else history.pushState(state, '', next)
    } catch {
      requestAnimationFrame(() => {
        if (this.urlQuiet || this.store.state.mode !== mode) return
        const now = `${normalizePath(location.pathname)}${location.search}${location.hash}`
        if (now === next) return
        try {
          if (this.urlReplace) history.replaceState(state, '', next)
          else history.pushState(state, '', next)
        } catch {
          // The surface is already on this mode. The next move republishes.
        }
      })
    }
    notifyRoute()
  }

  private bindPracticeActions(): void {
    bindDeadmau5({
      openPicker: () => this.showPracticePicker(),
      playIds: (ids) => {
        const pick = pickFromIds(ids)
        if (pick) this.armPractice(pick, true)
      },
      toggleId: (id) => {
        const ids = selectionAfterClick(practicePick()?.ids ?? [], id)
        const pick = pickFromIds(ids)
        if (pick) this.armPractice(pick, true)
      },
      setBars: (startBar, endBar) => this.armPractice(pickForBars(startBar, endBar), false),
      enterLearn: () => this.enterLearnPractice(),
    })
  }

  private practiceSpan(): { start: number; end: number } | null {
    const pick = practicePick()
    if (!pick?.active) return null
    return practiceTimes(pick)
  }

  private publishPractice(section: string | null, bars: string | null): void {
    const next = deadmau5Href(section, bars, location.search, location.hash)
    const current = `${normalizePath(location.pathname)}${location.search}${location.hash}`
    if (current !== next) {
      releaseViewTransition()
      const state = { mode: this.store.state.mode }
      try {
        if (this.urlReplace) history.replaceState(state, '', next)
        else history.pushState(state, '', next)
      } catch {
        // The next section click publishes again.
      }
    }
    notifyRoute()
  }

  private armPractice(pick: PracticePick, countIn: boolean): void {
    this.practiceGen++
    const next = { ...pick, active: true }
    setPractice(next)
    setPasses(1)
    rememberDeadmau5(next)
    const mode = this.store.state.mode
    if (countIn && mode !== 'learn') armCountIn()
    else disarmCountIn()
    this.publishPractice(next.ids.join(','), `${next.startBar}-${next.endBar}`)
    const span = practiceTimes(next)
    if (mode === 'learn') {
      this.synth.setPracticeLoop(span, false)
      return
    }
    this.synth.setPracticeLoop(span, true)
    if (this.playSong === STROBE_SAMPLE_ID && this.store.state.loadedMidi && mode === 'play') {
      this.clock.seek(span.start)
      this.kickPractice()
      return
    }
    void this.loadSample(STROBE_SAMPLE_ID, this.routeToken)
  }

  private showPracticePicker(): void {
    this.clearPractice()
    this.synth.pause()
    this.clock.pause()
    if (this.store.state.status === 'playing') this.store.setState('status', 'paused')
    this.publishPractice(null, null)
  }

  private clearPractice(): void {
    this.practiceGen++
    disarmCountIn()
    this.synth.setPracticeLoop(null, false)
    setPractice(null)
    setPhase('idle')
  }

  private kickPractice(): void {
    if (!this.practiceSpan()) return
    if (this.clock.audioSuspended) {
      if (this.store.state.status === 'playing') this.store.setState('status', 'paused')
      return
    }
    if (this.store.state.status === 'playing') this.store.setState('status', 'paused')
    this.store.setState('status', 'playing')
  }

  // The first pass of a section waits for one bar of clicks. Later passes
  // and a pause/resume skip it. Returns true when this play was postponed.
  private beginPracticeCountIn(): boolean {
    if (!practicePick()?.active || !takeCountIn()) return false
    const bpm = (this.store.state.loadedMidi?.bpm ?? 120) * (this.clock.speed || 1)
    this.clock.pause()
    this.store.setState('status', 'paused')
    setPhase('count-in')
    const gen = ++this.practiceGen
    void this.metronome.countIn(4, bpm).then(() => {
      if (gen !== this.practiceGen) return
      if (!practicePick()?.active || this.store.state.mode !== 'play') return
      const span = this.practiceSpan()
      if (!span) return
      this.clock.seek(span.start)
      setPhase('playing')
      this.clock.play()
      this.store.setState('status', 'playing')
    })
    return true
  }

  private wrapPracticeLoop(t: number): void {
    if (this.practiceWrapping) return
    const span = this.practiceSpan()
    if (!span) return
    if (this.store.state.mode !== 'play' || this.store.state.status !== 'playing') return
    if (t < span.end - 0.01) return
    this.practiceWrapping = true
    bumpPracticePass()
    this.clock.seek(span.start)
    this.practiceWrapping = false
  }

  private enterLearnPractice(): void {
    const span = this.practiceSpan()
    const midi = this.store.state.loadedMidi
    if (!span || !midi) return
    this.synth.setPracticeLoop(span, false)
    this.synth.pause()
    this.clock.pause()
    armCountIn()
    setPasses(1)
    this.enterLearnWithCurrentMidi()
  }

  private async openDeadmau5(route: Deadmau5Route): Promise<void> {
    const seq = this.routeToken
    try {
      const pick = resolvePractice(route.section, route.bars)
      if (!pick) {
        this.showPracticePicker()
        return
      }
      if (seq !== this.routeToken) return
      this.armPractice({ ...pick, active: true }, true)
    } finally {
      if (seq === this.routeToken) this.urlReplace = false
    }
  }

  private onModePopState = (): void => {
    // Drop an in-flight deep link so it cannot land on top of the entry
    // the browser just restored.
    this.routeToken++
    this.urlQuiet = true
    this.urlReplace = true
    try {
      this.applyLocationMode()
    } finally {
      queueMicrotask(() => {
        this.urlQuiet = false
      })
    }
  }

  private applyLocationMode(): void {
    const route = parseRoute(location.pathname, location.search, readStarted())
    if (route.kind === 'deadmau5') {
      void this.openDeadmau5(route)
      return
    }
    if (practicePick()?.active) this.clearPractice()
    if (route.kind === 'hero' || route.kind === 'home') {
      if (this.store.state.mode !== 'home') this.enterHomeMode()
      this.urlReplace = false
      return
    }
    if (route.mode === 'learn') {
      if (route.song === this.learnSong && this.store.state.mode === 'learn') {
        this.urlReplace = false
        return
      }
      this.deliverLearn(route.song, true)
      if (!route.song) this.urlReplace = false
      return
    }
    if (route.mode === 'live') {
      if (this.store.state.mode !== 'live') this.requestMode('live', true)
      this.urlReplace = false
      return
    }
    if (route.mode === 'club') {
      if (this.store.state.mode !== 'club') this.requestMode('club', true)
      this.urlReplace = false
      return
    }
    void this.settlePlayAddress(route.song, this.routeToken)
  }

  // `/play` with no sample uses the last sample, then the newest recent
  // file, then the picker. A bad id skips the recent file and uses the
  // last sample or the picker.
  private async settlePlayAddress(song: string | null, seq: number): Promise<void> {
    try {
      if (seq !== this.routeToken) return
      const known = song && getSample(song) ? song : null
      if (known) {
        await this.loadSample(known, seq)
        return
      }
      const last = readLastSong()
      const fallback = last && getSample(last) ? last : null
      if (fallback && fallback !== song) {
        await this.loadSample(fallback, seq)
        return
      }
      if (!song) {
        const recents = await listRecents()
        if (seq !== this.routeToken) return
        const recent = recents[0]
        if (recent) {
          const opened = await this.loadRecent(recent.id, seq)
          if (opened || seq !== this.routeToken) return
        }
      }
      if (seq !== this.routeToken) return
      this.playSong = null
      if (this.store.state.mode !== 'play') this.requestMode('play', true)
      else this.writeModeUrl('play')
    } finally {
      if (seq === this.routeToken) this.urlReplace = false
    }
  }

  private deliverLearn(song: string | null, fromHistory: boolean): void {
    this.learnSong = song
    const open = this.learnControllerHandle.peek()
    if (open?.isOpen()) {
      if (song) open.applyAddress(song)
      else open.closeActiveExercise('abandoned')
      return
    }
    this.pendingLearnAddress = song
    if (this.store.state.mode !== 'learn') {
      this.renderer.setVisible(false)
      this.requestMode('learn', fromHistory)
    }
  }

  private takePendingLearnAddress(): string | null {
    const id = this.pendingLearnAddress
    this.pendingLearnAddress = null
    return id
  }

  private onLearnAddress(id: string | null): void {
    this.learnSong = id
    if (id && getSample(id)) rememberLastSong(id)
    this.writeModeUrl(this.store.state.mode)
    this.urlReplace = false
  }

  private onLearnMiss(id: string): void {
    const last = readLastSong()
    const open = this.learnControllerHandle.peek()
    if (last && last !== id && getSample(last) && open?.applyAddress(last)) return
    this.learnSong = null
    this.pendingLearnAddress = null
    this.writeModeUrl(this.store.state.mode)
    this.urlReplace = false
  }

  private releaseAllLiveNotes(): void {
    const now = this.clock.currentTime
    this.liveNotes.releaseAll(now)
    this.synth.liveReleaseAll()
    // Emergency reset: clear all pedal state and release sustained pitches
    // so the bus doesn't think the pedal is still held when the user returns.
    this.performanceBus.forceReleaseAll(now)
  }

  // Called whenever a new MIDI is loaded so the telemetry flags scoped to
  // "this piece" fire for the next one too. `first_play` re-arms, playback
  // milestones reset so 30/60/120s fire again for the new file.
  private resetPlaybackTelemetry(): void {
    this.firstPlayLogged = false
    this.playbackMilestones.clear()
  }

  // Loop funnel: fire once-per-session on `armed` and first `playing`, and
  // fire `loop_layer_added` every time an overdub passes commits as a new
  // layer (overdubbing → playing). Skipping transitions that just return to
  // `idle` keeps the event stream tied to user intent, not UI housekeeping.
  private trackLoopTransition(next: LiveLooperState): void {
    const prev = this.prevLooperState
    this.prevLooperState = next
    if (!this.loopArmedLogged && (next === 'armed' || next === 'recording')) {
      this.loopArmedLogged = true
      track('loop_armed')
    }
    if (!this.loopRecordedLogged && next === 'playing' && prev === 'recording') {
      this.loopRecordedLogged = true
      track('loop_recorded', { layers: this.liveLooper.layerCount.value })
    }
    if (next === 'playing' && prev === 'overdubbing') {
      track('loop_layer_added', { layers: this.liveLooper.layerCount.value })
    }
  }

  private handleLiveNoteOn(evt: BusNoteEvent): void {
    if (this.store.state.status === 'exporting') return
    markStarted()
    const mode = this.store.state.mode
    const captures = MODE_CAPTURES_LIVE[mode]
    if (mode === 'home') this.enterLiveMode(false)

    if (!this.firstLiveNoteLogged) {
      this.firstLiveNoteLogged = true
      track('first_live_note', { source: evt.source })
      trackActivation('live_note')
    }

    // A controller's octave buttons move which MIDI notes it sends. When
    // follow is on, a note outside the window slides the window onto it
    // before the key lights up, so the roll matches the hardware.
    if (evt.source === 'midi') this.maybeFollowKeyboardRange(evt.pitch)

    // Route through the bus: repress-release (note-off sinks, then on),
    // sustained-pitches bookkeeping, and note-on fan-out to audio+visual sinks.
    // Capture uses the bus's note-off path only — no duplicate captureNoteOff
    // here (routeNoteOn already fans off to subscribers).
    this.performanceBus.routeNoteOn(evt)
    finishRangeAdjust()

    // Looper + session captures are live-performance concerns — practice
    // key-presses (Learn) should not pollute a saved session recording.
    if (captures) {
      this.renderer.burstParticleAt(evt.pitch, evt.velocity)
      this.capture.captureNoteOn(evt.pitch, evt.velocity, evt.clockTime)
    }

    // Live mode's "tap a note to start the session" shortcut.
    if (mode === 'live') {
      const s = this.store.state.status
      if (s === 'idle' || s === 'ready' || s === 'paused') {
        this.clock.play()
        this.store.setState('status', 'playing')
      }
    }
  }

  private applyKeyboardRange(range: KeyboardRangePrefs): void {
    // The logical piano stays 88 keys. Focus only changes which of them are
    // on screen. Fit-to-range is read while drawing, so a window move
    // repaints note positions even when the highlight's endpoints did not change.
    const view = focusPitchWindow(range, keyboardFocusEnabled())
    this.renderer.aimPitchRange(view.min, view.max)
    this.renderer.setPlayableRange(range.start, range.start + range.size - 1)
    this.renderer.refreshPlacement()
    this.refreshSoundingPitches()
  }

  private applyHandPractice(prefs: {
    hand: 'left' | 'right' | 'both'
    otherHandAudible: boolean
  }): void {
    this.renderer.refreshPlacement()
    this.synth.setHandGate(prefs.hand, prefs.otherHandAudible)
  }

  // Folded pitches are baked into the scheduled Part. A live window move has
  // to rebuild that Part while playback is running, and drop the pause-resume
  // shortcut so the next play doesn't reuse the old pitches.
  private refreshSoundingPitches(): void {
    this.synth.invalidateScheduledPitches()
    const mode = this.store.state.mode
    const learnPlaying =
      mode === 'learn' && this.learnControllerHandle.peek()?.learnState.state.status === 'playing'
    const playPlaying = mode === 'play' && this.store.state.status === 'playing'
    if (playPlaying || learnPlaying) this.synth.seek(this.clock.currentTime)
  }

  // Transpose a hardware note so the controller's lowest key plays the
  // window's lowest key. Uncalibrated Piano M spans (24, 48, 72) and 25-key
  // windows assume middle C.
  // Note-off uses the pitch chosen at note-on.
  private takeMidiPitch(raw: number, down: boolean): number {
    if (!down) {
      const held = this.mappedMidi.get(raw)
      this.mappedMidi.delete(raw)
      if (held !== undefined) return held
      return mapControllerPitch(raw, getKeyboardRange())
    }
    const before = getKeyboardRange()
    const adopted = adoptControllerNote(raw, before, isControllerCalibrateArmed())
    if (!adopted.calibrating) setControllerCalibrateArmed(false)
    if (
      adopted.controllerLow !== before.controllerLow ||
      adopted.calibrated !== before.calibrated
    ) {
      setKeyboardRange({ controllerLow: adopted.controllerLow, calibrated: adopted.calibrated })
    }
    this.mappedMidi.set(raw, adopted.mapped)
    return adopted.mapped
  }

  private maybeFollowKeyboardRange(pitch: number): void {
    const prefs = getKeyboardRange()
    // Once the controller maps onto the window, notes outside it are an
    // octave shift (handled in takeMidiPitch), not a request to move the window.
    if (!prefs.followMidi || prefs.controllerLow != null) return
    const next = shiftRangeToInclude(prefs, pitch)
    if (next.start === prefs.start) return
    setKeyboardRange({ start: next.start })
  }

  private handleLiveNoteOff(evt: BusNoteEvent): void {
    const mode = this.store.state.mode
    if (mode === 'home') return

    // Visual key-up always fires — the roll reflects hand motion even while
    // audio keeps ringing under the pedal.
    this.liveNotes.release(evt.pitch, evt.clockTime)

    // Route through the bus. When pedal is down the bus bookmarks the pitch;
    // when pedal lifts, bus subscribers fire for audio+visual release and
    // captures. When pedal is not down, subscribers fire immediately.
    this.performanceBus.routeNoteOff(evt)
  }

  private onCanvasPointerDown = (e: PointerEvent): void => {
    if (this.store.state.status === 'exporting') return
    const pitch = this.renderer.pitchAtClientPoint(e.clientX, e.clientY)
    if (pitch === null) return

    this.primeInteractiveAudio()
    if (this.store.state.mode === 'home') this.enterLiveMode(false)
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    e.preventDefault()

    if (this.activeMouseNote !== null) {
      this.inputBus.emitNoteOff(
        { pitch: this.activeMouseNote, velocity: 0, clockTime: this.clock.currentTime },
        'touch',
      )
    }
    this.activeMouseNote = pitch
    this.inputBus.emitNoteOn({ pitch, velocity: 0.8, clockTime: this.clock.currentTime }, 'touch')
  }

  private onCanvasPointerMove = (e: PointerEvent): void => {
    // Only react while the user is actively pressing — this is the glissando
    // path, not a hover state.
    if (this.activeMouseNote === null) return
    if (this.store.state.status === 'exporting') return
    const pitch = this.renderer.pitchAtClientPoint(e.clientX, e.clientY)
    if (pitch === null || pitch === this.activeMouseNote) return
    const prev = this.activeMouseNote
    this.activeMouseNote = pitch
    this.inputBus.emitNoteOff(
      { pitch: prev, velocity: 0, clockTime: this.clock.currentTime },
      'touch',
    )
    this.inputBus.emitNoteOn({ pitch, velocity: 0.8, clockTime: this.clock.currentTime }, 'touch')
  }

  private onCanvasPointerUp = (): void => {
    if (this.activeMouseNote === null) return
    const pitch = this.activeMouseNote
    this.activeMouseNote = null
    this.inputBus.emitNoteOff({ pitch, velocity: 0, clockTime: this.clock.currentTime }, 'touch')
  }

  private async connectMidi(): Promise<void> {
    this.primeInteractiveAudio()
    // Once a user denies the prompt, browsers remember the choice and
    // `requestMIDIAccess()` resolves silently — clicking the button again
    // does nothing visible. Detect that case and surface a help message
    // so the user knows they need to reset the permission via the browser
    // (lock icon → Site settings → MIDI devices → Allow).
    const wasBlocked = this.midiInput.status.value === 'blocked'
    track('midi_permission_requested', { was_blocked: wasBlocked })
    const ok = await this.midiInput.requestAccess()
    if (ok) {
      track('midi_permission_granted')
      return
    }
    if (this.midiInput.status.value === 'blocked') {
      track('midi_permission_denied', { was_blocked: wasBlocked })
      const msg = wasBlocked ? t('error.midi.permissionBlocked') : t('error.midi.permissionDenied')
      this.showError(msg)
    }
  }

  private async autoConnectMidi(): Promise<void> {
    await this.midiInput.requestAccess({ silent: true })
  }

  // Recomputes the top-strip pedal chip from whatever can hold the pedal right
  // now — the current mode's piece at `time`, and the player's own pedal —
  // and pushes it only when it changed. Cheap enough for every clock tick:
  // one binary search over the piece's holds.
  private currentPiece(): MidiFile | null {
    const mode = this.store.state.mode
    if (mode === 'play') return this.store.state.loadedMidi
    if (mode === 'learn')
      return this.learnControllerHandle.peek()?.learnState.state.loadedMidi ?? null
    return null
  }

  private syncPedalIndicator(time = this.clock.currentTime): void {
    const piece = this.currentPiece()
    const next = pedalIndicatorState({
      pieceHolds: piece?.pedal,
      time,
      liveDown: this.performanceBus.pedalDown,
      midiConnected: this.midiInput.status.value === 'connected',
      // The bus fires before `firstPedalLogged` is set on the very first
      // press; read the live state too so that press shows the chip.
      liveEverUsed: this.firstPedalLogged || this.performanceBus.pedalDown,
    })
    if (next.visible === this.pedalShown.visible && next.down === this.pedalShown.down) return
    this.pedalShown = next
    this.controls.updatePedal(next)
  }

  // Transpose re-derives `loadedMidi` from `sourceMidi` and pushes the result
  // down the same three paths a load uses — renderer, synth, scheduler. The
  // renderer half is free: `store.setTranspose` writes a NEW loadedMidi object,
  // which re-fires <PlayMode/>'s effect (renderer.loadMidi + trackPanel.render)
  // synchronously before this method continues.
  //
  // One thing a load resets and a transpose must not: the muted tracks
  // (`synth.load` clears them, `renderer.loadMidi` re-shows every track), so
  // the mute set is restored right after.
  private applyTranspose(semitones: number): void {
    if (this.store.state.mode !== 'play' || this.store.state.sourceMidi === null) return
    const before = this.store.state.transpose
    const next = this.store.setTranspose(semitones)
    if (next === before) return
    trackEventSettled('transpose_changed', { semitones: next })

    const midi = this.store.state.loadedMidi
    if (!midi) return
    const muted = [...this.synth.getDisabledTrackIds()]
    this.synth.load(midi).catch((err) => console.error('SynthEngine.load failed:', err))
    for (const id of muted) {
      this.synth.setTrackEnabled(id, false)
      this.renderer.setTrackVisible(id, false)
    }
    // Rebuilds the Tone.Part from the new pitches. If the transport is running
    // it restarts at the same instant, so a transpose mid-playback is seamless;
    // if it isn't, this just drops the stale schedule.
    this.synth.seek(this.clock.currentTime)
    this.liveNotes.reset()
  }

  private async loadMidi(file: File, source: 'drag' | 'picker' = 'picker'): Promise<void> {
    const seq = ++this.routeToken
    const previousMode = this.store.state.mode
    const previousMidi = this.store.state.loadedMidi
    const previousSong = this.playSong
    this.playSong = null
    this.resetInteractionState()
    this.store.beginPlayLoad()
    this.renderer.clearMidi()
    this.showLoading()

    try {
      const { midi, stats } = await parseMidiFileWithStats(file)
      trackEvent('midi_parse_quality', {
        target: 'play',
        out_of_range_notes: stats.outOfRangeNotes,
        has_sustain_pedal: stats.hasSustainPedal,
        tempo_events: stats.tempoEvents,
      })
      if (seq !== this.routeToken) return
      // completePlayLoad flips mode to 'play'; <PlayMode/>'s effect then
      // drives renderer.loadMidi, trackPanel.render, document.title, and
      // dropzone.hide off the new loadedMidi.
      this.store.completePlayLoad(midi)
      this.writeModeUrl('play')
      markStarted()
      this.synth.load(midi).catch((err) => {
        console.error('SynthEngine.load failed:', err)
        // Visuals load but there's no sound — a silent session-killer that
        // produced zero telemetry before.
        trackEvent('synth_load_failed', { source })
      })
      this.resetPlaybackTelemetry()
      // Recorded only on the success path, so a file the parser choked on
      // never comes back as a recent card. Fire-and-forget by design —
      // storage failures must not touch the load.
      void rememberRecent(file, midi)
      trackMidiLoaded({
        source,
        trackCount: midi.tracks.length,
        noteCount: countNotes(midi),
        durationS: Math.round(midi.duration),
        fileSizeKb: Math.round(file.size / 1024),
      })
      // Same treatment a card gets: you asked for this file, so it plays.
      this.autoplayAfterLoad()
    } catch (err) {
      console.error('Failed to load MIDI:', err)
      // Bucket the cause (not free-text — cardinality + PII) so we can see
      // which files break instead of lumping everything as 'parse'.
      trackMidiLoadFailed({
        source,
        errorType: await midiLoadErrorType(err, file),
        fileExt: file.name.split('.').pop()?.toLowerCase() ?? null,
        fileSizeKb: Math.round(file.size / 1024),
      })
      this.playSong = previousSong
      if (previousMode === 'play' && previousMidi) {
        // Manual surface restore — the one place that can't lean on
        // <PlayMode/>'s effect: `loadedMidi` still holds the same
        // `previousMidi` reference (beginPlayLoad doesn't clear it), so the
        // effect never re-fires, yet clearMidi() above already wiped the
        // renderer.
        this.store.enterPlay()
        this.renderer.loadMidi(previousMidi)
        this.trackPanel.render(previousMidi)
        this.dropzone.hide()
      } else if (previousMode === 'live') {
        this.enterLiveMode(false)
      } else if (previousMode === 'home') this.enterHomeMode()
      else this.store.setState('status', 'ready')
      this.writeModeUrl(this.store.state.mode)
      const msg =
        err instanceof Error && err.name === 'EmptyMidiError'
          ? t('error.midi.empty')
          : t('error.midi.parseFailed')
      this.showError(msg)
    } finally {
      this.hideLoading()
    }
  }

  private cycleTheme(): void {
    this.setThemeByIndex((this.themeIndex + 1) % THEMES.length, 'cycle')
  }

  private setThemeByIndex(idx: number, method: 'cycle' | 'menu'): void {
    if (idx < 0 || idx >= THEMES.length) return
    const fromId = THEMES[this.themeIndex]?.id ?? 'golden-hour'
    this.themeIndex = idx
    const theme = THEMES[idx]!
    const look = adoptSceneLook(fromId, theme.id)
    if (look) this.applyLookParticle(look.particle)
    // A material theme is a complete visual preset. Selecting it also restores
    // its authored particles, even from Off or when reselecting the same theme.
    // The particle picker can still override that choice afterwards.
    else if (theme.recommendedParticles) {
      this.setParticleByIndex(
        PARTICLE_STYLES.findIndex((p) => p.id === theme.recommendedParticles),
        method,
      )
    }
    // Present the new surface only after the old effect has been cleared, so
    // a paused preview cannot retain particles belonging to the previous theme.
    this.applyTheme(theme)
    themeStore.save(theme.id)
    trackEvent('theme_changed', { theme: theme.name, theme_id: theme.id, method })
  }

  private cycleInstrument(): void {
    const from = INSTRUMENTS[this.instrumentIndex]?.id
    this.instrumentIndex = (this.instrumentIndex + 1) % INSTRUMENTS.length
    this.applyInstrument()
    instrumentStore.save(INSTRUMENTS[this.instrumentIndex]!.id)
    trackEvent('instrument_changed', {
      from,
      to: INSTRUMENTS[this.instrumentIndex]!.id,
      method: 'cycle',
    })
  }

  private setInstrumentById(id: string): void {
    const idx = INSTRUMENTS.findIndex((i) => i.id === id)
    if (idx < 0 || idx === this.instrumentIndex) return
    const from = INSTRUMENTS[this.instrumentIndex]?.id
    this.instrumentIndex = idx
    this.applyInstrument()
    instrumentStore.save(INSTRUMENTS[idx]!.id)
    trackEvent('instrument_changed', { from, to: id, method: 'menu' })
  }

  private applyInstrument(): void {
    const info = INSTRUMENTS[this.instrumentIndex]!
    this.controls.updateInstrument(t(info.nameKey))
    this.instrumentMenu?.setCurrent(info.id)
    void this.synth.setInstrument(info.id)
  }

  private cycleParticleStyle(): void {
    const themeId = THEMES[this.themeIndex]?.id ?? 'golden-hour'
    const visible = PARTICLE_STYLES.filter(
      (style) => themeId === 'rainy-study' || (style.id !== 'rain' && style.id !== 'mist'),
    )
    const shown = displayParticle(PARTICLE_STYLES[this.particleIndex]!.id, themeId)
    const at = Math.max(
      0,
      visible.findIndex((style) => style.id === shown),
    )
    const next = visible[(at + 1) % visible.length]
    if (!next) return
    this.setParticleByIndex(
      PARTICLE_STYLES.findIndex((style) => style.id === next.id),
      'cycle',
    )
  }

  private applyLookParticle(id: ParticleStyle): void {
    const idx = PARTICLE_STYLES.findIndex((style) => style.id === id)
    if (idx < 0) return
    this.particleIndex = idx
    particleStore.save(id)
  }

  private setParticleByIndex(idx: number, method: 'cycle' | 'menu'): void {
    if (idx < 0 || idx >= PARTICLE_STYLES.length || idx === this.particleIndex) return
    this.particleIndex = idx
    this.applyParticleStyle()
    particleStore.save(PARTICLE_STYLES[idx]!.id)
    rememberSceneParticle(THEMES[this.themeIndex]?.id ?? 'golden-hour', PARTICLE_STYLES[idx]!.id)
    trackEvent('particle_changed', { style: PARTICLE_STYLES[idx]!.id, method })
  }

  private applyParticleStyle(): void {
    const info = PARTICLE_STYLES[this.particleIndex]!
    const themeId = THEMES[this.themeIndex]?.id ?? 'golden-hour'
    this.renderer.setParticleStyle(displayParticle(info.id, themeId))
    this.customizeMenu?.setParticle(this.particleIndex)
  }

  private async startExport(settings: ExportSettings): Promise<void> {
    const midi = this.store.state.loadedMidi
    if (!midi || this.store.state.mode !== 'play') return
    // startExport only fires from ExportModal's onStart callback, so the
    // modal exists. Capture the live ref once so progress/close calls below
    // don't need optional-chaining ceremony.
    const exportModal = this.exportHandle.peek()
    if (!exportModal) return

    const exportStartedAt = performance.now()
    // One settings shape shared across started / completed / failed so the
    // funnel can be sliced by social-format settings without a join. `stage`
    // is advanced as the pipeline progresses and reported on failure.
    // Hardware fields are the join key for "which devices fail/crawl" — the
    // 90d data showed completion rates of 90% (Mac) down to 0% (Linux) with
    // no way to correlate against device capability.
    const nav = navigator as Navigator & { deviceMemory?: number }
    const isVideoOutput = settings.output === 'av' || settings.output === 'video-only'
    // Fixed LOGICAL stage + a `resolution` multiplier for the pixels. Every
    // renderer constant (keyboard height, glow, line widths) is in logical px,
    // so sizing the logical canvas to 4K would shrink the whole layout instead
    // of sharpening it. Resolved once here so telemetry reports the same pixel
    // size the encoder will actually see.
    const renderPlan = isVideoOutput
      ? resolveExportRender(settings.resolution, {
          width: window.innerWidth,
          height: window.innerHeight,
          resolution: this.renderer.canvasSize.resolution,
        })
      : null
    const planPixels = renderPlan
      ? {
          width: Math.round(renderPlan.logicalWidth * renderPlan.resolution),
          height: Math.round(renderPlan.logicalHeight * renderPlan.resolution),
        }
      : null
    const exportBase = {
      output: settings.output,
      resolution: settings.resolution,
      fps: settings.fps,
      focus: settings.focus,
      speed: settings.speed,
      midi_duration_s: Math.round(midi.duration),
      hardware_concurrency: nav.hardwareConcurrency ?? null,
      device_memory: nav.deviceMemory ?? null,
      export_w: planPixels?.width ?? null,
      export_h: planPixels?.height ?? null,
      // What the frame costs on this device: the GPU, and the look (theme
      // sets the glow — about half the render on weak GPUs — particles and
      // labels add draw work; instrument sets the offline audio render).
      gpu: webglRendererName(),
      theme: THEMES[this.themeIndex]?.id ?? null,
      particles: PARTICLE_STYLES[this.particleIndex]?.id ?? null,
      note_labels: this.noteLabelsOn,
      instrument: INSTRUMENTS[this.instrumentIndex]?.id ?? null,
    }
    let exportStage: 'serialize' | 'audio_render' | 'video_encode' = 'serialize'

    track('export_started', exportBase)
    trackActivation('export_started')

    // MIDI-only output skips all render/encode work — just re-serialise the
    // loaded MidiFile to .mid bytes. Especially useful after "Open in file
    // mode" from a live session, where the raw .mid was never downloaded.
    if (settings.output === 'midi') {
      // The only "download MIDI" path for a loaded file, and the one place
      // that must NOT follow the derive step: transpose is a playback
      // setting, so the .mid the user gets back carries the pitches their
      // file actually contained. Audio/video below deliberately
      // export `midi` — the derived file is what you hear and see.
      const bytes = await midiFileToBytes(this.store.state.sourceMidi ?? midi)
      triggerMidiDownload(bytes, `${sanitiseFilename(midi.name)}.mid`)
      exportModal.close()
      this.showSuccess(`↓ ${sanitiseFilename(midi.name)}.mid`)
      track('export_completed', {
        ...exportBase,
        elapsed_ms: Math.round(performance.now() - exportStartedAt),
      })
      return
    }

    // Progress fan-out: drive the modal AND keep crash forensics fresh. The
    // localStorage marker is rewritten on stage changes and every ≥10% of
    // stage progress; if the tab dies mid-export, the next boot reports the
    // last persisted position via export_interrupted (see init()).
    let lastStage: ExportStage | 'start' = 'start'
    let lastPct = 0
    let lastPersistedPct = -1
    // Where the current attempt's MP4 is being assembled (OPFS file or memory;
    // see opfsExports.ts). Boxed like codecInfo below: set in a callback.
    // Rides the in-flight marker so export_interrupted says which one died.
    const sinkInfo: { current: { kind: OutputSinkKind; reason: MemorySinkReason | null } | null } =
      { current: null }
    const onExportProgress = (stage: ExportStage, pct: number): void => {
      if (stage !== lastStage || pct - lastPersistedPct >= 0.1) {
        lastPersistedPct = pct
        markExportInflight({
          stage,
          pct: Math.round(pct * 100) / 100,
          output: settings.output,
          resolution: settings.resolution,
          fps: settings.fps,
          ts: Date.now(),
          sink: sinkInfo.current?.kind ?? null,
        })
      }
      lastStage = stage
      lastPct = pct
      exportModal.updateProgress(stage, pct)
    }
    markExportInflight({
      stage: 'start',
      pct: 0,
      output: settings.output,
      resolution: settings.resolution,
      fps: settings.fps,
      ts: Date.now(),
    })

    // Which encoder plan is live (for failure telemetry — on success the
    // exporter returns the same info in its stats). Boxed because it's only
    // ever assigned inside the onPlan callback, which TS's narrowing can't see.
    const codecInfo: { current: { codec: string; hw: string; attempts: number } | null } = {
      current: null,
    }

    const wasPlaying = this.store.state.status === 'playing'
    // Snapshot the playhead so we can restore position after export instead of
    // snapping back to t=0.
    const resumeAt = this.clock.currentTime
    this.clock.pause()
    this.liveNotes.reset()
    this.synth.liveReleaseAll()
    this.store.setState('status', 'exporting')
    this.synth.pause()
    // The metronome schedules clicks on its own look-ahead timer against the
    // *global* Tone context — left running, it would keep scheduling straight
    // through OfflineAudioRenderer's setContext() swap into the offline
    // render. Stop it for the duration; restored in the finally below.
    const metronomeWasRunning = this.metronome.running.value
    this.metronome.stop()
    this.renderer.pauseAutoRender()

    // A lost WebGL context mid-export (typical on weak GPUs at 4K) previously
    // produced either black frames or an opaque encoder error. Fail fast with
    // a distinct error instead; the flag overrides the AbortError that
    // cancel() raises so this is reported as a failure, not a user cancel.
    let glContextLost = false
    const onGlContextLost = (e: Event): void => {
      e.preventDefault()
      glContextLost = true
      this.currentExporter?.cancel()
    }
    this.renderer.canvas.addEventListener('webglcontextlost', onGlContextLost)

    const needsVideo = settings.output !== 'audio-only'
    const needsAudio = settings.output !== 'video-only'

    // Only resize the canvas when we're actually rendering video (renderPlan is
    // null otherwise). Always resize — and always restore in the finally —
    // rather than diffing against the current canvas: a same-pixel-size canvas
    // can still need a different logical size / resolution pair.
    const originalCanvas = this.renderer.canvasSize
    if (renderPlan) {
      this.renderer.resize(renderPlan.logicalWidth, renderPlan.logicalHeight, renderPlan.resolution)
    }

    // Snapshot viewport state so we can restore after export. Vertical/Square
    // exports optionally zoom onto the piece's pitch range + override scroll
    // speed for a more cinematic feel; landscape exports leave both untouched.
    const originalPps = this.renderer.currentPixelsPerSecond
    const originalRange = this.renderer.pitchRange
    const framing = needsVideo ? exportFraming(settings, midi) : {}
    let pitchChanged = false
    let ppsChanged = false
    if (framing.pitchRange) {
      this.renderer.setPitchRange(framing.pitchRange.min, framing.pitchRange.max)
      pitchChanged = true
    }
    if (framing.pixelsPerSecond !== undefined && framing.pixelsPerSecond !== originalPps) {
      this.renderer.setZoom(framing.pixelsPerSecond)
      ppsChanged = true
    }

    const filename =
      settings.output === 'audio-only'
        ? `${sanitiseFilename(midi.name)}.${settings.audioFormat}`
        : `${sanitiseFilename(midi.name)}.mp4`

    // One render config for both paths: sequential for audio-only, or handed
    // to the exporter as a producer so it overlaps the video encode for av.
    const renderAudio = async (report: (pct: number) => void): Promise<AudioBuffer> => {
      const { renderAudioOffline } = await import('./audio/OfflineAudioRenderer')
      return renderAudioOffline({
        midi,
        instrumentId: INSTRUMENTS[this.instrumentIndex]!.id,
        volume: this.store.state.volume,
        disabledTrackIds: this.synth.getDisabledTrackIds(),
        audibility: {
          range: getKeyboardRange(),
          hand: getHandPractice().hand,
          otherHandAudible: getHandPractice().otherHandAudible,
        },
        onRenderAudioProgressMode: (d) => exportModal.setRenderAudioProgressMode(d),
        onProgress: report,
      })
    }

    let audioRenderMs = 0
    try {
      let audioBuffer: AudioBuffer | undefined
      if (settings.output === 'audio-only') {
        exportStage = 'audio_render'
        onExportProgress('Rendering audio', 0)
        const audioRenderStart = performance.now()
        // Nothing to export without it — surface the error.
        audioBuffer = await renderAudio((pct) => onExportProgress('Rendering audio', pct))
        audioRenderMs = Math.round(performance.now() - audioRenderStart)
      }

      // Audio-only ships WAV or MP3 — both are macOS-Gatekeeper-safe legacy audio
      // types (unlike the MP4-container .m4a this replaced) and need no codec. Trim
      // the offline render's tail to midi.duration first so the file isn't ~1.5s too
      // long, then download directly — no VideoExporter. MP3's encoder (lamejs) is
      // dynamic-imported so it stays out of the initial bundle.
      if (settings.output === 'audio-only') {
        if (!audioBuffer) throw new Error('Audio-only export requires a rendered audio buffer')
        onExportProgress('Saving', 0)
        const trimmed = trimAudioBuffer(audioBuffer, midi.duration)
        let bytes: Uint8Array
        let mime: string
        if (settings.audioFormat === 'wav') {
          bytes = audioBufferToWav(trimmed)
          mime = 'audio/wav'
        } else {
          const { audioBufferToMp3 } = await import('./export/mp3')
          bytes = audioBufferToMp3(trimmed)
          mime = 'audio/mpeg'
        }
        downloadBlob(new Blob([bytes.slice().buffer], { type: mime }), filename)
        exportModal.close()
        this.showSuccess(`↓ ${t('toast.export.ready', { filename })}`)
        track('export_completed', {
          ...exportBase,
          elapsed_ms: Math.round(performance.now() - exportStartedAt),
          audio_render_ms: audioRenderMs,
        })
        return
      }

      exportStage = 'video_encode'
      const { VideoExporter } = await import('./export/VideoExporter')
      const exporter = new VideoExporter(this.renderer.canvas)
      this.currentExporter = exporter

      const stats = await exporter.export({
        fps: settings.fps,
        duration: midi.duration,
        mode: settings.output,
        filename,
        bitrate: resolveExportBitrate(settings.resolution),
        ...(needsAudio
          ? {
              audio: async (report: (pct: number) => void) =>
                trimAudioBuffer(await renderAudio(report), midi.duration),
              // av continues without sound — a real quality hit that used to
              // be invisible. Mark it as a degradation.
              onAudioUnavailable: (stage) => {
                trackEvent('export_degraded', { stage, output: settings.output })
                this.showError(
                  t(
                    stage === 'audio_render'
                      ? 'error.audio.renderFailed'
                      : 'error.audio.encodeFailed',
                  ),
                )
              },
            }
          : {}),
        onSeek: (t) => this.clock.seek(t),
        onRenderFrame: (t, dt) => this.renderer.renderManualFrame(t, dt),
        onProgress: onExportProgress,
        onPlan: (info) => {
          codecInfo.current = { codec: info.codec, hw: info.hw, attempts: info.attempt }
        },
        onSink: (info) => {
          sinkInfo.current = info
        },
        onFallback: (info) =>
          trackEvent('export_fallback', {
            from_codec: info.fromCodec,
            to_codec: info.toCodec,
            error_name: info.errorName,
            output: settings.output,
            resolution: settings.resolution,
            fps: settings.fps,
          }),
      })
      exportModal.close()
      this.showSuccess(`↓ ${t('toast.export.ready', { filename })}`)
      // Feeds the dialog's "about N min" estimate next time.
      const throughput = throughputFrom({
        framesEncoded: stats.framesEncoded,
        width: this.renderer.canvasSize.width,
        height: this.renderer.canvasSize.height,
        videoEncodeMs: stats.videoEncodeMs,
      })
      if (throughput !== null) {
        try {
          localStorage.setItem(THROUGHPUT_KEY, String(Math.round(throughput)))
        } catch {}
      }
      const elapsedMs = Math.round(performance.now() - exportStartedAt)
      track('export_completed', {
        ...exportBase,
        elapsed_ms: elapsedMs,
        codec: stats.codec,
        hw: stats.hw,
        latency_mode: stats.latencyMode,
        attempts: stats.attempts,
        audio_included: stats.audioIncluded,
        // 'wasm' = the browser had no AAC encoder (Safari ≤ 18 and similar).
        audio_encoder: stats.audioEncoder,
        audio_render_ms: stats.audioRenderMs,
        audio_encode_ms: stats.audioEncodeMs,
        video_encode_ms: stats.videoEncodeMs,
        finalize_ms: stats.finalizeMs,
        // OPFS commit (Safari copies the whole file here) or the memory Blob.
        save_ms: stats.saveMs,
        output_mb: Math.round((stats.outputBytes / 1_048_576) * 10) / 10,
        // 'opfs' = streamed to disk; 'memory' + why (unsupported / unavailable
        // / quota / storage_failed). See opfsExports.ts.
        output_sink: stats.outputSink,
        output_sink_reason: stats.outputSinkReason,
        encode_fps:
          stats.videoEncodeMs > 0
            ? Math.round(stats.framesEncoded / (stats.videoEncodeMs / 1000))
            : null,
        // >1 means the export took longer than the piece itself plays for -
        // the field's p90 was 4-6× on Windows/Android, hence the ETA UI.
        realtime_factor: Math.round((elapsedMs / 1000 / Math.max(1, midi.duration)) * 100) / 100,
        // Per-frame split of the video loop: the largest of the three is what
        // bounds this device (render → CPU scene work, capture → GPU render +
        // readback where capture waits on it, stall → encoder). See ExportStats
        // and docs/EXPORT_PERF_MEASUREMENTS_2026-09-27.md.
        render_ms_per_frame: perFrameMs(stats.renderMs, stats.framesEncoded),
        capture_ms_per_frame: perFrameMs(stats.captureMs, stats.framesEncoded),
        stall_ms_per_frame: perFrameMs(stats.stallMs, stats.framesEncoded),
        // Encoder start-up, and whether the dialog's pre-warm had finished
        // (null = still running or never ran) — Chrome's cold start is 3–9 s.
        first_chunk_ms: stats.firstChunkMs,
        encoder_prewarm_ms: encoderPrewarmMs(),
      })
    } catch (err) {
      const isCancel = err instanceof DOMException && err.name === 'AbortError' && !glContextLost
      if (!isCancel) console.error('Export failed:', err)
      const errorMessage = glContextLost
        ? t('error.export.gpuLost')
        : err instanceof ExportStorageError
          ? t('error.export.storage')
          : (err as Error).message || t('error.export.generic')
      track(isCancel ? 'export_cancelled' : 'export_failed', {
        ...exportBase,
        stage: exportStage,
        last_stage: lastStage,
        pct: Math.round(lastPct * 100) / 100,
        elapsed_ms: Math.round(performance.now() - exportStartedAt),
        ...(isCancel
          ? {}
          : {
              error_name: glContextLost
                ? 'webgl_context_lost'
                : err instanceof Error
                  ? err.name
                  : 'UnknownError',
              error_message: String(err instanceof Error ? err.message || err.name : err).slice(
                0,
                200,
              ),
              codec: codecInfo.current?.codec ?? null,
              hw: codecInfo.current?.hw ?? null,
              attempts: codecInfo.current?.attempts ?? 0,
              output_sink: sinkInfo.current?.kind ?? null,
              output_sink_reason: sinkInfo.current?.reason ?? null,
            }),
      })
      if (isCancel) {
        exportModal.close()
      } else {
        // Keep the modal open on an error phase with a one-click lower-res
        // retry — the old silent close+toast lost 27 of 37 failing users.
        exportModal.showFailure(errorMessage)
      }
    } finally {
      this.renderer.canvas.removeEventListener('webglcontextlost', onGlContextLost)
      clearExportInflight()
      this.currentExporter = null
      if (renderPlan) {
        // Match window dimensions instead of the stale originalCanvas values
        // in case the window was resized while we were exporting.
        this.renderer.resize(window.innerWidth, window.innerHeight, originalCanvas.resolution)
      }
      if (pitchChanged) this.renderer.setPitchRange(originalRange.min, originalRange.max)
      if (ppsChanged) this.renderer.setZoom(originalPps)
      this.renderer.resumeAutoRender()
      this.clock.seek(resumeAt)
      if (metronomeWasRunning) this.metronome.start()
      this.store.setState('status', 'ready')
      if (wasPlaying) {
        this.clock.play()
        this.store.setState('status', 'playing')
      }
    }
  }

  private cancelExport(): void {
    this.currentExporter?.cancel()
  }

  // Entry point for every "open MIDI" action — top strip button, track panel,
  // play-mode entry without a loaded file, learn-hub upload CTA. Routes through
  // the unified `MidiPickerModal` (drop / file picker / samples).
  //
  // `target` pins the destination at *call time*, not at file-pick time. This
  // matters because `requestMode('play')` from Learn opens the picker without
  // flipping the mode (we don't want a half-set-up Play surface flashing while
  // the user is still choosing). If we read `store.state.mode` inside the
  // file callback, it would still be 'learn' and the file would route to
  // LearnController instead of Play. Explicit target avoids the race.
  enterLive(): void {
    this.enterLiveMode()
  }

  connectMidiFromUi(): Promise<void> {
    return this.connectMidi()
  }

  openFilePicker(target?: 'play' | 'learn'): void {
    const resolveTarget = (): 'play' | 'learn' =>
      target ?? (this.store.state.mode === 'learn' ? 'learn' : 'play')
    void this.midiPickerHandle.get().then((modal) => {
      modal.open({
        onFile: (file) => {
          if (resolveTarget() === 'learn') {
            void this.ensureLearnController().then((c) => c.loadMidiFromFile(file, 'picker'))
          } else {
            void this.loadMidi(file, 'picker')
          }
        },
        onSample: (id) => {
          if (resolveTarget() === 'learn') {
            void this.ensureLearnController().then((c) => c.loadSample(id))
          } else {
            void this.loadSample(id)
          }
        },
        onRecent: (id) => {
          if (resolveTarget() === 'learn') {
            void this.ensureLearnController().then((c) => c.loadRecent(id))
          } else {
            void this.loadRecent(id)
          }
        },
      })
    })
  }

  // Thin delegation wrapper — AppCtx exposes this method so callers
  // (createApp.ts, Solid mode components) don't need to know about the
  // lazyHandle indirection.
  ensureLearnController(): Promise<LearnController> {
    return this.learnControllerHandle.get()
  }

  private openExportModal(): void {
    // Configuring an export while the piece keeps playing behind the blur is
    // disorienting; pause like the play button would (status watch stops the
    // synth). The export itself snapshots/restores the playhead separately.
    if (this.store.state.mode === 'play' && this.store.state.status === 'playing') {
      this.clock.pause()
      this.store.setState('status', 'paused')
    }
    // Chrome's first encoder of a session takes ~5 s to start; pay it while
    // the user is still choosing settings rather than inside the export.
    void prewarmVideoEncoder()
    void this.exportHandle.get().then((m) => m.open())
  }

  // Play-mode sample loader. Learn has its own via LearnController.loadSample.
  // `token` is the caller's route generation so a deep link that loses the
  // race does not replace the piece the user just opened.
  private async loadSample(sampleId: string, token?: number): Promise<void> {
    const seq = token ?? ++this.routeToken
    const sample = getSample(sampleId)
    if (!sample) return
    if (
      seq === this.routeToken &&
      this.playSong === sampleId &&
      this.store.state.loadedMidi &&
      this.store.state.mode !== 'home'
    ) {
      if (this.store.state.mode !== 'play') this.requestMode('play', true)
      else this.writeModeUrl('play')
      return
    }
    this.primeInteractiveAudio()
    let midi: Awaited<ReturnType<typeof fetchSampleMidi>>
    try {
      midi = await fetchSampleMidi(sample)
    } catch (err) {
      console.error('[loadSample] fetch failed', err)
      trackEvent('sample_load_failed', { sample_id: sampleId, target: 'play' })
      this.showError(t('error.sample.fetchFailed'))
      return
    }
    if (seq !== this.routeToken) return
    this.playSong = sampleId
    rememberLastSong(sampleId)
    this.loadSessionAsFile(midi)
    this.writeModeUrl(this.store.state.mode)
    trackMidiLoaded({
      source: 'sample',
      sampleId,
      trackCount: midi.tracks.length,
      noteCount: countNotes(midi),
      durationS: Math.round(midi.duration),
    })
  }

  // Play-mode loader for a previously-opened file. The bytes are re-parsed
  // from IndexedDB, so from here on it's the same path a sample takes — we
  // hold a MidiFile, not a File.
  private async loadRecent(recentId: string, token?: number): Promise<boolean> {
    const seq = token ?? ++this.routeToken
    this.primeInteractiveAudio()
    let midi: MidiFile | null
    try {
      midi = await readRecentMidi(recentId)
    } catch (err) {
      // Stored bytes that no longer parse are dead weight — drop the entry so
      // the broken card doesn't come back on the next visit.
      console.error('[loadRecent] parse failed', err)
      void forgetRecent(recentId)
      midi = null
    }
    if (seq !== this.routeToken) return false
    if (!midi) {
      trackEvent('recent_load_failed', { target: 'play' })
      this.showError(t('error.recent.loadFailed'))
      return false
    }
    this.playSong = null
    this.loadSessionAsFile(midi)
    this.writeModeUrl(this.store.state.mode)
    markStarted()
    trackMidiLoaded({
      source: 'recent',
      trackCount: midi.tracks.length,
      noteCount: countNotes(midi),
      durationS: Math.round(midi.duration),
    })
    return true
  }

  // Opening a piece — card, drop, or file picker — is a "watch it" gesture, so
  // playback starts on its own. The short delay is deliberate: the roll and
  // track panel paint first, so motion begins from a settled layout instead of
  // racing the mode transition.
  //
  // Re-checked inside the timeout, not before it: the user can hit space, seek,
  // or leave Play during those 250 ms, and none of those should be overridden.
  private autoplayAfterLoad(): void {
    setTimeout(() => {
      if (this.store.state.mode !== 'play' || this.store.state.status === 'playing') return
      // Drag-and-drop does not grant user activation (unlike a click), so a
      // file dropped into a fresh tab can leave audio suspended. Starting then
      // would freeze the playhead at zero — leave it paused and let the user's
      // next click, which does prime audio, be the thing that starts it.
      if (this.clock.audioSuspended) return
      this.clock.play()
      this.store.setState('status', 'playing')
    }, 250)
  }

  private requestMode(mode: Exclude<AppMode, 'home'>, fromHistory = false): void {
    // A click wins over an in-flight deep link, and it pushes a history entry.
    if (!fromHistory) {
      this.urlReplace = false
      this.routeToken++
    }
    if (mode === 'learn' && practicePick()?.active && this.store.state.loadedMidi) {
      this.enterLearnPractice()
      return
    }
    if (mode === 'play' && practicePick()?.active) {
      const span = this.practiceSpan()
      if (span) this.synth.setPracticeLoop(span, true)
    }
    // Play with nothing loaded opens the picker and stays in the current mode.
    // That is not a view change, so it must not arm the roll-preserving flag.
    // A back/forward visit to /play still enters Play so the URL and the
    // surface agree; the picker is the empty Play state.
    if (mode === 'play' && !this.store.state.loadedMidi && !fromHistory) {
      this.openFilePicker('play')
      return
    }
    const from = this.store.state.mode
    // Publish the address before the transition. history.pushState inside a
    // view-transition update callback aborts it.
    if (from !== mode) this.writeModeUrl(mode)
    if (mode === 'live' && from !== 'live') {
      enterLiveView(
        from,
        () => {
          if (!prefersReducedMotion()) this.renderer.playLiveArrival()
          if (from !== 'home') this.closeTransientOverlays()
          this.enterLiveMode(true, !isModeCrossfade(from, mode))
        },
        () => this.renderer.finishLiveArrival(),
      )
      return
    }
    if (from === 'live') this.renderer.finishLiveMotion()
    const cross = isModeCrossfade(from, mode)
    const run = (): void => {
      if (from !== 'home' && from !== mode) this.closeTransientOverlays()
      if (mode === 'live') {
        this.enterLiveMode(true, !cross)
        return
      }
      if (mode === 'learn') {
        // Re-clicking Learn while already inside an exercise pops back to the
        // hub. closeActiveExercise is idempotent (no-op when no runner) so this
        // is safe to call regardless of prior state.
        const lc = this.learnControllerHandle.peek()
        if (this.store.state.mode === 'learn' && lc) {
          lc.closeActiveExercise('abandoned')
          return
        }
        this.store.setState('mode', 'learn')
        return
      }
      if (mode === 'club') {
        this.store.setState('mode', 'club')
        return
      }
      if (this.store.state.loadedMidi) {
        this.enterPlayMode(!cross)
        return
      }
      if (fromHistory) {
        this.store.setState('mode', 'play')
        return
      }
      // Pin the target — without it, the picker would read `state.mode` at
      // file-pick time and (if we came here from Learn) route the file back
      // into Learn instead of opening it in Play. The user clicked Play; honor
      // that even if their mode hasn't flipped yet.
      this.openFilePicker('play')
    }
    if (isModeCrossfade(this.store.state.mode, mode)) crossfadeModes(run)
    else run()
  }

  // Hands the currently-loaded Play MIDI off to Learn and switches modes.
  // Queueing on the controller (instead of relying on Learn re-reading
  // `loadedMidi`) keeps Learn's MIDI store decoupled from Play's — the whole
  // reason LearnController has its own `learnState` in the first place.
  private enterLearnWithCurrentMidi(): void {
    const midi = this.store.state.loadedMidi
    if (!midi) return
    track('learn_from_play', { duration_s: Math.round(midi.duration) })
    void this.ensureLearnController().then((c) => {
      c.queueMidi(midi)
      this.writeModeUrl('learn')
      crossfadeModes(() => {
        this.closeTransientOverlays()
        this.store.setState('mode', 'learn')
      })
    })
  }

  // Thin delegators: each flips the store and lets Solid's mode shell run
  // the side effects (onMount in HomeMode/PlayMode/LiveMode/LearnMode).
  private enterHomeMode(): void {
    const from = this.store.state.mode
    if (from !== 'home') this.writeModeUrl('home')
    const apply = (): void => {
      if (from !== 'home') this.closeTransientOverlays()
      this.store.enterHome()
    }
    if (from !== 'live') {
      apply()
      return
    }
    leaveLiveView(
      () => {
        if (!prefersReducedMotion()) this.renderer.playLiveDeparture()
        apply()
      },
      () => this.renderer.finishLiveMotion(),
    )
  }

  private enterLiveMode(primeAudio = true, resetTime = true): void {
    setNextLiveOpts({ primeAudio })
    this.store.enterLive(resetTime)
  }

  private enterPlayMode(resetTime = true): void {
    this.store.enterPlay(resetTime)
  }

  // Schedules a UI side-effect to run at (roughly) the AudioContext time
  // `ctxTime`. Used so the visual press of a loop-played note lands with the
  // audio instead of up to 150 ms early when the scheduler runs ahead.
  private deferToCtxTime(ctxTime: number, fn: () => void): void {
    const ctxNow = this.synth.audioContextTime
    const delayMs = Math.max(0, (ctxTime - ctxNow) * 1000)
    if (delayMs < 2) {
      fn()
      return
    }
    setTimeout(fn, delayMs)
  }

  private toggleSessionRecord(): void {
    if (!this.sessionRec.recording.value) {
      this.primeInteractiveAudio()
      this.sessionRec.start()
      track('session_started')
      return
    }
    const { events, duration } = this.sessionRec.stop()
    if (events.length === 0) {
      this.showError(t('toast.recording.empty'))
      track('session_record_empty')
      return
    }
    // Hold the recording in memory and let the user pick next steps — saving
    // a .mid, flipping into file mode to visualize + export MP4, or tossing it.
    this.pendingSession = { events, duration }
    const noteCount = events.reduce((n, e) => n + (e.type === 'on' ? 1 : 0), 0)
    void this.postSessionHandle.get().then((m) => m.open(duration, noteCount))
    track('session_recorded', { duration_s: Math.round(duration), notes: noteCount })
  }

  private async handleSessionAction(action: SessionAction): Promise<void> {
    const pending = this.pendingSession
    // onAction only fires from inside the modal; if it ran, the modal exists.
    this.postSessionHandle.peek()?.close()
    if (!pending) return

    track('session_action', { action, duration_s: Math.round(pending.duration) })

    if (action === 'discard') {
      this.pendingSession = null
      return
    }

    if (action === 'download') {
      const bytes = await encodeCapturedEvents(pending.events, {
        bpm: this.metronomeBpm(),
        closeOrphansAt: pending.duration,
        midiName: `${APP_NAME} session`,
        trackName: 'Live performance',
      })
      triggerMidiDownload(bytes, `${APP_SLUG}-session.mid`)
      this.showSuccess(
        `↓ ${t('toast.session.saved', { seconds: Math.round(pending.duration), name: APP_SLUG })}`,
      )
      this.pendingSession = null
      return
    }

    if (action === 'play') {
      const midi = sessionToMidiFile(
        pending.events,
        pending.duration,
        this.metronomeBpm(),
        `Live session · ${Math.round(pending.duration)}s`,
      )
      this.pendingSession = null
      this.routeToken++
      this.playSong = null
      this.loadSessionAsFile(midi)
      this.writeModeUrl(this.store.state.mode)
    }
  }

  // Drops the live-session MidiFile into the same play-mode pipeline used by
  // imported .mid files — so it immediately plays back as a rolling piano roll
  // with MP4 / WAV export available. Same contract as loadMidi(): after
  // completePlayLoad, <PlayMode/>'s effect owns the surface side effects
  // (renderer.loadMidi, trackPanel.render, dropzone.hide,
  // keyboardInput.enable, document.title) — don't repeat them here.
  private loadSessionAsFile(midi: MidiFile): void {
    this.resetInteractionState()
    this.store.beginPlayLoad()
    this.renderer.clearMidi()
    this.store.completePlayLoad(midi)
    this.synth.load(midi).catch((err) => console.error('SynthEngine.load failed:', err))
    this.resetPlaybackTelemetry()
    // You just performed this and pressed Play — the strongest version of the
    // "you asked for it, so it plays" rule the other loaders follow.
    if (practicePick()?.active && this.store.state.mode === 'play') {
      const span = this.practiceSpan()
      if (span) {
        this.synth.setPracticeLoop(span, true)
        this.clock.seek(span.start)
        this.kickPractice()
        return
      }
    }
    this.autoplayAfterLoad()
  }

  private async saveLoopAsMidi(): Promise<void> {
    const snap = this.liveLooper.snapshot()
    if (snap.events.length === 0) return
    const bytes = await encodeCapturedEvents(snap.events, {
      bpm: this.metronomeBpm(),
      closeOrphansAt: snap.duration,
      midiName: `${APP_NAME} loop`,
      trackName: 'Loop',
    })
    triggerMidiDownload(bytes, `${APP_SLUG}-loop.mid`)
    this.showSuccess(`↓ ${t('toast.loop.saved', { name: APP_SLUG })}`)
    track('loop_saved', {
      duration_s: Math.round(snap.duration),
      layers: this.liveLooper.layerCount.value,
    })
  }

  private metronomeBpm(): number {
    return this.metronome.bpm.value
  }

  // ── Chord overlay ──────────────────────────────────────────────────────
  private toggleChordOverlay(): void {
    this.chordOverlayOn = !this.chordOverlayOn
    this.applyChordOverlayVisibility()
    this.customizeMenu?.setChord(this.chordOverlayOn)
    chordOverlayStore.save(this.chordOverlayOn)
    track('chord_overlay_toggled', { on: this.chordOverlayOn })
    if (this.chordOverlayOn && this.chordOverlay.isVisible) {
      // Force a fresh reading on toggle-on so the user sees a chord (or "—")
      // immediately, even if the clock isn't ticking right now. Only the
      // throttle timestamp is reset — chordLastSig must stay in lockstep
      // with the overlay's displayed reading (see maybeUpdateChordOverlay),
      // so if the held pitches changed while the overlay was off this call
      // sees a signature mismatch and repaints.
      this.chordLastRunMs = 0
      this.maybeUpdateChordOverlay(this.clock.currentTime)
    }
  }

  // ── Note labels ────────────────────────────────────────────────────────
  private toggleNoteLabels(): void {
    this.noteLabelsOn = !this.noteLabelsOn
    this.renderer.setNoteLabels(this.noteLabelsOn)
    this.customizeMenu?.setNoteLabels(this.noteLabelsOn)
    noteLabelsStore.save(this.noteLabelsOn)
    track('note_labels_toggled', { on: this.noteLabelsOn })
  }

  // Effective visibility = user's saved preference AND current mode supports it.
  // Play mode is excluded — the chord readout is a "what am I playing?" cue,
  // not a passive playback annotation.
  private applyChordOverlayVisibility(): void {
    const allowedHere = this.store.state.mode !== 'play'
    this.chordOverlay.setVisible(this.chordOverlayOn && allowedHere)
  }

  // Builds the active-pitch set from the right sources for the current mode,
  // detects a chord, and pushes it to the overlay. Gated on the overlay being
  // *visible* — not just the saved preference — because in play mode (where
  // the overlay never shows) collectActivePitches scans every elapsed note,
  // and the preference defaults to on for everyone. The whole body sits
  // behind the ~70ms throttle for the same reason: chords don't change at
  // 60 fps, so the worst-case readout latency is imperceptible while the
  // per-tick scan is not free on long files.
  //
  // Invariant: `chordLastSig` always matches what the overlay displays -
  // they are only ever written together below. Callers must not reset the
  // signature independently or a skipped update leaves a stale reading.
  private maybeUpdateChordOverlay(time: number): void {
    if (!this.chordOverlayOn || !this.chordOverlay.isVisible) return
    const now = performance.now()
    if (now - this.chordLastRunMs < 70) return
    this.chordLastRunMs = now
    const pitches = this.collectActivePitches(time)
    const sig = pitchSignature(pitches)
    if (sig === this.chordLastSig) return
    this.chordLastSig = sig
    this.chordOverlay.update(detectChord(pitches))
  }

  private collectActivePitches(currentTime: number): Set<number> {
    const set = new Set<number>()
    const mode = this.store.state.mode

    // Live performance — what the player and looper are pressing right now.
    // Learn counts here too: the user plays along, so the chord readout should
    // narrate their held notes (the visibility gate already allows non-play).
    if (mode === 'live' || mode === 'home' || mode === 'learn') {
      for (const [pitch] of this.liveNotes.heldNotes) set.add(pitch)
      for (const [pitch] of this.loopNotes.heldNotes) set.add(pitch)
      return set
    }

    if (mode === 'play') {
      // Play mode — every visible-track note overlapping the playhead, plus
      // any live-keyboard notes the user is playing alongside the file.
      const midi = this.store.state.loadedMidi
      if (midi) {
        for (const track of midi.tracks) {
          if (!this.renderer.isTrackVisible(track.id)) continue
          if (track.isDrum) continue
          for (const note of track.notes) {
            if (note.time > currentTime) break
            if (note.time + note.duration > currentTime) set.add(note.pitch)
          }
        }
      }
      for (const [pitch] of this.liveNotes.heldNotes) set.add(pitch)
    }
    return set
  }

  resetInteractionState(): void {
    this.clock.pause()
    this.clock.seek(0)
    this.synth.pause()
    this.synth.seek(0)
    this.liveNotes.reset()
    this.loopNotes.reset()
    this.liveLooper.clear()
    this.sessionRec.cancel()
    this.metronome.stop()
    this.synth.liveReleaseAll()
    this.closeTransientOverlays()
  }

  // Dismiss every modal and popover so a mode switch cannot keep the previous
  // surface's chrome. The range card ignores outside clicks while it is pinned,
  // so the mode change itself has to close it. Idempotent.
  private closeTransientOverlays(): void {
    this.exportHandle.peek()?.close()
    this.postSessionHandle.peek()?.close()
    this.midiPickerHandle.peek()?.close()
    this.trackPanel?.close()
    closeModePopovers()
  }

  primeInteractiveAudio(): void {
    if (this.audioPrimed) return
    this.audioPrimed = true
    this.clock.prime()
    this.synth.primeLiveInput()
    window.removeEventListener('pointerdown', this.onFirstPointerDown)
    window.removeEventListener('keydown', this.onFirstKeyDown)
  }

  private applyTheme(theme: Theme): void {
    applySceneClass(theme.id)
    this.renderer.setTheme(theme)
    this.keyLights.setTheme(theme)
    this.customizeMenu?.setTheme(this.themeIndex)
    this.trackPanel?.setTheme(theme)
    const accent = accentCSS(theme)
    document.documentElement.style.setProperty('--accent', accent)
    document.documentElement.style.setProperty('--accent-soft', `${accent}2e`)
    document.documentElement.style.setProperty('--accent-glow', `${accent}66`)
    this.applyParticleStyle()
  }

  private showLoading(): void {
    this.loadingEl = document.createElement('div')
    this.loadingEl.id = 'loading-overlay'
    this.loadingEl.innerHTML = `
      <div class="loading-inner">
        <div class="loading-spinner"></div>
        <div class="loading-text">Loading…</div>
      </div>
    `
    document.querySelector('#ui-overlay')!.appendChild(this.loadingEl)
  }

  private hideLoading(): void {
    this.loadingEl?.remove()
    this.loadingEl = null
  }

  private showError(message: string): void {
    showError(message)
  }

  private showSuccess(message: string): void {
    showSuccess(message)
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub()
    this.unsubs = []
    this.releaseAllLiveNotes()
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    window.removeEventListener('blur', this.onWindowBlur)
    window.removeEventListener('pointerdown', this.onFirstPointerDown)
    window.removeEventListener('keydown', this.onFirstKeyDown)
    this.renderer.canvas.removeEventListener('pointerdown', this.onCanvasPointerDown)
    this.renderer.canvas.removeEventListener('pointermove', this.onCanvasPointerMove)
    this.renderer.canvas.removeEventListener('pointerup', this.onCanvasPointerUp)
    this.renderer.canvas.removeEventListener('pointercancel', this.onCanvasPointerUp)
    this.renderer.canvas.removeEventListener('pointerleave', this.onCanvasPointerUp)
    this.dropzone.dispose()
    this.controls.dispose()
    this.kbdResizer.dispose()
    this.kbdRange.dispose()
    this.kbdRangeBand.dispose()
    this.pianoMGuide.dispose()
    this.songGuide.dispose()
    this.lowerLeft?.remove()
    this.lowerLeft = null
    this.keyLights.dispose()
    this.midiInput.dispose()
    this.keyboardInput.dispose()
    this.liveLooper.dispose()
    this.sessionRec.dispose()
    this.metronome.dispose()
    this.chordOverlay.dispose()
    this.customizeMenu.dispose()
    this.clock.dispose()
    this.renderer.destroy()
    this.synth.dispose()
  }
}

// User-preference persistence. Each entry exposes load()/save() backed by
// localStorage. Defined here (not in persistence.ts) because they validate
// against rosters owned by other modules. Stored as stable ids, with a one-shot
// migration from the old `midee.*Index` integer keys (see `idPersisted`).
const themeStore = {
  load: readStoredThemeId,
  save(id: ThemeId): void {
    try {
      localStorage.setItem('midee.theme', id)
    } catch (err) {
      console.warn('[persistence] setItem failed for midee.theme:', err)
    }
  },
}
// New visitors default to Upright (1.2 MB of self-hosted samples) so first-load
// is fast. Returning users keep whatever they had, including Salamander Grand.
const instrumentStore = idPersisted<InstrumentId>(
  'midee.instrument',
  'upright',
  INSTRUMENTS.map((i) => i.id),
  { key: 'midee.instrumentIndex', ids: INSTRUMENTS.map((i) => i.id) },
)
const particleStore = idPersisted<ParticleStyle>(
  'midee.particle',
  'sparkle',
  PARTICLE_STYLES.map((s) => s.id),
  { key: 'midee.particleIndex', ids: ALL_PARTICLE_STYLES.map((s) => s.id) },
)
const metronomeBpmStore = numberPersisted('midee.metronomeBpm', 120, 40, 240)
// Chord readout defaults *on*: it's the headline live-mode cue. The
// boolean store treats "no preference" as the fallback (true), and only
// an explicit "false" turns it off.
const chordOverlayStore = booleanPersisted('midee.chordOverlay', true)
// Note-name labels on the bars default off — a play-along aid, not the
// default look. Never rename the key.
const noteLabelsStore = booleanPersisted('midee.noteLabels', false)

// Persisted id → list index. Stores only return roster ids, so -1 is unreachable.
function indexOfId<T extends { id: string }>(list: readonly T[], id: string): number {
  return Math.max(
    0,
    list.findIndex((item) => item.id === id),
  )
}

// Strips characters that misbehave in filenames across Windows/macOS/Linux.
// Falls back to a constant if the result is empty.
function sanitiseFilename(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]+/g, ' ').trim()
  return cleaned.length > 0 ? cleaned : APP_SLUG
}

// A loop total spread over its frames, to 0.01 ms (telemetry).
function perFrameMs(totalMs: number, frames: number): number | null {
  return frames > 0 ? Math.round((totalMs / frames) * 100) / 100 : null
}
