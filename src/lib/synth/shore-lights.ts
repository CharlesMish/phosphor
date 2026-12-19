import { cutoffFromHz } from "./filter";
import { GESTURE_SIZE } from "./gesture";
import { createFactorySession } from "./session-apply";
import { parseSessionDocument } from "./session-file";
import { soundToSession, type SoundDocument } from "./sound-file";

/** Shore Lights. A one-hand swell on String Machine, with a quiet pan behind it. */
export function shoreLights(strings: SoundDocument) {
  const s = soundToSession(strings, createFactorySession());
  s.domain = "perform";
  s.motion.bpm = 80;
  s.filter = { cutoff: cutoffFromHz(1480), resonance: 2 };
  for (const route of Object.values(s.motion.routes)) route.enabled = false;
  Object.assign(s.lfos[0], { enabled: true, sync: true, beats: 16, cutoff: 0, pan: 14 });
  // Each point pairs a beat with a strip position. Leave space for the top
  // voice, lean into the high G, and let the inner B resolve after the bass.
  const points = [
    [0,.16],[1.85,.56],[2.6,.49],[3.7,.7],[5.9,.38],[7.6,.28],
    [9.7,.73],[10.9,.67],[12.3,.42],[14.55,.66],[15.35,.58],
    [17.2,1],[18.45,.76],[19.34,.8],[21.5,.46],[22.7,.61],[23.8,.33],
    [25.65,.7],[26.56,.54],[27.75,.83],[29,.62],[30.5,.39],[31.9,.16],[32,.16],
  ];
  const path = Array.from({ length: GESTURE_SIZE }, (_, i) => {
    const beat = 32 * i / GESTURE_SIZE;
    const j = points.findIndex(([t]) => t > beat);
    const [start, a] = points[j - 1];
    const [end, b] = points[j];
    return a + (b - a) * (.5 - .5 * Math.cos(Math.PI * (beat - start) / (end - start)));
  });
  s.gesture = { enabled: true, target: "swell", path };
  s.noteLoop = { bars: 8, events: [] };
  const voices = [
    [[43,0,3.95],[42,4,7.89],[40,8,11.92],[47,12,15.91],
     [48,16,19.9],[47,20,23.94],[45,24,25.93],[50,26,27.91],[43,28,31.83]],
    [[50,.04,7.81],[47,8.05,11.9],[54,12.08,15.86],
     [55,16.07,23.9],[52,24.06,25.83],[57,26.07,27.89],[50,28.06,31.64]],
    [[59,.12,3.8],[57,4.1,7.9],[55,8.11,11.87],[57,12.14,15.91],
     [59,16.12,19.87],[62,20.07,23.91],[60,24.13,25.94],[55,26.12,27.08],[54,27.1,27.91],[59,28.19,31.43]],
    [[66,.19,3.97],[64,4.16,5.82],[62,6,11.81],[62,12.04,15.89],
     [64,16.16,19.96],[66,20.17,23.76],[67,24.03,25.87],[64,26.1,27.06],[62,27.12,31.7]],
    [[69,.28,1.8],[71,1.95,3.04],[74,3.25,5.94],[69,6.1,7.85],
     [66,8.13,9.93],[67,10,11.9],[69,12.17,13.92],[71,14.06,15.03],[74,15.24,15.98],
     [79,16.22,17.84],[76,18,19.84],[74,20.12,21.78],[71,22,23.95],
     [72,24.19,25.13],[71,25.23,25.95],[69,26.2,28.93],[67,29.11,31.46]],
  ];
  for (const line of voices) for (const [midi, start, end] of line) {
    const id = s.noteLoop.events.length / 2;
    s.noteLoop.events.push({ id, type: "on", midi, beat: start }, { id, type: "off", midi, beat: end });
  }
  s.noteLoop.events.sort((a,b) => a.beat - b.beat);
  return parseSessionDocument(s);
}
