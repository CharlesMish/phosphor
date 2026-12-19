import type { PerformanceInput } from "./performance";

/** One selected MIDI input, shared with the pointer/QWERTY performance stream.
 * No outputs, system-exclusive data or device identifiers are persisted. */
export class MidiKeys {
  private input: PerformanceInput;
  private wheel: (position: number) => void;
  private sustain = new Set<number>();
  private pressed = new Map<string, number>();
  private sustained = new Set<string>();
  private unsubscribe: () => void;

  constructor(input: PerformanceInput, wheel: (position: number) => void) {
    this.input = input;
    this.wheel = wheel;
    this.unsubscribe = input.onReset(() => {
      this.sustain.clear();
      this.pressed.clear();
      this.sustained.clear();
    });
  }

  private release(key: string) {
    this.sustained.delete(key);
    this.pressed.delete(key);
    this.input.noteOff(key);
  }

  receive(bytes: ArrayLike<number>) {
    if (bytes.length !== 3) return;
    const [status, note, value] = [bytes[0], bytes[1], bytes[2]];
    const command = status & 240, channel = status & 15;
    const key = "midi-" + channel + "-" + note;
    if (command === 144 && value) {
      if (this.sustained.has(key)) this.release(key);
      this.pressed.set(key, channel);
      this.input.noteOn(key, note);
    } else if (command === 128 || command === 144) {
      if (this.sustain.has(channel) && this.pressed.has(key)) this.sustained.add(key);
      else this.release(key);
    } else if (command === 176) {
      if (note === 1) this.wheel(value / 127);
      if (note === 64 && value >= 64) this.sustain.add(channel);
      else if (note === 64 || note === 121 || note === 120 || note === 123) {
        this.sustain.delete(channel);
        for (const [owner, ch] of this.pressed) {
          if (ch === channel && (note === 120 || note === 123 || this.sustained.has(owner))) this.release(owner);
        }
      }
    }
  }

  dispose() {
    this.unsubscribe();
    for (const key of this.pressed.keys()) this.release(key);
    this.sustain.clear();
  }
}
