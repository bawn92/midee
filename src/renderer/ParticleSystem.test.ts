import { type Sprite, Texture } from 'pixi.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ParticleSystem } from './ParticleSystem'

// Exercise the actual lifecycle and motion without a GPU. Drawing and texture
// upload are covered by the browser tests.
vi.mock('pixi.js', () => {
  class Point {
    x = 0
    y = 0
    set(x: number, y = x) {
      this.x = x
      this.y = y
    }
  }
  class MockSprite {
    anchor = new Point()
    position = new Point()
    scale = new Point()
    visible = false
    alpha = 1
    tint = 0xffffff
  }
  return {
    Container: class {
      children: MockSprite[] = []
      addChild(sprite: MockSprite) {
        this.children.push(sprite)
      }
      destroy() {
        this.children = []
      }
    },
    Sprite: MockSprite,
    Texture: { from: vi.fn(() => ({ destroy: vi.fn() })) },
  }
})

const ONSET = 9

beforeEach(() => {
  vi.mocked(Texture.from).mockClear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
  } as unknown as ReturnType<HTMLCanvasElement['getContext']>)
})
afterEach(() => vi.restoreAllMocks())

function snapshot(system: ParticleSystem) {
  return (system.container.children as Sprite[])
    .filter((sprite) => sprite.visible)
    .map((sprite) => ({
      x: sprite.position.x,
      y: sprite.position.y,
      alpha: sprite.alpha,
      scale: sprite.scale.x,
      tint: sprite.tint,
    }))
    .sort((a, b) => a.x - b.x || a.y - b.y)
}

describe('dust', () => {
  it('drifts the same way at 30, 60 and 120 fps', () => {
    const [slow, ...others] = [30, 60, 120].map((fps) => {
      const system = new ParticleSystem()
      system.burst(200, 400, 0xf4b254)
      for (let i = 0; i < fps / 2; i++) system.update(1 / fps)
      return snapshot(system)
    })
    expect(slow).toHaveLength(ONSET)
    for (const other of others) {
      expect(other).toHaveLength(ONSET)
      other.forEach((mote, i) => {
        for (const key of ['x', 'y', 'alpha', 'scale', 'tint'] as const) {
          expect(mote[key]).toBeCloseTo(slow![i]![key], 8)
        }
      })
    }
  })

  it('replays the same take after clear(), and holds still on a zero-delta repaint', () => {
    const system = new ParticleSystem()
    const take = () => {
      system.burst(200, 400, 0xf4b254)
      system.update(0.2)
      system.sustainBurst(200, 400, 0xf4b254)
      system.update(0.15)
      return snapshot(system)
    }
    const first = take()
    for (let i = 0; i < 10; i++) system.update(0)
    expect(snapshot(system)).toEqual(first)
    system.clear()
    expect(system.hasActive).toBe(false)
    expect(take()).toEqual(first)
  })

  it('rises off the key', () => {
    const system = new ParticleSystem()
    system.burst(200, 400, 0xf4b254)
    system.update(0.6)
    for (const mote of snapshot(system)) expect(mote.y).toBeLessThan(400)
  })

  it('stays bounded through dense chords, then settles and reuses its motes', () => {
    const system = new ParticleSystem()
    for (let i = 0; i < 200; i++) system.burst(i * 5, 400, 0xf4b254)
    const most = snapshot(system).length
    expect(most).toBeLessThan(200 * ONSET)
    system.update(5)
    expect(system.hasActive).toBe(false)
    system.burst(200, 400, 0xf4b254)
    expect(snapshot(system)).toHaveLength(ONSET)
    expect(system.container.children).toHaveLength(most)
  })

  it('makes one texture for good, and none when disabled bursts are asked for', () => {
    const system = new ParticleSystem()
    system.enabled = false
    system.burst(200, 400, 0xf4b254)
    system.sustainBurst(200, 400, 0xf4b254)
    expect(system.hasActive).toBe(false)
    expect(Texture.from).toHaveBeenCalledOnce()
    const texture = vi.mocked(Texture.from).mock.results[0]!.value as Texture
    system.destroy()
    expect(texture.destroy).toHaveBeenCalledExactlyOnceWith(true)
  })
})
