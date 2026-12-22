import { Container, Graphics, Mesh, MeshGeometry, RenderTexture, Sprite, Texture } from 'pixi.js'
import clubUrl from '../assets/rooms/club.webp'
import winterUrl from '../assets/rooms/winter.webp'
import { coverPainting, PAINTING_H, PAINTING_W, ROOM_LAYOUTS, type RoomLayout } from './roomLayout'
import type { RoomId } from './theme'

// The room behind the keys: a painting, with the lamps, smoke and snow in it
// moving. Drawn in Pixi rather than the DOM so exported videos are set in the
// room too.
//
// Motion is stepped at 12 frames a second, the way painted animation is shot.
// That is also what lets an otherwise idle page redraw so rarely, and why the
// room is painted onto a sheet of its own: at full frame rate the roll only lays
// down the sheet, and every layer of the room is redrawn just 12 times a second.

export const SCENE_FPS = 12
const CROSSFADE_SEC = 1.3
const RAISE_SEC = 1.8
const DIM_SEC = 0.9
// How far the painting drops while music plays, so the notes carry the light.
const HOUSE_LIGHTS_DOWN = 0.36
const SNOWFLAKES = 90
// Moved in to the piano, the painting goes out of focus: closer, darker, and
// only its colours left.
const FOCUS_PUSH_IN = 0.4
const WASH_SHARE = 0.72
const FOCUS_LEVEL = 0.8

const PAINTINGS: Record<RoomId, string> = { club: clubUrl, winter: winterUrl }

export class RoomScene {
  readonly container = new Container({ label: 'room' })

  private stage = new Container()
  private sheet = RenderTexture.create({ width: 1, height: 1 })
  private sheetQuad = layer(this.sheet, 1, 1)
  private stale = true
  private rooms: Partial<Record<RoomId, Room>> = {}
  private loading: Partial<Record<RoomId, Promise<void>>> = {}
  private wanted: RoomId = 'club'
  private shown: Room | null = null
  private leaving: Room | null = null
  private clock = 0
  private step = -1
  private dim = 0
  private dimTarget = 0
  private width = 1
  private height = 1
  private focus = 0
  private glow = makeGlow()
  private disposed = false

  /** `onReady` fires when a painting arrives after it was asked for. */
  constructor(
    private paint: (stage: Container, sheet: RenderTexture) => void,
    private still: () => boolean,
    private onReady: () => void,
  ) {
    this.container.addChild(this.sheetQuad)
  }

  /** True while a fade needs every frame; the slow drift of the room does not. */
  get isTransitioning(): boolean {
    return (
      this.leaving !== null ||
      (this.shown !== null && this.shown.raised < 1) ||
      this.dim !== this.dimTarget
    )
  }

  get hasMotion(): boolean {
    return this.shown !== null && !this.still()
  }

  enter(id: RoomId): void {
    this.wanted = id
    const room = this.rooms[id]
    if (room) this.show(room)
    else void this.load(id)
  }

  load(id: RoomId): Promise<void> {
    const pending = this.loading[id]
    if (pending) return pending
    const load = loadPainting(PAINTINGS[id]).then(
      (texture) => {
        if (this.disposed) {
          texture.destroy(true)
          return
        }
        const room = new Room(ROOM_LAYOUTS[id], texture, this.glow)
        room.layout(this.width, this.height, this.focus)
        this.rooms[id] = room
        if (this.wanted === id) {
          this.show(room)
          this.onReady()
        }
      },
      (err) => {
        // The roll works on the plain background; the next visit tries again.
        console.warn(`[RoomScene] could not load ${id}`, err)
        delete this.loading[id]
      },
    )
    this.loading[id] = load
    return load
  }

  layout(width: number, height: number, resolution: number): void {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.sheet.resize(this.width, this.height, resolution)
    this.sheetQuad.scale.set(this.width, this.height)
    this.sheetQuad.position.set(this.width / 2, this.height / 2)
    this.frame(this.height)
  }

  /**
   * Reframe the painting within the sheet already laid out, which has to be at
   * least this tall: cheap enough for every frame of a camera move.
   */
  frame(height: number): void {
    this.stale = true
    for (const room of Object.values(this.rooms)) room.layout(this.width, height, this.focus)
  }

  /** 0 = the room as painted, 1 = moved in to the piano. Takes effect on the next `frame`. */
  setFocus(focus: number): void {
    this.focus = focus
  }

  /** `playing` brings the house lights down. */
  update(dt: number, playing: boolean): void {
    if (dt > 0) {
      if (!this.still()) this.clock += dt
      this.dimTarget = playing ? 1 : 0
    }
    if (this.isTransitioning) this.stale = true
    if (this.still()) this.settle()
    else if (dt > 0) this.ease(dt)
    const step = Math.floor(this.clock * SCENE_FPS)
    const moved = step !== this.step
    this.step = step
    const frozen = this.still()
    for (const room of [this.leaving, this.shown]) {
      room?.light(this.dim, this.focus)
      if (moved || this.stale) room?.move(step / SCENE_FPS, frozen)
    }
    if (!this.shown || !(moved || this.stale)) return
    this.stale = false
    this.paint(this.stage, this.sheet)
  }

  /** Jump to the performance look at t = 0, so a render never opens on a fade. */
  cue(playing: boolean): void {
    this.clock = 0
    this.step = -1
    this.stale = true
    this.dimTarget = playing ? 1 : 0
    this.settle()
    this.update(0, playing)
  }

  destroy(): void {
    this.disposed = true
    for (const room of Object.values(this.rooms)) room.destroy()
    this.glow.destroy(true)
    this.sheetQuad.geometry.destroy()
    this.container.destroy({ children: true })
    this.stage.destroy({ children: true })
    this.sheet.destroy(true)
  }

  private show(room: Room): void {
    if (room === this.shown) return
    if (this.leaving && this.leaving !== room) this.stage.removeChild(this.leaving.container)
    this.leaving = this.shown
    this.shown = room
    room.raised = 0
    this.stage.addChild(room.container)
    this.stale = true
    room.move(Math.max(0, this.step) / SCENE_FPS, this.still())
    this.update(0, false)
  }

  private ease(dt: number): void {
    const toward = (from: number, to: number, seconds: number): number =>
      from < to ? Math.min(to, from + dt / seconds) : Math.max(to, from - dt / seconds)
    this.dim = toward(this.dim, this.dimTarget, DIM_SEC)
    if (!this.shown) return
    this.shown.raised = toward(this.shown.raised, 1, this.leaving ? CROSSFADE_SEC : RAISE_SEC)
    if (this.shown.raised === 1) this.dropLeaving()
  }

  private settle(): void {
    this.dim = this.dimTarget
    if (this.shown) this.shown.raised = 1
    this.dropLeaving()
  }

  private dropLeaving(): void {
    if (!this.leaving) return
    this.stage.removeChild(this.leaving.container)
    this.leaving = null
  }
}

interface Flame {
  glow: Mesh
  strength: number
  flicker: number
  phase: number
}

interface Flake {
  sprite: Sprite
  x: number
  y: number
  speed: number
  sway: number
  phase: number
}

class Room {
  readonly container = new Container()
  raised = 0

  private painting: Mesh
  private wash: Mesh
  private snow: Container | null = null
  private focus = 0
  private flames: Flame[] = []
  private haze: Mesh[] = []
  private flakes: Flake[] = []
  private owned: Texture[] = []

  constructor(
    private readonly room: RoomLayout,
    texture: Texture,
    glow: Texture,
  ) {
    this.owned.push(texture)
    const height = (PAINTING_W * texture.height) / texture.width
    this.painting = layer(texture, PAINTING_W, height)
    this.painting.position.set(PAINTING_W / 2, height / 2)
    this.container.addChild(this.painting)
    if (room.panes.length > 0) this.hangSnow()
    const blurred = makeWash(texture, room.wash)
    this.owned.push(blurred)
    this.wash = layer(blurred, PAINTING_W, height)
    this.wash.position.copyFrom(this.painting.position)
    this.container.addChild(this.wash)
    if (room.haze) this.hangHaze()
    room.lamps.forEach((lamp, i) => {
      const light = layer(glow, lamp.radius * 2, lamp.radius * 2)
      light.position.set(lamp.x, lamp.y)
      light.tint = lamp.color
      light.blendMode = 'add'
      this.container.addChild(light)
      this.flames.push({
        glow: light,
        strength: lamp.strength,
        flicker: lamp.flicker,
        phase: i * 2.399,
      })
    })
  }

  layout(width: number, height: number, focus: number): void {
    const p = coverPainting(this.room, width, height)
    // The camera moves in towards the keys, at the bottom of the picture.
    const push = 1 + focus * FOCUS_PUSH_IN
    this.container.scale.set(p.scale * push)
    this.container.position.set(
      width / 2 - (width / 2 - p.x) * push,
      height - (height - p.y) * push,
    )
  }

  light(dim: number, focus: number): void {
    this.container.alpha = smooth(this.raised)
    this.focus = focus
    const level = 1 - smooth(dim) * HOUSE_LIGHTS_DOWN
    this.painting.tint = lampTint(level)
    this.painting.visible = focus < 1
    this.wash.tint = lampTint(level * (1 + (FOCUS_LEVEL - 1) * focus))
    this.wash.alpha = focus
    this.wash.visible = focus > 0
    if (this.snow) this.snow.visible = focus < 1
  }

  move(t: number, still: boolean): void {
    for (const f of this.flames) {
      const waver = still ? 0 : flameWaver(t, f.phase)
      f.glow.alpha = f.strength * (1 + waver * f.flicker) * (1 - this.focus * 0.8)
      // The flame also grows and shrinks a little, like a candle in still air.
      const bloom = still ? 1 : 1 + waver * f.flicker * 0.16
      f.glow.scale.set(bloom)
    }
    this.haze.forEach((h, i) => {
      const side = i === 0 ? 1 : -1
      h.position.set(
        PAINTING_W * 0.56 + side * Math.sin(t * 0.05 + i * 2) * 90,
        300 + i * 34 + Math.sin(t * 0.08 + i) * 12,
      )
      h.alpha = (0.1 + 0.035 * Math.sin(t * 0.13 + i * 1.8)) * (1 - this.focus * 0.6)
    })
    for (const f of this.flakes) {
      const y = (f.y + t * f.speed) % 352
      f.sprite.position.set(f.x + Math.sin(t * 0.7 + f.phase) * f.sway + y * 0.05, y - 5)
    }
  }

  destroy(): void {
    for (const m of [this.painting, this.wash, ...this.haze, ...this.flames.map((f) => f.glow)]) {
      m.geometry.destroy()
    }
    this.container.destroy({ children: true })
    for (const t of this.owned) t.destroy(true)
  }

  private hangHaze(): void {
    const texture = makeHaze()
    this.owned.push(texture)
    for (let i = 0; i < 2; i++) {
      const h = layer(texture, i === 0 ? 1020 : 1240, 330)
      h.tint = i === 0 ? 0xc79a68 : 0x9b8268
      h.blendMode = 'add'
      this.container.addChild(h)
      this.haze.push(h)
    }
  }

  private hangSnow(): void {
    const texture = makeFlake()
    this.owned.push(texture)
    const glass = new Graphics()
    for (const p of this.room.panes) glass.rect(p.x, p.y, p.w, p.h)
    glass.fill(0xffffff)
    const snow = new Container()
    snow.mask = glass
    this.snow = snow
    this.container.addChild(glass, snow)
    const random = seeded(7)
    for (let i = 0; i < SNOWFLAKES; i++) {
      const near = random() ** 2.2
      const sprite = new Sprite(texture)
      sprite.anchor.set(0.5)
      sprite.width = 1.7 + near * 3
      sprite.height = 1.6 + near * 2.4
      sprite.rotation = random() * 3
      sprite.tint = 0xdfe7f2
      sprite.alpha = 0.34 + near * 0.5
      snow.addChild(sprite)
      this.flakes.push({
        sprite,
        x: 570 + random() * 240,
        y: random() * 352,
        speed: 11 + near * 22 + random() * 5,
        sway: 2 + random() * 5,
        phase: random() * 6.28,
      })
    }
  }
}

// A quad centred on its position. The room's layers cover most of the screen, and
// Pixi's sprite batcher picks among 16 textures at every pixel, which a software
// renderer or a weak GPU pays for in full. An unbatched mesh samples just one.
function layer(texture: Texture, width: number, height: number): Mesh {
  const x = width / 2
  const y = height / 2
  const geometry = new MeshGeometry({
    positions: new Float32Array([-x, -y, x, -y, x, y, -x, y]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  })
  geometry.batchMode = 'no-batch'
  return new Mesh({ geometry, texture })
}

async function loadPainting(url: string): Promise<Texture> {
  const img = new Image()
  img.src = url
  await img.decode()
  return Texture.from(img)
}

// Red falls away last, as it does when a room is dimmed.
function lampTint(level: number): number {
  const channel = (k: number): number => Math.round(255 * level ** k)
  return (channel(0.92) << 16) | (channel(1) << 8) | channel(1.08)
}

function smooth(u: number): number {
  return u * u * (3 - 2 * u)
}

// A lamp in still air: a slow wander, a quicker jitter, and the odd dip.
// Stays well short of a strobe so the menu behind the club lamps stays readable.
export function flameWaver(t: number, phase: number): number {
  const wander = Math.sin(t * 1.31 + phase)
  const jitter = Math.sin(t * 6.17 + phase * 1.73)
  const tremble = Math.sin(t * 11.9 + phase * 2.41)
  const gust = Math.sin(t * 0.43 + phase * 0.91)
  const dip = -(Math.max(0, -gust) ** 6)
  return wander * 0.42 + jitter * 0.28 + tremble * 0.18 + dip * 0.55
}

function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0
    return (s >>> 0) / 4294967296
  }
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return [c, c.getContext('2d')!]
}

function makeGlow(): Texture {
  const [c, ctx] = canvas(128, 128)
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,255,255,0.9)')
  g.addColorStop(0.12, 'rgba(255,255,255,0.5)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.18)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.04)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return Texture.from(c)
}

// Smoke: overlapping soft daubs, thinned to nothing at the edges.
function makeHaze(): Texture {
  const [c, ctx] = canvas(384, 128)
  const random = seeded(19)
  for (let i = 0; i < 90; i++) {
    const x = random() * 384
    const y = 24 + random() * 80
    const r = 12 + random() * 34
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(255,255,255,${0.05 + random() * 0.11})`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(2.2, 0.8)
    ctx.translate(-x, -y)
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
    ctx.restore()
  }
  ctx.globalCompositeOperation = 'destination-in'
  ctx.setTransform(1, 0, 0, 1 / 3, 0, 0)
  const edge = ctx.createRadialGradient(192, 192, 40, 192, 192, 192)
  edge.addColorStop(0, 'rgba(0,0,0,1)')
  edge.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = edge
  ctx.fillRect(0, 0, 384, 384)
  return Texture.from(c)
}

// The painting out of focus. Shrinking it to a few pixels and growing it back in
// steps blurs it once, up front, with no filter to run on every frame. Only the
// upper part is used: the foot of each painting is the piano, which is black, and
// would leave the lower half of the roll with no colour in it.
function makeWash(painting: Texture, { gain, gel }: RoomLayout['wash']): Texture {
  let from = painting.source.resource as CanvasImageSource
  let [width, height] = [painting.width, painting.height * WASH_SHARE]
  for (const w of [256, 64, 16, 40, 96, 256]) {
    const [c, ctx] = canvas(w, Math.round((w * PAINTING_H) / PAINTING_W))
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(from, 0, 0, width, height, 0, 0, c.width, c.height)
    from = c
    width = c.width
    height = c.height
  }
  const [c, ctx] = canvas(width, height)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < gain; i++) ctx.drawImage(from, 0, 0)
  ctx.globalCompositeOperation = 'multiply'
  ctx.fillStyle = gel
  ctx.fillRect(0, 0, width, height)
  return Texture.from(c)
}

// One touch of a small brush, not a dot.
function makeFlake(): Texture {
  const [c, ctx] = canvas(24, 24)
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.moveTo(4, 9)
  ctx.quadraticCurveTo(9, 2, 17, 5)
  ctx.quadraticCurveTo(23, 10, 18, 18)
  ctx.quadraticCurveTo(11, 22, 6, 17)
  ctx.quadraticCurveTo(2, 14, 4, 9)
  ctx.fill()
  return Texture.from(c)
}
