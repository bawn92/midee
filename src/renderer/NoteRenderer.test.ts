import { Container } from 'pixi.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MidiTrack } from '../core/midi/types'
import { NoteRenderer } from './NoteRenderer'
import { clubTheme, winterTheme } from './theme'
import { Viewport } from './viewport'

const { light } = vi.hoisted(() => ({
  light: { begin: vi.fn(), place: vi.fn(), end: vi.fn(), clear: vi.fn(), destroy: vi.fn() },
}))

vi.mock('pixi.js', () => {
  class MockContainer {
    children: MockContainer[] = []
    visible = true
    renderable = true
    mask: MockContainer | null = null
    addChild(child: MockContainer) {
      this.children.push(child)
      return child
    }
    destroy() {}
  }
  class MockGraphics extends MockContainer {
    clear = () => this
    rect = vi.fn(() => this)
    fill = () => this
  }
  return { Container: MockContainer, Graphics: MockGraphics }
})
vi.mock('./NotePainter', () => ({
  NotePainter: class {
    container = new Container()
    begin = light.begin
    place = light.place
    end = light.end
    clear = light.clear
    destroy = light.destroy
  },
}))
vi.mock('./noteLabels', () => ({
  NoteLabelLayer: class {
    container = new Container()
    isActive = false
    clear() {}
  },
}))

const track: MidiTrack = {
  id: 'held-note',
  name: 'Piano',
  channel: 0,
  instrument: 0,
  isDrum: false,
  colorIndex: 0,
  notes: [{ pitch: 60, time: 2, duration: 4, velocity: 0.8 }],
}
const visible = new Set([track.id])

function setup() {
  const viewport = new Viewport({
    canvasWidth: 800,
    canvasHeight: 500,
    keyboardHeight: 100,
    pixelsPerSecond: 100,
  })
  return { viewport, renderer: new NoteRenderer(clubTheme) }
}
const lastPlaced = () => light.place.mock.calls.at(-1)!

beforeEach(() => vi.clearAllMocks())

describe('note consumption', () => {
  it('keeps a note its full length while it sinks past the keys, clipped not squeezed', () => {
    const { viewport, renderer } = setup()
    for (const time of [1, 2, 3, 5.99]) {
      renderer.draw([track], time, viewport, visible, null)
      const [, y, , height] = lastPlaced()
      expect(height).toBe(400)
      expect(y).toBeCloseTo(400 - (6 - time) * 100)
    }
    const lights = renderer.container.children.find((c) => c.mask)!
    expect(lights.mask).toMatchObject({ visible: true, renderable: true })
  })

  it('follows duration × zoom after a seek and a resize', () => {
    const { viewport, renderer } = setup()
    renderer.draw([track], 5, viewport, visible, null)
    viewport.update({ pixelsPerSecond: 150, canvasHeight: 600 })
    renderer.draw([track], 3, viewport, visible, null)
    expect(lastPlaced()[3]).toBe(600)
    expect(light.begin).toHaveBeenLastCalledWith(500)
  })

  it('draws nothing once the note is over', () => {
    const { viewport, renderer } = setup()
    renderer.draw([track], 6, viewport, visible, null)
    expect(light.place).not.toHaveBeenCalled()
  })
})

describe('which notes are lit', () => {
  it('lights a note only while it sounds', () => {
    const { viewport, renderer } = setup()
    const active = (time: number) => {
      renderer.draw([track], time, viewport, visible, null)
      return lastPlaced()[8]
    }
    expect(active(1.9)).toBe(false)
    expect(active(2)).toBe(true)
    expect(active(5.9)).toBe(true)
  })

  it('fades tracks outside the practice focus and never lights them', () => {
    const { viewport, renderer } = setup()
    renderer.draw([track], 3, viewport, visible, null)
    const focused = lastPlaced()[5]
    renderer.draw([track], 3, viewport, visible, new Set(['another']))
    expect(lastPlaced()[5]).toBeLessThan(focused / 3)
    expect(lastPlaced()[8]).toBe(false)
  })

  it('takes its colours from the room', () => {
    const { viewport, renderer } = setup()
    renderer.draw([track], 3, viewport, visible, null)
    expect(lastPlaced()[4]).toBe(clubTheme.trackColors[0])
    renderer.updateTheme(winterTheme)
    renderer.draw([track], 3, viewport, visible, null)
    expect(lastPlaced()[4]).toBe(winterTheme.trackColors[0])
  })
})
