import { Container, Sprite, Texture } from 'pixi.js'

// Dust in the light. A struck key stirs a few motes that turn over in the beam
// and settle; a held key keeps a mote or two in the air.
//
// Constraint: every mote is placed from its own age in closed form, off a
// seeded generator that `clear()` rewinds, so an export draws the same dust at
// any frame rate and on every take.

const ONSET_MOTES = 9
const SUSTAIN_MOTES = 1
const MAX_MOTES = 360
const TEXTURE_RADIUS = 16

interface Mote {
  sprite: Sprite
  x: number
  y: number
  age: number
  life: number
  size: number
  rise: number
  drift: number
  phase: number
}

export class ParticleSystem {
  readonly container = new Container({ label: 'dust' })
  enabled = true

  private texture = makeMote()
  private idle: Mote[] = []
  private active: Mote[] = []
  private seed = 1

  constructor() {
    this.container.blendMode = 'add'
  }

  // Keeps the ticker alive until the last mote has settled.
  get hasActive(): boolean {
    return this.active.length > 0
  }

  /** `x, y` is the middle of the key's top edge. */
  burst(x: number, y: number, color: number, keyWidth = 20): void {
    this.stir(x, y, color, keyWidth, ONSET_MOTES)
  }

  sustainBurst(x: number, y: number, color: number, keyWidth = 20): void {
    this.stir(x, y, color, keyWidth, SUSTAIN_MOTES)
  }

  update(dt: number): void {
    // A static repaint (seek, resize, preview) must not move the dust.
    if (dt <= 0) return
    for (let i = this.active.length - 1; i >= 0; i--) {
      const m = this.active[i]!
      m.age += dt
      if (m.age >= m.life) {
        m.sprite.visible = false
        this.active[i] = this.active[this.active.length - 1]!
        this.active.pop()
        this.idle.push(m)
      } else {
        settle(m)
      }
    }
  }

  clear(): void {
    for (const m of this.active) {
      m.sprite.visible = false
      this.idle.push(m)
    }
    this.active.length = 0
    this.seed = 1
  }

  destroy(): void {
    this.clear()
    this.container.destroy({ children: true })
    this.texture.destroy(true)
    this.idle = []
  }

  private stir(x: number, y: number, color: number, keyWidth: number, count: number): void {
    if (!this.enabled) return
    for (let i = 0; i < count && this.active.length < MAX_MOTES; i++) {
      const m = this.idle.pop() ?? this.addMote()
      const across = this.random() + this.random() - 1
      m.x = x + across * keyWidth * 0.9
      m.y = y - this.random() * 6
      m.age = 0
      m.life = 1.3 + this.random() * 1.9
      m.size = 0.9 + this.random() ** 2 * 2
      m.rise = 46 + this.random() * 110
      m.drift = across * 26 + (this.random() - 0.4) * 30
      m.phase = this.random() * Math.PI * 2
      m.sprite.tint = color
      m.sprite.visible = true
      settle(m)
      this.active.push(m)
    }
  }

  private addMote(): Mote {
    const sprite = new Sprite(this.texture)
    sprite.anchor.set(0.5)
    this.container.addChild(sprite)
    return { sprite, x: 0, y: 0, age: 0, life: 1, size: 1, rise: 0, drift: 0, phase: 0 }
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0
    return (this.seed >>> 0) / 4294967296
  }
}

function settle(m: Mote): void {
  const u = m.age / m.life
  const lift = 1 - Math.exp(-m.age * 1.5)
  const s = m.sprite
  s.position.set(
    m.x + m.drift * lift + Math.sin(m.phase + m.age * 1.7) * 5 * u,
    m.y - m.rise * lift + 9 * u * u,
  )
  // Motes flash as they turn to face the lamp.
  const turn = 0.45 + 0.55 * Math.abs(Math.sin(m.phase + m.age * 3.1))
  s.alpha = Math.min(1, m.age * 9) * (1 - u) ** 1.3 * turn
  s.scale.set((m.size * 2.4) / TEXTURE_RADIUS)
}

function makeMote(): Texture {
  const c = document.createElement('canvas')
  c.width = c.height = TEXTURE_RADIUS * 2
  const ctx = c.getContext('2d')!
  const r = TEXTURE_RADIUS
  const g = ctx.createRadialGradient(r, r, 0, r, r, r)
  g.addColorStop(0, 'rgba(255,250,238,1)')
  g.addColorStop(0.3, 'rgba(255,246,226,0.7)')
  g.addColorStop(0.55, 'rgba(255,240,210,0.16)')
  g.addColorStop(1, 'rgba(255,240,210,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, r * 2, r * 2)
  return Texture.from(c)
}
