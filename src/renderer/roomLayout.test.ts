import { describe, expect, it } from 'vitest'
import { coverPainting, PAINTING_H, PAINTING_W, ROOM_LAYOUTS } from './roomLayout'

const canvases = [
  ['desktop', 1440, 780],
  ['ultrawide', 3440, 1300],
  ['phone', 390, 720],
  ['square export', 1080, 900],
  ['vertical export', 1080, 1700],
] as const

describe.each(Object.entries(ROOM_LAYOUTS))('%s', (_, room) => {
  it.each(canvases)('covers a %s canvas edge to edge', (_, width, height) => {
    const { scale, x, y } = coverPainting(room, width, height)
    expect(x).toBeLessThanOrEqual(0)
    expect(y).toBeLessThanOrEqual(0)
    expect(x + PAINTING_W * scale).toBeGreaterThanOrEqual(width - 1e-6)
    expect(y + PAINTING_H * scale).toBeGreaterThanOrEqual(height - 1e-6)
  })

  it('keeps its focus on screen on a phone', () => {
    const { scale, x } = coverPainting(room, 390, 720)
    const focus = x + PAINTING_W * room.focusX * scale
    expect(focus).toBeGreaterThan(0)
    expect(focus).toBeLessThan(390)
  })

  it('places every lamp and pane inside the painting', () => {
    for (const { x, y } of [...room.lamps, ...room.panes]) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(PAINTING_W)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(PAINTING_H)
    }
  })
})
