import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  ConeGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  type DrumLayout,
  octaveDistrict,
  pitchToAxis,
  TAU,
  type VisibleSpan,
  velocityToBrightness,
  velocityToHeight,
} from '../mapping'
import type { DrumScore } from '../score'
import { COMB_ANGLE, DRUM_RADIUS, ROOF_MAX_H, SEAM_ANGLE, TOWER_MAX_H, TOWER_MIN_H } from './dims'
import { materials } from './props'

// The city: one tower per pin. Bodies, roofs and brass pin-plates are each a
// single InstancedMesh (one per roof style), so the whole skyline is seven
// draw calls however dense the score. Every frame only the pins currently on
// the drum are written, in world space, straight into the instance buffers.

const CAPACITY = 2400

enum Style {
  Pyramid = 0,
  Spire = 1,
  Dome = 2,
  Flat = 3,
  Clock = 4,
}
const STYLE_COUNT = 5

// Per octave district: wall stone, roof metals and how likely each roof is.
// Low octaves are squat domed warehouses; the treble is a forest of spires.
interface District {
  walls: string[]
  roofs: string[]
  styles: [Style, number][]
  width: number
}
const DISTRICTS: District[] = [
  {
    walls: ['#6b4a3a', '#7a5642', '#5d4436'],
    roofs: ['#3f6b5e', '#8a5a2b'],
    styles: [
      [Style.Dome, 0.4],
      [Style.Flat, 0.35],
      [Style.Pyramid, 0.25],
    ],
    width: 0.8,
  },
  {
    walls: ['#a8724c', '#9c6b4b', '#b9845a'],
    roofs: ['#7a3b2a', '#3f6b5e', '#6a4022'],
    styles: [
      [Style.Pyramid, 0.5],
      [Style.Flat, 0.2],
      [Style.Clock, 0.3],
    ],
    width: 0.76,
  },
  {
    walls: ['#e0caa4', '#d4b990', '#c9a983'],
    roofs: ['#4a7a6a', '#9a4a32', '#c9a24a'],
    styles: [
      [Style.Pyramid, 0.4],
      [Style.Clock, 0.3],
      [Style.Spire, 0.15],
      [Style.Dome, 0.15],
    ],
    width: 0.74,
  },
  {
    walls: ['#c9c2b8', '#b7b0a6', '#d6cfc4'],
    roofs: ['#5b8f82', '#c9a24a'],
    styles: [
      [Style.Spire, 0.45],
      [Style.Pyramid, 0.3],
      [Style.Dome, 0.25],
    ],
    width: 0.7,
  },
  {
    walls: ['#efe6d4', '#f4ead9', '#e6dccb'],
    roofs: ['#d8b25a', '#6aa092'],
    styles: [
      [Style.Spire, 0.7],
      [Style.Dome, 0.3],
    ],
    width: 0.66,
  },
]

function districtFor(pitch: number): District {
  const o = octaveDistrict(pitch)
  const idx = Math.min(DISTRICTS.length - 1, Math.max(0, o - 2))
  return DISTRICTS[idx]!
}

function pickStyle(d: District, r: number): Style {
  let acc = 0
  for (const [s, w] of d.styles) {
    acc += w
    if (r < acc) return s
  }
  return d.styles[d.styles.length - 1]![0]
}

// Roof meshes are authored with their footprint on y = 0 and their peak at
// y = 1, then scaled per instance, so a roof never stretches with its tower.
function roofGeometry(style: Style): BufferGeometry {
  switch (style) {
    case Style.Pyramid:
      return new ConeGeometry(0.76, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0)
    case Style.Spire:
      return new ConeGeometry(0.45, 1, 8).translate(0, 0.5, 0)
    case Style.Dome:
      return new SphereGeometry(0.5, 18, 9, 0, TAU, 0, Math.PI / 2).scale(1, 2, 1)
    case Style.Flat:
      return new BoxGeometry(1.12, 1, 1.12).translate(0, 0.5, 0)
    case Style.Clock: {
      const box = new BoxGeometry(0.58, 0.55, 0.58).translate(0, 0.275, 0)
      const cap = new ConeGeometry(0.44, 0.45, 4).rotateY(Math.PI / 4).translate(0, 0.775, 0)
      return mergeGeometries([box.toNonIndexed(), cap.toNonIndexed()])!
    }
  }
}

function roofHeight(style: Style, w: number): number {
  const h =
    style === Style.Pyramid
      ? w * 0.6
      : style === Style.Spire
        ? w * 2.2
        : style === Style.Dome
          ? w * 0.55
          : style === Style.Flat
            ? 0.022
            : w * 1.35
  return Math.min(ROOF_MAX_H, h)
}

// Lit windows on the tower walls, laid out in world units so a taller tower
// simply has more floors. `aGlow` drives how many windows are lit and how
// brightly; it spikes when the tower's pin plucks the comb.
function windowedStone(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.02 })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWinTime = windowTime
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute float aGlow;
        attribute float aSeed;
        varying vec3 vWinP;
        varying vec3 vWinN;
        varying vec2 vWinFace;
        varying float vGlow;
        varying float vSeed;`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 winScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #else
          vec3 winScale = vec3(1.0);
        #endif
        vWinP = position * winScale;
        vWinN = normal;
        vWinFace = vec2(abs(normal.x) > 0.5 ? winScale.z : winScale.x, winScale.y);
        vGlow = aGlow;
        vSeed = aSeed;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uWinTime;
        varying vec3 vWinP;
        varying vec3 vWinN;
        varying vec2 vWinFace;
        varying float vGlow;
        varying float vSeed;
        float winHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        float winMask = 0.0;
        float winLit = 0.0;
        {
          float wall = 1.0 - step(0.5, abs(vWinN.y));
          float faceW = max(vWinFace.x, 1e-4);
          float u = (abs(vWinN.x) > 0.5 ? vWinP.z : vWinP.x) + faceW * 0.5;
          float base = 0.035;
          float usable = max(vWinFace.y - base - 0.012, 1e-4);
          float cols = max(1.0, floor(faceW / 0.04));
          float floors = max(1.0, floor(usable / 0.05));
          vec2 g = vec2(u / faceW * cols, (vWinP.y - base) / usable * floors);
          vec2 id = floor(g);
          vec2 f = fract(g);
          vec2 fw = fwidth(g);
          vec2 lo = smoothstep(vec2(0.24) - fw, vec2(0.24) + fw, f);
          vec2 hi = 1.0 - smoothstep(vec2(0.74) - fw, vec2(0.74) + fw, f);
          float m = lo.x * hi.x * lo.y * hi.y;
          m *= step(0.0, g.y) * step(g.y, floors);
          float far = smoothstep(0.35, 0.7, max(fw.x, fw.y));
          m = mix(m, 0.26, far);
          winMask = m * wall;
          float faceId = abs(vWinN.x) > 0.5 ? sign(vWinN.x) * 2.0 : sign(vWinN.z);
          float r = winHash(id + vec2(vSeed * 91.7, faceId * 13.1));
          float litFrac = clamp(0.28 + 0.42 * vGlow, 0.0, 1.0);
          float on = step(r, litFrac);
          float flick = 0.86 + 0.14 * sin(uWinTime * (2.0 + r * 5.0) + r * 40.0);
          winLit = mix(on, litFrac, far) * flick;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.03, 0.025), winMask * 0.85);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.52, 0.18) * winMask * winLit * (0.8 + 2.6 * vGlow);`,
      )
  }
  return m
}

/** Shared wall-clock uniform for the window flicker. */
export const windowTime = { value: 0 }

interface NoteCache {
  count: number
  x: Float32Array
  w: Float32Array
  d: Float32Array
  h: Float32Array
  gap: Float32Array
  roofH: Float32Array
  style: Uint8Array
  wall: Float32Array
  roof: Float32Array
  bright: Float32Array
}

function emptyCache(): NoteCache {
  return {
    count: 0,
    x: new Float32Array(0),
    w: new Float32Array(0),
    d: new Float32Array(0),
    h: new Float32Array(0),
    gap: new Float32Array(0),
    roofH: new Float32Array(0),
    style: new Uint8Array(0),
    wall: new Float32Array(0),
    roof: new Float32Array(0),
    bright: new Float32Array(0),
  }
}

const tmpColor = new Color()

export class City {
  readonly group = new Group()
  private readonly bodies: InstancedMesh
  private readonly roofs: InstancedMesh[] = []
  private readonly plinths: InstancedMesh
  private readonly glow: InstancedBufferAttribute
  private readonly seed: InstancedBufferAttribute
  private cache: NoteCache = emptyCache()
  private omega = 1
  private score: DrumScore | null = null
  visible = 0

  constructor() {
    const bodyGeo = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    this.glow = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1).setUsage(
      DynamicDrawUsage,
    )
    this.seed = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1).setUsage(
      DynamicDrawUsage,
    )
    bodyGeo.setAttribute('aGlow', this.glow)
    bodyGeo.setAttribute('aSeed', this.seed)
    this.bodies = this.instanced(bodyGeo, windowedStone(), true)
    const roofMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.55 })
    for (let s = 0; s < STYLE_COUNT; s++) {
      this.roofs.push(this.instanced(roofGeometry(s as Style), roofMat, true))
    }
    this.plinths = this.instanced(
      new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      materials.brass(),
      false,
    )
  }

  private instanced(geo: BufferGeometry, mat: MeshStandardMaterial, colored: boolean) {
    const mesh = new InstancedMesh(geo, mat, CAPACITY)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    if (colored) {
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3)
      mesh.instanceColor.setUsage(DynamicDrawUsage)
    }
    mesh.count = 0
    // Instances move every frame; a cached bounding sphere would cull them wrongly.
    mesh.frustumCulled = false
    mesh.castShadow = true
    mesh.receiveShadow = true
    this.group.add(mesh)
    return mesh
  }

  /** Rebuild per-pin attributes after the score, its range or the drum speed changes. */
  rebuild(score: DrumScore, layout: DrumLayout, omega: number): void {
    this.score = score
    this.omega = omega
    const n = score.notes.length
    const c: NoteCache = {
      count: n,
      x: new Float32Array(n),
      w: new Float32Array(n),
      d: new Float32Array(n),
      h: new Float32Array(n),
      gap: new Float32Array(n),
      roofH: new Float32Array(n),
      style: new Uint8Array(n),
      wall: new Float32Array(n * 3),
      roof: new Float32Array(n * 3),
      bright: new Float32Array(n),
    }
    // Seconds to the next pin on the same tooth (wrapping the loop) — towers
    // are narrowed so neighbours on one lane never overlap.
    const lastByPitch = new Map<number, number>()
    const firstByPitch = new Map<number, number>()
    for (let i = n - 1; i >= 0; i--) {
      const note = score.notes[i]!
      const next = lastByPitch.get(note.pitch)
      c.gap[i] = next === undefined ? Infinity : score.notes[next]!.time - note.time
      lastByPitch.set(note.pitch, i)
      firstByPitch.set(note.pitch, i)
    }
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(c.gap[i]!)) continue
      const first = score.notes[firstByPitch.get(score.notes[i]!.pitch)!]!
      const wrap = first.time + score.loopLength - score.notes[i]!.time
      c.gap[i] = wrap > 0 ? wrap : score.loopLength
    }
    for (let i = 0; i < n; i++) {
      const note = score.notes[i]!
      const district = districtFor(note.pitch)
      const r = note.seed
      const style = pickStyle(district, (r * 7.13) % 1)
      const widthK = style === Style.Spire ? 0.8 : style === Style.Flat ? 0.96 : 1
      const w = layout.laneWidth * district.width * widthK
      c.x[i] = pitchToAxis(note.pitch, layout)
      c.w[i] = w
      c.h[i] =
        velocityToHeight(note.velocity, TOWER_MIN_H, TOWER_MAX_H) * (0.96 + ((r * 13.7) % 1) * 0.08)
      c.style[i] = style
      c.roofH[i] = roofHeight(style, w)
      c.bright[i] = velocityToBrightness(note.velocity)
      const wallHex = district.walls[Math.floor(((r * 3.7) % 1) * district.walls.length)]!
      const roofHex = district.roofs[Math.floor(((r * 5.3) % 1) * district.roofs.length)]!
      const jitter = 0.9 + ((r * 17.1) % 1) * 0.18
      tmpColor.set(wallHex)
      c.wall[i * 3] = tmpColor.r * jitter
      c.wall[i * 3 + 1] = tmpColor.g * jitter
      c.wall[i * 3 + 2] = tmpColor.b * jitter
      tmpColor.set(roofHex)
      c.roof[i * 3] = tmpColor.r
      c.roof[i * 3 + 1] = tmpColor.g
      c.roof[i * 3 + 2] = tmpColor.b
    }
    this.cache = c
    this.setOmega(omega, layout)
  }

  /** Tangential depth depends on how far apart same-lane pins sit at this drum speed. */
  setOmega(omega: number, layout: DrumLayout): void {
    this.omega = omega
    const c = this.cache
    for (let i = 0; i < c.count; i++) {
      const arc = c.gap[i]! * omega * DRUM_RADIUS * 0.82
      c.d[i] = Math.max(0.012, Math.min(c.w[i]! * 1.05, layout.laneWidth * 1.1, arc))
    }
  }

  update(spans: VisibleSpan[], musicTime: number, nowMs: number): void {
    const score = this.score
    const c = this.cache
    const omega = this.omega
    const bodyM = this.bodies.instanceMatrix.array as Float32Array
    const bodyC = this.bodies.instanceColor!.array as Float32Array
    const plinthM = this.plinths.instanceMatrix.array as Float32Array
    const glow = this.glow.array as Float32Array
    const seed = this.seed.array as Float32Array
    const roofCounts = new Array<number>(STYLE_COUNT).fill(0)
    let nb = 0
    const R = DRUM_RADIUS
    const seamLo = SEAM_ANGLE - TAU
    if (score && c.count === score.notes.length) {
      outer: for (const span of spans) {
        for (let i = span.start; i < span.end; i++) {
          if (nb >= CAPACITY) break outer
          const note = score.notes[i]!
          const delta = note.time + span.shift - musicTime
          // The pin is the tower's trailing face: it clears the comb's hook
          // exactly at the note.
          const beta = COMB_ANGLE + omega * delta - (c.d[i]! * 0.5) / R
          // Fade in/out across the hidden seam rather than popping.
          const edge = Math.min(beta - seamLo, SEAM_ANGLE - beta)
          let f = Math.min(1, Math.max(0, edge / 0.4))
          f = f * f * (3 - 2 * f)
          let rise = 1
          if (note.bornAtMs !== undefined) {
            const age = (nowMs - note.bornAtMs) / 1000
            rise = age <= 0 ? 0 : Math.max(0, 1 - Math.exp(-age * 6) * Math.cos(age * 12))
          }
          const h = c.h[i]! * f * rise
          if (h < 0.002) continue
          const w = c.w[i]! * Math.min(1, f * 1.4) * Math.min(1, rise * 2)
          const d = c.d[i]!
          const cb = Math.cos(beta)
          const sb = Math.sin(beta)
          const x = c.x[i]!
          const px = R * cb
          const pz = -R * sb
          const o = nb * 16
          bodyM[o] = w
          bodyM[o + 1] = 0
          bodyM[o + 2] = 0
          bodyM[o + 3] = 0
          bodyM[o + 4] = 0
          bodyM[o + 5] = cb * h
          bodyM[o + 6] = -sb * h
          bodyM[o + 7] = 0
          bodyM[o + 8] = 0
          bodyM[o + 9] = sb * d
          bodyM[o + 10] = cb * d
          bodyM[o + 11] = 0
          bodyM[o + 12] = x
          bodyM[o + 13] = px
          bodyM[o + 14] = pz
          bodyM[o + 15] = 1

          const pw = w * 1.16
          const pd = d * 1.16
          const ph = 0.03
          plinthM[o] = pw
          plinthM[o + 1] = 0
          plinthM[o + 2] = 0
          plinthM[o + 3] = 0
          plinthM[o + 4] = 0
          plinthM[o + 5] = cb * ph
          plinthM[o + 6] = -sb * ph
          plinthM[o + 7] = 0
          plinthM[o + 8] = 0
          plinthM[o + 9] = sb * pd
          plinthM[o + 10] = cb * pd
          plinthM[o + 11] = 0
          plinthM[o + 12] = x
          plinthM[o + 13] = px - cb * 0.012
          plinthM[o + 14] = pz + sb * 0.012
          plinthM[o + 15] = 1

          bodyC[nb * 3] = c.wall[i * 3]!
          bodyC[nb * 3 + 1] = c.wall[i * 3 + 1]!
          bodyC[nb * 3 + 2] = c.wall[i * 3 + 2]!

          let g: number
          if (delta > 0) {
            g = 0.16 + 0.12 * note.seed
            if (delta < 0.18) g += (1 - delta / 0.18) * 0.5
          } else {
            g = 0.5 + c.bright[i]! * 3.4 * Math.exp(delta * 2.3)
          }
          glow[nb] = g
          seed[nb] = note.seed

          const style = c.style[i]!
          const roof = this.roofs[style]!
          const ri = roofCounts[style]!++
          const rm = roof.instanceMatrix.array as Float32Array
          const rc = roof.instanceColor!.array as Float32Array
          const rh = c.roofH[i]! * f * rise
          const ro = ri * 16
          rm[ro] = w
          rm[ro + 1] = 0
          rm[ro + 2] = 0
          rm[ro + 3] = 0
          rm[ro + 4] = 0
          rm[ro + 5] = cb * rh
          rm[ro + 6] = -sb * rh
          rm[ro + 7] = 0
          rm[ro + 8] = 0
          rm[ro + 9] = sb * d
          rm[ro + 10] = cb * d
          rm[ro + 11] = 0
          rm[ro + 12] = x
          rm[ro + 13] = (R + h) * cb
          rm[ro + 14] = -(R + h) * sb
          rm[ro + 15] = 1
          rc[ri * 3] = c.roof[i * 3]!
          rc[ri * 3 + 1] = c.roof[i * 3 + 1]!
          rc[ri * 3 + 2] = c.roof[i * 3 + 2]!
          nb++
        }
      }
    }
    this.visible = nb
    this.commit(this.bodies, nb, true)
    this.commit(this.plinths, nb, false)
    this.roofs.forEach((r, s) => {
      this.commit(r, roofCounts[s]!, true)
    })
    this.glow.clearUpdateRanges()
    this.glow.addUpdateRange(0, nb)
    this.glow.needsUpdate = true
    this.seed.clearUpdateRanges()
    this.seed.addUpdateRange(0, nb)
    this.seed.needsUpdate = true
  }

  private commit(mesh: InstancedMesh, count: number, colored: boolean): void {
    mesh.count = count
    mesh.instanceMatrix.clearUpdateRanges()
    mesh.instanceMatrix.addUpdateRange(0, count * 16)
    mesh.instanceMatrix.needsUpdate = true
    if (colored && mesh.instanceColor) {
      mesh.instanceColor.clearUpdateRanges()
      mesh.instanceColor.addUpdateRange(0, count * 3)
      mesh.instanceColor.needsUpdate = true
    }
  }

  setShadows(on: boolean): void {
    for (const m of [this.bodies, this.plinths, ...this.roofs]) m.castShadow = on
  }

  dispose(): void {
    const mats = new Set<MeshStandardMaterial>()
    for (const m of [this.bodies, this.plinths, ...this.roofs]) {
      m.geometry.dispose()
      mats.add(m.material as MeshStandardMaterial)
      m.dispose()
    }
    for (const m of mats) m.dispose()
  }
}
