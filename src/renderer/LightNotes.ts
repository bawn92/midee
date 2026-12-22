import { Container, NineSliceSprite, Sprite, Texture } from 'pixi.js'

// Notes as light falling through a hazy room: a soft-edged beam, brightest at the
// end that lands on the key and thinning towards the release, with a pool on the
// keys while it sounds. One material
// serves scheduled, held, released and loop notes. Timing and layout stay in
// the renderers that call `place`; this owns only the sprites.
//
// Constraint: textures are white and baked once, colour is a tint, and nothing
// here uses a filter, so a dense score costs four batched sprites per note.

const HALO_REACH = 22
const HALO_CAP = 32

interface Beam {
  halo: NineSliceSprite
  body: NineSliceSprite
  heart: NineSliceSprite
  shaft: Sprite
  pool: Sprite
}

export class LightNotes {
  readonly container = new Container({ label: 'light-notes' })
  private halos = new Container()
  private bodies = new Container()
  private hearts = new Container()
  private strikes = new Container()
  private strokeTexture = makeStroke()
  private haloTexture = makeHalo()
  private heartTexture = makeHeart()
  private shaftTexture = makeShaft()
  private poolTexture = makePool()
  private beams: Beam[] = []
  private used = 0
  private strikeLineY = Number.POSITIVE_INFINITY

  constructor() {
    this.container.addChild(this.halos, this.bodies, this.hearts, this.strikes)
  }

  begin(strikeLineY: number): void {
    this.strikeLineY = strikeLineY
    this.used = 0
    this.container.visible = true
  }

  // `height` is the full note duration, including any part already below the
  // keys: the caller clips a consumed note, it is never squeezed.
  place(
    x: number,
    y: number,
    width: number,
    height: number,
    color: number,
    alpha: number,
    time: number,
    onset: number,
    active: boolean,
  ): void {
    const beam = this.beams[this.used++] ?? this.addBeam()
    const { halo, body, heart, shaft, pool } = beam
    const mid = x + width / 2

    halo.position.set(x - HALO_REACH, y - HALO_REACH)
    halo.setSize(width + HALO_REACH * 2, height + HALO_REACH * 2)
    halo.tint = color
    halo.alpha = alpha * (active ? 0.55 : 0.27)
    halo.visible = true

    body.position.set(x, y)
    body.setSize(width, height)
    body.tint = color
    body.alpha = alpha * (active ? 1 : 0.92)
    body.visible = true

    heart.position.set(x + width * 0.12, y + 1)
    heart.setSize(width * 0.76, Math.max(1, height - 2))
    heart.tint = warmWhite(color)
    heart.alpha = alpha * (active ? 0.9 : 0.5)
    heart.visible = true

    shaft.visible = pool.visible = active
    if (!active) return
    const strike = Math.exp(-Math.max(0, time - onset) * 5)
    shaft.position.set(mid, this.strikeLineY)
    shaft.width = width * 5 + 34
    shaft.height = 230 + strike * 50
    shaft.tint = color
    shaft.alpha = alpha * (0.15 + strike * 0.2)
    pool.position.set(mid, this.strikeLineY)
    pool.width = width * (3.4 + strike) + 26
    pool.height = 30 + strike * 14
    pool.tint = warmWhite(color)
    pool.alpha = alpha * (0.42 + strike * 0.4)
  }

  end(): void {
    for (let i = this.used; i < this.beams.length; i++) {
      const b = this.beams[i]!
      if (!b.body.visible) break
      b.halo.visible = b.body.visible = b.heart.visible = b.shaft.visible = b.pool.visible = false
    }
  }

  clear(): void {
    this.used = 0
    this.end()
    this.container.visible = false
  }

  destroy(): void {
    this.container.destroy({ children: true })
    this.strokeTexture.destroy(true)
    this.haloTexture.destroy(true)
    this.heartTexture.destroy(true)
    this.shaftTexture.destroy(true)
    this.poolTexture.destroy(true)
  }

  private addBeam(): Beam {
    const slice = (texture: Texture, cap: number, side = cap): NineSliceSprite =>
      new NineSliceSprite({
        texture,
        leftWidth: side,
        rightWidth: side,
        topHeight: cap,
        bottomHeight: cap,
      })
    const beam: Beam = {
      halo: slice(this.haloTexture, HALO_CAP),
      body: slice(this.strokeTexture, 10, 7),
      heart: slice(this.heartTexture, 14, 7),
      shaft: new Sprite(this.shaftTexture),
      pool: new Sprite(this.poolTexture),
    }
    beam.halo.blendMode = beam.heart.blendMode = 'add'
    beam.shaft.blendMode = beam.pool.blendMode = 'add'
    beam.shaft.anchor.set(0.5, 1)
    beam.pool.anchor.set(0.5)
    this.halos.addChild(beam.halo)
    this.bodies.addChild(beam.body)
    this.hearts.addChild(beam.heart)
    this.strikes.addChild(beam.shaft, beam.pool)
    this.beams.push(beam)
    return beam
  }
}

function warmWhite(color: number): number {
  const mix = (shift: number, to: number): number =>
    Math.round(((color >> shift) & 255) * 0.45 + to * 0.55)
  return (mix(16, 255) << 16) | (mix(8, 240) << 8) | mix(0, 208)
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return [c, c.getContext('2d')!]
}

// The beam itself. Its edge is feathered over a few pixels, since light has no
// outline, and faint streaks run its length like bristle marks in the paint.
function makeStroke(): Texture {
  const [c, ctx] = canvas(32, 160)
  for (let i = 0; i < 6; i++) {
    ctx.beginPath()
    ctx.roundRect(i * 0.8, i * 0.8, 32 - i * 1.6, 160 - i * 1.6, 7 - i * 0.6)
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.fill()
  }
  let seed = 41
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
  ctx.globalCompositeOperation = 'source-atop'
  for (let i = 0; i < 46; i++) {
    const x = random() * 32
    const top = random() * 90 - 30
    ctx.strokeStyle =
      random() < 0.5
        ? `rgba(255,255,255,${0.1 + random() * 0.22})`
        : `rgba(130,100,80,${random() * 0.22})`
    ctx.lineWidth = 0.6 + random() * 1.6
    ctx.beginPath()
    ctx.moveTo(x, top)
    ctx.lineTo(x + random() * 1.6 - 0.8, top + 60 + random() * 90)
    ctx.stroke()
  }
  ctx.globalCompositeOperation = 'destination-in'
  const fade = ctx.createLinearGradient(0, 0, 0, 160)
  fade.addColorStop(0, 'rgba(0,0,0,0.4)')
  fade.addColorStop(0.45, 'rgba(0,0,0,0.66)')
  fade.addColorStop(1, 'rgba(0,0,0,1)')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 32, 160)
  return Texture.from(c)
}

function makeHalo(): Texture {
  const size = HALO_CAP * 2
  const [c, ctx] = canvas(size, size)
  const g = ctx.createRadialGradient(HALO_CAP, HALO_CAP, 0, HALO_CAP, HALO_CAP, HALO_CAP)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.14)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return Texture.from(c)
}

function makeHeart(): Texture {
  const [c, ctx] = canvas(16, 96)
  const across = ctx.createLinearGradient(0, 0, 16, 0)
  across.addColorStop(0, 'rgba(255,255,255,0)')
  across.addColorStop(0.5, 'rgba(255,255,255,1)')
  across.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = across
  ctx.fillRect(0, 0, 16, 96)
  ctx.globalCompositeOperation = 'destination-in'
  const down = ctx.createLinearGradient(0, 0, 0, 96)
  down.addColorStop(0, 'rgba(0,0,0,0)')
  down.addColorStop(0.55, 'rgba(0,0,0,0.28)')
  down.addColorStop(1, 'rgba(0,0,0,1)')
  ctx.fillStyle = down
  ctx.fillRect(0, 0, 16, 96)
  return Texture.from(c)
}

// The cone a lamp throws up through smoke: narrow at the key, wide and gone by
// the top.
function makeShaft(): Texture {
  const [c, ctx] = canvas(96, 192)
  for (let y = 0; y < 192; y++) {
    const up = 1 - y / 192
    const half = 10 + up * 38
    const strength = (1 - up) ** 1.7
    const row = ctx.createLinearGradient(48 - half, 0, 48 + half, 0)
    row.addColorStop(0, 'rgba(255,255,255,0)')
    row.addColorStop(0.5, `rgba(255,255,255,${strength})`)
    row.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = row
    ctx.fillRect(0, y, 96, 1)
  }
  return Texture.from(c)
}

function makePool(): Texture {
  const [c, ctx] = canvas(96, 96)
  const g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.2, 'rgba(255,255,255,0.5)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.13)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 96, 96)
  return Texture.from(c)
}
