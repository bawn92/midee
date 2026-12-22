// The sound of the room itself: murmur and glasses in the club, wind outside
// the window at home. Never music, and never loud: it sits well under the piano
// and drops further while anything is playing.
//
// Constraints:
//   • Nothing loads or sounds before `start()`, which must follow a user
//     gesture: no autoplay, and no download for a visitor who never touches the
//     page.
//   • It is bound to the live audio context at `start()`. Export renders
//     through an offline context of its own, so room sound cannot reach a file.
//   • It runs through the master bus, so the volume slider governs it.

import { type BaseContext, Gain, getContext, type InputNode, Player } from 'tone'
import clubUrl from '../assets/rooms/club.mp3'
import winterUrl from '../assets/rooms/winter.mp3'
import type { RoomId } from '../renderer/theme'
import { getMasterBus } from './masterBus'

// Loop lengths as built by scripts/build-ambience.py. Each file carries half a
// second of its own loop at both ends, so a loop that starts inside that pad
// never crosses the MP3 encoder's padding.
const LOOP_START = 0.25
const ROOMS: Record<RoomId, { url: string; loop: number; level: number }> = {
  club: { url: clubUrl, loop: 66, level: 0.5 },
  winter: { url: winterUrl, loop: 60, level: 0.55 },
}
const WHILE_PLAYING = 0.22
const WALK_SEC = 1.6
const DUCK_SEC = 0.8
const RETURN_SEC = 3.5
// Quiet after the last live note before the room comes back up.
const LISTEN_MS = 5000

interface Voice {
  player: Player
  gain: Gain
}

export class RoomSound {
  private voices: Partial<Record<RoomId, Voice>> = {}
  private room: RoomId = 'club'
  // The live context and its bus, held from the first gesture on.
  private live: { context: BaseContext; bus: InputNode } | null = null
  private playing = false
  private listening: ReturnType<typeof setTimeout> | null = null
  private away = false

  constructor(private enabled: boolean) {
    document.addEventListener('visibilitychange', this.onVisibility)
    this.away = document.hidden
  }

  start(): void {
    if (this.live) return
    this.live = { context: getContext(), bus: getMasterBus() }
    this.mix(WALK_SEC)
  }

  enter(room: RoomId): void {
    if (room === this.room) return
    this.room = room
    this.mix(WALK_SEC)
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    this.mix(DUCK_SEC)
  }

  setPlaying(playing: boolean): void {
    if (playing === this.playing) return
    this.playing = playing
    this.mix(playing ? DUCK_SEC : RETURN_SEC)
  }

  /** Someone is playing live: hush, then come back once they stop. */
  heard(): void {
    const wasQuiet = this.listening === null
    if (this.listening !== null) clearTimeout(this.listening)
    this.listening = setTimeout(() => {
      this.listening = null
      this.mix(RETURN_SEC)
    }, LISTEN_MS)
    if (wasQuiet) this.mix(DUCK_SEC)
  }

  dispose(): void {
    document.removeEventListener('visibilitychange', this.onVisibility)
    if (this.listening !== null) clearTimeout(this.listening)
    this.live = null
    for (const v of Object.values(this.voices)) {
      v.player.dispose()
      v.gain.dispose()
    }
    this.voices = {}
  }

  private onVisibility = (): void => {
    this.away = document.hidden
    this.mix(DUCK_SEC)
  }

  private levelOf(room: RoomId): number {
    if (!this.enabled || this.away || room !== this.room) return 0
    const hushed = this.playing || this.listening !== null
    return ROOMS[room].level * (hushed ? WHILE_PLAYING : 1)
  }

  private mix(seconds: number): void {
    if (!this.live) return
    if (this.levelOf(this.room) > 0) this.open(this.room)
    for (const [id, voice] of Object.entries(this.voices)) {
      voice.gain.gain.rampTo(this.levelOf(id as RoomId), seconds)
    }
  }

  private open(room: RoomId): void {
    if (this.voices[room] || !this.live) return
    const { url, loop } = ROOMS[room]
    const { context, bus } = this.live
    const gain = new Gain({ context, gain: 0 }).connect(bus)
    const player = new Player({
      context,
      loop: true,
      loopStart: LOOP_START,
      loopEnd: LOOP_START + loop,
    }).connect(gain)
    this.voices[room] = { player, gain }
    player.load(url).then(
      () => {
        if (!player.disposed) player.start(undefined, LOOP_START)
      },
      // The room is just silent.
      (err) => console.warn(`[RoomSound] could not load ${room}`, err),
    )
  }
}
