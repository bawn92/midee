import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  FogExp2,
  HalfFloatType,
  HemisphereLight,
  MathUtils,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PointLight,
  Scene,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import {
  angularVelocity,
  avenueCentres,
  createDrumLayout,
  type DrumLayout,
  drumWindow,
  visibleSpans,
} from '../mapping'
import type { DrumScore } from '../score'
import { DustMotes } from './atmosphere'
import { City, windowTime } from './city'
import { Comb } from './comb'
import { COMB_ANGLE, DRUM_RADIUS, LANE_LENGTH, SEAM_ANGLE } from './dims'
import {
  Avenues,
  createCase,
  createCombBridge,
  createDrum,
  createDuskEnvironment,
  createVelvet,
  disposeObject,
  toothTip,
} from './props'

export type CameraMode = 'orbit' | 'street'

export interface SceneOptions {
  container: HTMLElement
  /** Transport-locked music time in seconds (wraps at the score's loop). */
  musicTime: () => number
  reducedMotion?: boolean
  /** Pin a quality tier (0 low … 2 high) instead of picking one from the device. */
  quality?: number
}

export interface SceneStats {
  fps: number
  towers: number
  teeth: number
  tier: number
}

export interface MusicBoxSceneHandle {
  setScore(score: DrumScore): void
  setDrumSpeed(speed: number): void
  setCameraMode(mode: CameraMode): void
  stats(): SceneStats
  dispose(): void
}

interface Pose {
  pos: Vector3
  target: Vector3
  up: Vector3
  fov: number
}

const ORBIT_POSE: Pose = {
  pos: new Vector3(5.5, 2.75, 5.3),
  target: new Vector3(-0.25, 0.72, -0.5),
  up: new Vector3(0, 1, 0),
  fov: 32,
}

// Quality tiers. The governor steps down when the frame rate sags; it never
// steps back up within a session (oscillating quality reads as flicker).
//   2: full — DPR ≤ 2, depth of field, 2048 shadows
//   1: DPR ≤ 1.5, no depth of field, 1024 shadows
//   0: DPR 1, 512 shadows
const TIER_DPR = [1, 1.5, 2]
const TIER_SHADOW = [512, 1024, 2048]

export function createMusicBoxScene(opts: SceneOptions): MusicBoxSceneHandle {
  const { container } = opts
  const coarse =
    (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ||
    Math.min(window.innerWidth, window.innerHeight) < 600
  let tier = opts.quality ?? (coarse ? 1 : 2)
  const pinnedTier = opts.quality !== undefined

  const renderer = new WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
    stencil: false,
  })
  const dpr = (): number => Math.min(window.devicePixelRatio || 1, TIER_DPR[tier]!)
  renderer.setPixelRatio(dpr())
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap
  const canvas = renderer.domElement
  canvas.className = 'mbc-canvas'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute(
    'aria-label',
    'A miniature city of lit towers on a turning brass music-box drum, plucking a steel comb',
  )
  container.appendChild(canvas)

  const scene = new Scene()
  const backdrop = new Color('#0b0408')
  scene.background = backdrop
  scene.fog = new FogExp2(backdrop.getHex(), 0.034)
  const envTexture: Texture = createDuskEnvironment(renderer)
  scene.environment = envTexture
  scene.environmentIntensity = 0.85

  const camera = new PerspectiveCamera(ORBIT_POSE.fov, 1, 0.05, 80)
  camera.position.copy(ORBIT_POSE.pos)
  camera.lookAt(ORBIT_POSE.target)

  // ── Light: low warm sun from the left, a cool rim from behind, dusk sky fill.
  scene.add(new HemisphereLight('#4b3b7c', '#2a1208', 0.45))
  const key = new DirectionalLight('#ffb27a', 3.4)
  key.position.set(-5.5, 6.5, 4.8)
  key.castShadow = true
  key.shadow.mapSize.set(TIER_SHADOW[tier]!, TIER_SHADOW[tier]!)
  const sc = key.shadow.camera
  sc.left = -5
  sc.right = 5
  sc.top = 4.2
  sc.bottom = -4.2
  sc.near = 2
  sc.far = 22
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.015
  key.shadow.radius = 3
  scene.add(key)
  const rim = new DirectionalLight('#7d8cff', 1.25)
  rim.position.set(5, 3.6, -6.5)
  scene.add(rim)
  const fill = new DirectionalLight('#ff8a5c', 0.3)
  fill.position.set(4, 1.2, 6)
  scene.add(fill)
  const tip = toothTip()
  const combLight = new PointLight('#ffb070', 0, 3.2, 2)
  combLight.position.set(0, tip.y - 0.25, tip.z + 0.35)
  scene.add(combLight)

  // ── The set.
  const velvet = createVelvet()
  scene.add(velvet)
  const box = createCase()
  scene.add(box)
  const drum = createDrum()
  scene.add(drum.group)
  const avenues = new Avenues()
  drum.rotor.add(avenues.group)
  const bridge = createCombBridge()
  scene.add(bridge)
  const city = new City()
  scene.add(city.group)
  const comb = new Comb()
  scene.add(comb.group)
  const dust = new DustMotes(coarse ? 260 : 700)
  dust.setMotion(opts.reducedMotion ? 0.25 : 1)
  scene.add(dust.points)

  // ── Post: bloom for the windows and plucks, a gentle depth of field.
  const target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    samples: coarse || tier === 0 ? 0 : 4,
  })
  const composer = new EffectComposer(renderer, target)
  composer.setPixelRatio(dpr())
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.62, 0.6, 0.9)
  composer.addPass(bloom)
  const bokeh = new BokehPass(scene, camera, { focus: 7, aperture: 0.0014, maxblur: 0.006 })
  // The depth pre-pass would stamp additive sprites into the depth buffer as
  // opaque squares; hide them for it (their colour is already in the frame).
  const bokehRender = bokeh.render.bind(bokeh)
  bokeh.render = (...args: Parameters<BokehPass['render']>) => {
    dust.points.visible = false
    comb.setSparklesVisible(false)
    bokehRender(...args)
    dust.points.visible = true
    comb.setSparklesVisible(true)
  }
  bokeh.enabled = tier >= 2
  composer.addPass(bokeh)
  const bokehU = bokeh.uniforms as Record<'focus' | 'aperture' | 'nearClip', { value: number }>
  composer.addPass(new OutputPass())

  // ── Camera control.
  const controls = new OrbitControls(camera, canvas)
  controls.target.copy(ORBIT_POSE.target)
  controls.enableDamping = true
  controls.dampingFactor = 0.06
  controls.enablePan = false
  controls.minDistance = 3.4
  controls.maxDistance = 14
  controls.minPolarAngle = 0.18
  controls.maxPolarAngle = 1.42
  controls.rotateSpeed = 0.55
  controls.zoomSpeed = 0.6
  controls.update()
  // Until the user takes the camera, the default framing backs off on narrow
  // (portrait) viewports so the drum still fits.
  let userMovedCamera = false
  const onControlsStart = (): void => {
    userMovedCamera = true
  }
  controls.addEventListener('start', onControlsStart)

  let cameraMode: CameraMode = 'orbit'
  let lastOrbit: Pose = clonePose(ORBIT_POSE)
  let tween: { from: Pose; to: Pose; start: number; dur: number } | null = null
  const lookTarget = ORBIT_POSE.target.clone()
  let streetYaw = 0
  let streetPitch = 0

  let score: DrumScore | null = null
  let builtScore: DrumScore | null = null
  let builtVersion = -1
  let layout: DrumLayout = createDrumLayout(48, 84, { length: LANE_LENGTH })
  let drumSpeed = 1
  let omega = angularVelocity(drumSpeed)

  function streetPose(): Pose {
    const xs = avenueCentres(layout)
    const centre = xs.length ? xs.reduce((best, x) => (Math.abs(x) < Math.abs(best) ? x : best)) : 0
    // Off the lamp line, so the lamps file past to one side.
    const ax = centre + layout.avenueWidth * 0.3
    // Just above the lamp heads, so posts rotating past never cross the lens.
    const bCam = -0.36
    const rCam = DRUM_RADIUS + 0.125
    const bT = COMB_ANGLE + 0.1
    const rT = DRUM_RADIUS + 0.42
    return {
      pos: new Vector3(ax, rCam * Math.cos(bCam), -rCam * Math.sin(bCam)),
      target: new Vector3(ax, rT * Math.cos(bT), -rT * Math.sin(bT)),
      up: new Vector3(0, Math.cos(bCam), -Math.sin(bCam)),
      fov: 54,
    }
  }

  function currentPose(): Pose {
    return {
      pos: camera.position.clone(),
      target: lookTarget.clone(),
      up: camera.up.clone(),
      fov: camera.fov,
    }
  }

  function applyPose(p: Pose): void {
    camera.position.copy(p.pos)
    camera.up.copy(p.up)
    lookTarget.copy(p.target)
    camera.lookAt(lookTarget)
    if (camera.fov !== p.fov) {
      camera.fov = p.fov
      camera.updateProjectionMatrix()
    }
  }

  function setCameraMode(mode: CameraMode): void {
    if (mode === cameraMode && !tween) return
    if (cameraMode === 'orbit') lastOrbit = currentPose()
    cameraMode = mode
    streetYaw = 0
    streetPitch = 0
    controls.enabled = false
    const to = mode === 'street' ? streetPose() : lastOrbit
    camera.near = mode === 'street' ? 0.006 : 0.05
    camera.updateProjectionMatrix()
    bokehU.nearClip.value = camera.near
    if (opts.reducedMotion) {
      applyPose(to)
      finishTween()
      return
    }
    tween = { from: currentPose(), to, start: performance.now(), dur: 1400 }
  }

  function finishTween(): void {
    tween = null
    if (cameraMode === 'orbit') {
      controls.target.copy(lookTarget)
      controls.enabled = true
      controls.update()
    }
  }

  // Street view: drag to look around, within limits.
  let dragging = false
  let lastX = 0
  let lastY = 0
  const onPointerDown = (e: PointerEvent): void => {
    if (cameraMode !== 'street') return
    dragging = true
    lastX = e.clientX
    lastY = e.clientY
    canvas.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent): void => {
    if (!dragging) return
    streetYaw = MathUtils.clamp(streetYaw - (e.clientX - lastX) * 0.004, -1.1, 1.1)
    streetPitch = MathUtils.clamp(streetPitch - (e.clientY - lastY) * 0.003, -0.35, 0.4)
    lastX = e.clientX
    lastY = e.clientY
  }
  const onPointerUp = (e: PointerEvent): void => {
    dragging = false
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
  }
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)

  const tmpDir = new Vector3()
  const tmpRight = new Vector3()
  function updateStreetLook(): void {
    const base = streetPose()
    tmpDir.subVectors(base.target, base.pos)
    tmpDir.applyAxisAngle(base.up, streetYaw)
    tmpRight.crossVectors(tmpDir, base.up).normalize()
    tmpDir.applyAxisAngle(tmpRight, streetPitch)
    lookTarget.copy(base.pos).add(tmpDir)
    camera.position.copy(base.pos)
    camera.up.copy(base.up)
    camera.lookAt(lookTarget)
  }

  // ── Sizing.
  let pixelScale = 1
  function resize(): void {
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    renderer.setSize(w, h, false)
    composer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    updatePixelScale()
    if (!userMovedCamera) {
      lastOrbit = fittedOrbitPose(camera.aspect)
      if (cameraMode === 'orbit' && !tween) {
        applyPose(lastOrbit)
        controls.target.copy(lastOrbit.target)
        controls.update()
      }
    }
  }
  function updatePixelScale(): void {
    const h = renderer.domElement.height
    pixelScale = h / (2 * Math.tan(MathUtils.degToRad(camera.fov) / 2))
    comb.setPixelScale(pixelScale)
  }
  const ro = new ResizeObserver(resize)
  ro.observe(container)
  resize()

  function setTier(next: number): void {
    tier = next
    renderer.setPixelRatio(dpr())
    composer.setPixelRatio(dpr())
    resize()
    bokeh.enabled = tier >= 2
    key.shadow.mapSize.set(TIER_SHADOW[tier]!, TIER_SHADOW[tier]!)
    key.shadow.map?.dispose()
    key.shadow.map = null
  }

  function rebuild(): void {
    if (!score) return
    layout = createDrumLayout(score.minPitch, score.maxPitch, { length: LANE_LENGTH })
    city.rebuild(score, layout, omega)
    comb.rebuild(score, layout, omega)
    avenues.set(avenueCentres(layout), layout.avenueWidth)
    builtScore = score
    builtVersion = score.version
    if (cameraMode === 'street' && !tween) updateStreetLook()
  }

  // ── Frame loop.
  let raf = 0
  let lastFrame = performance.now()
  let prevMusic = Number.NaN
  let phi = 0
  let fps = 60
  let fpsAcc = 0
  let fpsFrames = 0
  let lowWindows = 0
  // The first frame after a hidden tab returns measures the time away, not
  // rendering cost; skip it.
  let resumed = false
  const onVisibility = (): void => {
    resumed = true
  }
  document.addEventListener('visibilitychange', onVisibility)

  function frame(now: number): void {
    raf = requestAnimationFrame(frame)
    const rawDt = (now - lastFrame) / 1000
    lastFrame = now
    if (resumed) {
      resumed = false
    } else {
      fpsAcc += Math.min(rawDt, 1)
      fpsFrames++
      if (fpsAcc >= 2) {
        fps = fpsFrames / fpsAcc
        lowWindows = fps < 42 ? lowWindows + 1 : 0
        if (lowWindows >= 2 && tier > 0 && !pinnedTier) {
          setTier(tier - 1)
          lowWindows = 0
        }
        fpsAcc = 0
        fpsFrames = 0
      }
    }

    if (score && (score !== builtScore || score.version !== builtVersion)) rebuild()
    const t = opts.musicTime()
    if (score) {
      if (!Number.isNaN(prevMusic)) {
        let d = t - prevMusic
        const L = score.loopLength
        if (d < -L / 2) d += L
        else if (d > L / 2) d -= L
        if (Math.abs(d) < 1) phi += omega * d
      }
      prevMusic = t
      const win = drumWindow(omega, COMB_ANGLE, SEAM_ANGLE)
      city.update(visibleSpans(score.times, t, win.ahead, win.behind, score.loopLength), t, now)
      comb.update(t)
    }
    drum.rotor.rotation.x = -phi
    combLight.intensity = Math.min(5, comb.energy * 1.2)
    windowTime.value = now / 1000
    dust.update(now / 1000, pixelScale)

    if (tween) {
      const k = Math.min(1, (now - tween.start) / tween.dur)
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
      const { from, to } = tween
      const goal = cameraMode === 'street' ? streetPose() : to
      applyPose({
        pos: from.pos.clone().lerp(goal.pos, e),
        target: from.target.clone().lerp(goal.target, e),
        up: from.up.clone().lerp(goal.up, e).normalize(),
        fov: MathUtils.lerp(from.fov, goal.fov, e),
      })
      updatePixelScale()
      if (k >= 1) finishTween()
    } else if (cameraMode === 'street') {
      updateStreetLook()
    } else {
      controls.update()
      lookTarget.copy(controls.target)
    }
    bokehU.focus.value =
      cameraMode === 'street'
        ? camera.position.distanceTo(lookTarget) * 0.9
        : camera.position.distanceTo(new Vector3(0, DRUM_RADIUS * 0.75, DRUM_RADIUS * 0.55))
    bokehU.aperture.value = cameraMode === 'street' ? 0.0034 : 0.0014

    composer.render(Math.min(rawDt, 0.1))
  }
  raf = requestAnimationFrame(frame)

  if (import.meta.env.DEV) {
    ;(window as unknown as Record<string, unknown>).__mbcDebug = { camera, controls, scene }
  }

  const onContextLost = (e: Event): void => {
    e.preventDefault()
    cancelAnimationFrame(raf)
  }
  canvas.addEventListener('webglcontextlost', onContextLost)

  return {
    setScore(next) {
      score = next
      prevMusic = Number.NaN
    },
    setDrumSpeed(speed) {
      drumSpeed = speed
      omega = angularVelocity(drumSpeed)
      city.setOmega(omega, layout)
      comb.setOmega(omega)
    },
    setCameraMode,
    stats() {
      return { fps: Math.round(fps), towers: city.visible, teeth: layout.teeth, tier }
    },
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      controls.removeEventListener('start', onControlsStart)
      controls.dispose()
      for (const pass of composer.passes) pass.dispose()
      composer.dispose()
      target.dispose()
      city.dispose()
      comb.dispose()
      dust.dispose()
      avenues.dispose()
      scene.remove(city.group, comb.group, dust.points)
      disposeObject(scene)
      key.shadow.map?.dispose()
      envTexture.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}

function fittedOrbitPose(aspect: number): Pose {
  const k = Math.min(2.1, Math.max(1, 1.62 / aspect))
  const p = clonePose(ORBIT_POSE)
  p.pos.sub(p.target).multiplyScalar(k).add(p.target)
  return p
}

function clonePose(p: Pose): Pose {
  return { pos: p.pos.clone(), target: p.target.clone(), up: p.up.clone(), fov: p.fov }
}
