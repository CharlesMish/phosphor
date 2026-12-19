import { gestureTransport } from '@/lib/synth/gesture-runtime';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { noteLooper } from '@/lib/synth/looper-runtime';
import { LOOP_BARS, type LoopBars } from '@/lib/synth/note-looper';
import { MOTION_BPM_MIN, MOTION_BPM_MAX } from '@/lib/synth/motion';
import { useSynthStore } from '@/lib/synth/store';
import { PhraseRenderControls } from './phrase-render-controls';

export function NoteLooperControls() {
  const state = useSyncExternalStore(noteLooper.subscribe, noteLooper.getSnapshot);
  const writing = useSyncExternalStore(gestureTransport.subscribe, () => gestureTransport.getSnapshot().recording);
  const bpm = useSynthStore(s => s.motionBpm);
  const setBpm = useSynthStore(s => s.setMotionBpm);
  const running = state.state === 'playing' || state.state === 'recording';
  const field = 'h-9 rounded-md bg-surface-2 px-2 text-xs text-fg shadow-border outline-none focus-visible:ring-2 focus-visible:ring-focus/50';
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 border-b border-border pb-2" role="group" aria-label="Note looper">
      <span className="mr-1 font-mono text-xs uppercase tracking-wider text-muted">Note loop</span>
      <label className="flex items-center gap-1.5 font-mono text-xs text-faint">
        BPM
        <input className={`${field} w-16 text-center tabular-nums`} aria-label="Shared BPM"
          title="Shared with Motion. Changing tempo stops playback; press Play to restart."
          type="number" min={MOTION_BPM_MIN} max={MOTION_BPM_MAX} step={1} value={bpm}
          onChange={e => { if (Number.isFinite(e.currentTarget.valueAsNumber)) setBpm(e.currentTarget.valueAsNumber); }} />
      </label>
      <select className={field} aria-label="Note loop length" disabled={writing} value={state.bars}
        title="Changing length clears the take."
        onChange={e => noteLooper.setBars(Number(e.currentTarget.value) as LoopBars)}>
        {LOOP_BARS.map(bars => <option key={bars} value={bars}>{bars} {bars === 1 ? 'bar' : 'bars'}</option>)}
      </select>
      <Button variant={state.state === 'recording' ? 'solid' : 'outline'} aria-label="Record note loop" disabled={writing}
        aria-pressed={state.state === 'recording'} onClick={() => noteLooper.record()}>Record</Button>
      <Button aria-label={running ? 'Stop note loop' : 'Play note loop'} disabled={!running && !state.hasTake}
        onClick={() => running ? noteLooper.stop() : noteLooper.play()}>{running ? 'Stop' : 'Play'}</Button>
      <Button variant="subtle" disabled={writing || (!running && !state.hasTake)}
        aria-label="Clear note loop" onClick={() => noteLooper.clear()}>Clear</Button>
      <div role="group" aria-label="Transpose note loop take" className="flex items-center gap-1 font-mono text-xs text-faint"
        title="Moves every recorded note, keeping the rhythm">
        Transpose
        <Button variant="subtle" size="icon" className="size-8" aria-label="Lower the take one semitone"
          disabled={!noteLooper.canShift(-1)} onClick={() => noteLooper.shiftTake(-1)}>−</Button>
        <output className="min-w-7 text-center tabular-nums text-fg" aria-label="Take shift in semitones">{state.shift > 0 ? '+' : ''}{state.shift}</output>
        <Button variant="subtle" size="icon" className="size-8" aria-label="Raise the take one semitone"
          disabled={!noteLooper.canShift(1)} onClick={() => noteLooper.shiftTake(1)}>+</Button>
        <Button variant="ghost" aria-label="Shift the take back to where it was recorded" disabled={!state.shift || !noteLooper.canShift(-state.shift)}
          onClick={() => noteLooper.shiftTake(-state.shift)}>Reset</Button>
      </div>
      <span className="font-mono text-xs text-muted" role="status">
        {state.state === 'empty' ? '4/4 · Ready' : state.state === 'recording' ? 'Recording' : state.state === 'playing' ? 'Looping' : 'Stopped'}
      </span>
      <progress className="h-1 w-20 accent-active" aria-label="Note loop progress" max={1} value={state.progress} />
      <PhraseRenderControls hasTake={!writing && state.hasTake && state.state !== 'recording'} />
    </div>
  );
}
