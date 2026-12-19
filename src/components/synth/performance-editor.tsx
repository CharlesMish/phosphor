import { memo, useMemo, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { Circle, Play, Redo2, Square, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { gestureTransport as transport, type Backing } from "@/lib/synth/gesture-runtime";
import {
  atGesture, GESTURE_SIZE, GESTURE_TARGETS, paintGesture, rest, transformGesture, unit,
  type Gesture, type GestureTarget,
} from "@/lib/synth/gesture";
import { chordLoop } from "@/lib/synth/chord-loop-runtime";
import { loopBeats, type LoopChord } from "@/lib/synth/chord-loop";
import { noteLooper, playTakeWithMotion } from "@/lib/synth/looper-runtime";
import { invalidatePhraseRenders, stopPhraseAudition } from "@/lib/synth/phrase-export";
import { useSynthStore } from "@/lib/synth/store";
import { EditorTabs } from "./editor-tabs";

const destinations = {
  cutoff: ["Cutoff", "Dark", "Bright"],
  swell: ["Swell", "Soft & dark", "Full & bright"],
  level: ["Level", "Soft", "Full"],
  pan: ["Pan", "Left", "Right"],
} as const;

function display(target: GestureTarget, v: number) {
  if (target === "cutoff") return ((v - .5) * 48).toFixed(1) + " st";
  if (target === "pan") return Math.abs(v - .5) < .005 ? "Centre" : (v < .5 ? "L " : "R ") + Math.round(Math.abs(v - .5) * 180);
  return Math.round(v * 100) + "%";
}

const gridY = (v: number) => 230 - 210 * v;
function curve(path: number[]) {
  let line = "";
  for (let i = 0; i < path.length; i++) {
    // Long held positions need just the endpoints of each straight segment.
    if (path[i-1] === path[i] && path[i] === path[i+1]) continue;
    line += (i ? "L" : "M") + (1000 * i / (path.length - 1)).toFixed(2) + " " + gridY(path[i]).toFixed(2);
  }
  return line;
}

/** The note silhouettes are a timing guide. Editing the foreground never edits them. */
const Score = memo(function Score({ beats, chords, events }: {
  beats: number; chords: LoopChord[] | null; events: ReturnType<typeof noteLooper.getEvents>;
}) {
  const notes: { pitch: number; start: number; end: number }[] = [];
  if (chords) {
    let start = 0;
    for (const chord of chords) {
      for (const pitch of chord.notes) notes.push({ pitch, start, end: start + chord.beats });
      start += chord.beats;
    }
  } else {
    const ends = new Map(events.filter(e => e.type === "off").map(e => [e.id, e.beat]));
    for (const e of events) if (e.type === "on") notes.push({ pitch: e.midi, start: e.beat, end: ends.get(e.id) ?? beats });
  }
  const low = Math.min(...notes.map(n => n.pitch));
  const high = Math.max(...notes.map(n => n.pitch));
  const steps = beats / Math.max(1, 2 ** Math.ceil(Math.log2(beats / 64)));
  return <>
    {Array.from({ length: Math.ceil(steps) }, (_, i) =>
      <path key={i} d={`M${1000 * i / steps} 0V250`} stroke={i % 4 ? "var(--ph-canvas-grid-minor)" : "var(--ph-canvas-axis)"} opacity={i % 4 ? 1 : .65} />)}
    <path d="M0 20H1000 M0 72.5H1000 M0 177.5H1000 M0 230H1000" stroke="var(--ph-canvas-grid-major)" />
    <path d="M0 125H1000" stroke="var(--ph-canvas-axis)" strokeDasharray="4 6" />
    {notes.map((n, i) => <rect key={i} x={1000*n.start/beats} width={Math.max(1, 1000*(n.end-n.start)/beats-2)}
      y={high === low ? 122 : 216 - (n.pitch - low) * 193 / (high - low)}
      height={5} rx={2.5} fill="var(--ph-active)" opacity=".32" />)}
  </>;
});

type Stroke = { id: number; last: number; path: number[]; before: Gesture };
function Editor({ gesture, beats, chords, events, recording, progress }: {
  gesture: Gesture; beats: number; chords: LoopChord[] | null;
  events: ReturnType<typeof noteLooper.getEvents>; recording: boolean; progress: number;
}) {
  const drag = useRef<Stroke | null>(null);
  const [working, preview] = useState<number[] | null>(null);
  const [cursor, setCursor] = useState(0);
  const path = transport.draft ?? working ?? gesture.path;
  const saved = useMemo(() => gesture.path ? curve(gesture.path) : "", [gesture.path]);
  const d = path && path !== gesture.path ? curve(path) : saved;
  const edit = useSynthStore(s => s.editGesture);
  function draw(e: PointerEvent<SVGSVGElement>, begin = false) {
    if (recording || (!begin && drag.current?.id !== e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(unit((e.clientX - box.left) / box.width) * (GESTURE_SIZE - 1));
    const v = unit((230 - (e.clientY - box.top) * 250 / box.height) / 210);
    if (begin) {
      if (e.button !== 0 || drag.current) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, last: i, before: gesture,
        path: gesture.path?.slice() ?? Array(GESTURE_SIZE).fill(rest(gesture.target)) };
    }
    const stroke = drag.current;
    if (!stroke) return;
    paintGesture(stroke.path, stroke.last, i, v);
    stroke.last = i;
    preview(stroke.path.slice());
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    const stroke = drag.current;
    if (stroke?.id !== e.pointerId) return;
    drag.current = null;
    preview(null);
    if (e.type !== "pointercancel" && gesture === stroke.before) edit({ path: stroke.path, enabled: true });
  }
  return <div className="pf-score">
    <svg role="slider" aria-label="Edit gesture curve" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round((path?.[cursor] ?? .5)*100)} aria-disabled={recording}
      aria-valuetext={`Point ${cursor + 1}. Left and right select, up and down edit.`}
      tabIndex={recording ? -1 : 0} preserveAspectRatio="none" viewBox="0 0 1000 250"
      onPointerDown={e => draw(e, true)} onPointerMove={e => draw(e)}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onKeyDown={e => {
        if (recording || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        const step = e.shiftKey ? 128 : 8;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          setCursor(Math.max(0, Math.min(GESTURE_SIZE - 1, cursor + (e.key === "ArrowLeft" ? -step : step))));
        } else {
          const next = path?.slice() ?? Array(GESTURE_SIZE).fill(rest(gesture.target));
          const v = unit(next[cursor] + (e.key === "ArrowUp" ? .05 : -.05));
          next.fill(v, Math.max(0, cursor - 4), Math.min(GESTURE_SIZE, cursor + 5));
          edit({ path: next, enabled: true });
        }
      }}>
      <defs>
        <linearGradient id="gesture-haze" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".17" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <Score beats={beats} chords={chords} events={events} />
      {path && <g opacity={gesture.enabled || working || recording ? 1 : .35}>
        <path d={d + "V250H0Z"} fill="url(#gesture-haze)" />
        <path d={d} fill="none" stroke="currentColor" strokeWidth="2.2" vectorEffect="non-scaling-stroke"
          strokeLinejoin="round" style={{ filter: "drop-shadow(0 0 4px currentColor)" }} />
      </g>}
      <path className="pf-cursor" d={`M${1000*cursor/(GESTURE_SIZE-1)} 0V250`} stroke="white" />
    </svg>
    {!path && <span className="pf-empty">Draw a curve here or record the strip below</span>}
    {path && <div className="pf-head" style={{ left: progress * 100 + "%" }}>
      <i style={{ top: gridY(atGesture(path, progress)) / 2.5 + "%" }} /></div>}
  </div>;
}

function Strip({ target, value }: { target: GestureTarget; value: number }) {
  const id = useRef<number | null>(null);
  const [, left, right] = destinations[target];
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (id.current !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    transport.move((e.clientX - box.left) / box.width);
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (id.current !== e.pointerId) return;
    id.current = null;
    transport.release();
  };
  return <div className="pf-strip" role="slider" tabIndex={0} aria-label="Performance strip"
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(100 * value)} aria-valuetext={display(target, value)}
    onPointerDown={e => {
      if (id.current !== null || e.button !== 0) return;
      id.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      move(e);
    }} onPointerMove={move} onLostPointerCapture={end} onPointerUp={end} onPointerCancel={end}
    onBlur={() => { if (id.current === null) transport.release(); }}
    onKeyDown={e => {
      const step = e.shiftKey ? .10 : .02;
      const next = ({ ArrowLeft: value - step, ArrowRight: value + step, ArrowUp: value + step,
        ArrowDown: value - step, Home: 0, End: 1 } as Record<string, number>)[e.key];
      if (next !== undefined) { e.preventDefault(); transport.move(next); }
    }}>
    <div style={{ width: value * 100 + "%" }} className="pf-fill" />
    <div className="pf-ticks" />
    <i style={{ left: value * 100 + "%" }} />
    <span>{left}</span><span>{right}</span>
  </div>;
}

export function PerformanceEditor() {
  const gesture = useSynthStore(s => s.gesture);
  const bpm = useSynthStore(s => s.motionBpm);
  const undo = useSynthStore(s => s.gesturePast.length);
  const redo = useSynthStore(s => s.gestureFuture.length);
  const edit = useSynthStore(s => s.editGesture);
  const state = useSyncExternalStore(transport.subscribe, transport.getSnapshot);
  const chordDoc = useSyncExternalStore(chordLoop.subscribe, () => chordLoop.getSnapshot().doc);
  const take = useSyncExternalStore(noteLooper.subscribe, noteLooper.getSnapshot);
  const [preferred, prefer] = useState<Backing>(chordDoc.chords.length && !take.hasTake ? "chords" : "notes");
  const [events, notes] = useState(() => noteLooper.getEvents());
  useEffect(() => {
    // Re-read when a take is edited or loaded, including another of the same length.
    let before = noteLooper.getSnapshot();
    return noteLooper.subscribe(() => {
      const next = noteLooper.getSnapshot();
      if (next.state !== "playing" || before.state !== "playing" || next.shift !== before.shift) notes(noteLooper.getEvents());
      before = next;
    });
  }, []);
  const source = state.source ?? (preferred === "chords" && chordDoc.chords.length ? "chords" : "notes");
  const chords = source === "chords" ? chordDoc.chords : null;
  const beats = chords ? loopBeats(chords) : take.bars * 4;
  const live = !!state.source;
  const busy = state.recording || take.state === "recording";
  const empty = !chords && !take.hasTake;
  const value = state.touch ?? (gesture.path && gesture.enabled ? atGesture(gesture.path, state.progress) : rest(gesture.target));
  const start = (record: boolean) => {
    invalidatePhraseRenders();
    stopPhraseAudition();
    if (chords) chordLoop.play(true);
    else if (empty && record) noteLooper.record();
    else playTakeWithMotion();
    if (record && transport.getSnapshot().source === source) transport.record();
  };
  const stop = () => {
    if (chords) chordLoop.stop();
    else noteLooper.stop();
  };
  const disabled = busy || !gesture.path;
  return <div className="phosphor-editor pf-editor" data-recording={state.recording}>
    <div className="phosphor-editor-head">
      <EditorTabs />
      <div className="pf-transport">
        <Button aria-label={live ? "Stop performance" : "Play performance"} variant={live ? "outline" : "solid"} disabled={!live && empty} onClick={live ? stop : () => start(false)}>
          {live ? <><Square size={14}/> Stop</> : <><Play size={14}/> Play performance</>}
        </Button>
        {state.recording ? <Button className="pf-rec" disabled={take.state === "recording"} onClick={() => transport.finish()}>Keep pass</Button> :
          <Button className="pf-rec" disabled={busy} onClick={() => start(true)}><Circle size={11} fill="currentColor"/>
            {empty ? "Record both" : "Record gesture"}</Button>}
      </div>
    </div>
    <div className="pf-row pf-caption">
      <select aria-label="Performance backing" value={source} disabled={busy} onChange={e => {
        if (live) stop();
        prefer(e.target.value as Backing);
      }}>
        <option value="notes">Note loop</option>
        <option disabled={!chordDoc.chords.length} value="chords">Chord loop</option>
      </select>
      <span>{beats % 4 ? beats + " beats" : (beats / 4) + (beats === 4 ? " bar" : " bars")} · {bpm} BPM</span>
      <span className="pf-clock">{(state.progress * beats * 60 / bpm).toFixed(1)} / {(beats * 60 / bpm).toFixed(1)} s</span>
    </div>
    <Editor gesture={gesture} beats={beats} chords={chords} events={events} progress={state.progress} recording={state.recording} />
    <div className="pf-row pf-tools">
      <Button disabled={disabled} aria-pressed={!!gesture.path && !gesture.enabled} onClick={() => edit({ enabled: !gesture.enabled })}>
        {gesture.path && !gesture.enabled ? "Bypassed" : "Bypass"}
      </Button>
      {(["Smooth", "Expand", "Reverse"] as const).map(tool =>
        <Button key={tool} disabled={disabled} variant="subtle"
          onClick={() => edit({ path: transformGesture(gesture.path!, tool) })}>{tool}</Button>)}
      <Button variant="ghost" aria-label="Clear gesture" disabled={disabled} onClick={() => edit({ path: null })}>Clear</Button>
      <div className="pf-history">
        <Button disabled={busy || !undo} variant="ghost" aria-label="Undo gesture" onClick={useSynthStore.getState().undo}><Undo2 size={15}/> Undo</Button>
        <Button disabled={busy || !redo} variant="ghost" aria-label="Redo gesture" onClick={useSynthStore.getState().redo}><Redo2 size={15}/> Redo</Button>
      </div>
    </div>
    <div className="pf-pad">
      <div className="pf-row pf-assign">
        <div className="pf-dest" role="group" aria-label="Gesture destination">
          {GESTURE_TARGETS.map(key => <button key={key} disabled={busy} aria-pressed={gesture.target === key}
            onClick={() => { if (gesture.target !== key) edit({ target: key }); }}>{destinations[key][0]}</button>)}
        </div>
        {state.touch !== null && !busy && <Button variant="ghost" onClick={() => transport.release()}>Release</Button>}
        <span className="pf-clock">{display(gesture.target, value)}</span>
      </div>
      <Strip target={gesture.target} value={value} />
      <div className="pf-help">
        <span role="status">{state.recording ? "Recording · lift to hold. Stop cancels." :
          state.message || (empty ? "Record both captures your keys and this strip together." :
          "Slide to try it. Record gesture writes one pass over the loop.")}</span>
        <span>{state.recording ? "Keep playing through the end" : "Draw above to edit"}</span>
      </div>
    </div>
  </div>;
}
