import { gestureTransport } from "./gesture-runtime";
import { hasPlayableMotionRoute } from './motion-routing';
import { synth } from './engine';
import { PerformanceInput } from './performance';
import { NoteLooper } from './note-looper';
import { useSynthStore } from './store';

export const performanceInput = new PerformanceInput({
  unlock: () => synth.unlock(),
  now: () => synth.getContext()?.currentTime ?? 0,
  noteOn: midi => synth.noteOn(midi),
  noteOff: midi => synth.noteOff(midi),
  limitNote: (midi, end) => synth.limitLiveNote(midi, end),
});
export const noteLooper = new NoteLooper({
  unlock: () => synth.unlock(),
  now: () => synth.getContext()?.currentTime ?? 0,
  running: () => synth.getContext()?.state === 'running',
  beginRun: (run, origin, seconds) => {
    synth.beginScheduledRun(run);
    synth.restartLfos(origin);
    gestureTransport.start("notes", origin, seconds);
  },
  schedule: (run, id, midi, start, end) => synth.scheduleNote(run, id, midi, start, end),
  cancel: () => { gestureTransport.stop("notes"); synth.cancelScheduledNotes(); },
  refresh: () => { synth.refreshScheduledVoices(); gestureTransport.tick("notes"); },
  interval: (fn, ms) => window.setInterval(fn, ms),
  clearInterval: timer => window.clearInterval(timer as number),
}, performanceInput, useSynthStore.getState().motionBpm);

/** Start both from the scheduled downbeat. A manually retriggered Motion
 * gets a new run ID and is independent of the original take again. */
export function playTakeWithMotion() {
  const state = useSynthStore.getState();
  const take = noteLooper.getSnapshot();
  if (!take.hasTake || take.state === 'recording') return;
  const startAt = noteLooper.play();
  if (startAt === undefined) return;
  if (!hasPlayableMotionRoute(state.motionRoutes, Boolean(state.slotA && state.slotB))) return;
  state.playMotion(startAt);
  const owner = useSynthStore.getState().motionRunId;
  const unsubscribe = noteLooper.subscribe(() => {
    if (noteLooper.getSnapshot().state === 'playing') return;
    unsubscribe();
    const current = useSynthStore.getState();
    if (current.motionPlaying && current.motionRunId === owner) current.stopMotion();
  });
}

/** Mounted once by the instrument. Both BPM controls use the existing store field. */
export function connectLooperTempo() {
  noteLooper.setBpm(useSynthStore.getState().motionBpm);
  return useSynthStore.subscribe((state, previous) => {
    if (state.motionBpm !== previous.motionBpm) noteLooper.setBpm(state.motionBpm);
  });
}
const panicHandlers = new Set<() => void>();
/** Other transports (the chord loop) stop with Esc, blur and hidden tabs too. */
export function onPanic(fn: () => void) {
  panicHandlers.add(fn);
  return () => { panicHandlers.delete(fn); };
}
export function panicPerformance() {
  gestureTransport.stop();
  panicHandlers.forEach((fn) => fn());
  noteLooper.stop();
  useSynthStore.getState().stopMotion();
  synth.allNotesOff();
}
