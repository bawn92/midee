import {
  BackSide,
  BoxGeometry,
  type BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Scene,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  type Texture,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three'
import {
  BED_TOP,
  COMB_ANGLE,
  DRUM_LENGTH,
  DRUM_RADIUS,
  LANE_LENGTH,
  TIP_HEIGHT,
  TOOTH_LENGTH,
} from './dims'

// Everything in the scene that doesn't depend on the score: the dusk light the
// metals reflect, the velvet the box sits on, the rosewood case, the drum and
// its fittings, and the comb's bridge. All procedural — no textures.

/** Downward tilt of the comb teeth, root → tip. */
export const TOOTH_TILT = 0.07

/** Rest position of a tooth's tip (its hook hangs from here). */
export function toothTip(): { y: number; z: number } {
  const r = DRUM_RADIUS + TIP_HEIGHT
  return { y: r * Math.cos(COMB_ANGLE), z: -r * Math.sin(COMB_ANGLE) }
}

export function toothRoot(): { y: number; z: number } {
  const tip = toothTip()
  return {
    y: tip.y + TOOTH_LENGTH * Math.sin(TOOTH_TILT),
    z: tip.z - TOOTH_LENGTH * Math.cos(TOOTH_TILT),
  }
}

export const materials = {
  brass: () =>
    new MeshStandardMaterial({ color: new Color('#c99a52'), metalness: 1, roughness: 0.3 }),
  darkBrass: () =>
    new MeshStandardMaterial({ color: new Color('#8a6331'), metalness: 1, roughness: 0.42 }),
  steel: () =>
    new MeshStandardMaterial({ color: new Color('#c4c9d0'), metalness: 1, roughness: 0.26 }),
}

/**
 * The dusk the metals see: an indigo sky falling to an amber horizon, a warm
 * softbox low on the left (the "sunset"), a cool one high on the right. Baked
 * once to a PMREM cube; never rendered directly.
 */
export function createDuskEnvironment(renderer: WebGLRenderer): Texture {
  const env = new Scene()
  const sky = new Mesh(
    new SphereGeometry(40, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 zenith = vec3(0.035, 0.03, 0.09);
          vec3 horizon = vec3(0.9, 0.42, 0.16);
          vec3 ground = vec3(0.05, 0.02, 0.015);
          vec3 c = y > 0.0
            ? mix(horizon, zenith, pow(clamp(y, 0.0, 1.0), 0.45))
            : mix(horizon * 0.35, ground, pow(clamp(-y, 0.0, 1.0), 0.6));
          // Sunset glow, low in the -X/+Z quarter.
          float sun = pow(max(dot(vDir, normalize(vec3(-0.8, 0.12, 0.5))), 0.0), 18.0);
          c += vec3(1.6, 0.75, 0.3) * sun;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  )
  env.add(sky)
  const panel = (w: number, h: number, color: Color, pos: [number, number, number]): void => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color, side: DoubleSide }))
    m.position.set(...pos)
    m.lookAt(0, 0, 0)
    env.add(m)
  }
  panel(10, 4, new Color(3.2, 1.7, 0.8), [-14, 7, 10])
  panel(6, 3, new Color(0.5, 0.62, 1.4), [12, 12, -10])
  panel(14, 0.6, new Color(0.9, 0.55, 0.3), [0, 16, 6])

  const pmrem = new PMREMGenerator(renderer)
  const target = pmrem.fromScene(env, 0.035)
  pmrem.dispose()
  env.traverse((o) => {
    if (o instanceof Mesh) {
      o.geometry.dispose()
      ;(o.material as Material).dispose()
    }
  })
  return target.texture
}

// Folds for the velvet: a sum of slow sines, heavier towards the back.
function drape(geometry: PlaneGeometry, amount: (x: number, y: number) => number): void {
  const pos = geometry.attributes.position!
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    pos.setZ(i, amount(x, y))
  }
  geometry.computeVertexNormals()
}

function velvet(color: string, sheen: string): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: new Color(color),
    roughness: 0.92,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.32,
    sheenColor: new Color(sheen),
  })
}

export function createVelvet(): Group {
  const g = new Group()
  const floorGeo = new PlaneGeometry(46, 30, 160, 110)
  drape(floorGeo, (x, y) => {
    const r = Math.hypot(x * 0.55, y)
    const k = Math.min(1, Math.max(0, (r - 4.2) / 6))
    return (
      k *
      (Math.sin(x * 0.9 + Math.sin(y * 0.5) * 1.6) * 0.18 +
        Math.sin(y * 1.7 + x * 0.3) * 0.08 +
        Math.sin((x + y) * 2.3) * 0.025)
    )
  })
  const floor = new Mesh(floorGeo, velvet('#2a0814', '#c4486c'))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = BED_TOP - 0.5
  floor.receiveShadow = true
  g.add(floor)

  const backGeo = new PlaneGeometry(52, 22, 220, 40)
  drape(backGeo, (x, y) => {
    const folds =
      Math.sin(x * 1.25) * 0.42 + Math.sin(x * 2.9 + 1.3) * 0.16 + Math.sin(x * 6.1) * 0.05
    // Folds gather towards the top, as if hung from a rail.
    return folds * (0.65 + 0.35 * Math.min(1, Math.max(0, y / 11 + 0.5)))
  })
  const back = new Mesh(backGeo, velvet('#3d0b1d', '#e0628a'))
  back.position.set(0, BED_TOP + 7.5, -10.5)
  g.add(back)
  return g
}

function roundedRect(w: number, d: number, r: number): Shape {
  const s = new Shape()
  const x = -w / 2
  const y = -d / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + d - r)
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d)
  s.lineTo(x + r, y + d)
  s.quadraticCurveTo(x, y + d, x, y + d - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}

// Lacquered rosewood with a procedural grain running along X.
function rosewood(): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({
    color: new Color('#4a1d0e'),
    roughness: 0.38,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrainPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGrainPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrainPos;')
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          vec3 p = vGrainPos;
          float ring = sin((p.z * 5.0 + sin(p.x * 0.7) * 1.4 + sin(p.x * 2.3 + p.z) * 0.35) * 6.2831);
          float fine = sin(p.z * 90.0 + sin(p.x * 3.0) * 4.0);
          float g = 0.5 + 0.5 * ring;
          diffuseColor.rgb *= mix(0.62, 1.12, g) * (0.94 + 0.06 * fine);
        }`,
      )
  }
  return m
}

export function createCase(): Group {
  const g = new Group()
  const w = DRUM_LENGTH + 2.5
  const d = 5.4
  const h = 0.42
  const shape = roundedRect(w, d, 0.32)
  const body = new Mesh(
    new ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 4,
      curveSegments: 10,
    }),
    rosewood(),
  )
  body.rotation.x = Math.PI / 2
  // Bevel adds 0.05 above the extrusion; this puts the lid flush with BED_TOP.
  body.position.y = BED_TOP - 0.05
  body.position.z = -0.55
  body.receiveShadow = true
  body.castShadow = true
  g.add(body)

  // Brass inlay a little inside the lid's edge.
  const inset = 0.22
  const strip = materials.brass()
  const addStrip = (sx: number, sz: number, x: number, z: number): void => {
    const m = new Mesh(new BoxGeometry(sx, 0.012, sz), strip)
    m.position.set(x, BED_TOP + 0.006, z - 0.55)
    m.receiveShadow = true
    g.add(m)
  }
  addStrip(w - inset * 2, 0.035, 0, -d / 2 + inset)
  addStrip(w - inset * 2, 0.035, 0, d / 2 - inset)
  addStrip(0.035, d - inset * 2, -w / 2 + inset, 0)
  addStrip(0.035, d - inset * 2, w / 2 - inset, 0)

  // End frames holding the drum's axle.
  const frameMat = materials.darkBrass()
  const bearingMat = materials.brass()
  for (const side of [-1, 1]) {
    const x = side * (DRUM_LENGTH / 2 + 0.34)
    const frameH = -BED_TOP + 0.25
    const frame = new Mesh(new BoxGeometry(0.1, frameH, 0.95), frameMat)
    frame.position.set(x, BED_TOP + frameH / 2, 0)
    frame.castShadow = true
    frame.receiveShadow = true
    g.add(frame)
    const brace = new Mesh(new BoxGeometry(0.1, 0.12, 2.2), frameMat)
    brace.position.set(x, BED_TOP + 0.06, -0.2)
    brace.castShadow = true
    g.add(brace)
    const bearing = new Mesh(new CylinderGeometry(0.2, 0.2, 0.16, 40), bearingMat)
    bearing.rotation.z = Math.PI / 2
    bearing.position.set(x + side * 0.02, 0, 0)
    bearing.castShadow = true
    g.add(bearing)
  }
  const axle = new Mesh(new CylinderGeometry(0.05, 0.05, DRUM_LENGTH + 1.1, 20), materials.steel())
  axle.rotation.z = Math.PI / 2
  g.add(axle)
  return g
}

/** Engraved brass: fine lines around the drum make its turning legible. */
function engravedBrass(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color('#c4954d'), metalness: 1, roughness: 0.27 })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vEngrave;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEngrave = uv;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vEngrave;')
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        float engraveU = abs(fract(vEngrave.x * 120.0) - 0.5);
        float engraveFw = fwidth(vEngrave.x * 120.0);
        float engrave = 1.0 - smoothstep(0.0, max(engraveFw, 0.02) * 1.5, engraveU - 0.47);
        engrave *= step(engraveFw, 0.35);
        roughnessFactor = mix(roughnessFactor, 0.62, engrave);
        diffuseColor.rgb *= 1.0 - 0.45 * engrave;`,
      )
  }
  return m
}

function gearShape(teeth: number, rOuter: number, rRoot: number, rHole: number): Shape {
  const s = new Shape()
  const step = (Math.PI * 2) / teeth
  for (let i = 0; i < teeth; i++) {
    const a = i * step
    const pts: [number, number][] = [
      [rRoot, a],
      [rOuter, a + step * 0.18],
      [rOuter, a + step * 0.48],
      [rRoot, a + step * 0.66],
    ]
    pts.forEach(([r, ang], j) => {
      const x = Math.cos(ang) * r
      const y = Math.sin(ang) * r
      if (i === 0 && j === 0) s.moveTo(x, y)
      else s.lineTo(x, y)
    })
  }
  s.closePath()
  // Spoked wheel: five windows between hub and rim.
  for (let i = 0; i < 5; i++) {
    const a0 = (i / 5) * Math.PI * 2 + 0.2
    const a1 = a0 + (Math.PI * 2) / 5 - 0.4
    const hole = new Shape()
    const rIn = rHole + 0.12
    const rOut = rRoot - 0.12
    hole.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn)
    hole.absarc(0, 0, rOut, a0, a1, false)
    hole.lineTo(Math.cos(a1) * rIn, Math.sin(a1) * rIn)
    hole.absarc(0, 0, rIn, a1, a0, true)
    s.holes.push(hole)
  }
  return s
}

export interface Drum {
  group: Group
  /** Rotates with the music; everything on the drum surface hangs off it. */
  rotor: Group
}

export function createDrum(): Drum {
  const group = new Group()
  const rotor = new Group()
  group.add(rotor)

  const shell = new Mesh(
    new CylinderGeometry(DRUM_RADIUS, DRUM_RADIUS, DRUM_LENGTH, 180, 1, true),
    engravedBrass(),
  )
  shell.rotation.z = Math.PI / 2
  shell.receiveShadow = true
  shell.castShadow = true
  rotor.add(shell)

  // Turned end caps: a lathe profile with a raised rim and a stepped hub.
  const profile = [
    new Vector2(0.0, 0.06),
    new Vector2(0.24, 0.06),
    new Vector2(0.27, 0.03),
    new Vector2(DRUM_RADIUS - 0.18, 0.0),
    new Vector2(DRUM_RADIUS - 0.08, 0.035),
    new Vector2(DRUM_RADIUS + 0.04, 0.035),
    new Vector2(DRUM_RADIUS + 0.06, 0.0),
    new Vector2(DRUM_RADIUS + 0.06, -0.06),
    new Vector2(DRUM_RADIUS - 0.02, -0.07),
  ]
  const capGeo = new LatheGeometry(profile, 120)
  const capMat = materials.brass()
  capMat.side = DoubleSide
  for (const side of [-1, 1]) {
    const cap = new Mesh(capGeo, capMat)
    cap.rotation.z = (-side * Math.PI) / 2
    cap.position.x = side * (DRUM_LENGTH / 2)
    cap.castShadow = true
    cap.receiveShadow = true
    rotor.add(cap)
  }

  // Great wheel on the bass end — the gear that, in a real box, the spring drives.
  const gear = new Mesh(
    new ExtrudeGeometry(gearShape(72, DRUM_RADIUS * 0.86, DRUM_RADIUS * 0.8, 0.22), {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 1,
      curveSegments: 24,
    }),
    materials.darkBrass(),
  )
  gear.rotation.y = Math.PI / 2
  gear.position.x = -(DRUM_LENGTH / 2 + 0.13)
  gear.castShadow = true
  rotor.add(gear)

  // A ring of rivets near each end of the shell.
  const rivetGeo = new IcosahedronGeometry(0.022, 1)
  const perRing = 64
  const rivets = new InstancedMesh(rivetGeo, materials.brass(), perRing * 2)
  const m = new Matrix4()
  const o = new Object3D()
  let i = 0
  for (const side of [-1, 1]) {
    for (let k = 0; k < perRing; k++) {
      const a = (k / perRing) * Math.PI * 2
      o.position.set(
        side * (DRUM_LENGTH / 2 - 0.08),
        Math.cos(a) * DRUM_RADIUS,
        Math.sin(a) * DRUM_RADIUS,
      )
      o.updateMatrix()
      m.copy(o.matrix)
      rivets.setMatrixAt(i++, m)
    }
  }
  rotor.add(rivets)
  return { group, rotor }
}

/** Avenue paving: dark bronze bands around the drum between octave districts. */
export class Avenues {
  readonly group = new Group()
  private readonly geo = new CylinderGeometry(
    DRUM_RADIUS + 0.003,
    DRUM_RADIUS + 0.003,
    1,
    160,
    1,
    true,
  ).rotateZ(Math.PI / 2)
  private readonly mat = new MeshStandardMaterial({
    color: new Color('#5b3f22'),
    metalness: 0.75,
    roughness: 0.5,
  })
  // Lamp posts stand radially, so they are authored along +Y from the surface.
  private readonly postGeo = new CylinderGeometry(0.0045, 0.006, 0.075, 5).translate(0, 0.0375, 0)
  private readonly headGeo = new SphereGeometry(0.011, 8, 6).translate(0, 0.08, 0)
  private readonly postMat = materials.darkBrass()
  private readonly headMat = new MeshBasicMaterial({ color: new Color(2.6, 1.55, 0.7) })
  private posts: InstancedMesh | null = null
  private heads: InstancedMesh | null = null

  set(xs: number[], width: number): void {
    this.group.clear()
    this.posts?.dispose()
    this.heads?.dispose()
    for (const x of xs) {
      const band = new Mesh(this.geo, this.mat)
      band.scale.x = width * 0.82
      band.position.x = x
      band.receiveShadow = true
      this.group.add(band)
    }
    const perAvenue = Math.round((Math.PI * 2 * DRUM_RADIUS) / 0.42)
    const count = xs.length * perAvenue
    this.posts = new InstancedMesh(this.postGeo, this.postMat, Math.max(1, count))
    this.heads = new InstancedMesh(this.headGeo, this.headMat, Math.max(1, count))
    const m = new Matrix4()
    const q = new Quaternion()
    const axis = new Vector3(1, 0, 0)
    const pos = new Vector3()
    const one = new Vector3(1, 1, 1)
    let i = 0
    xs.forEach((x, a) => {
      for (let k = 0; k < perAvenue; k++) {
        // Stagger neighbouring avenues so the lamps don't line up in rings.
        const theta = ((k + (a % 2) * 0.5) / perAvenue) * Math.PI * 2
        q.setFromAxisAngle(axis, -theta)
        pos.set(x, DRUM_RADIUS * Math.cos(theta), -DRUM_RADIUS * Math.sin(theta))
        m.compose(pos, q, one)
        this.posts!.setMatrixAt(i, m)
        this.heads!.setMatrixAt(i, m)
        i++
      }
    })
    this.posts.count = i
    this.heads.count = i
    this.posts.castShadow = true
    this.group.add(this.posts, this.heads)
  }

  dispose(): void {
    this.group.clear()
    this.posts?.dispose()
    this.heads?.dispose()
    this.geo.dispose()
    this.mat.dispose()
    this.postGeo.dispose()
    this.headGeo.dispose()
    this.postMat.dispose()
    this.headMat.dispose()
  }
}

/** The bridge the comb is screwed to, behind and above the drum. */
export function createCombBridge(): Group {
  const g = new Group()
  const root = toothRoot()
  const span = LANE_LENGTH + 0.5
  const steel = materials.steel()
  const brass = materials.darkBrass()

  const back = new Mesh(new BoxGeometry(span, 0.07, 0.26), steel)
  back.position.set(0, root.y, root.z - 0.12)
  back.castShadow = true
  back.receiveShadow = true
  g.add(back)

  const blockH = 0.2
  const block = new Mesh(new BoxGeometry(span + 0.2, blockH, 0.5), brass)
  block.position.set(0, root.y - 0.035 - blockH / 2, root.z - 0.2)
  block.castShadow = true
  block.receiveShadow = true
  g.add(block)

  // Pillars down to the case.
  const pillarTop = root.y - 0.035 - blockH
  const pillarH = pillarTop - BED_TOP
  const pillarGeo = new CylinderGeometry(0.075, 0.09, pillarH, 24)
  for (const x of [-span / 2 + 0.25, 0, span / 2 - 0.25]) {
    const p = new Mesh(pillarGeo, brass)
    p.position.set(x, BED_TOP + pillarH / 2, root.z - 0.2)
    p.castShadow = true
    g.add(p)
  }

  // Screws along the clamp bar.
  const screwGeo = new CylinderGeometry(0.03, 0.03, 0.02, 16)
  const screws = new InstancedMesh(screwGeo, materials.brass(), 9)
  const o = new Object3D()
  for (let i = 0; i < 9; i++) {
    o.position.set(-span / 2 + 0.3 + (i * (span - 0.6)) / 8, root.y + 0.045, root.z - 0.14)
    o.updateMatrix()
    screws.setMatrixAt(i, o.matrix)
  }
  g.add(screws)
  return g
}

export function disposeObject(root: Object3D): void {
  const geos = new Set<BufferGeometry>()
  const mats = new Set<Material>()
  root.traverse((o) => {
    const mesh = o as Mesh
    if (mesh.geometry) geos.add(mesh.geometry)
    const m = mesh.material
    if (Array.isArray(m)) for (const x of m) mats.add(x)
    else if (m) mats.add(m)
  })
  for (const g of geos) g.dispose()
  for (const m of mats) m.dispose()
}
