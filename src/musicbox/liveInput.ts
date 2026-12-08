import { MasterClock } from '../core/clock/MasterClock'
import { ComputerKeyboardInput } from '../midi/ComputerKeyboardInput'
import { type MidiDeviceStatus, MidiInputManager } from '../midi/MidiInputManager'

// Live mode's note sources: any Web MIDI keyboard plus the app's QWERTY
// layout (Z–M / Q–U, arrows for octave). Lazily imported with the audio so
// the page's first load stays light.

export interface LiveInputHandlers {
  onNote(pitch: number, velocity: number): void
  onDevice(status: MidiDeviceStatus, name: string): void
}

export class LiveInput {
  private readonly clock = new MasterClock()
  private readonly midi = new MidiInputManager(this.clock)
  // Space stays play/pause on this page, so no software sustain pedal.
  private readonly keys = new ComputerKeyboardInput(this.clock, () => false)
  private readonly unsubscribe: (() => void)[] = []
  private active = false
  private requested = false

  constructor(private readonly handlers: LiveInputHandlers) {
    const onNote = (e: { pitch: number; velocity: number } | null): void => {
      if (e && this.active) handlers.onNote(e.pitch, e.velocity)
    }
    const onDevice = (): void =>
      handlers.onDevice(this.midi.status.value, this.midi.deviceName.value)
    this.unsubscribe.push(
      this.midi.noteOn.subscribe(onNote),
      this.keys.noteOn.subscribe(onNote),
      this.midi.status.subscribe(onDevice),
      this.midi.deviceName.subscribe(onDevice),
    )
  }

  /** Call from the gesture that turns live mode on: it may prompt for MIDI access. */
  async enable(): Promise<void> {
    this.active = true
    this.keys.enable()
    this.handlers.onDevice(this.midi.status.value, this.midi.deviceName.value)
    if (!this.requested) {
      this.requested = true
      await this.midi.requestAccess({ silent: true })
    }
  }

  disable(): void {
    this.active = false
    this.keys.disable()
  }

  dispose(): void {
    this.disable()
    for (const off of this.unsubscribe) off()
    this.midi.dispose()
  }
}
