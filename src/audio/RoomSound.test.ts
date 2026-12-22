import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RoomSound } from './RoomSound'

const { gains, players } = vi.hoisted(() => ({
  gains: [] as { gain: { rampTo: ReturnType<typeof vi.fn> } }[],
  players: [] as { load: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> }[],
}))

vi.mock('tone', () => ({
  getContext: () => ({}),
  Gain: class {
    gain = { rampTo: vi.fn() }
    constructor() {
      gains.push(this)
    }
    connect() {
      return this
    }
    dispose() {}
  },
  Player: class {
    disposed = false
    load = vi.fn(() => Promise.resolve())
    start = vi.fn()
    constructor() {
      players.push(this)
    }
    connect() {
      return this
    }
    dispose() {
      this.disposed = true
    }
  },
}))
vi.mock('./masterBus', () => ({ getMasterBus: () => ({}) }))

const level = (voice = 0): number => gains[voice]!.gain.rampTo.mock.calls.at(-1)![0]

let sound: RoomSound

beforeEach(() => {
  vi.useFakeTimers()
  gains.length = players.length = 0
})
afterEach(() => {
  sound.dispose()
  vi.useRealTimers()
})

describe('RoomSound', () => {
  it('loads nothing before the first gesture, whatever else happens', () => {
    sound = new RoomSound(true)
    sound.enter('winter')
    sound.setPlaying(true)
    sound.heard()
    expect(players).toHaveLength(0)
    sound.start()
    expect(players).toHaveLength(1)
  })

  it('never downloads a room for someone who has it switched off', () => {
    sound = new RoomSound(false)
    sound.start()
    sound.enter('winter')
    expect(players).toHaveLength(0)
    sound.setEnabled(true)
    expect(players).toHaveLength(1)
    expect(level()).toBeGreaterThan(0)
    sound.setEnabled(false)
    expect(level()).toBe(0)
  })

  it('crosses from one room to the other', () => {
    sound = new RoomSound(true)
    sound.start()
    sound.enter('winter')
    expect(players).toHaveLength(2)
    expect(level(0)).toBe(0)
    expect(level(1)).toBeGreaterThan(0)
    sound.enter('club')
    expect(players).toHaveLength(2)
    expect(level(0)).toBeGreaterThan(0)
    expect(level(1)).toBe(0)
  })

  it('drops under a piece and comes back after it', () => {
    sound = new RoomSound(true)
    sound.start()
    const full = level()
    sound.setPlaying(true)
    expect(level()).toBeLessThan(full / 2)
    sound.setPlaying(false)
    expect(level()).toBe(full)
  })

  it('hushes for live notes until they have stopped for a while', () => {
    sound = new RoomSound(true)
    sound.start()
    const full = level()
    sound.heard()
    vi.advanceTimersByTime(4000)
    sound.heard()
    vi.advanceTimersByTime(4000)
    expect(level()).toBeLessThan(full / 2)
    vi.advanceTimersByTime(2000)
    expect(level()).toBe(full)
  })
})
