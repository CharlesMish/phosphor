/** A bipolar, circular drawing. Point 0 also closes the right edge. */
export const LFO_SIZE = 256;
export const LFO_BEATS = [.25, .5, 1, 2, 4, 8, 16, 32] as const;
export const LFO_SHAPES = ["Sine", "Triangle", "Saw", "Square", "Random"] as const;
export type LfoShape = typeof LFO_SHAPES[number];
export type LfoIndex = 0 | 1;
export type Lfo = {
  enabled: boolean;
  path: number[];
  sync: boolean;
  beats: typeof LFO_BEATS[number];
  hz: number;
  phase: number; // degrees
  reverse: boolean;
  depth: number; // 0..1
  cutoff: number; // semitones
  pitch: number; // cents
  tremolo: number; // attenuation %
  pan: number; // % of full travel from centre
};
export type Lfos = [Lfo, Lfo];

export function lfoShape(shape: LfoShape, random = Math.random) {
  const levels = shape === "Random" ? Array.from({ length: 8 }, () => random() * 2 - 1) : [];
  return Array.from({ length: LFO_SIZE }, (_, i) => {
    const t = i / LFO_SIZE;
    switch (shape) {
      case "Sine": return Math.sin(2 * Math.PI * t);
      case "Triangle": return 1 - 4 * Math.abs(t - .5);
      case "Saw": return 2 * i / (LFO_SIZE - 1) - 1;
      case "Square": return t < .5 ? 1 : -1;
      case "Random": return levels[Math.floor(t * levels.length)];
    }
  });
}

export function defaultLfos(): Lfos {
  const base = { enabled: false, sync: true, beats: 4, hz: .5, phase: 0, reverse: false,
    depth: 1, cutoff: 8, pitch: 0, tremolo: 0, pan: 0 } as const;
  return [
    { ...base, path: lfoShape("Sine") },
    { ...base, path: lfoShape("Triangle"), sync: false, beats: 1, hz: 4.8, cutoff: 0, pitch: 8 },
  ];
}

export function lfoHz(lfo: Lfo, bpm: number) {
  return lfo.sync ? bpm / (60 * lfo.beats) : lfo.hz;
}

export function lfoActive(lfo: Lfo) {
  return lfo.enabled && lfo.depth > 0 && Boolean(lfo.cutoff || lfo.pitch || lfo.tremolo || lfo.pan);
}

export function wrap(phase: number) { return phase - Math.floor(phase); }

export function sampleLfo(path: number[], phase: number) {
  const p = (wrap(phase) * path.length) % path.length;
  const index = Math.floor(p);
  return path[index] + (path[(index + 1) % path.length] - path[index]) * (p - index);
}

export function drawLfo(path: number[], from: number, to: number, value: number) {
  const next = path.slice();
  const span = Math.abs(to - from);
  const initial = path[from % path.length];
  for (let i = 1; i <= span; i++) {
    next[(from + Math.sign(to - from) * i) % path.length] = initial + (value - initial) * i / span;
  }
  next[to % path.length] = value;
  return next;
}
