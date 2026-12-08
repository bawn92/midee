import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three'
import { hash01 } from '../score'

// Dust drifting through the lamplight: a few hundred soft additive sprites
// whose motion lives entirely in the vertex shader (one uniform per frame).

export class DustMotes {
  readonly points: Points
  private readonly material: ShaderMaterial

  constructor(count: number) {
    const pos = new Float32Array(count * 3)
    const seed = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (hash01(i, 1) - 0.5) * 13
      pos[i * 3 + 1] = -1.6 + hash01(i, 2) * 5.4
      pos[i * 3 + 2] = (hash01(i, 3) - 0.5) * 9 - 0.5
      seed[i] = hash01(i, 4)
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(pos, 3))
    geo.setAttribute('aSeed', new BufferAttribute(seed, 1))
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 1 },
        uMotion: { value: 1 },
        uLight: { value: new Vector3(-5, 6, 3).normalize() },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        uniform float uScale;
        uniform float uMotion;
        varying float vAlpha;
        varying float vWarm;
        void main() {
          vec3 p = position;
          float t = uTime * uMotion;
          float s = aSeed * 6.2831;
          p.x += sin(t * 0.11 + s * 3.0) * 0.45 + sin(t * 0.37 + s) * 0.08;
          p.z += cos(t * 0.09 + s * 5.0) * 0.4;
          // Slow rise, wrapping inside a 5.4-unit tall column.
          p.y = -1.6 + mod(p.y + 1.6 + t * (0.025 + 0.05 * fract(aSeed * 7.0)), 5.4);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float size = mix(0.008, 0.026, fract(aSeed * 13.0));
          gl_PointSize = size * uScale / -mv.z;
          float tw = 0.5 + 0.5 * sin(uTime * (0.5 + fract(aSeed * 5.0)) + s * 7.0);
          // Fade near the camera and at the top/bottom of the column.
          float edge = smoothstep(-1.6, -0.9, p.y) * (1.0 - smoothstep(3.0, 3.8, p.y));
          vAlpha = (0.25 + 0.75 * tw * tw) * smoothstep(0.4, 2.5, -mv.z) * edge;
          vWarm = fract(aSeed * 3.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vWarm;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d);
          a *= a * vAlpha;
          vec3 c = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.88, 0.7), vWarm);
          gl_FragColor = vec4(c * a * 0.9, a);
        }`,
    })
    this.points = new Points(geo, this.material)
    this.points.frustumCulled = false
  }

  update(seconds: number, pixelScale: number): void {
    this.material.uniforms.uTime!.value = seconds
    this.material.uniforms.uScale!.value = pixelScale
  }

  setMotion(k: number): void {
    this.material.uniforms.uMotion!.value = k
  }

  dispose(): void {
    this.points.geometry.dispose()
    this.material.dispose()
  }
}
