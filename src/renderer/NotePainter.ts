import { Container } from 'pixi.js'
import { BarNotes } from './BarNotes'
import { LightNotes } from './LightNotes'

// The two ways a note is drawn: light in a hazy room from the bench, a plain
// solid bar once the view has moved in to the piano. `solid` crossfades between
// them while the view travels; at either end only one of the two does any work.
export class NotePainter {
  readonly container = new Container({ label: 'note-painter' })
  private light = new LightNotes()
  private bars = new BarNotes()
  private solid = 0

  constructor() {
    this.container.addChild(this.light.container, this.bars.container)
  }

  setSolid(solid: number): void {
    this.solid = solid
    if (solid <= 0) this.bars.clear()
    if (solid >= 1) this.light.clear()
  }

  begin(strikeLineY: number): void {
    if (this.solid < 1) this.light.begin(strikeLineY)
    if (this.solid > 0) this.bars.begin(strikeLineY)
  }

  place(
    x: number,
    y: number,
    width: number,
    height: number,
    color: number,
    alpha: number,
    time: number,
    onset: number,
    active: boolean,
    sharp: boolean,
  ): void {
    const { solid } = this
    if (solid < 1) {
      this.light.place(x, y, width, height, color, alpha * (1 - solid), time, onset, active)
    }
    if (solid > 0) {
      this.bars.place(x, y, width, height, color, alpha * solid, time, onset, active, sharp)
    }
  }

  end(): void {
    if (this.solid < 1) this.light.end()
    if (this.solid > 0) this.bars.end()
  }

  clear(): void {
    this.light.clear()
    this.bars.clear()
  }

  destroy(): void {
    this.light.destroy()
    this.bars.destroy()
    this.container.destroy({ children: true })
  }
}
