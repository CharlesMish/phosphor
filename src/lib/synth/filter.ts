/** The existing logarithmic control spans two decades. Web Audio lowpass Q
 * is the gain at cutoff in dB. Retain the original 0.7 dB for old sounds. */
export const MIN_HZ = 180;
export const MAX_HZ = 18000;
export const MIN_RESONANCE = -3;
export const MAX_RESONANCE = 9;
export const DEFAULT_RESONANCE = 0.7;

export function cutoffHz(cutoff: number): number {
  const x = Math.min(1, Math.max(0, cutoff));
  return MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, x);
}

export function cutoffFromHz(hz: number): number {
  return Math.log(Math.min(MAX_HZ, Math.max(MIN_HZ, hz)) / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ);
}

export function clampResonance(db: number): number {
  return Math.min(MAX_RESONANCE, Math.max(MIN_RESONANCE, db));
}

/** Magnitude of the bilinear lowpass used by BiquadFilterNode. Works before
 * audio unlock, and never creates or rewires a node to paint the plot. */
export function lowpassDb(hz: number, cutoff: number, db: number, sampleRate: number): number {
  if (hz >= sampleRate / 2) return -Infinity;
  if (cutoff >= sampleRate / 2) return 0;
  const w = Math.tan(Math.PI * hz / sampleRate) / Math.tan(Math.PI * cutoff / sampleRate);
  return -10 * Math.log10((1 - w * w) ** 2 + w * w * 10 ** (-db / 10));
}
