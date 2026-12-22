import type { RoomId } from './theme'

// Where things are in each painting, in painting units: both are 1024 × 576
// whatever resolution the file is.
export const PAINTING_W = 1024
export const PAINTING_H = 576

export interface Lamp {
  x: number
  y: number
  radius: number
  color: number
  strength: number
  // How much the flame moves. Electric light barely does.
  flicker: number
}

export interface Pane {
  x: number
  y: number
  w: number
  h: number
}

export interface RoomLayout {
  // Part of the painting to keep in view when the canvas is narrower or
  // shorter than it, as a fraction of the painting.
  focusX: number
  focusY: number
  lamps: readonly Lamp[]
  haze: boolean
  // The room's colour once the painting is out of focus: how much brighter than
  // the painting, through a gel of this colour.
  wash: { gain: number; gel: string }
  panes: readonly Pane[]
}

const CANDLE = 0xffa548

const candle = (x: number, y: number, radius: number, strength = 0.5): Lamp => ({
  x,
  y,
  radius,
  strength,
  color: CANDLE,
  flicker: 0.48,
})

const PANE_COLUMNS = [
  [587, 65],
  [660, 68],
  [737, 71],
] as const
const PANE_ROWS = [
  [0, 45],
  [54, 79],
  [150, 94],
  [252, 86],
] as const

export const ROOM_LAYOUTS: Record<RoomId, RoomLayout> = {
  club: {
    focusX: 0.56,
    focusY: 0.62,
    haze: true,
    wash: { gain: 2, gel: '#ffb07c' },
    panes: [],
    lamps: [
      candle(342, 390, 74),
      candle(451, 354, 60),
      candle(477, 346, 26, 0.35),
      candle(657, 400, 84),
      candle(634, 340, 40, 0.42),
      candle(727, 350, 54),
      candle(868, 374, 72),
      candle(421, 313, 34, 0.4),
      { x: 742, y: 264, radius: 70, color: 0xe08a34, strength: 0.32, flicker: 0.12 },
      { x: 852, y: 196, radius: 92, color: 0x8ea6bd, strength: 0.2, flicker: 0.04 },
    ],
  },
  winter: {
    focusX: 0.62,
    focusY: 0.4,
    haze: false,
    wash: { gain: 1, gel: '#ffffff' },
    panes: PANE_COLUMNS.flatMap(([x, w]) => PANE_ROWS.map(([y, h]) => ({ x, y, w, h }))),
    lamps: [
      { x: 210, y: 176, radius: 190, color: 0xffb45a, strength: 0.34, flicker: 0.2 },
      { x: 210, y: 180, radius: 70, color: 0xffcf86, strength: 0.38, flicker: 0.42 },
      { x: 698, y: 120, radius: 230, color: 0x6f8fc4, strength: 0.1, flicker: 0.02 },
      { x: 763, y: 302, radius: 18, color: 0xffb04e, strength: 0.4, flicker: 0.1 },
    ],
  },
}

export interface Placement {
  scale: number
  x: number
  y: number
}

/** Cover `width` × `height` with the painting, keeping its focus in frame. */
export function coverPainting(layout: RoomLayout, width: number, height: number): Placement {
  const scale = Math.max(width / PAINTING_W, height / PAINTING_H)
  const place = (view: number, size: number, focus: number): number =>
    Math.min(0, Math.max(view - size, view / 2 - size * focus))
  return {
    scale,
    x: place(width, PAINTING_W * scale, layout.focusX),
    y: place(height, PAINTING_H * scale, layout.focusY),
  }
}
