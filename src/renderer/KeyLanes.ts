import { Graphics } from 'pixi.js'
import { isBlackKey } from '../core/midi/types'
import type { Theme } from './theme'
import type { Viewport } from './viewport'

// Lanes above the keys, so a falling bar can be followed down to the one it will
// land on: a shade over each black key, a line at every C and a fainter one at
// every F. Part of the piano-focus view; from the bench the room is behind the
// notes and lanes would only cross it out.

const SHARP_ALPHA = 0.17
const OCTAVE_ALPHA = 0.2
const FOURTH_ALPHA = 0.08

export class KeyLanes {
  readonly graphics = new Graphics()

  constructor() {
    this.graphics.label = 'key-lanes'
  }

  /** `strength` fades the lanes in with the move to the piano. */
  draw(viewport: Viewport, theme: Theme, strength: number): void {
    const g = this.graphics
    g.clear()
    g.visible = strength > 0
    if (strength <= 0) return
    const { canvasWidth } = viewport.config
    const height = viewport.rollHeight
    for (const [pitch, { x, width }] of viewport.getAllKeyPositions()) {
      if (x + width <= 0 || x >= canvasWidth) continue
      if (isBlackKey(pitch)) {
        g.rect(x, 0, width, height)
        g.fill({ color: 0x000000, alpha: SHARP_ALPHA * strength })
      } else if (x > 0 && (pitch % 12 === 0 || pitch % 12 === 5)) {
        g.rect(Math.round(x), 0, 1, height)
        g.fill({
          color: theme.gridLine,
          alpha: (pitch % 12 === 0 ? OCTAVE_ALPHA : FOURTH_ALPHA) * strength,
        })
      }
    }
  }
}
