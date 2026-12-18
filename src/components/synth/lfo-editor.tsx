import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { ArrowLeft, ArrowRight, Power, Redo2, Undo2 } from "lucide-react";
import { noteLooper } from "@/lib/synth/looper-runtime";
import { synth } from "@/lib/synth/engine";
import {
  drawLfo, lfoHz, lfoShape, sampleLfo, LFO_BEATS, LFO_SHAPES, LFO_SIZE, type Lfo, type LfoIndex,
} from "@/lib/synth/lfo";
import { MOTION_BPM_MAX, MOTION_BPM_MIN } from "@/lib/synth/motion";
import { useSynthStore } from "@/lib/synth/store";
import { Button } from "@/components/ui/button";
import { EditorTabs } from "./editor-tabs";
import { PlayWithNotes } from "./motion-shapes";

const periods = ["1/16 note", "1/8 note", "1 beat", "2 beats", "1 bar", "2 bars", "4 bars", "8 bars"];
const presets = LFO_SHAPES.map(name => ({
  name, icon: ({
    Sine: "M1 9C5 -1 9 -1 13 9S21 19 25 9", Triangle: "M1 16L13 2L25 16",
    Saw: "M1 16L23 2V16", Square: "M1 16V2H13V16H25", Random: "M1 14H7V5H13V11H19V2H25",
  })[name],
  preview: name === "Random" ? null : lfoShape(name),
}));
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const traceY = (v: number) => 100 - 88 * v;
type Stroke = { id: number; at: number; before: number[]; path: number[]; frame: number };

function Drawing({ index, lfo, seconds }: { index: LfoIndex; lfo: Lfo; seconds: number }) {
  const { path, enabled, phase } = lfo;
  const ready = useSynthStore(s => s.audioReady);
  const setLfo = useSynthStore(s => s.setLfo);
  const finish = useSynthStore(s => s.finishLfoGesture);
  const pointer = useRef<Stroke | null>(null);
  const dot = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(0);
  const label = "LFO " + (index + 1);
  useEffect(() => {
    if (!enabled || !ready) return;
    let frame = 0;
    const tick = () => {
      const t = synth.lfoPhase(index);
      if (dot.current) {
        dot.current.style.left = t * 100 + "%";
        dot.current.style.top = traceY(sampleLfo(path, t)) / 2 + "%";
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [ready, enabled, index, path, phase]);
  useEffect(() => () => {
    if (pointer.current) cancelAnimationFrame(pointer.current.frame);
  }, []);

  function paint(e: PointerEvent<SVGSVGElement>, start = false) {
    const rect = e.currentTarget.getBoundingClientRect();
    const at = clamp(Math.round(LFO_SIZE * (e.clientX - rect.left) / rect.width), 0, LFO_SIZE);
    const value = clamp((100 - 200 * (e.clientY - rect.top) / rect.height) / 88, -1, 1);
    if (start) {
      if (e.button !== 0 || pointer.current) return;
      synth.unlock();
      e.currentTarget.setPointerCapture(e.pointerId);
      pointer.current = { id: e.pointerId, at, before: path, path, frame: 0 };
    }
    const stroke = pointer.current;
    if (!stroke || stroke.id !== e.pointerId) return;
    stroke.path = drawLfo(stroke.path, stroke.at, at, value);
    stroke.at = at;
    if (!stroke.frame) stroke.frame = requestAnimationFrame(() => {
      setLfo(index, { path: stroke.path });
      stroke.frame = 0;
    });
  }
  function end(e: PointerEvent<SVGSVGElement>) {
    const stroke = pointer.current;
    if (!stroke || stroke.id !== e.pointerId) return;
    cancelAnimationFrame(stroke.frame);
    pointer.current = null;
    setLfo(index, { path: stroke.path });
    finish(index, stroke.before);
  }
  const line = [...path, path[0]].map((v, i) => (i ? "L" : "M") + i * 2 + " " + traceY(v).toFixed(2)).join("");
  const selected = presets.find(p => p.preview?.every((v, i) => v === path[i]))?.name;
  return <>
    <div className="lf-plot">
      <svg viewBox="0 0 512 200" preserveAspectRatio="none" className="lf-paper" tabIndex={0}
        role="slider" aria-label={label + " drawing"} aria-valuemin={-1} aria-valuemax={1}
        aria-valuenow={path[cursor]} aria-valuetext={`Point ${cursor + 1}, ${path[cursor].toFixed(2)}. Left and right select, up and down edit.`}
        onPointerDown={e => paint(e, true)} onPointerMove={e => paint(e)} onPointerUp={end} onPointerCancel={end}
        onLostPointerCapture={end} onKeyDown={e => {
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
          e.preventDefault();
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            const step = e.shiftKey ? 16 : 1;
            setCursor((cursor + LFO_SIZE + (e.key === "ArrowRight" ? step : -step)) % LFO_SIZE);
          } else {
            const value = clamp(path[cursor] + (e.key === "ArrowUp" ? .05 : -.05), -1, 1);
            setLfo(index, { path: drawLfo(path, cursor, cursor, value) });
            finish(index, path);
          }
        }}>
        <title>Draw a repeating curve. Left and right select points, up and down edit.</title>
        <path d="M0 12H512M0 56H512M0 144H512M0 188H512" stroke="var(--ph-canvas-grid-major)" />
        {Array.from({ length: 15 }, (_, i) => <path key={i} d={`M${32 * (i + 1)} 0V200`}
          stroke={i % 2 ? "var(--ph-canvas-grid-major)" : "var(--ph-canvas-grid-minor)"} />)}
        <path d="M0 100H512M256 0V200" stroke="var(--ph-canvas-axis)" strokeDasharray="3 3" />
        <path d={line + "V100H0Z"} fill="currentColor" opacity=".09" />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round"
          vectorEffect="non-scaling-stroke" style={{ filter: "drop-shadow(0 0 3px var(--lf-glow))" }} />
        <path className="lf-cursor" d={`M${cursor * 2} 0V200`} stroke="currentColor" strokeWidth="2" />
      </svg>
      <div className="lf-marker" ref={dot} style={{ left: phase / 3.6 + "%", top: traceY(sampleLfo(path, phase / 360)) / 2 + "%" }} />
    </div>
    <div className="lf-scale"><span>0 s</span><span>{selected ?? "Drawn"}</span><span>{seconds.toFixed(2)} s</span></div>
    <div className="lf-shapes" role="group" aria-label={label + " shapes"}>
      {presets.map(({ name, icon }) => <button key={name} type="button" aria-label={label + " " + name}
        title={name === "Random" ? "Draw eight new steps" : name} aria-pressed={selected === name}
        onClick={() => {
          setLfo(index, { path: lfoShape(name) });
          finish(index, path);
        }}>
        <svg width="26" height="18" viewBox="0 0 26 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <path d={icon} />
        </svg>{name}
      </button>)}
    </div>
  </>;
}

const routes = [
  ["cutoff", "Cutoff", 24, " st"], ["pitch", "Pitch", 50, " ¢"],
  ["tremolo", "Tremolo", 100, "%"], ["pan", "Pan", 100, "%"],
] as const;

function Channel({ index }: { index: LfoIndex }) {
  const lfo = useSynthStore(s => s.lfos[index]);
  const bpm = useSynthStore(s => s.motionBpm);
  const update = useSynthStore(s => s.setLfo);
  const patch = (settings: Partial<Lfo>) => update(index, settings);
  const label = "LFO " + (index + 1);
  const hz = lfoHz(lfo, bpm);
  const Arrow = lfo.reverse ? ArrowLeft : ArrowRight;

  function slider(name: string, value: number, min: number, max: number, step: number,
    text: string, change: (v: number) => void) {
    const pos = (value - min) / (max - min) * 100;
    const zero = min < 0 ? 50 : 0;
    return <label className="lf-slider" key={name}>
      <span>{name}</span>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label + " " + name}
        aria-valuetext={text} onChange={e => change(e.currentTarget.valueAsNumber)}
        style={{ backgroundImage: `linear-gradient(to right, var(--lf-track) ${Math.min(pos, zero)}%, currentColor ${Math.min(pos, zero)}% ${Math.max(pos, zero)}%, var(--lf-track) ${Math.max(pos, zero)}%)` }} />
      <span className={value ? "lf-value" : ""}>{text}</span>
    </label>;
  }
  return <section className="lf-channel" aria-label={label} data-channel={index} data-enabled={lfo.enabled}>
    <div className="lf-head">
      <button className="lf-switch" type="button" aria-label={label + " enabled"} aria-pressed={lfo.enabled}
        onClick={() => { synth.unlock(); patch({ enabled: !lfo.enabled }); }}>
        <Power size={14} /> {label} · {lfo.enabled ? "On" : "Off"}
      </button>
      <span className="lf-rate">{hz.toFixed(3).replace(/0$/, "")} Hz</span>
      <button type="button" className="lf-direction" aria-label={label + " reverse"} aria-pressed={lfo.reverse}
        title="Reverse playback" onClick={() => patch({ reverse: !lfo.reverse })}>
        <Arrow size={16} /><span>{lfo.reverse ? "Reverse" : "Forward"}</span>
      </button>
    </div>
    <Drawing index={index} lfo={lfo} seconds={1 / hz} />
    <div className="lf-time">
      <div role="group" aria-label={label + " rate mode"}>
        <button type="button" aria-label={label + " Sync"} aria-pressed={lfo.sync} onClick={() => patch({ sync: true })}>Sync</button>
        <button type="button" aria-label={label + " Hz"} aria-pressed={!lfo.sync} onClick={() => patch({ sync: false })}>Hz</button>
      </div>
      {lfo.sync ?
        <select aria-label={label + " period"} value={lfo.beats} onChange={e => patch({ beats: Number(e.target.value) as Lfo["beats"] })}>
          {LFO_BEATS.map((b, i) => <option key={b} value={b}>{periods[i]}</option>)}
        </select> :
        <input type="range" aria-label={label + " frequency"} min={0} max={1} step={.001}
          value={Math.log(lfo.hz / .02) / Math.log(800)} aria-valuetext={lfo.hz.toFixed(2) + " Hz"}
          onChange={e => patch({ hz: Math.round(2 * 800 ** e.target.valueAsNumber) / 100 })} />}
    </div>
    {slider("Phase", lfo.phase, 0, 360, 1, lfo.phase + "°", phase => patch({ phase }))}
    {slider("Depth", Math.round(lfo.depth * 100), 0, 100, 1, Math.round(lfo.depth * 100) + "%", n => patch({ depth: n / 100 }))}
    <div className="lf-routes">
      <span>Destinations</span>
      <button type="button" aria-label={label + " clear routes"} onClick={() => patch({ cutoff: 0, pitch: 0, tremolo: 0, pan: 0 })}>Clear</button>
    </div>
    {routes.map(([key, name, max, unit]) => slider(name, lfo[key], -max, max, 1,
      (lfo[key] > 0 ? "+" : "") + lfo[key] + unit, value => patch({ [key]: value })))}
  </section>;
}

function BarCounter() {
  const take = useSyncExternalStore(noteLooper.subscribe, noteLooper.getSnapshot);
  if (!take.hasTake) return null;
  const bar = Math.max(1, Math.min(take.bars, Math.floor(take.progress * take.bars) + 1));
  return <div className="lf-counter">
    <span>{take.state === "playing" ? `Bar ${bar} / ${take.bars}` : `${take.bars} ${take.bars === 1 ? "bar" : "bars"}`}</span>
    <progress max={1} value={Math.max(0, take.progress)} aria-label="Note loop position" />
  </div>;
}

export function LfoEditor() {
  const bpm = useSynthStore(s => s.motionBpm);
  const playing = useSynthStore(s => s.motionPlaying);
  const [draft, setDraft] = useState<string | null>(null);
  const past = useSynthStore(s => s.lfoPast.length);
  const future = useSynthStore(s => s.lfoFuture.length);
  const store = useSynthStore.getState();
  return <div className="phosphor-editor lf-editor">
    <div className="phosphor-editor-head">
      <EditorTabs />
      <label className="lf-bpm">BPM
        <input type="number" min={MOTION_BPM_MIN} max={MOTION_BPM_MAX} value={draft ?? bpm} disabled={playing}
          aria-label="LFO shared BPM" onChange={e => setDraft(e.currentTarget.value)}
          onKeyDown={e => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setDraft(null);
          }}
          onBlur={e => {
            const next = e.currentTarget.valueAsNumber;
            if (Number.isFinite(next)) store.setMotionBpm(next);
            setDraft(null);
          }} />
      </label>
      <BarCounter />
      <PlayWithNotes allowNotesOnly />
    </div>
    <div className="lf-pair"><Channel index={0} /><Channel index={1} /></div>
    <div className="lf-footer">
      <p>Draw either curve while playing. Negative amounts invert the movement. Sync follows the shared tempo.</p>
      <div className="flex gap-1">
        <Button variant="ghost" aria-label="Undo LFO drawing" disabled={!past} onClick={store.undo}><Undo2 size={14} /> Undo</Button>
        <Button variant="ghost" aria-label="Redo LFO drawing" disabled={!future} onClick={store.redo}><Redo2 size={14} /> Redo</Button>
      </div>
    </div>
  </div>;
}
