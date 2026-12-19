import { atGesture, gestureValues } from "@/lib/synth/gesture";
import { gestureTransport } from "@/lib/synth/gesture-runtime";
import { useEffect, useRef, type PointerEvent } from "react";
import { sampleLfo, type LfoIndex } from "@/lib/synth/lfo";
import { synth } from "@/lib/synth/engine";
import {
  clampResonance, cutoffFromHz, cutoffHz, lowpassDb, DEFAULT_RESONANCE,
} from "@/lib/synth/filter";
import { useSynthStore } from "@/lib/synth/store";

const width = 232;
const height = 104;
const bottom = 84;
const x = (hz: number) => 8 + (width - 16) * Math.log(hz / 90) / Math.log(24000 / 90);
const hzAt = (px: number) => 90 * (24000 / 90) ** ((px - 8) / (width - 16));
const y = (db: number) => Math.min(bottom, 36 - db * 3);
const ticks = [100, 200, 500, 1000, 2000, 5000, 10000, 20000];

/** The solid point remains the editable cutoff. The second marker follows the
 * summed target in semitones, before the audio graph's edge smoothing. */
function LfoMarker({ hz, db, rate }: { hz: number; db: number; rate: number }) {
  const lfos = useSynthStore(s => s.lfos);
  const marker = useRef<SVGGElement>(null);
  useEffect(() => {
    let frame = 0;
    function tick() {
      const { gesture } = useSynthStore.getState();
      const live = gestureTransport.getSnapshot();
      const path = gestureTransport.draft ?? (gesture.enabled ? gesture.path : null);
      const v = live.touch ?? (live.source && path ? atGesture(path, live.progress) : .5);
      let semitones = gestureValues(gesture.target, v).tone / 100;
      for (const [i, lfo] of lfos.entries()) {
        if (lfo.enabled) semitones += lfo.depth * lfo.cutoff * sampleLfo(lfo.path, synth.lfoPhase(i as LfoIndex));
      }
      const effective = Math.min(rate / 2, hz * 2 ** (semitones / 12));
      marker.current?.setAttribute("transform", `translate(${Math.max(3, Math.min(width - 3, x(effective)))},${y(db)})`);
      frame = requestAnimationFrame(tick);
    }
    tick();
    return () => cancelAnimationFrame(frame);
  }, [hz, db, rate, lfos]);
  return <g ref={marker} pointerEvents="none" stroke="#9be6dc" fill="var(--ph-plot)" aria-hidden>
    <path d={`M0 0V${bottom - y(db)}`} strokeDasharray="2 3" opacity=".7" />
    <circle r="3" strokeWidth="1.5" />
  </g>;
}

export function FilterResponse() {
  const cutoff = useSynthStore(s => s.cutoff);
  const db = useSynthStore(s => s.resonance);
  const setParam = useSynthStore(s => s.setParam);
  const route = useSynthStore(s => s.motionRoutes.cutoff);
  const moving = useSynthStore(s => s.motionPlaying && (s.motionRoutes.cutoff.enabled || s.motionRoutes.resonance.enabled));
  const modulated = useSynthStore(s => s.lfos.some(l => l.enabled && l.depth && l.cutoff));
  const perform = useSynthStore(s => (s.domain === "perform" || s.gesture.enabled) &&
    (s.gesture.target === "cutoff" || s.gesture.target === "swell"));
  const ready = useSynthStore(s => s.audioReady);
  const rate = (ready && synth.getContext()?.sampleRate) || 48000;
  const hz = cutoffHz(cutoff);
  let path = "";
  for (let i = 0; i <= width; i++) {
    const gain = lowpassDb(hzAt(i), hz, db, rate);
    path += (i ? "L" : "M") + i + " " + y(gain).toFixed(2);
    if (y(gain) >= bottom) break;
  }
  const drag = useRef<{ id: number; y: number; db: number; dx: number } | null>(null);

  function move(e: PointerEvent<SVGSVGElement>) {
    const start = drag.current;
    if (!start || start.id !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) * width / rect.width;
    if (perform && gestureTransport.getSnapshot().recording) {
      const span = useSynthStore.getState().gesture.target === "cutoff" ? 4 : 8/3;
      gestureTransport.move(.5 + Math.log2(hzAt(px - start.dx) / hz) / span);
      return;
    }
    setParam("cutoff", cutoffFromHz(hzAt(px - start.dx)));
    const delta = (start.y - e.clientY) * height / rect.height / 3;
    const next = clampResonance(Math.round((start.db + delta) * 10) / 10);
    if (delta || db !== start.db) setParam("resonance", next);
  }
  function begin(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || drag.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - rect.left) * width / rect.width - x(hz);
    // Grabbing near the marker preserves the fingertip offset. Tapping
    // elsewhere jumps frequency only, so a low tap never spikes resonance.
    drag.current = { id: e.pointerId, y: e.clientY, db, dx: Math.abs(dx) < 12 ? dx : 0 };
    move(e);
  }
  function end(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerId === drag.current?.id) {
      drag.current = null;
      if (perform && gestureTransport.getSnapshot().recording) gestureTransport.release();
    }
  }
  const a = x(cutoffHz(route.from));
  const b = x(cutoffHz(route.to));
  return (
    <div className="col-span-2">
      <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider text-muted">
        <span className="tracking-normal">Low-pass{moving && <span className="text-active"> · Motion</span>}
          {modulated && <span style={{color:"#9be6dc"}} title="The mint ring tracks the LFO cutoff target."> · LFO</span>}
        </span>
        <button type="button" onClick={() => setParam("resonance", DEFAULT_RESONANCE)}
          aria-label="Reset resonance" className="h-8 text-[11px] text-active hover:underline" title="Restore the original +0.7 dB response">
          Reset Q
        </button>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"
        className="block aspect-[232/104] w-full touch-none cursor-crosshair select-none bg-plot shadow-border"
        aria-label={`Low-pass response at ${Math.round(hz)} Hz, ${db.toFixed(1)} dB. Drag across for cutoff and up for resonance, or use the sliders.`}
        role="img" onPointerDown={begin} onPointerMove={move} onPointerUp={end}
        onLostPointerCapture={end} onPointerCancel={end}>
        <title>Drag left or right for cutoff, up or down for resonance</title>
        {route.enabled && <rect x={Math.min(a,b)} width={Math.abs(a-b)} height={bottom} fill="var(--ph-active)" opacity=".08" />}
        <g stroke="var(--ph-canvas-grid-major)">
          {ticks.map(f => <path key={f} d={`M${x(f)} 0V${bottom}`} />)}
          {[-12,-6,0,6].map(n => <path key={n} d={`M0 ${y(n)}H${width}`} />)}
        </g>
        <path d="M0 36H232" stroke="var(--ph-canvas-axis)" strokeDasharray="3 3" />
        <path d={path + 'V84H0Z'} fill="var(--ph-active)" opacity=".09" />
        <path d={path} stroke="var(--ph-trace-primary)" strokeWidth="1.6" fill="none"
          style={{filter:"drop-shadow(0 0 3px var(--ph-trace-secondary))"}} />
        <path d={`M${x(hz)} 0V84`} stroke="var(--ph-active)" strokeDasharray="2 3" />
        <circle cx={x(hz)} cy={y(db)} r="9" fill="var(--ph-active)" opacity=".22" />
        <circle cx={x(hz)} cy={y(db)} r="4" fill="var(--ph-trace-primary)" stroke="var(--ph-plot)" />
        {(modulated || perform) && <LfoMarker hz={hz} db={db} rate={rate} />}
        <g fontSize="10" className="font-mono" fill="var(--ph-text-muted)">
          <text x="5" y="99">100</text><text x={x(1000)} y="99" textAnchor="middle">1k</text>
          <text x={x(10000)} y="99" textAnchor="middle">10k</text><text x="227" y="99" textAnchor="end">Hz</text>
          <text x="5" y="13">+9</text><text x="5" y="78">−12</text>
        </g>
      </svg>
    </div>
  );
}
