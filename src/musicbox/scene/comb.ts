import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshStandardMaterial,
  Points,
  ShaderMaterial,
  SphereGeometry,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { type DrumLayout, pitchToAxis, toothPose, velocityToHeight } from '../mapping'
import { buildPitchIndex, type DrumScore, neighbourPlucks, type PitchIndex } from '../score'
import {
  COMB_ANGLE,
  DRUM_RADIUS,
  HOOK_CLEARANCE,
  ROOF_MAX_H,
  TIP_HEIGHT,
  TOOTH_LENGTH,
  TOWER_MAX_H,
  TOWER_MIN_H,
} from './dims'
import { TOOTH_TILT, toothRoot } from './props'

// The steel comb: one tooth per pitch, cantilevered from the bridge with a
// hook hanging down to just above the drum. A tower arriving at the comb
// lifts its hook; at the pluck the tooth is released and rings out. Pose is a
// pure function of transport time (see mapping.toothPose), so it is exact
// under pause, seek and tempo changes.

const MAX_TEETH = 128
const HOOK_LENGTH = TIP_HEIGHT - HOOK_CLEARANCE

/** Bend (radians) that lifts a hook over the roofline of a tower of this velocity. */
function liftFor(velocity: number): number {
  const top = velocityToHeight(velocity, TOWER_MIN_H, TOWER_MAX_H) + ROOF_MAX_H * 0.7
  return Math.max(0.04, (top - HOOK_CLEARANCE + 0.015) / (0.9 * TOOTH_LENGTH))
}

function toothGeometry(): BufferGeometry {
  // Beam from the root (origin) towards +Z, tapering is faked by a thinner tip block.
  const beam = new BoxGeometry(1, 0.032, TOOTH_LENGTH * 0.72).translate(0, 0, TOOTH_LENGTH * 0.36)
  const tip = new BoxGeometry(0.82, 0.024, TOOTH_LENGTH * 0.3).translate(0, 0, TOOTH_LENGTH * 0.85)
  // Hook: a round rod hanging radially towards the drum axis at rest, with a
  // bead for a pick. (Flat mirror slabs light up whole under the key light.)
  const hook = new CylinderGeometry(0.5, 0.5, HOOK_LENGTH, 10)
    .scale(0.2, 1, 0.024)
    .translate(0, -HOOK_LENGTH / 2, 0)
    .rotateX(-(COMB_ANGLE + TOOTH_TILT))
    .translate(0, 0, TOOTH_LENGTH - 0.015)
  const pick = new SphereGeometry(0.5, 10, 8)
    .scale(0.34, 0.034, 0.04)
    .translate(0, -HOOK_LENGTH, 0)
    .rotateX(-(COMB_ANGLE + TOOTH_TILT))
    .translate(0, 0, TOOTH_LENGTH - 0.015)
  return mergeGeometries([
    beam.toNonIndexed(),
    tip.toNonIndexed(),
    hook.toNonIndexed(),
    pick.toNonIndexed(),
  ])!
}

function flashingSteel(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    color: new Color('#c3c8cf'),
    metalness: 1,
    roughness: 0.46,
    envMapIntensity: 0.6,
  })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aFlash;\nvarying float vFlash;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlash = aFlash;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFlash;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * vFlash * 2.2;',
      )
  }
  return m
}

export class Comb {
  readonly group = new Group()
  private readonly teeth: InstancedMesh
  private readonly flash: InstancedBufferAttribute
  private readonly sparkles: Points
  private readonly sparkleAlpha: BufferAttribute
  private readonly sparklePos: BufferAttribute
  private layout: DrumLayout | null = null
  private index: PitchIndex | null = null
  private loopLength = 1
  private omega = 1
  private xs = new Float32Array(MAX_TEETH)
  /** Sum of fresh pluck flashes this frame — drives the comb's warm light. */
  energy = 0

  constructor() {
    this.teeth = new InstancedMesh(toothGeometry(), flashingSteel(), MAX_TEETH)
    this.teeth.instanceMatrix.setUsage(DynamicDrawUsage)
    this.flash = new InstancedBufferAttribute(new Float32Array(MAX_TEETH), 1).setUsage(
      DynamicDrawUsage,
    )
    this.teeth.geometry.setAttribute('aFlash', this.flash)
    this.teeth.count = 0
    this.teeth.frustumCulled = false
    this.teeth.castShadow = true
    this.teeth.receiveShadow = true
    this.group.add(this.teeth)

    const geo = new BufferGeometry()
    this.sparklePos = new BufferAttribute(new Float32Array(MAX_TEETH * 3), 3).setUsage(
      DynamicDrawUsage,
    )
    this.sparkleAlpha = new BufferAttribute(new Float32Array(MAX_TEETH), 1).setUsage(
      DynamicDrawUsage,
    )
    geo.setAttribute('position', this.sparklePos)
    geo.setAttribute('aAlpha', this.sparkleAlpha)
    this.sparkles = new Points(
      geo,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uScale: { value: 1 } },
        vertexShader: /* glsl */ `
          attribute float aAlpha;
          uniform float uScale;
          varying float vAlpha;
          void main() {
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = (0.03 + 0.16 * aAlpha) * uScale / -mv.z;
          }`,
        fragmentShader: /* glsl */ `
          varying float vAlpha;
          void main() {
            vec2 p = gl_PointCoord - 0.5;
            float d = length(p);
            float core = smoothstep(0.5, 0.0, d);
            float star = max(0.0, 1.0 - abs(p.x) * 14.0) * max(0.0, 1.0 - abs(p.y) * 2.2)
                       + max(0.0, 1.0 - abs(p.y) * 14.0) * max(0.0, 1.0 - abs(p.x) * 2.2);
            float a = (core * core + star * 0.6) * vAlpha;
            gl_FragColor = vec4(vec3(1.0, 0.78, 0.5) * a * 2.4, a);
          }`,
      }),
    )
    this.sparkles.frustumCulled = false
    this.group.add(this.sparkles)
  }

  setPixelScale(scale: number): void {
    ;(this.sparkles.material as ShaderMaterial).uniforms.uScale!.value = scale
  }

  rebuild(score: DrumScore, layout: DrumLayout, omega: number): void {
    this.layout = layout
    this.index = buildPitchIndex(score)
    this.loopLength = score.loopLength
    this.omega = omega
    const n = Math.min(MAX_TEETH, layout.teeth)
    for (let i = 0; i < n; i++) this.xs[i] = pitchToAxis(layout.minPitch + i, layout)
    this.teeth.count = n
    this.sparkles.geometry.setDrawRange(0, n)
  }

  setOmega(omega: number): void {
    this.omega = omega
  }

  update(musicTime: number): void {
    const layout = this.layout
    const index = this.index
    if (!layout || !index) return
    const n = this.teeth.count
    const m = this.teeth.instanceMatrix.array as Float32Array
    const flash = this.flash.array as Float32Array
    const sp = this.sparklePos.array as Float32Array
    const sa = this.sparkleAlpha.array as Float32Array
    const root = toothRoot()
    const width = layout.laneWidth * 0.8
    // The hook rides up a tower from its leading face to its trailing face,
    // which passes under the comb exactly at the note (see City.update).
    const approach = 0.12 / (DRUM_RADIUS * this.omega)
    const hookR = DRUM_RADIUS + HOOK_CLEARANCE
    let energy = 0
    for (let i = 0; i < n; i++) {
      const pitch = layout.minPitch + i
      const k = pitch - index.minPitch
      const times = index.times[k]
      const vels = index.velocities[k]
      let bend = 0
      let fl = 0
      if (times && vels && times.length > 0) {
        const nb = neighbourPlucks(times, vels, musicTime, this.loopLength)
        const pose = toothPose(
          nb.untilNext,
          nb.nextVelocity,
          nb.sincePrev,
          nb.prevVelocity,
          approach,
          liftFor,
        )
        bend = pose.bend
        fl = pose.flash
      }
      const a = TOOTH_TILT - bend
      const ca = Math.cos(a)
      const sa_ = Math.sin(a)
      const o = i * 16
      // Rx(a) with the beam's width scaled along X.
      m[o] = width
      m[o + 1] = 0
      m[o + 2] = 0
      m[o + 3] = 0
      m[o + 4] = 0
      m[o + 5] = ca
      m[o + 6] = sa_
      m[o + 7] = 0
      m[o + 8] = 0
      m[o + 9] = -sa_
      m[o + 10] = ca
      m[o + 11] = 0
      m[o + 12] = this.xs[i]!
      m[o + 13] = root.y
      m[o + 14] = root.z
      m[o + 15] = 1
      flash[i] = fl
      energy += fl
      sp[i * 3] = this.xs[i]!
      sp[i * 3 + 1] = hookR * Math.cos(COMB_ANGLE) + 0.02
      sp[i * 3 + 2] = -hookR * Math.sin(COMB_ANGLE) + 0.03
      sa[i] = fl * fl
    }
    this.energy = energy
    this.teeth.instanceMatrix.needsUpdate = true
    this.flash.needsUpdate = true
    this.sparklePos.needsUpdate = true
    this.sparkleAlpha.needsUpdate = true
  }

  setSparklesVisible(v: boolean): void {
    this.sparkles.visible = v
  }

  dispose(): void {
    this.teeth.geometry.dispose()
    ;(this.teeth.material as MeshStandardMaterial).dispose()
    this.teeth.dispose()
    this.sparkles.geometry.dispose()
    ;(this.sparkles.material as ShaderMaterial).dispose()
  }
}
