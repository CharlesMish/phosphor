import { synth } from "./engine";
import { GestureCapture, rest, unit } from "./gesture";
import { useSynthStore } from "./store";

export type Backing = "notes" | "chords";
type Run = { source: Backing; origin: number; seconds: number };
type Snapshot = {
  source: Backing | null;
  progress: number;
  touch: number | null;
  recording: boolean;
  message: string;
};

/** One transport owns the gesture at a time. Only a completed or explicitly
 * kept pass can enter the store, autosave, undo history or an export. */
class GestureTransport {
  private run?: Run;
  private pass?: GestureCapture;
  private listeners = new Set<() => void>();
  private snap: Snapshot = { source: null, progress: 0, touch: null, recording: false, message: "" };
  getSnapshot = () => this.snap;
  get draft() { return this.pass?.path; }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  private update(patch: Partial<Snapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach(fn => fn());
  }
  private now() { return synth.getContext()?.currentTime ?? 0; }

  refresh() {
    if (this.run && !this.pass && this.snap.touch === null) {
      synth.playGesture(useSynthStore.getState().gesture, this.run.origin, this.run.seconds);
    } else if (!this.pass && this.snap.touch === null) synth.stopGesture();
  }

  start(source: Backing, origin: number, seconds: number) {
    this.pass = undefined;
    this.run = { source, origin, seconds };
    this.update({ source, progress: 0, touch: null, recording: false, message: "" });
    this.refresh();
  }

  record() {
    if (!this.run) return;
    const { target } = useSynthStore.getState().gesture;
    this.pass = new GestureCapture(this.run.origin, this.run.seconds, rest(target));
    synth.touchGesture(target, rest(target));
    this.update({ recording: true, touch: null, message: "Move the strip. One pass loops automatically." });
  }

  move(amount: number) {
    if (!Number.isFinite(amount) || !synth.unlock()) return;
    const now = this.now();
    if (this.pass && this.pass.progress(now) >= 1) { this.finish(); return; }
    const v = unit(amount);
    this.pass?.move(now, v);
    synth.touchGesture(useSynthStore.getState().gesture.target, v);
    this.update({ touch: v, message: this.pass ? "Recording movement" : "Live override" });
  }

  release() {
    if (this.pass) { this.pass.lift(); return; }
    if (this.snap.touch === null) return;
    this.update({ touch: null, message: "" });
    this.refresh();
  }

  finish(keep = true) {
    const pass = this.pass;
    if (!pass) return;
    this.pass = undefined;
    const saved = keep && pass.touched;
    this.update({ recording: false, touch: null, message: saved ? "Gesture captured" :
      keep ? "No movement. Previous gesture kept." : "Recording cancelled" });
    if (saved) useSynthStore.getState().editGesture({ path: pass.path, enabled: true });
    else this.refresh();
  }

  tick(source: Backing, origin?: number, seconds?: number) {
    if (this.run?.source !== source) return;
    const now = this.now();
    if (this.pass && this.pass.progress(now) >= 1) this.finish();
    // A chord edit or tempo change becomes audible on the next pass.
    if (seconds !== undefined && origin !== undefined && Math.abs(seconds - this.run.seconds) > 1e-7) {
      this.run = { source, origin, seconds };
      this.refresh();
    }
    const elapsed = Math.max(0, now - this.run.origin) / this.run.seconds;
    this.update({ progress: elapsed % 1 });
  }

  stop(source?: Backing) {
    if (source && source !== this.run?.source) return;
    this.run = undefined;
    this.pass = undefined;
    synth.stopGesture();
    this.update({ source: null, touch: null, recording: false, progress: 0, message: "" });
  }
}

export const gestureTransport = new GestureTransport();

useSynthStore.subscribe((state, before) => {
  if (state.domain !== before.domain && before.domain === "perform") {
    gestureTransport.finish(false);
    gestureTransport.release();
  }
  if (state.gesture !== before.gesture) {
    if (gestureTransport.getSnapshot().touch !== null) gestureTransport.release();
    else gestureTransport.refresh();
  }
});
