import { CanvasSource, Container, NineSliceSprite, Sprite, Texture } from 'pixi.js'

// Notes as plain solid bars, the way falling-notes rolls have always drawn them:
// flat colour, a hard edge, black keys darker and in front. Used when the view
// moves in to the piano and the notes have to be read rather than watched.
//
// Constraint: same as LightNotes. White textures baked once, colour is a tint,
// no filters.

const CAP = 7
const HALO_REACH = 18
const HALO_CAP = 24
const SHARP_SHADE = 0.74

// Hands out sprites in order each frame and hides the ones left over.
class Pool<T extends { visible: boolean }> {
  private items: T[] = []
  private used = 0

  constructor(private make: () => T) {}

  begin(): void {
    this.used = 0
  }

  next(): T {
    let item = this.items[this.used]
    if (!item) {
      item = this.make()
      this.items.push(item)
    }
    this.used++
    item.visible = true
    return item
  }

  end(): void {
    for (let i = this.used; i < this.items.length; i++) {
      if (!this.items[i]!.visible) break
      this.items[i]!.visible = false
    }
  }
}

export class BarNotes {
  readonly container = new Container({ label: 'bar-notes' })
  private strikes = new Container()
  private naturals = new Container()
  private sharps = new Container()
  private barTexture = makeBar()
  private haloTexture = makeHalo()
  private naturalPool = new Pool(() => this.addBar(this.naturals))
  private sharpPool = new Pool(() => this.addBar(this.sharps))
  private haloPool = new Pool(() => this.addHalo())
  private strikePool = new Pool(() => this.addStrike())
  private pools = [this.naturalPool, this.sharpPool, this.haloPool, this.strikePool]
  private strikeLineY = Number.POSITIVE_INFINITY

  constructor() {
    this.container.addChild(this.strikes, this.naturals, this.sharps)
  }

  begin(strikeLineY: number): void {
    this.strikeLineY = strikeLineY
    this.container.visible = true
    for (const pool of this.pools) pool.begin()
  }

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
    sharp: boolean,
  ): void {
    const body = shade(color, sharp ? SHARP_SHADE : 1)
    const strike = active ? Math.exp(-Math.max(0, time - onset) * 5) : 0
    const bar = (sharp ? this.sharpPool : this.naturalPool).next()
    bar.position.set(x, y)
    bar.setSize(width, height)
    bar.tint = active ? towardWhite(body, 0.24 + strike * 0.3) : body
    // Solid bars at the light's own opacity look washed out, so quiet notes
    // keep more of theirs.
    bar.alpha = alpha ** 0.4
    if (!active) return

    const halo = this.haloPool.next()
    halo.position.set(x - HALO_REACH, y - HALO_REACH)
    halo.setSize(width + HALO_REACH * 2, height + HALO_REACH * 2)
    halo.tint = color
    halo.alpha = alpha * (0.3 + strike * 0.3)

    const glow = this.strikePool.next()
    glow.position.set(x + width / 2, this.strikeLineY)
    glow.width = width * (2 + strike * 0.6) + 20
    glow.height = 26 + strike * 14
    glow.tint = towardWhite(color, 0.4)
    glow.alpha = alpha * (0.4 + strike * 0.4)
  }

  end(): void {
    for (const pool of this.pools) pool.end()
  }

  clear(): void {
    for (const pool of this.pools) {
      pool.begin()
      pool.end()
    }
    this.container.visible = false
  }

  destroy(): void {
    this.container.destroy({ children: true })
    this.barTexture.destroy(true)
    this.haloTexture.destroy(true)
  }

  private addBar(parent: Container): NineSliceSprite {
    return parent.addChild(slice(this.barTexture, CAP))
  }

  private addHalo(): NineSliceSprite {
    const halo = this.strikes.addChild(slice(this.haloTexture, HALO_CAP))
    halo.blendMode = 'add'
    return halo
  }

  private addStrike(): Sprite {
    const glow = this.strikes.addChild(new Sprite(this.haloTexture))
    glow.anchor.set(0.5)
    glow.blendMode = 'add'
    return glow
  }
}

function slice(texture: Texture, cap: number): NineSliceSprite {
  return new NineSliceSprite({
    texture,
    leftWidth: cap,
    rightWidth: cap,
    topHeight: cap,
    bottomHeight: cap,
  })
}

function shade(color: number, level: number): number {
  const c = (shift: number): number => Math.round(((color >> shift) & 255) * level)
  return (c(16) << 16) | (c(8) << 8) | c(0)
}

function towardWhite(color: number, amount: number): number {
  const c = (shift: number, to: number): number =>
    Math.round(((color >> shift) & 255) * (1 - amount) + to * amount)
  return (c(16, 255) << 16) | (c(8, 246) << 8) | c(0, 226)
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = c.height = size
  return [c, c.getContext('2d')!]
}

// Baked at twice its size so the corners and the edge line stay crisp on a
// high-density screen.
function makeBar(): Texture {
  const size = 24
  const [c, ctx] = canvas(size * 2)
  ctx.scale(2, 2)
  ctx.beginPath()
  ctx.roundRect(0, 0, size, size, 4)
  ctx.fillStyle = '#6b6b6b'
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(1, 1, size - 2, size - 2, 3)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(2.25, 2.25, size - 4.5, size - 4.5, 2)
  ctx.fillStyle = '#f0f0f0'
  ctx.fill()
  return new Texture({ source: new CanvasSource({ resource: c, resolution: 2 }) })
}

function makeHalo(): Texture {
  const r = HALO_CAP
  const [c, ctx] = canvas(r * 2)
  const g = ctx.createRadialGradient(r, r, 0, r, r, r)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.5)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.12)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, r * 2, r * 2)
  return Texture.from(c)
}
