import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotePainter } from './NotePainter'

const { light, bars } = vi.hoisted(() => {
  const style = () => ({
    container: {},
    begin: vi.fn(),
    place: vi.fn(),
    end: vi.fn(),
    clear: vi.fn(),
    destroy: vi.fn(),
  })
  return { light: style(), bars: style() }
})

vi.mock('pixi.js', () => ({
  Container: class {
    addChild() {}
  },
}))
vi.mock('./LightNotes', () => ({
  LightNotes: class {
    constructor() {
      Object.assign(this, light)
    }
  },
}))
vi.mock('./BarNotes', () => ({
  BarNotes: class {
    constructor() {
      Object.assign(this, bars)
    }
  },
}))

function drawAt(solid: number) {
  const painter = new NotePainter()
  painter.setSolid(solid)
  painter.begin(500)
  painter.place(10, 20, 30, 40, 0xffffff, 0.8, 1, 0.5, true, true)
  painter.end()
}

describe('NotePainter', () => {
  beforeEach(() => vi.clearAllMocks())

  it('draws only light from the bench and only bars at the piano', () => {
    drawAt(0)
    expect(light.place).toHaveBeenCalledOnce()
    expect(bars.place).not.toHaveBeenCalled()
    expect(bars.clear).toHaveBeenCalled()

    vi.clearAllMocks()
    drawAt(1)
    expect(bars.place).toHaveBeenCalledOnce()
    expect(light.place).not.toHaveBeenCalled()
    expect(light.clear).toHaveBeenCalled()
  })

  it('shares the opacity between them on the way', () => {
    drawAt(0.25)
    expect(light.place.mock.calls[0]![5]).toBeCloseTo(0.6)
    expect(bars.place.mock.calls[0]![5]).toBeCloseTo(0.2)
  })
})
