import { Container, Graphics } from 'pixi.js'
import { getKeyboardRange, placedPitch } from '../core/keyboardRange'
import { isBlackKey, type MidiTrack } from '../core/midi/types'
import { NotePainter } from './NotePainter'
import { NoteLabelLayer } from './noteLabels'
import { getTrackColor, type Theme } from './theme'
import { type Viewport, visibleNoteRange } from './viewport'

const PRACTICE_INACTIVE_ALPHA_SCALE = 0.24

export class NoteRenderer {
  readonly container: Container

  // Pitch-class labels ("E", "F♯") on the notes: opt-in, above the notes.
  private labels = new NoteLabelLayer()
  private painter = new NotePainter()
  // One shared mask consumes notes at the keys, so a note keeps its full
  // length (and its brushwork) while it sounds.
  private clip = new Graphics()
  private clipWidth = 0
  private clipHeight = 0

  constructor(private theme: Theme) {
    this.container = new Container()
    this.container.label = 'notes'
    this.clip.label = 'note-consumption-clip'
    this.painter.container.mask = this.clip
    this.container.addChild(this.clip)
    this.container.addChild(this.painter.container)
    this.container.addChild(this.labels.container)
  }

  setLabelsEnabled(on: boolean): void {
    this.labels.setEnabled(on)
  }

  /** 0 = light, 1 = solid bars. */
  setSolid(solid: number): void {
    this.painter.setSolid(solid)
  }

  draw(
    tracks: MidiTrack[],
    currentTime: number,
    viewport: Viewport,
    visibleTrackIds: Set<string>,
    practiceFocusTrackIds: ReadonlySet<string> | null,
  ): void {
    const nowLineY = viewport.nowLineY
    const { canvasWidth, pixelsPerSecond } = viewport.config
    if (this.clipWidth !== canvasWidth || this.clipHeight !== nowLineY) {
      this.clipWidth = canvasWidth
      this.clipHeight = nowLineY
      this.clip.clear().rect(0, 0, canvasWidth, nowLineY).fill(0xffffff)
    }
    this.painter.begin(nowLineY)
    const labels = this.labels.isActive ? this.labels : null
    labels?.begin()

    const visStart = currentTime - viewport.trailSeconds - 0.5
    const visEnd = currentTime + viewport.lookaheadSeconds + 0.5

    for (const track of tracks) {
      if (!visibleTrackIds.has(track.id)) continue

      const noteColor = getTrackColor(track, this.theme)
      const practiceInactive =
        practiceFocusTrackIds !== null && !practiceFocusTrackIds.has(track.id)

      const [lo, hi] = visibleNoteRange(track.notes, visStart, visEnd)
      const rangePrefs = getKeyboardRange()
      for (let ni = lo; ni < hi; ni++) {
        const note = track.notes[ni]!
        const placed = track.isDrum ? { pitch: note.pitch } : placedPitch(note.pitch, rangePrefs)
        if (!placed) continue
        // No key under this pitch (off the 88 keys, or a narrowed viewport):
        // skip rather than paint a zero-width bar at x = 0.
        if (!viewport.hasKey(placed.pitch)) continue

        const x = viewport.pitchToX(placed.pitch)
        const w = Math.max(viewport.pitchWidth(placed.pitch) - 1, 2)
        const timeDelta = note.time - currentTime
        const noteBottom = Math.min(viewport.timeOffsetToY(timeDelta), nowLineY)
        const y = viewport.timeOffsetToY(timeDelta + note.duration)
        if (y >= nowLineY) continue

        // Velocity → alpha, floored so faint notes are still visible.
        const alpha =
          (0.55 + note.velocity * 0.45) * (practiceInactive ? PRACTICE_INACTIVE_ALPHA_SCALE : 1)
        const active =
          !practiceInactive && note.time <= currentTime && note.time + note.duration > currentTime

        this.painter.place(
          x,
          y,
          w,
          Math.max(note.duration * pixelsPerSecond, 3),
          noteColor,
          alpha,
          currentTime,
          note.time,
          active,
          isBlackKey(placed.pitch),
        )
        labels?.place(placed.pitch, x, w, noteBottom, Math.max(noteBottom - y, 3), noteColor, alpha)
      }
    }

    labels?.end()
    this.painter.end()
  }

  updateTheme(theme: Theme): void {
    this.theme = theme
  }

  clear(): void {
    this.labels.clear()
    this.painter.clear()
  }

  destroy(): void {
    this.painter.destroy()
    this.container.destroy({ children: true })
  }
}
