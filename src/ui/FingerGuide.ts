import type { MasterClock } from '../core/clock/MasterClock'
import { getKeyboardRange } from '../core/keyboardRange'
import type { MidiFile } from '../core/midi/types'
import { dueFingers, fingeringPlan } from '../renderer/fingerGuide'
import type { Theme } from '../renderer/theme'
import { guideForMidi } from '../songGuide'
import { paintPrefs, subscribePaint } from './paint'

// Right hand, top-down, fingers pointing up, thumb on the inner (left) side.
// The left hand is this drawing mirrored, with the numbers kept upright.
const HAND_OUTLINE =
  'M74 214 C58 214 48 202 48 186 L46 142 C44 128 36 120 28 108 C16 90 14 70 24 58 C32 48 46 52 50 66 C54 80 56 94 58 106 C62 98 64 78 64 52 C64 34 82 34 82 52 L84 104 C88 96 90 70 90 40 C90 20 110 20 110 40 L112 104 C116 96 118 74 118 50 C118 32 136 32 136 50 L138 108 C142 100 144 84 146 68 C146 54 162 54 162 68 L160 124 C166 146 164 176 154 196 C146 210 132 216 116 216 Z'

const FINGER_FILL: Record<number, string> = {
  1: 'M28 108 C16 90 14 70 24 58 C32 48 46 52 50 66 C54 80 56 94 58 106 C52 114 40 116 28 108 Z',
  2: 'M64 52 C64 34 82 34 82 52 L84 112 L64 112 Z',
  3: 'M90 40 C90 20 110 20 110 40 L112 112 L90 112 Z',
  4: 'M118 50 C118 32 136 32 136 50 L138 114 L118 114 Z',
  5: 'M146 68 C146 54 162 54 162 68 L160 118 L146 118 Z',
}

const FINGER_LABEL: Record<number, { x: number; y: number }> = {
  1: { x: 34, y: 74 },
  2: { x: 73, y: 52 },
  3: { x: 100, y: 40 },
  4: { x: 127, y: 50 },
  5: { x: 154, y: 70 },
}

function handSvg(hand: 'left' | 'right'): string {
  const mirror = hand === 'left'
  const fills = ([1, 2, 3, 4, 5] as const)
    .map(
      (finger) =>
        `<path class="finger-guide-digit" data-finger="${finger}" d="${FINGER_FILL[finger]}" />`,
    )
    .join('')
  const labels = ([1, 2, 3, 4, 5] as const)
    .map((finger) => {
      const label = FINGER_LABEL[finger]!
      const x = mirror ? 200 - label.x : label.x
      return `<text class="finger-guide-num" data-finger="${finger}" x="${x}" y="${label.y}" text-anchor="middle">${finger}</text>`
    })
    .join('')
  const clip = `finger-hand-clip-${hand}`
  const art = `<clipPath id="${clip}"><path d="${HAND_OUTLINE}" /></clipPath>
    <g class="finger-guide-art" clip-path="url(#${clip})">${fills}</g>
    <path class="finger-guide-outline" d="${HAND_OUTLINE}" />`
  return `<svg class="finger-guide-hand finger-guide-hand--${hand}" viewBox="0 0 200 230" aria-hidden="true">
    ${mirror ? `<g transform="translate(200 0) scale(-1 1)">${art}</g>` : art}
    ${labels}
  </svg>`
}

export class FingerGuide {
  readonly el: HTMLElement
  private plan = new Map<string, number>()
  private stamp = ''
  private frame = 0
  private unsubPaint: () => void

  constructor(
    host: HTMLElement,
    private clock: MasterClock,
    private read: () => { midi: MidiFile | null; theme: Theme; keyboardHeight: number },
  ) {
    this.el = document.createElement('div')
    this.el.id = 'finger-guide'
    this.el.hidden = true
    this.el.innerHTML = `${handSvg('left')}${handSvg('right')}`
    host.appendChild(this.el)
    this.unsubPaint = subscribePaint(() => this.sync())
    const tick = () => {
      this.frame = requestAnimationFrame(tick)
      this.sync()
    }
    this.frame = requestAnimationFrame(tick)
  }

  dispose(): void {
    cancelAnimationFrame(this.frame)
    this.unsubPaint()
    this.el.remove()
  }

  private sync(): void {
    const on = paintPrefs().fingerGuide
    const { midi, theme, keyboardHeight } = this.read()
    const show = on && Boolean(midi?.tracks.some((track) => track.notes.length > 0))
    this.el.hidden = !show
    this.el.style.bottom = `${Math.max(0, keyboardHeight)}px`
    document.documentElement.style.setProperty(
      '--finger-guide-h',
      `${Math.max(0, this.el.offsetHeight)}px`,
    )
    if (!show || !midi) return
    const range = getKeyboardRange()
    const guide = guideForMidi(midi)
    const stamp = `${midi.name}:${midi.duration}:${range.start}:${range.size}:${range.fitToRange}:${guide?.id ?? ''}`
    if (stamp !== this.stamp) {
      this.stamp = stamp
      this.plan = fingeringPlan(midi.tracks, range, guide)
    }
    const due = dueFingers(midi, this.clock.currentTime, range, theme, this.plan)
    for (const hand of ['left', 'right'] as const) {
      const svg = this.el.querySelector(`.finger-guide-hand--${hand}`)
      if (!svg) continue
      for (const digit of svg.querySelectorAll<SVGGElement>('.finger-guide-digit')) {
        const finger = Number(digit.dataset.finger)
        const hit = due.find((item) => item.hand === hand && item.finger === finger)
        digit.classList.toggle('is-active', Boolean(hit))
        digit.style.setProperty(
          '--finger-color',
          hit ? `#${hit.color.toString(16).padStart(6, '0')}` : '',
        )
      }
      for (const label of svg.querySelectorAll<SVGTextElement>('.finger-guide-num')) {
        const finger = Number(label.dataset.finger)
        const hit = due.find((item) => item.hand === hand && item.finger === finger)
        label.classList.toggle('is-active', Boolean(hit))
      }
    }
  }
}
