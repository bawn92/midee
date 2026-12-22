import { Application, Graphics, type Ticker } from 'pixi.js'
import type { MasterClock } from '../core/clock/MasterClock'
import type { MidiFile } from '../core/midi/types'
import type { LiveNoteStore } from '../midi/LiveNoteStore'
import { BeatGrid } from './BeatGrid'
import { type EmitCadence, scheduleEmissions } from './emitSchedule'
import { KeyboardRenderer } from './KeyboardRenderer'
import { KeyLanes } from './KeyLanes'
import { LiveNoteRenderer } from './LiveNoteRenderer'
import { NoteRenderer } from './NoteRenderer'
import { ParticleSystem } from './ParticleSystem'
import {
  coveringRange,
  FULL_RANGE,
  focusKeyboardHeight,
  type KeyWindow,
  type PitchRange,
  pieceFocusRange,
  travel,
  windowOf,
} from './pianoFocus'
import { layersAnimating, type RenderContext, type RenderLayer } from './RenderLayer'
import { RoomScene, SCENE_FPS } from './RoomScene'
import {
  clubTheme,
  getTrackColor,
  liveNoteColor,
  type RoomId,
  roomTheme,
  type Theme,
} from './theme'
import { Viewport, visibleNoteRange } from './viewport'

// Must match the `--keyboard-h` value in main.css :root and the reset value
// in KeyboardResizer.onDoubleClick — all three describe the same default,
// and drift between them shows up as a gap under the resize handle on first
// load (before any saved preference or user drag has synced the CSS var).
const DEFAULT_KEYBOARD_HEIGHT = 120
export const KEYBOARD_HEIGHT_MIN = 80
// Raised from 220 so portrait phones can host a substantial keyboard —
// a 220px cap on an 844px-tall iPhone only gives 26% of the screen to the
// keys. Desktop users rarely drag above ~200px, so this is purely headroom.
export const KEYBOARD_HEIGHT_MAX = 360

// Fresh-load keyboard size, viewport-aware. Portrait phones get ~20% of
// viewport so keys feel playable without dominating; landscape phones get
// a proportionally *smaller* keyboard (~24% capped at 110px) because the
// viewport is short and the HUD + top-strip + falling-notes area all
// compete for the same vertical space. Desktop keeps the 120px default.
function computeInitialKeyboardHeight(): number {
  if (typeof window === 'undefined' || !window.matchMedia) return DEFAULT_KEYBOARD_HEIGHT
  const isCoarse = window.matchMedia('(pointer: coarse)').matches
  if (!isCoarse) return DEFAULT_KEYBOARD_HEIGHT
  const vh = window.innerHeight || 800
  const isPortrait = window.matchMedia('(orientation: portrait)').matches
  if (isPortrait) {
    return Math.min(KEYBOARD_HEIGHT_MAX, Math.max(140, Math.round(vh * 0.2)))
  }
  // Landscape mobile: short viewport (~390px on iPhone). Keep the keyboard
  // small so the HUD + roll area still have room.
  return Math.min(120, Math.max(88, Math.round(vh * 0.24)))
}

// Same formula as KeyboardResizer.viewportBounds — duplicated here so the
// renderer can re-clamp on rotation without reaching into UI-layer code.
// Max is 45% of viewport height: on a 390px landscape phone that gives a
// 176px cap, rescuing rotation from portrait where the keyboard would
// otherwise dominate over half the screen.
function viewportKeyboardBounds(): { min: number; max: number } {
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900
  const min = Math.max(KEYBOARD_HEIGHT_MIN, Math.round(vh * 0.18))
  const max = Math.min(KEYBOARD_HEIGHT_MAX, Math.round(vh * 0.45))
  if (min >= max) return { min: KEYBOARD_HEIGHT_MIN, max: KEYBOARD_HEIGHT_MAX }
  return { min, max }
}

function clampKeyboardHeight(px: number): number {
  return Math.max(KEYBOARD_HEIGHT_MIN, Math.min(KEYBOARD_HEIGHT_MAX, Math.round(px)))
}

function sameFraming(a: Framing, b: Framing): boolean {
  return (
    a.focus === b.focus &&
    a.keyboardHeight === b.keyboardHeight &&
    a.window.start === b.window.start &&
    a.window.count === b.window.count
  )
}

const DEFAULT_PIXELS_PER_SECOND = 200

// Sustained emission cadence for held notes. Initial burst fires on note-on
// (full preset count); subsequent tiny puffs emit every `SUSTAIN_INTERVAL_SEC`
// while the key stays held.
const SUSTAIN_INITIAL_DELAY_SEC = 0.18
const SUSTAIN_INTERVAL_SEC = 0.14
const SUSTAIN_CADENCE: EmitCadence = {
  initialDelaySec: SUSTAIN_INITIAL_DELAY_SEC,
  intervalSec: SUSTAIN_INTERVAL_SEC,
}

// Consecutive non-animating ticks rendered before the ticker stops itself.
// The grace window absorbs bursts (scrub gestures, rapid note on/off) so we
// don't thrash stop/start, and guarantees the final state is presented before
// the loop goes quiet. ~0.25 s at 120 Hz, ~0.5 s at 60 Hz — the render work in
// that window is negligible next to an always-on loop.
const IDLE_GRACE_FRAMES = 30

const FOCUS_MOVE_SEC = 0.85

// Where the view is framed: which keys fill the width, how tall they stand, and
// how far (0..1) the room has given way to the piano.
interface Framing {
  window: KeyWindow
  keyboardHeight: number
  focus: number
}

// The camera on its way from one framing to another.
interface CameraMove {
  from: Framing
  to: Framing
  range: PitchRange
  // Every key that comes into view on the way.
  covering: PitchRange
  elapsed: number
}

export class PianoRollRenderer {
  private app!: Application
  private viewport!: Viewport
  private noteRenderer!: NoteRenderer
  private keyboardRenderer!: KeyboardRenderer
  private liveNoteRenderer!: LiveNoteRenderer
  private particles!: ParticleSystem
  private beatGrid!: BeatGrid
  private keyLanes!: KeyLanes
  private nowLineGraphics!: Graphics
  private backgroundGraphics!: Graphics
  private scene!: RoomScene
  private reducedMotion: MediaQueryList | null = null
  // Ticker cap while something is moving; 0 = the display's own rate.
  private fullFps = 0

  private midi: MidiFile | null = null
  private liveNoteStore: LiveNoteStore | null = null
  private loopNoteStore: LiveNoteStore | null = null
  private visibleTrackIds = new Set<string>()
  private practiceFocusTrackIds: Set<string> | null = null
  private theme: Theme = clubTheme
  private pixelsPerSecond = DEFAULT_PIXELS_PER_SECOND
  private keyboardHeight = DEFAULT_KEYBOARD_HEIGHT
  // The height the keyboard goes back to when the view leaves the piano.
  private benchHeight = DEFAULT_KEYBOARD_HEIGHT

  // Piano focus: wanted by the user, and possible only with a piece loaded or
  // an open range set. `focus` is how far the view has moved in.
  private focusWanted = false
  private openRange: PitchRange | null = null
  private pieceRange: PitchRange | null = null
  private focus = 0
  private move: CameraMove | null = null
  /** Fires when moving in to the piano becomes possible, or stops being so. */
  onFocusAvailable: ((available: boolean) => void) | null = null
  private lastRenderTime = 0

  // Two pooled Sets swapped each frame. Keys are packed `trackIndex * 128 + pitch`
  // so comparisons never allocate strings in the hot path.
  private prevActive = new Set<number>()
  private currActive = new Set<number>()
  // Map pitch → color so the keyboard overlay picks up each track's own hue
  // rather than a single accent. Last-write-wins when multiple tracks sound
  // the same pitch — acceptable; the rest of the visualization already does
  // the same.
  private activeKeyColors = new Map<number, number>()
  private exportMode = false

  // Next time (in seconds of clock-time) to emit a sustained trail-burst for
  // each active note. Held keys keep breathing out particles at this cadence;
  // entries get reaped when the note ends.
  private scheduledEmitNext = new Map<number, number>()
  private liveEmitNext = new Map<number, number>()
  // Per-frame scratch reused by the scheduled-MIDI emit pass: the keys eligible
  // to emit particles this frame and their burst geometry/color. Pooled to keep
  // the hot path allocation-free; cleared at the top of each frame.
  private emitEligible = new Set<number>()
  private emitGeom = new Map<number, { cx: number; w: number; color: number }>()

  // Practice-mode hints (pitches that should glow on the keyboard as "play
  // these to advance"). `pending` is what's still required, `accepted` is what
  // the user has already pressed for the current step.
  private practiceHintPending: ReadonlySet<number> | null = null
  private practiceHintAccepted: ReadonlySet<number> | null = null

  // External RenderLayers (Learn-mode overlays, future sheet-music cursor,
  // etc.) kept sorted by `zIndex` ascending so a single forward iteration
  // draws them in the right order.
  private externalLayers: RenderLayer[] = []
  // Whether to draw the upward-floating live-note sprites. True in Play/Live
  // where the user expects their keypresses to animate up the roll; false
  // in Learn where the scheduled MIDI is what matters and user presses
  // should only manifest as a keyboard-key highlight.
  private liveNotesVisible = true

  // Idle-stop bookkeeping (see onTick). Unsub closures for the wake
  // subscriptions on the clock and the live/loop note stores.
  private idleFrames = 0
  private clockUnsub: (() => void) | null = null
  private liveStoreUnsub: (() => void) | null = null
  private loopStoreUnsub: (() => void) | null = null

  async init(canvas: HTMLCanvasElement): Promise<void> {
    this.app = new Application()

    await this.app.init({
      canvas,
      width: window.innerWidth,
      height: window.innerHeight,
      backgroundColor: this.theme.background,
      antialias: true,
      // Cap the raster resolution at 2×: a dpr-3 phone would rasterize 2.25×
      // the pixels of 2× for no visible gain on falling rectangles, and the
      // fill-rate cost lands exactly on the devices least able to pay it.
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    })

    // Pixi's batch shader branches over this many textures at every pixel, and
    // the halos and haze cover a lot of them. No batch here holds more than two,
    // so a short branch looks the same and costs weak GPUs far less.
    this.app.renderer.limits.maxBatchableTextures = 4

    // Cap the render loop at 60fps on touch devices: most phone panels are
    // 60Hz anyway, and on 90/120Hz panels the battery cost of high-refresh
    // falling notes outweighs the smoothness gain. Desktop stays uncapped.
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      this.fullFps = 60
      this.app.ticker.maxFPS = this.fullFps
    }
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
    this.reducedMotion?.addEventListener('change', this.onReducedMotion)

    // Pick a viewport-appropriate initial keyboard height before building the
    // scene — otherwise the first paint uses the desktop 120px default even
    // on portrait phones, and a later resize would cause a flash.
    this.keyboardHeight = this.benchHeight = computeInitialKeyboardHeight()

    this.viewport = new Viewport({
      canvasWidth: this.app.screen.width,
      canvasHeight: this.app.screen.height,
      keyboardHeight: this.keyboardHeight,
      pixelsPerSecond: this.pixelsPerSecond,
    })

    // Keep the CSS --keyboard-h in lockstep with the JS-side height from the
    // very first paint — the resize handle + HUD positioning reads this var
    // and would otherwise drift until the first setKeyboardHeight() call.
    document.documentElement.style.setProperty('--keyboard-h', `${this.keyboardHeight}px`)

    this.buildScene()
    // handleResize calls resize() → rebuildStaticLayers() + renderStaticFrame(0),
    // so buildScene must not call rebuildStaticLayers itself.
    this.handleResize()

    window.addEventListener('resize', this.handleResize)
  }

  private buildScene(): void {
    const stage = this.app.stage

    // Layer order (bottom → top):
    // 1. background  2. room  3. key-lanes  4. beat-grid  5. notes
    // 6. live-notes  7. now-line  8. keyboard  9. dust

    this.backgroundGraphics = new Graphics()
    this.backgroundGraphics.label = 'background'
    stage.addChild(this.backgroundGraphics)

    this.scene = new RoomScene(
      (container, target) => this.app.renderer.render({ container, target, clear: true }),
      () => !this.exportMode && (this.reducedMotion?.matches ?? false),
      () => {
        this.presentFrame()
        this.wake()
      },
    )
    stage.addChild(this.scene.container)
    this.scene.enter(this.theme.id)

    this.keyLanes = new KeyLanes()
    stage.addChild(this.keyLanes.graphics)

    this.beatGrid = new BeatGrid()
    stage.addChild(this.beatGrid.graphics)

    this.noteRenderer = new NoteRenderer(this.theme)
    stage.addChild(this.noteRenderer.container)

    this.liveNoteRenderer = new LiveNoteRenderer(this.theme)
    stage.addChild(this.liveNoteRenderer.container)

    this.nowLineGraphics = new Graphics()
    this.nowLineGraphics.label = 'now-line'
    stage.addChild(this.nowLineGraphics)

    this.keyboardRenderer = new KeyboardRenderer(this.app, this.theme)
    stage.addChild(this.keyboardRenderer.container)

    this.particles = new ParticleSystem()
    stage.addChild(this.particles.container)
  }

  // Redraw every layer whose contents don't change per frame: background, now-line,
  // keyboard texture. Follow with `renderStaticFrame()` if the current frame also
  // needs to be re-presented. External layers get rebuilt too so overlays that
  // cache viewport-derived geometry stay in sync.
  private rebuildStaticLayers(): void {
    this.drawBackground()
    this.drawNowLine()
    this.keyLanes.draw(this.viewport, this.theme, this.focus)
    this.keyboardRenderer.build(this.viewport, this.viewport.rollHeight)
    this.rebuildExternalLayers()
  }

  private drawBackground(): void {
    const { canvasWidth, canvasHeight } = this.viewport.config
    const rollHeight = this.viewport.rollHeight
    const g = this.backgroundGraphics
    g.clear()

    g.rect(0, 0, canvasWidth, canvasHeight)
    g.fill({ color: this.theme.background })

    this.scene.layout(canvasWidth, rollHeight, this.app.renderer.resolution)
  }

  private drawNowLine(): void {
    const g = this.nowLineGraphics
    g.clear()
    const y = this.viewport.nowLineY
    const w = this.viewport.config.canvasWidth
    const glow = this.theme.nowLineGlow

    // The painting falls into shadow behind the fallboard, then a strip of
    // felt and a worn brass edge where the keys begin. Solid bars have to be
    // clear right down to the key, so the shadow lifts in piano focus.
    const shadow = 1 - this.focus
    for (let i = 0; i < 14 && shadow > 0; i++) {
      g.rect(0, y - 56 + i * 4, w, 4)
      g.fill({ color: this.theme.background, alpha: (0.05 + (i / 13) ** 1.6 * 0.75) * shadow })
    }
    g.rect(0, y - 9, w, 5)
    g.fill({ color: glow, alpha: 0.05 })
    g.rect(0, y - 4, w, 3)
    g.fill({ color: this.theme.felt })
    g.rect(0, y - 1, w, 1.5)
    g.fill({ color: this.theme.nowLine, alpha: this.theme.nowLineAlpha })
  }

  loadMidi(midi: MidiFile): void {
    this.midi = midi
    this.pieceRange = pieceFocusRange(midi)
    this.visibleTrackIds = new Set(midi.tracks.map((t) => t.id))
    this.practiceFocusTrackIds = null
    this.particles.clear()
    this.prevActive.clear()
    this.currActive.clear()
    this.reframe()
    this.renderStaticFrame(0)
  }

  clearMidi(): void {
    this.midi = null
    this.pieceRange = null
    this.visibleTrackIds.clear()
    this.practiceFocusTrackIds = null
    this.noteRenderer.clear()
    this.liveNoteRenderer.clear()
    this.particles.clear()
    this.prevActive.clear()
    this.currActive.clear()
    this.scheduledEmitNext.clear()
    this.liveEmitNext.clear()
    this.beatGrid.clear()
    this.reframe()
    this.renderStaticFrame(0)
  }

  setTrackVisible(trackId: string, visible: boolean): void {
    if (visible) this.visibleTrackIds.add(trackId)
    else this.visibleTrackIds.delete(trackId)
    // Repaint immediately — with the idle-stopped ticker there is no "next
    // frame" to pick the change up while paused.
    this.presentFrame()
  }

  setPracticeTrackFocus(trackIds: Iterable<string> | null): void {
    this.practiceFocusTrackIds = trackIds ? new Set(trackIds) : null
    if (this.midi) this.presentFrame()
  }

  setZoom(pixelsPerSecond: number): void {
    this.pixelsPerSecond = pixelsPerSecond
    // Key layout and keyboard texture are width-dependent, not zoom-dependent —
    // no need to rebuild them when only pixelsPerSecond changes. External layers
    // may cache timeOffsetToY-derived positions though, so notify them.
    this.viewport.update({ pixelsPerSecond })
    this.rebuildExternalLayers()
    this.presentFrame()
  }

  // Narrows or widens the visible pitch range. Used during vertical/square
  // export so the keyboard zooms onto the piece's actual range instead of
  // squeezing all 88 keys into a 1080px-wide canvas.
  setPitchRange(min: number, max: number): void {
    this.finishMove()
    this.viewport.update({ pitchMin: min, pitchMax: max })
    this.rebuildStaticLayers()
  }

  get pitchRange(): { min: number; max: number } {
    return {
      min: this.viewport.config.pitchMin ?? 21,
      max: this.viewport.config.pitchMax ?? 108,
    }
  }

  get currentPixelsPerSecond(): number {
    return this.pixelsPerSecond
  }

  // Pitch-class labels on the falling bars. Fades in/out on the next frames.
  setNoteLabels(on: boolean): void {
    this.noteRenderer.setLabelsEnabled(on)
  }

  setKeyboardHeight(px: number): void {
    this.finishMove()
    this.benchHeight = clampKeyboardHeight(px)
    if (this.focus > 0 || !this.applyKeyboardHeight(px)) return
    this.rebuildStaticLayers()
    this.presentFrame()
  }

  // ── Piano focus ──────────────────────────────────────────────────────────

  /**
   * Move in to the piano, or back to the bench. In focus the keys of the piece
   * fill the width, notes fall as solid bars in lanes, and the room is only the
   * colour behind them. Waits for something to focus on, so it can stay switched
   * on across pages that have no roll.
   */
  setPianoFocus(on: boolean): void {
    this.focusWanted = on
    this.reframe()
  }

  /** The keys to focus on when no piece is loaded; null when there is no roll. */
  setOpenRange(range: PitchRange | null): void {
    this.openRange = range
    this.reframe()
  }

  // Points the camera at wherever the current piece and settings say it belongs.
  private reframe(): void {
    const target = this.pieceRange ?? this.openRange
    this.onFocusAvailable?.(target !== null)
    const focused = this.focusWanted && target !== null
    const range = focused ? target : FULL_RANGE
    const to: Framing = {
      window: windowOf(range),
      keyboardHeight: this.heightFor(range, focused),
      focus: focused ? 1 : 0,
    }
    const heading = this.move?.to ?? this.framing()
    if (sameFraming(heading, to)) return

    const from = this.framing()
    const covering = coveringRange(from.window, to.window)
    this.move = { from, to, range, covering, elapsed: 0 }
    if (this.exportMode || this.reducedMotion?.matches) {
      this.finishMove()
      return
    }
    this.stageMove()
    this.wake()
  }

  // Lays the room and the keys out once, large enough for the whole move, so
  // that the move itself only slides and scales what is already painted.
  private stageMove(): void {
    const { move } = this
    if (!move) return
    const { from, to, covering } = move
    this.drawBackground()
    this.viewport.update({
      window: null,
      pitchMin: covering.min,
      pitchMax: covering.max,
      keyboardHeight: Math.max(from.keyboardHeight, to.keyboardHeight),
    })
    this.keyboardRenderer.build(this.viewport, this.viewport.rollHeight)
    const { canvasWidth, canvasHeight } = this.viewport.config
    this.scene.layout(
      canvasWidth,
      canvasHeight - Math.min(from.keyboardHeight, to.keyboardHeight),
      this.app.renderer.resolution,
    )
    this.advanceMove(0)
  }

  private framing(): Framing {
    return {
      window: this.viewport.config.window ?? windowOf(this.pitchRange),
      keyboardHeight: this.keyboardHeight,
      focus: this.focus,
    }
  }

  private heightFor(range: PitchRange, focused: boolean): number {
    if (!focused) return this.benchHeight
    const { canvasWidth, canvasHeight } = this.viewport.config
    return clampKeyboardHeight(
      focusKeyboardHeight(range, canvasWidth, canvasHeight, this.benchHeight),
    )
  }

  private advanceMove(dt: number): void {
    const { move } = this
    if (!move) return
    move.elapsed += dt
    if (move.elapsed >= FOCUS_MOVE_SEC) {
      this.finishMove()
      return
    }
    const { from, to } = move
    const t = move.elapsed / FOCUS_MOVE_SEC
    const u = t * t * t * (t * (t * 6 - 15) + 10)
    this.setFocusAmount(from.focus + (to.focus - from.focus) * u)
    this.viewport.update({ window: travel(from.window, to.window, u) })
    this.commitKeyboardHeight(from.keyboardHeight + (to.keyboardHeight - from.keyboardHeight) * u)
    const { rollHeight } = this.viewport
    this.scene.frame(rollHeight)
    this.drawNowLine()
    this.keyLanes.draw(this.viewport, this.theme, this.focus)
    this.keyboardRenderer.follow(this.viewport, windowOf(move.covering), rollHeight)
    this.rebuildExternalLayers()
  }

  // Lands the camera where it was going. Anything that measures or resizes the
  // view calls this first, so it never works from a half-made move.
  private finishMove(): void {
    const { move } = this
    if (!move) return
    this.move = null
    this.setFocusAmount(move.to.focus)
    this.viewport.update({ window: null, pitchMin: move.range.min, pitchMax: move.range.max })
    this.commitKeyboardHeight(move.to.keyboardHeight)
    this.rebuildStaticLayers()
    this.presentFrame()
  }

  private setFocusAmount(focus: number): void {
    this.focus = focus
    this.scene.setFocus(focus)
    this.noteRenderer.setSolid(focus)
    this.liveNoteRenderer.setSolid(focus)
  }

  // Clamp + commit a keyboard height without rebuilding or presenting, so a
  // caller that resizes anyway bakes the keyboard once. Returns whether it changed.
  private applyKeyboardHeight(px: number): boolean {
    const clamped = clampKeyboardHeight(px)
    if (clamped === this.keyboardHeight) return false
    this.commitKeyboardHeight(clamped)
    return true
  }

  private commitKeyboardHeight(px: number): void {
    this.keyboardHeight = px
    this.viewport.update({ keyboardHeight: px })
    document.documentElement.style.setProperty('--keyboard-h', `${px}px`)
  }

  get currentKeyboardHeight(): number {
    return this.keyboardHeight
  }

  // Walk into a room: its painting crossfades in, its light takes over at once.
  setRoom(id: RoomId): void {
    this.scene.enter(id)
    if (this.theme.id !== id) {
      this.theme = roomTheme(id)
      this.app.renderer.background.color = this.theme.background
      this.noteRenderer.updateTheme(this.theme)
      this.liveNoteRenderer.updateTheme(this.theme)
      this.keyboardRenderer.updateTheme(this.theme)
      // Dust in the air keeps the colour of the light it was stirred in.
      this.particles.clear()
      if (this.move) this.stageMove()
      else this.rebuildStaticLayers()
    }
    this.presentFrame()
    this.wake()
  }

  // Fetch a room's painting ahead of time so the first visit doesn't wait.
  preloadRoom(id: RoomId): void {
    void this.scene.load(id)
  }

  // Public reads of renderer internals for Learn-mode overlays that compute
  // their own geometry (celebration swell position, target-zone color).
  // Kept narrow — exercises shouldn't need more than these.
  get currentTheme(): Theme {
    return this.theme
  }
  get currentViewport(): Viewport {
    return this.viewport
  }

  attachClock(clock: MasterClock): void {
    this.app.ticker.add(this.onTick.bind(this, clock))
    // Every clock emission is a wake signal: play() ticks at frame rate, and
    // seek() emits synchronously even while paused — so scrubbing a paused
    // piece restarts the (possibly idle-stopped) ticker and repaints at the
    // new position before the loop idles out again.
    this.clockUnsub = clock.subscribe(() => this.wake())
  }

  // Restart the render loop after an idle stop. No-op while exporting —
  // the exporter owns the ticker via pauseAutoRender/resumeAutoRender and
  // drives frames manually.
  wake(): void {
    if (this.exportMode) return
    this.idleFrames = 0
    this.setTickRate(this.fullFps)
    if (!this.app.ticker.started) this.app.ticker.start()
  }

  private setTickRate(fps: number): void {
    if (this.app.ticker.maxFPS !== fps) this.app.ticker.maxFPS = fps
  }

  private onTick(clock: MasterClock, ticker: Ticker): void {
    if (this.exportMode) return
    const moving = this.move !== null
    if (moving) this.advanceMove(ticker.deltaMS / 1000)
    const hasLive =
      (this.liveNoteStore?.hasRenderableNotes ?? false) ||
      (this.loopNoteStore?.hasRenderableNotes ?? false)
    // Anything that changes frame-to-frame without an external event: a
    // running clock (notes scroll), live/loop note trails (rise and decay),
    // in-flight particles, or external layers (animating unless they opt out
    // via `isAnimating()`).
    const animating =
      clock.playing ||
      moving ||
      hasLive ||
      this.particles.hasActive ||
      this.scene.isTransitioning ||
      layersAnimating(this.externalLayers)
    if (animating) {
      this.idleFrames = 0
      this.setTickRate(this.fullFps)
      this.renderFrame(clock.currentTime, ticker.deltaMS / 1000, clock.playing, hasLive)
      return
    }
    // Only the room itself is moving: lamps, smoke, snow. It is painted at
    // SCENE_FPS, so that is all the ticker needs to run at.
    if (this.scene.hasMotion && this.idleFrames >= IDLE_GRACE_FRAMES) {
      this.setTickRate(SCENE_FPS)
      this.scene.update(ticker.deltaMS / 1000, false)
      return
    }
    // Static scene. Render through a short grace window so the settled state
    // is definitely presented, then stop the ticker entirely — a static
    // screen otherwise redraws identical pixels at display refresh rate
    // (~170 ms/s main-thread on a 120 Hz laptop; see
    // docs/IDLE_RENDER_LOOP_2026-07-02.md). Every mutation path either calls
    // wake() (clock emits, live-note store changes, layer adds) or presents
    // a frame manually (presentFrame / renderStaticFrame call sites).
    if (this.idleFrames < IDLE_GRACE_FRAMES) {
      this.idleFrames++
      this.renderFrame(clock.currentTime, ticker.deltaMS / 1000, false)
      return
    }
    this.app.ticker.stop()
  }

  // Drives rendering during video export. `emitParticles: true` so note-on
  // bursts appear in the captured output — the exporter steps time forward
  // monotonically from t=0, so prev/curr note tracking works just like live
  // playback. `present: false` runs only the CPU scene update without the
  // GPU submit — used by the bench harness to time update cost separately
  // from (environment-dependent) present cost.
  renderManualFrame(time: number, dt: number, present = true): void {
    if (!this.midi) return
    this.renderFrame(time, dt, true)
    if (present) this.app.renderer.render(this.app.stage)
  }

  renderStaticFrame(currentTime: number): void {
    this.renderFrame(currentTime, 0, false)
    this.app.renderer.render(this.app.stage)
  }

  // Re-present the scene at the last rendered playhead position. This is the
  // correct one-shot repaint for mutations that don't move time (zoom, theme,
  // resize, track visibility): rendering at t=0 instead only *looked* right
  // historically because the always-on ticker repainted at clock time one
  // frame later — with the idle-stopped ticker, a t=0 frame would stick.
  private presentFrame(): void {
    this.renderStaticFrame(this.lastRenderTime)
  }

  private renderFrame(
    currentTime: number,
    dt: number,
    emitParticles: boolean,
    hasLive = false,
  ): void {
    this.lastRenderTime = currentTime
    this.scene.update(dt, emitParticles || hasLive)
    const curr = this.currActive
    const activeColors = this.activeKeyColors
    curr.clear()
    activeColors.clear()

    // ── Scheduled MIDI notes ──────────────────────────────────────────────
    // Single pass collects active pitches and emits note-on particle bursts.
    // `prev`/`curr` swap at the end — no per-frame Set or string allocations.
    if (this.midi) {
      const tracks = this.midi.tracks
      const prev = this.prevActive
      const nowLineY = this.viewport.nowLineY
      // Collect this frame's emit-eligible keys + their burst geometry, then let
      // the pure scheduler (emitSchedule.ts) decide onset vs sustain vs reap.
      const eligible = this.emitEligible
      const geom = this.emitGeom
      eligible.clear()
      geom.clear()
      // Don't light up the keyboard for scheduled notes when the clock is
      // paused at the very start of the timeline — nothing has actually
      // sounded yet. The classic case this guards against: opening a session
      // recording in file mode where the user held a key at recording start
      // (note.time === 0). Without this gate the keyboard would show that
      // key as pressed before the user has touched play.
      // Once playback has started or the playhead has moved past 0, the
      // normal "sounds now" rule applies — pausing mid-piece still shows
      // sustained notes correctly.
      const beforeFirstPlay = !emitParticles && currentTime === 0

      for (let ti = 0; ti < tracks.length; ti++) {
        const track = tracks[ti]!
        if (!this.visibleTrackIds.has(track.id)) continue
        const practiceInactive =
          this.practiceFocusTrackIds !== null && !this.practiceFocusTrackIds.has(track.id)
        // Always compute the track color — we now use it for the keyboard
        // overlay too, not just particle bursts.
        const trackColor = getTrackColor(track, this.theme)
        const keyBase = ti * 128

        const [alo, ahi] = visibleNoteRange(track.notes, currentTime, currentTime)
        for (let ni = alo; ni < ahi; ni++) {
          const note = track.notes[ni]!
          // No key to light up or burst from — see Viewport.hasKey.
          if (!this.viewport.hasKey(note.pitch)) continue

          const key = keyBase + note.pitch
          const awaitingPracticePress = this.practiceHintPending?.has(note.pitch) ?? false
          if (!practiceInactive && !awaitingPracticePress) {
            curr.add(key)
            if (!beforeFirstPlay) activeColors.set(note.pitch, trackColor)
          }

          if (!emitParticles || practiceInactive || awaitingPracticePress) continue

          const w = this.viewport.pitchWidth(note.pitch)
          const cx = this.viewport.pitchToX(note.pitch) + w / 2
          eligible.add(key)
          geom.set(key, { cx, w, color: trackColor })
        }
      }

      // Pure scheduler decides onset/sustain/reap and updates scheduledEmitNext;
      // here we only draw the resulting bursts using the captured geometry.
      const { emits } = scheduleEmissions({
        prev,
        curr,
        eligible,
        schedule: this.scheduledEmitNext,
        currentTime,
        cadence: SUSTAIN_CADENCE,
      })
      for (const { key, kind } of emits) {
        const g = geom.get(key)
        if (!g) continue
        if (kind === 'onset') this.particles.burst(g.cx, nowLineY, g.color, g.w)
        else this.particles.sustainBurst(g.cx, nowLineY, g.color, g.w)
      }

      this.beatGrid.draw(currentTime, this.midi, this.viewport, this.theme)
      this.noteRenderer.draw(
        tracks,
        currentTime,
        this.viewport,
        this.visibleTrackIds,
        this.practiceFocusTrackIds,
      )
    } else {
      this.noteRenderer.clear()
    }

    // Swap prev ↔ curr for next frame (prev's contents are now stale)
    const tmp = this.prevActive
    this.prevActive = this.currActive
    this.currActive = tmp

    // ── Live MIDI keyboard notes ──────────────────────────────────────────
    if (this.liveNoteStore) {
      const maxReleasedAge = this.viewport.nowLineY / this.viewport.config.pixelsPerSecond
      this.liveNoteStore.pruneInvisible(currentTime, maxReleasedAge)
      this.loopNoteStore?.pruneInvisible(currentTime, maxReleasedAge)

      const held = this.liveNoteStore.heldNotes
      const loopHeld = this.loopNoteStore?.heldNotes
      const liveColor = liveNoteColor(this.theme)
      const nowLineY = this.viewport.nowLineY

      for (const [pitch] of held) {
        activeColors.set(pitch, liveColor)
        if (!emitParticles) continue

        const nextAt = this.liveEmitNext.get(pitch)
        if (nextAt === undefined) {
          // First frame we see this held note — note-on was already bursted
          // synchronously via burstParticleAt. Schedule the first sustain puff.
          this.liveEmitNext.set(pitch, currentTime + SUSTAIN_INITIAL_DELAY_SEC)
        } else if (currentTime >= nextAt) {
          const w = this.viewport.pitchWidth(pitch)
          const cx = this.viewport.pitchToX(pitch) + w / 2
          this.particles.sustainBurst(cx, nowLineY, liveColor, w)
          this.liveEmitNext.set(pitch, currentTime + SUSTAIN_INTERVAL_SEC)
        }
      }

      // Loop-held notes still light up the keyboard but don't emit particles —
      // keeps the "me vs my loop" visual distinction clear. Use the live color
      // unless a live note is also active on the same pitch (already set).
      if (loopHeld) {
        for (const [pitch] of loopHeld) {
          if (!activeColors.has(pitch)) activeColors.set(pitch, liveColor)
        }
      }

      // Reap released notes.
      for (const pitch of this.liveEmitNext.keys()) {
        if (!held.has(pitch)) this.liveEmitNext.delete(pitch)
      }

      if (this.liveNotesVisible) {
        this.liveNoteRenderer.draw(
          this.liveNoteStore,
          this.loopNoteStore,
          currentTime,
          this.viewport,
        )
      } else {
        // Keyboard highlight (above) still uses `held` — we only suppress
        // the floating-up sprites. Learn mode uses this so user input
        // registers on the keyboard without polluting the piano roll.
        this.liveNoteRenderer.clear()
      }
    } else {
      this.liveNoteRenderer.clear()
      if (this.liveEmitNext.size > 0) this.liveEmitNext.clear()
    }

    this.keyboardRenderer.drawActiveKeys(activeColors, this.viewport)
    this.keyboardRenderer.drawRange(this.viewport)
    this.particles.update(dt)

    if (this.externalLayers.length > 0) {
      const ctx: RenderContext = {
        viewport: this.viewport,
        theme: this.theme,
        time: currentTime,
        dt,
      }
      for (const layer of this.externalLayers) layer.update?.(ctx)
    }
  }

  // Register an additive visual layer on top of the built-in scene. Layers are
  // drawn in `zIndex` order; callers are expected to pick a z that matches the
  // intended stacking (see RenderLayer for the conventional zones). Registering
  // the same layer twice is a no-op.
  addLayer(layer: RenderLayer): void {
    if (this.externalLayers.includes(layer)) return
    layer.mount(this.app.stage)
    this.externalLayers.push(layer)
    this.externalLayers.sort((a, b) => a.zIndex - b.zIndex)
    layer.rebuild?.(this.makeLayerCtx(0))
    // Re-present so a layer added while the clock is paused paints immediately,
    // and wake the ticker — layers animate per frame, so their presence keeps
    // the loop out of idle-stop until they're removed.
    this.presentFrame()
    this.wake()
  }

  removeLayer(layer: RenderLayer): void {
    const i = this.externalLayers.indexOf(layer)
    if (i < 0) return
    this.externalLayers.splice(i, 1)
    layer.unmount()
    this.presentFrame()
  }

  private makeLayerCtx(time: number): RenderContext {
    return { viewport: this.viewport, theme: this.theme, time, dt: 0 }
  }

  private rebuildExternalLayers(): void {
    if (this.externalLayers.length === 0) return
    const ctx = this.makeLayerCtx(0)
    for (const layer of this.externalLayers) layer.rebuild?.(ctx)
  }

  burstParticleAt(pitch: number): void {
    const w = this.viewport.pitchWidth(pitch)
    const cx = this.viewport.pitchToX(pitch) + w / 2
    const color = liveNoteColor(this.theme)
    this.particles.burst(cx, this.viewport.nowLineY, color, w)
    // Particles animate over the next ~1 s — make sure the loop is running.
    this.wake()
  }

  setLiveNoteStore(store: LiveNoteStore): void {
    this.liveStoreUnsub?.()
    this.liveNoteStore = store
    // A press/release/reset can arrive while the ticker is idle-stopped
    // (e.g. first key tap on the home screen) — wake so the next frame
    // draws it, and so trails/particles keep animating afterwards.
    this.liveStoreUnsub = store.onChange(() => this.wake())
  }

  // Suppress (or restore) the upward-floating live-note sprites without
  // touching the keyboard-highlight path. A mode that wants the keyboard
  // to highlight presses without streaking notes up the roll (e.g. a
  // practice surface) flips this off on enter and restores on exit.
  setLiveNotesVisible(visible: boolean): void {
    if (this.liveNotesVisible === visible) return
    this.liveNotesVisible = visible
    if (!visible) this.liveNoteRenderer.clear()
    this.presentFrame()
  }

  setLoopNoteStore(store: LiveNoteStore | null): void {
    this.loopStoreUnsub?.()
    this.loopStoreUnsub = null
    this.loopNoteStore = store
    if (store) this.loopStoreUnsub = store.onChange(() => this.wake())
  }

  // Pitch → track color map of every key currently lit on the on-screen
  // keyboard. Re-populated each frame in `renderFrame`, so callers (chord
  // overlay, MIDI exporter sidebars, etc.) can read it once per tick.
  get currentActivePitches(): ReadonlyMap<number, number> {
    return this.activeKeyColors
  }

  // Set of MIDI pitches a "play these next" hint should highlight on the
  // keyboard. The renderer overlays them with a soft pulse, distinct from the
  // press-state colour so the hint reads as guidance rather than playback.
  setPracticeHints(
    pending: ReadonlySet<number> | null,
    accepted: ReadonlySet<number> | null,
  ): void {
    this.practiceHintPending = pending && pending.size > 0 ? pending : null
    this.practiceHintAccepted = accepted && accepted.size > 0 ? accepted : null
    this.keyboardRenderer.setPracticeHints(this.practiceHintPending, this.practiceHintAccepted)
    // Paint once so the hint appears immediately — the ticker may be
    // idle-stopped (paused practice step), so there is no next tick to
    // rely on. Cheap and unconditional beats guessing the loop's state.
    this.presentFrame()
  }

  isTrackVisible(trackId: string): boolean {
    return this.visibleTrackIds.has(trackId)
  }

  pauseAutoRender(): void {
    this.finishMove()
    this.exportMode = true
    this.app.ticker.stop()
    this.particles.clear()
    this.prevActive.clear()
    this.currActive.clear()
    this.liveNoteRenderer.clear()
    this.scene.cue(true)
  }

  resumeAutoRender(): void {
    this.exportMode = false
    // wake() rather than a bare ticker.start() so the idle countdown also
    // resets — the post-export scene then presents and idles out normally.
    this.wake()
  }

  get canvas(): HTMLCanvasElement {
    return this.app.canvas as HTMLCanvasElement
  }

  // Convert a client-space (canvas) point into a MIDI pitch if it lands on a key.
  pitchAtClientPoint(clientX: number, clientY: number): number | null {
    const rect = this.app.canvas.getBoundingClientRect()
    return this.viewport.pitchAtPoint(clientX - rect.left, clientY - rect.top)
  }

  // Current backing-store size + render resolution. Used by the exporter to
  // snapshot state before swapping in a custom export resolution.
  get canvasSize(): { width: number; height: number; resolution: number } {
    return {
      width: this.app.canvas.width,
      height: this.app.canvas.height,
      resolution: this.app.renderer.resolution,
    }
  }

  // Public resize — lets the exporter target an exact pixel size independent
  // of the window. Pass `resolution = 1` when exporting so the canvas backing
  // store matches the requested output dimensions exactly.
  resize(width: number, height: number, resolution?: number): void {
    this.finishMove()
    if (resolution !== undefined && resolution !== this.app.renderer.resolution) {
      this.app.renderer.resolution = resolution
    }
    this.app.renderer.resize(width, height)
    this.viewport.update({ canvasWidth: width, canvasHeight: height })
    this.rebuildStaticLayers()
    // Present at the *current* playhead, not t=0 — a window resize while
    // paused mid-piece must not repaint the piece's start. (Under the old
    // always-on ticker the t=0 frame was overwritten a frame later; now it
    // would stick.)
    this.presentFrame()
  }

  // One frame of the piece at an export size, for the export dialog's
  // preview. Temporarily resizes the (hidden-behind-the-modal) canvas, draws
  // the frame, snapshots it, then restores everything synchronously in the
  // same task so the live canvas never presents the intermediate size.
  // Returns null while an export owns the canvas or nothing is loaded.
  // `width`/`height` are LOGICAL px; `resolution` (default 1) multiplies them
  // into the backing store exactly like a real export, so the preview shows the
  // format's true proportions rather than a shrunk layout.
  async renderPreview(o: {
    width: number
    height: number
    resolution?: number
    time: number
    pitchRange?: { min: number; max: number }
    pixelsPerSecond?: number
    maxWidth: number
  }): Promise<ImageBitmap | null> {
    if (!this.midi || this.exportMode) return null
    this.finishMove()
    const { resolution } = this.canvasSize
    const range = this.pitchRange
    const pps = this.pixelsPerSecond
    const lastTime = this.lastRenderTime
    let pending: Promise<ImageBitmap> | null = null
    try {
      this.resize(o.width, o.height, o.resolution ?? 1)
      if (o.pitchRange) this.setPitchRange(o.pitchRange.min, o.pitchRange.max)
      if (o.pixelsPerSecond !== undefined) this.setZoom(o.pixelsPerSecond)
      this.scene.cue(true)
      this.renderStaticFrame(o.time)
      // createImageBitmap copies the canvas at call time; the restore below
      // runs before the promise settles.
      // Downscale from the BACKING STORE, not the logical size — a 4K preview
      // renders at 1920x1080 logical / resolution 2, and scaling by the logical
      // width would throw away half the pixels the modal asked for.
      const pixelW = this.canvas.width
      const pixelH = this.canvas.height
      const scale = Math.min(1, o.maxWidth / pixelW)
      pending = createImageBitmap(this.canvas, {
        resizeWidth: Math.max(1, Math.round(pixelW * scale)),
        resizeHeight: Math.max(1, Math.round(pixelH * scale)),
        resizeQuality: 'high',
      })
    } finally {
      if (o.pixelsPerSecond !== undefined) this.setZoom(pps)
      if (o.pitchRange) this.setPitchRange(range.min, range.max)
      this.scene.cue(false)
      this.fitToWindow(resolution)
      this.renderStaticFrame(lastTime)
    }
    return pending
  }

  private onReducedMotion = (): void => this.wake()

  private handleResize = (): void => {
    // Ignore viewport events during export — the exporter owns canvas size
    // until it restores it in its own finally block.
    if (this.exportMode) return
    this.fitToWindow()
  }

  private fitToWindow(resolution?: number): void {
    // Re-clamp keyboard height (rotation) before resize() so the keyboard
    // bakes once at the final height.
    this.finishMove()
    const { min, max } = viewportKeyboardBounds()
    this.benchHeight = Math.min(max, Math.max(min, this.benchHeight))
    this.applyKeyboardHeight(
      this.focus > 0
        ? focusKeyboardHeight(
            this.pitchRange,
            window.innerWidth,
            window.innerHeight,
            this.benchHeight,
          )
        : this.benchHeight,
    )
    this.resize(window.innerWidth, window.innerHeight, resolution)
  }

  setPlayableRange(start: number, end: number): void {
    this.keyboardRenderer.setPlayableRange(start, end)
    if (!this.exportMode) this.presentFrame()
  }

  refreshPlacement(): void {
    if (!this.exportMode) this.presentFrame()
  }

  keyBandRect(
    start: number,
    end: number,
  ): { left: number; top: number; width: number; height: number } | null {
    if (!this.viewport.hasKey(start) || !this.viewport.hasKey(end)) return null
    const bounds = this.canvas.getBoundingClientRect()
    const { canvasWidth, canvasHeight } = this.viewport.config
    if (bounds.width < 2 || bounds.height < 2 || canvasWidth < 1 || canvasHeight < 1) return null
    const scaleX = bounds.width / canvasWidth
    const scaleY = bounds.height / canvasHeight
    const x0 = this.viewport.pitchToX(start) * scaleX
    const x1 = (this.viewport.pitchToX(end) + this.viewport.pitchWidth(end)) * scaleX
    return {
      left: bounds.left + x0,
      top: bounds.top + (canvasHeight - this.keyboardHeight) * scaleY,
      width: Math.max(12, x1 - x0),
      height: Math.max(12, this.keyboardHeight * scaleY),
    }
  }

  pitchFromClientX(clientX: number): number {
    const bounds = this.canvas.getBoundingClientRect()
    if (bounds.width <= 0) return 21
    const x = ((clientX - bounds.left) / bounds.width) * this.viewport.config.canvasWidth
    const y = this.viewport.config.canvasHeight - 2
    return this.viewport.pitchAtPoint(x, y) ?? 21
  }

  destroy(): void {
    window.removeEventListener('resize', this.handleResize)
    this.reducedMotion?.removeEventListener('change', this.onReducedMotion)
    this.clockUnsub?.()
    this.liveStoreUnsub?.()
    this.loopStoreUnsub?.()
    this.noteRenderer.destroy()
    this.liveNoteRenderer.destroy()
    this.particles.destroy()
    this.scene.destroy()
    this.app.destroy()
  }
}
