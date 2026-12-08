import { type MidiFile, type MidiNote, nominalTempoMap } from '../core/midi/types'
import { hash01 } from './score'

// The page's built-in piece: an original little waltz written for a comb,
// generated in code so the page plays before anything is fetched. 3/4 at
// 150 bpm, melody in C5–C6 over an oom-pah-pah left hand.

export const DEMO_WALTZ_BPM = 150
const BEAT = 60 / DEMO_WALTZ_BPM
const BAR = BEAT * 3

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
function pitch(name: string): number {
  const m = /^([A-G])(#?)(\d)$/.exec(name)
  if (!m) throw new Error(`bad note ${name}`)
  return 12 * (Number(m[3]) + 1) + NAMES[m[1]!]! + (m[2] ? 1 : 0)
}

// [beat, note, beats] per bar.
type Bar = [number, string, number][]

const A: Bar[] = [
  [
    [0, 'E5', 2],
    [2, 'G5', 1],
  ],
  [
    [0, 'E5', 1],
    [1, 'D5', 1],
    [2, 'C5', 1],
  ],
  [
    [0, 'D5', 2],
    [2, 'F5', 1],
  ],
  [
    [0, 'B4', 2],
    [2, 'D5', 1],
  ],
  [
    [0, 'E5', 2],
    [2, 'G5', 1],
  ],
  [
    [0, 'C6', 1],
    [1, 'B5', 1],
    [2, 'A5', 1],
  ],
  [
    [0, 'F5', 1],
    [1, 'D5', 1],
    [2, 'B4', 1],
  ],
  [[0, 'C5', 3]],
]

const B: Bar[] = [
  [
    [0, 'A5', 2],
    [2, 'C6', 1],
  ],
  [
    [0, 'G5', 2],
    [2, 'E5', 1],
  ],
  [
    [0, 'F5', 1],
    [1, 'D5', 1],
    [2, 'B4', 1],
  ],
  [
    [0, 'C5', 1],
    [1, 'E5', 1],
    [2, 'G5', 1],
  ],
  [
    [0, 'A5', 1],
    [1, 'C6', 1],
    [2, 'A5', 1],
  ],
  [
    [0, 'G5', 2],
    [2, 'E5', 1],
  ],
  [
    [0, 'D5', 1],
    [1, 'F5', 1],
    [2, 'B5', 1],
  ],
  [[0, 'C6', 3]],
]

const A2: Bar[] = [
  ...A.slice(0, 7),
  [
    [0, 'C5', 1],
    [1, 'E5', 1],
    [2, 'G5', 1],
  ],
]

const CODA: Bar[] = [
  [
    [0, 'C6', 1],
    [1, 'G5', 1],
    [2, 'E5', 1],
  ],
  [],
]

// Chord per bar: root (beat 1) and the two "pah" tones. A second chord name
// means the harmony moves on beat 3.
type Chord = 'C' | 'Am' | 'Dm' | 'G7' | 'F'
const CHORDS: Record<Chord, { root: string; tones: [string, string] }> = {
  C: { root: 'C3', tones: ['C4', 'E4'] },
  Am: { root: 'A2', tones: ['C4', 'E4'] },
  Dm: { root: 'D3', tones: ['D4', 'F4'] },
  G7: { root: 'G2', tones: ['B3', 'F4'] },
  F: { root: 'F2', tones: ['C4', 'F4'] },
}
const A_HARMONY: (Chord | [Chord, Chord])[] = ['C', 'Am', 'Dm', 'G7', 'C', 'Am', ['Dm', 'G7'], 'C']
const B_HARMONY: (Chord | [Chord, Chord])[] = ['F', 'C', 'G7', 'C', 'F', 'C', ['Dm', 'G7'], 'C']

export function createDemoWaltz(): MidiFile {
  const melody: MidiNote[] = []
  const accomp: MidiNote[] = []
  // Tiny deterministic humanisation (±6 ms) so the comb doesn't sound quantised.
  let n = 0
  const jitter = (): number => (hash01(n++, 7) - 0.5) * 0.012

  const sections: [Bar[], (Chord | [Chord, Chord])[], boolean][] = [
    [A, A_HARMONY, false],
    [B, B_HARMONY, false],
    [A2, A_HARMONY, true],
  ]
  let bar = 0
  for (const [bars, harmony, sparkle] of sections) {
    bars.forEach((notes, i) => {
      const t0 = bar * BAR
      for (const [beat, name, beats] of notes) {
        const p = pitch(name)
        melody.push({
          pitch: p,
          time: t0 + beat * BEAT + jitter(),
          duration: beats * BEAT * 0.95,
          velocity: beat === 0 ? 0.86 : 0.74,
        })
        // Third time round, a sixth below on the downbeat fills out the tune,
        // and every other bar gets a high echo — the comb's sparkle.
        if (sparkle && beat === 0) {
          melody.push({ pitch: p - 9, time: t0 + jitter(), duration: BEAT, velocity: 0.5 })
          if (i % 2 === 0 && p + 12 <= 96) {
            melody.push({
              pitch: p + 12,
              time: t0 + 1.5 * BEAT + jitter(),
              duration: BEAT * 0.5,
              velocity: 0.42,
            })
          }
        }
      }
      const h = harmony[i]!
      const [first, second] = Array.isArray(h) ? h : [h, h]
      const c1 = CHORDS[first]
      const c2 = CHORDS[second]
      accomp.push({ pitch: pitch(c1.root), time: t0 + jitter(), duration: BEAT, velocity: 0.62 })
      // Viennese lilt: the second beat leans in a hair early.
      for (const tone of c1.tones) {
        accomp.push({
          pitch: pitch(tone),
          time: t0 + BEAT * 0.96 + jitter(),
          duration: BEAT * 0.9,
          velocity: 0.42,
        })
      }
      if (second !== first) {
        accomp.push({
          pitch: pitch(c2.root),
          time: t0 + 2 * BEAT + jitter(),
          duration: BEAT,
          velocity: 0.5,
        })
      }
      for (const tone of c2.tones) {
        accomp.push({
          pitch: pitch(tone),
          time: t0 + 2 * BEAT + jitter(),
          duration: BEAT * 0.9,
          velocity: 0.38,
        })
      }
      bar++
    })
  }

  // Coda: a falling arpeggio, then a rolled C major chord left to ring.
  for (const [beat, name, beats] of CODA[0]!) {
    melody.push({
      pitch: pitch(name),
      time: bar * BAR + beat * BEAT,
      duration: beats * BEAT,
      velocity: 0.7,
    })
  }
  accomp.push({ pitch: pitch('C3'), time: bar * BAR, duration: BEAT, velocity: 0.6 })
  accomp.push({ pitch: pitch('C4'), time: bar * BAR + BEAT, duration: BEAT, velocity: 0.4 })
  accomp.push({ pitch: pitch('E4'), time: bar * BAR + BEAT, duration: BEAT, velocity: 0.4 })
  bar++
  const roll = ['C3', 'G3', 'C4', 'E4', 'G4', 'C5', 'E5', 'C6']
  roll.forEach((name, i) => {
    const target = i < 3 ? accomp : melody
    target.push({
      pitch: pitch(name),
      time: bar * BAR + i * 0.045,
      duration: BAR * 1.5,
      velocity: 0.55 + i * 0.04,
    })
  })

  melody.sort((a, b) => a.time - b.time)
  accomp.sort((a, b) => a.time - b.time)
  for (const note of [...melody, ...accomp]) note.time = Math.max(0, note.time)

  const duration = Math.max(...[...melody, ...accomp].map((x) => x.time + x.duration))
  return {
    name: 'Music Box Waltz',
    duration,
    bpm: DEMO_WALTZ_BPM,
    timeSignature: [3, 4],
    ...nominalTempoMap(DEMO_WALTZ_BPM, [3, 4]),
    tracks: [
      {
        id: 'track-0',
        name: 'Melody',
        channel: 0,
        instrument: 10,
        isDrum: false,
        notes: melody,
        colorIndex: 0,
      },
      {
        id: 'track-1',
        name: 'Accompaniment',
        channel: 1,
        instrument: 10,
        isDrum: false,
        notes: accomp,
        colorIndex: 1,
      },
    ],
  }
}
