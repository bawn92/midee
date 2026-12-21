import type { MasterClock } from '../core/clock/MasterClock'
import { getKeyboardRange } from '../core/keyboardRange'
import type { MidiFile } from '../core/midi/types'
import { dueFingers, fingeringPlan } from '../renderer/fingerGuide'
import type { Theme } from '../renderer/theme'
import { guideForMidi } from '../songGuide'
import { paintPrefs, subscribePaint } from './paint'

function handSvg(hand: 'left' | 'right'): string {
  // Top-down: left hand has the thumb on the right, right hand has it on the left.
  const digits =
    hand === 'left'
      ? [
          { finger: 5, x: 40, y: 28, h: 42, rot: 0 },
          { finger: 4, x: 66, y: 16, h: 54, rot: 0 },
          { finger: 3, x: 92, y: 10, h: 60, rot: 0 },
          { finger: 2, x: 118, y: 16, h: 54, rot: 0 },
          { finger: 1, x: 150, y: 52, h: 38, rot: 32 },
        ]
      : [
          { finger: 1, x: 48, y: 52, h: 38, rot: -32 },
          { finger: 2, x: 80, y: 16, h: 54, rot: 0 },
          { finger: 3, x: 106, y: 10, h: 60, rot: 0 },
          { finger: 4, x: 132, y: 16, h: 54, rot: 0 },
          { finger: 5, x: 158, y: 28, h: 42, rot: 0 },
        ]
  const fingers = digits
    .map(({ finger, x, y, h, rot }) => {
      const cx = x + 11
      return `<g class="finger-guide-digit" data-finger="${finger}" transform="rotate(${rot} ${cx} ${y + h})">
        <rect x="${x}" y="${y}" width="22" height="${h}" rx="11" />
        <text x="${cx}" y="${y + 15}" text-anchor="middle">${finger}</text>
      </g>`
    })
    .join('')
  const palm =
    hand === 'left'
      ? 'M38 66 C36 52 54 46 74 48 L128 50 C150 48 168 58 174 74 L180 98 C182 112 164 116 142 114 L72 114 C48 116 34 104 34 88 Z'
      : 'M46 74 C52 58 70 48 92 50 L146 48 C166 46 184 52 182 68 L186 88 C188 104 170 116 146 114 L78 114 C54 116 32 110 34 94 Z'
  return `<svg class="finger-guide-hand finger-guide-hand--${hand}" viewBox="0 0 220 118" aria-hidden="true">
    <path class="finger-guide-palm" d="${palm}" />
    ${fingers}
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
    const lift = window.innerWidth <= 720 ? 36 : 0
    this.el.style.bottom = `${Math.max(0, keyboardHeight + lift)}px`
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
    }
  }
}
