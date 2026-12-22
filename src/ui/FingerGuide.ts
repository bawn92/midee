import type { MasterClock } from '../core/clock/MasterClock'
import { getKeyboardRange } from '../core/keyboardRange'
import type { MidiFile } from '../core/midi/types'
import { dueFingers, fingeringPlan } from '../renderer/fingerGuide'
import type { Theme } from '../renderer/theme'
import { guideForMidi } from '../songGuide'
import {
  LEFT_FILLS,
  LEFT_LABELS,
  LEFT_OUTLINE,
  LEFT_VIEW,
  RIGHT_FILLS,
  RIGHT_LABELS,
  RIGHT_OUTLINE,
  RIGHT_VIEW,
} from './handArt'
import { paintPrefs, subscribePaint } from './paint'

// Each hand is the traced mockup artwork. Fills sit in the finger interiors;
// the outline is the traced stroke, with the highlighted fingers punched out
// so a fill can show through without redrawing the shape.
function handSvg(hand: 'left' | 'right'): string {
  const fills = hand === 'left' ? LEFT_FILLS : RIGHT_FILLS
  const labels = hand === 'left' ? LEFT_LABELS : RIGHT_LABELS
  const outline = hand === 'left' ? LEFT_OUTLINE : RIGHT_OUTLINE
  const view = hand === 'left' ? LEFT_VIEW : RIGHT_VIEW
  const fillMarkup = ([1, 2, 3, 4, 5] as const)
    .map(
      (finger) =>
        `<path class="finger-guide-digit" data-finger="${finger}" d="${fills[finger]}" />`,
    )
    .join('')
  const labelMarkup = ([1, 2, 3, 4, 5] as const)
    .map((finger) => {
      const label = labels[finger]!
      return `<text class="finger-guide-num" data-finger="${finger}" x="${label.x}" y="${label.y}" text-anchor="middle" font-size="30">${finger}</text>`
    })
    .join('')
  return `<svg class="finger-guide-hand finger-guide-hand--${hand}" viewBox="${view}" aria-hidden="true">
    <g class="finger-guide-fills">${fillMarkup}</g>
    <path class="finger-guide-outline" fill-rule="evenodd" d="${outline}" />
    ${labelMarkup}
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
