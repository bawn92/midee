import { describe, expect, it } from 'vitest'
import { flameWaver } from './RoomScene'
import { ROOM_LAYOUTS } from './roomLayout'

describe('flameWaver', () => {
  it('stays gentle: never a strobe, and not a single sine', () => {
    const samples: number[] = []
    for (let i = 0; i < 240; i++) samples.push(flameWaver(i / 12, 0.4))
    expect(Math.max(...samples)).toBeLessThan(1.2)
    expect(Math.min(...samples)).toBeGreaterThan(-1.2)
    const unique = new Set(samples.map((n) => n.toFixed(3)))
    expect(unique.size).toBeGreaterThan(20)
    expect(flameWaver(1.2, 0.4)).not.toBeCloseTo(flameWaver(1.2, 2.1), 3)
  })
})

describe('room lamps', () => {
  it('gives the club table lamps and the New York shade a living flicker', () => {
    const club = ROOM_LAYOUTS.club.lamps.filter((lamp) => lamp.flicker >= 0.3)
    expect(club.length).toBeGreaterThanOrEqual(6)
    const shade = ROOM_LAYOUTS.winter.lamps.find((lamp) => lamp.x === 210 && lamp.radius === 70)
    expect(shade?.flicker).toBeGreaterThanOrEqual(0.35)
    const window = ROOM_LAYOUTS.winter.lamps.find((lamp) => lamp.color === 0x6f8fc4)
    expect(window?.flicker).toBeLessThan(0.05)
  })
})
