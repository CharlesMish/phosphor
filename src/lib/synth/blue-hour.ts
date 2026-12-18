import { cutoffFromHz } from "./filter";
import { MOTION_SIZE } from "./motion";
import { createFactorySession } from "./session-apply";
import { parseSessionDocument } from "./session-file";
import { soundToSession, type SoundDocument } from "./sound-file";

/** An eight-bar, editable study. The factory sound is never modified. */
export function blueHour(strings: SoundDocument) {
  const s = soundToSession(strings, createFactorySession());
  s.domain = "motion";
  s.motion.bpm = 80;
  s.motion.beats = 32;
  s.motion.mode = "loop";
  // Rise in two breaths, catch the high E, then leave the last D in shadow.
  const points = [[0,0],[4.7,.67],[7.7,.31],[11.2,.57],[13,.48],[17,1],[21.5,.61],[24,.32],[26.6,.55],[31.7,0],[32,0]];
  s.motion.path = Array.from({ length: MOTION_SIZE }, (_, i) => {
    const beat = 32 * i / (MOTION_SIZE - 1);
    const j = points.findIndex(([t]) => t >= beat);
    if (!j) return 0;
    const [t, a] = points[j - 1];
    const [end, b] = points[j];
    return a + (b - a) * (1 - Math.cos(Math.PI * (beat - t) / (end - t))) / 2;
  });
  s.filter.cutoff = cutoffFromHz(390);
  s.filter.resonance = 3.8;
  s.motion.routes.cutoff = { enabled: true, from: s.filter.cutoff, to: cutoffFromHz(5200) };
  s.motion.routes.resonance = { enabled: true, from: s.filter.resonance, to: 1.1 };
  s.noteLoop = { bars: 8, events: [] };
  // Each line is a voice. Common tones sustain across changes of harmony.
  const voices = [
    [[50,0,7.9], [43,8,15.9], [47,16,20], [45,20,23.94], [50,24,31.55]],
    [[57,.06,7.82], [55,8.04,15.85], [54,16.06,19.9], [52,20.03,23.85], [57,24.03,31]],
    [[62,.14,19.85], [61,20,23.8], [62,24.19,28.1]],
    [[66,.20,11.72], [64,12,15.9], [66,16.13,19.86], [67,20.1,23.82], [66,24.16,30.9]],
    [[69,.32,7.8], [71,8.24,11.84], [69,12.07,15], [73,15.2,16.02],
     [76,16.16,18.4], [74,18.5,19.87], [71,20,22.1], [69,22.3,25.75], [64,26,28.6], [62,29,31.1]],
  ];
  voices.forEach(voice => voice.forEach(([midi, start, end]) => {
    const id = s.noteLoop.events.length / 2;
    s.noteLoop.events.push({ id, type: "on", midi, beat: start }, { id, type: "off", midi, beat: end });
  }));
  s.noteLoop.events.sort((a, b) => a.beat - b.beat);
  return parseSessionDocument(s);
}
