/** A performance follows one whole pass of the note or chord loop. */
export const GESTURE_SIZE = 2048;
export const GESTURE_TARGETS = ["cutoff", "swell", "level", "pan"] as const;
export type GestureTarget = typeof GESTURE_TARGETS[number];
export type Gesture = { target: GestureTarget; enabled: boolean; path: number[] | null };
export function emptyGesture(): Gesture { return { target: "cutoff", enabled: false, path: null }; }
export const unit = (v: number) => Math.max(0, Math.min(1, v));
export const rest = (target: GestureTarget) => target === "level" ? 1 : .5;

/** Add to filter detune in cents. Level adds to unity, and never boosts. */
export function gestureValues(target: GestureTarget, amount: number) {
  const v = unit(amount);
  return {
    tone: (2*v - 1) * (target === "cutoff" ? 2400 : target === "swell" ? 1600 : 0),
    gain: (v - 1) * (target === "level" ? .96 : target === "swell" ? .78 : 0),
    pan: target === "pan" ? (2*v - 1) * .9 : 0,
  };
}

export function atGesture(path: number[], t: number) {
  const x = unit(t) * path.length;
  const i = Math.min(path.length - 1, Math.floor(x));
  return path[i] + (path[Math.min(i + 1, path.length - 1)] - path[i]) * (x - i);
}

/** Paint every crossed sample, including fast backwards strokes. */
export function paintGesture(path: number[], a: number, b: number, v: number) {
  const n = Math.abs(b-a);
  const from = path[a];
  for (let i = 1; i <= n; i++) path[a + i * Math.sign(b-a)] = from + (unit(v) - from) * i / n;
  path[b] = unit(v);
}

export type GestureTool = "Smooth" | "Expand" | "Reverse";
export function transformGesture(path: number[], tool: GestureTool) {
  if (tool === "Reverse") return path.slice().reverse();
  if (tool === "Expand") {
    const center = path.reduce((a, b) => a + b, 0) / path.length;
    return path.map(v => unit(center + 1.45 * (v - center)));
  }
  const radius = Math.max(2, Math.round(path.length / 80));
  return path.map((_, i) => {
    let sum = 0;
    for (let d = 1 - radius; d < radius; d++) {
      sum += (radius - Math.abs(d)) * path[Math.max(0, Math.min(path.length - 1, i + d))];
    }
    return sum / (radius * radius);
  });
}

/** Stamp input against audio time. A lift holds the value. Waiting between two
 * touches must never turn the intervening rest into a long ramp. */
export class GestureCapture {
  readonly path: number[];
  readonly start: number;
  readonly duration: number;
  private last = 0;
  private time: number;
  private down = false;
  touched = false;

  constructor(start: number, duration: number, initial: number) {
    this.start = this.time = start;
    this.duration = duration;
    this.path = Array(GESTURE_SIZE).fill(unit(initial));
  }
  progress(time: number) { return unit((time - this.start) / this.duration); }
  move(time: number, amount: number) {
    if (!Number.isFinite(time) || time >= this.start + this.duration || !Number.isFinite(amount)) return;
    const i = Math.max(this.last, Math.min(GESTURE_SIZE - 1, Math.floor(this.progress(time) * GESTURE_SIZE)));
    if (this.down && time - this.time < .12) paintGesture(this.path, this.last, i, amount);
    this.path.fill(unit(amount), i);
    this.last = i;
    this.time = time;
    this.touched = this.down = true;
  }
  lift() { this.down = false; }
}
