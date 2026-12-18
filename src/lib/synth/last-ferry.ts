import { blueHour } from "./blue-hour";
import { cutoffFromHz } from "./filter";
import { LFO_SIZE } from "./lfo";
import { parseSessionDocument } from "./session-file";
import type { SoundDocument } from "./sound-file";

function contour(points: number[][]) {
  return Array.from({ length: LFO_SIZE }, (_, i) => {
    const t = i / LFO_SIZE;
    const j = points.findIndex(([x]) => x > t);
    const [x, a] = points[j - 1];
    const [end, b] = points[j];
    return a + (b - a) * (.5 - .5 * Math.cos(Math.PI * (t - x) / (end - x)));
  });
}

/** The Last Ferry. Two stanzas over Blue Hour's long filter drawing.
 * The first circles the tonic. The second arrives, then borrows a minor iv. */
export function lastFerry(strings: SoundDocument) {
  const s = blueHour(strings);
  s.domain = "lfo";
  s.filter.cutoff = cutoffFromHz(640);
  s.filter.resonance = 3;
  s.motion.routes.cutoff = { enabled: true, from: s.filter.cutoff, to: cutoffFromHz(3600) };
  s.motion.routes.resonance = { enabled: true, from: 3, to: 1.2 };
  s.lfos = [
    {
      enabled: true, sync: true, beats: 8, hz: .17, phase: 0, reverse: false, depth: 1,
      cutoff: 7, pitch: 0, tremolo: 0, pan: 24,
      path: contour([[0,-.86],[.12,-.42],[.34,1],[.54,.38],[.65,.53],[.92,-.96],[1,-.86]]),
    },
    {
      enabled: true, sync: true, beats: 2, hz: 4.8, phase: 0, reverse: false, depth: 1,
      cutoff: 2, pitch: 0, tremolo: 30, pan: 0,
      path: contour([[0,-.95],[.135,1],[.36,-.65],[.45,-.5],[.61,.58],[.9,-1],[1,-.95]]),
    },
  ];
  s.noteLoop = { bars: 16, events: [] };
  // MIDI, beat in, beat out. Keep common tones held through the bar lines,
  // and let the upper voice lean in a little behind the bass.
  const voices = [
    [[43,0,3.96],[42,4,7.95],[40,8,11.9],[45,12,15.9],
     [47,16,19.91],[43,20,23.95],[45,24,31.88],
     [50,32,35.95],[49,36,39.9],[47,40,43.92],[45,44,47.9],
     [43,48,51.91],[46,52,55.88],[45,56,59.9],[50,60,63.74]],
    [[50,.08,3.85],[52,4.11,7.8],[47,8.06,11.9],[52,12.04,15.84],
     [54,16.09,19.91],[50,20.08,27.76],[52,28.03,31.82],
     [57,32.06,35.92],[52,36.06,39.88],[54,40.07,47.84],
     [50,48.04,57.8],[52,58,59.88],[57,60.1,63.5]],
    [[59,.16,3.94],[57,4.15,7.8],[55,8.18,15.82],[57,16.13,19.9],
     [59,20.15,23.8],[57,24.07,27.89],[55,28.08,31.88],
     [62,32.14,35.9],[57,36.09,43.88],[60,44.09,47.83],
     [59,48.11,51.85],[55,52.14,55.94],[57,56.1,57.88],[55,58.05,59.88],[62,60.18,63.33]],
    [[66,.23,3.92],[62,4.07,13.92],[61,14,15.92],[62,16.08,23.93],
     [66,24.14,27.92],[62,28.19,29.92],[61,30,31.88],
     [66,32.21,35.83],[64,36.15,39.81],[62,40.15,47.89],
     [66,48.19,51.9],[64,52.17,55.91],[66,56.18,57.88],[62,58.07,58.9],[61,59,59.84],[66,60.14,63.2]],
    [[69,.32,2.58],[71,2.76,3.91],[69,4.06,5.9],[64,6,7.96],
     [66,8.17,9.73],[69,9.86,11.09],[67,11.26,12.73],[64,12.92,15.76],
     [66,16.1,17.77],[69,17.87,19.81],[71,20.18,21.93],[73,22.12,23.77],
     [76,24.16,26.04],[74,26.18,27.92],[71,28.07,29.58],[69,29.7,34.13],
     [73,34.22,35.84],[71,36.12,37.87],[69,38.04,39.81],[76,40.18,42.09],
     [74,42.22,43.93],[69,44.15,45.88],[72,46.13,47.91],[71,48.17,49.82],
     [74,49.94,51.84],[70,52.14,53.96],[69,54.12,57.81],[67,58,58.9],[64,59.03,62.11]],
  ];
  for (const voice of voices) {
    for (const [midi, start, end] of voice) {
      const id = s.noteLoop.events.length / 2;
      s.noteLoop.events.push({ id, type: "on", midi, beat: start }, { id, type: "off", midi, beat: end });
    }
  }
  s.noteLoop.events.sort((a, b) => a.beat - b.beat);
  return parseSessionDocument(s);
}
