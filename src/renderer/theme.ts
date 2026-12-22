import type { MidiTrack } from '../core/midi/types'

// The site is two rooms. Files perform in the club; playing for yourself and
// practising happen at home in winter. Each room brings its own light.
export type RoomId = 'club' | 'winter'

export interface Theme {
  id: RoomId
  background: number

  whiteKey: number
  blackKey: number
  keyBorder: number
  // Strip of felt where the keys meet the fallboard.
  felt: number

  nowLine: number
  nowLineAlpha: number
  nowLineGlow: number

  gridLine: number
  beatLineAlpha: number
  barLineAlpha: number

  // UI accent as a Pixi hex; CSS gets its string form via `accentCSS()`.
  accent: number

  // Per-track light, indexed by MidiTrack.colorIndex. Taken from the painting:
  // lamps, lampshades, bottles, brick, the street at the top of the stairs.
  trackColors: number[]
}

// 0xRRGGBB → '#rrggbb'. Lives here so the renderer never imports UI code.
export function hexToCSS(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`
}

export function accentCSS(theme: Theme): string {
  return hexToCSS(theme.accent)
}

// Colour for the user's own live notes, dust, and key highlights.
export function liveNoteColor(theme: Theme): number {
  return theme.trackColors[0] ?? theme.nowLine
}

export function getTrackColor(track: MidiTrack, theme: Theme): number {
  return theme.trackColors[track.colorIndex % theme.trackColors.length]!
}

export const clubTheme: Theme = {
  id: 'club',
  background: 0x0c0705,
  whiteKey: 0xe4d6b8,
  blackKey: 0x17100c,
  keyBorder: 0x2a1a12,
  felt: 0x5e1a1a,
  nowLine: 0xe9bd76,
  nowLineAlpha: 0.5,
  nowLineGlow: 0xd68a3c,
  gridLine: 0xf0d9b0,
  beatLineAlpha: 0.022,
  barLineAlpha: 0.06,
  accent: 0xe0a458,
  trackColors: [0xf4b254, 0xe0643c, 0xa9bd84, 0xe9d8b0, 0xd9788a, 0x86b3ab, 0xc99554, 0xa3a9c8],
}

export const winterTheme: Theme = {
  id: 'winter',
  background: 0x0d0a08,
  whiteKey: 0xe2d7be,
  blackKey: 0x18130f,
  keyBorder: 0x2a2019,
  felt: 0x4a1f1c,
  nowLine: 0xf1cf8e,
  nowLineAlpha: 0.45,
  nowLineGlow: 0xd9a455,
  gridLine: 0xe8dcc4,
  beatLineAlpha: 0.022,
  barLineAlpha: 0.055,
  accent: 0xe6b566,
  trackColors: [0xf6cc78, 0x9db8dc, 0xdf8e64, 0xb8c596, 0xeee0bf, 0xc98a96, 0x8fb5b8, 0xc9a26a],
}

export const THEMES: readonly Theme[] = [clubTheme, winterTheme]

export function roomTheme(id: RoomId): Theme {
  return id === 'winter' ? winterTheme : clubTheme
}
