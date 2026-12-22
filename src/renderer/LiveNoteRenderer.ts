import type { Container } from 'pixi.js'
import { isBlackKey } from '../core/midi/types'
import type { LiveNote, LiveNoteStore } from '../midi/LiveNoteStore'
import { NotePainter } from './NotePainter'
import { liveNoteColor, type Theme } from './theme'
import type { Viewport } from './viewport'

// Renders live MIDI note trails. Held notes grow upward from the strike line;
// once released, the captured trail keeps translating upward with time until it
// leaves the roll.
//
// An optional secondary store renders ghost notes for loop playback: dimmer,
// never lit, drawn behind live notes so the user can tell "me vs. my loop" at a
// glance.
//
// Y-axis math (y increases downward in canvas space):
//   held:     y = nowLineY - height
//   released: y = nowLineY - height - releasedAge * pixelsPerSecond

const GHOST_ALPHA_SCALE = 0.45

export class LiveNoteRenderer {
  private painter = new NotePainter()

  get container(): Container {
    return this.painter.container
  }

  constructor(private theme: Theme) {
    this.painter.container.label = 'live-notes'
  }

  /** 0 = light, 1 = solid bars. */
  setSolid(solid: number): void {
    this.painter.setSolid(solid)
  }

  draw(
    primary: LiveNoteStore,
    loop: LiveNoteStore | null,
    currentTime: number,
    viewport: Viewport,
  ): void {
    this.painter.begin(viewport.nowLineY)
    if (loop !== null) {
      for (const note of loop.releasedNotes)
        this.drawOne(note, currentTime, viewport, false, GHOST_ALPHA_SCALE)
      for (const note of loop.heldNotes.values())
        this.drawOne(note, currentTime, viewport, false, GHOST_ALPHA_SCALE)
    }
    for (const note of primary.releasedNotes) this.drawOne(note, currentTime, viewport, false, 1)
    for (const note of primary.heldNotes.values())
      this.drawOne(note, currentTime, viewport, true, 1)
    this.painter.end()
  }

  private drawOne(
    note: LiveNote,
    currentTime: number,
    viewport: Viewport,
    lit: boolean,
    alphaScale: number,
  ): void {
    if (!viewport.hasKey(note.pitch)) return
    const { pixelsPerSecond } = viewport.config
    const endTime = note.endTime ?? currentTime
    const heldSec = Math.max(endTime - note.startTime, 0)
    const releasedSec = note.endTime === null ? 0 : Math.max(currentTime - note.endTime, 0)
    const height = Math.max(heldSec * pixelsPerSecond, 3)
    const y = viewport.nowLineY - height - releasedSec * pixelsPerSecond
    if (y + height <= 0) return
    this.painter.place(
      viewport.pitchToX(note.pitch),
      y,
      Math.max(viewport.pitchWidth(note.pitch) - 1, 2),
      height,
      liveNoteColor(this.theme),
      (0.6 + note.velocity * 0.4) * alphaScale,
      currentTime,
      note.startTime,
      lit,
      isBlackKey(note.pitch),
    )
  }

  updateTheme(theme: Theme): void {
    this.theme = theme
  }

  clear(): void {
    this.painter.clear()
  }

  destroy(): void {
    this.painter.destroy()
  }
}
