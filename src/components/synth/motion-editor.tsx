import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import {
  readCanvasTreatmentTokens,
  type CanvasTreatmentTokens,
} from "@/lib/presentation/canvas-tokens";
import { useTreatment } from "@/lib/presentation/treatment";
import { noteLooper } from "@/lib/synth/looper-runtime";
import { synth } from "@/lib/synth/engine";
import {
  MOTION_SIZE,
  motionDurationSeconds,
  sampleMotionPath,
} from "@/lib/synth/motion";
import { useSynthStore } from "@/lib/synth/store";
import { hasPlayableMotionRoute } from "@/lib/synth/motion-routing";
import { EditorTabs } from "./editor-tabs";

const PAD_X = 44;
const PAD_Y = 40;

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function formatSeconds(seconds: number) {
  return `${Number(seconds.toFixed(2))} s`;
}

function drawPlotGrid(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  tokens: CanvasTreatmentTokens,
) {
  ctx.lineWidth = 1;
  ctx.strokeStyle = tokens.gridMinor;
  ctx.beginPath();
  for (let g = 1; g < 16; g += 2) {
    const gx = x + (g / 16) * width;
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + height);
  }
  for (let g = 1; g < 8; g += 2) {
    const gy = y + (g / 8) * height;
    ctx.moveTo(x, gy);
    ctx.lineTo(x + width, gy);
  }
  ctx.stroke();

  ctx.strokeStyle = tokens.gridMajor;
  ctx.beginPath();
  for (let g = 0; g <= 8; g++) {
    const gx = x + (g / 8) * width;
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + height);
  }
  for (let g = 0; g <= 4; g++) {
    const gy = y + (g / 4) * height;
    ctx.moveTo(x, gy);
    ctx.lineTo(x + width, gy);
  }
  ctx.stroke();
}

export function MotionEditor() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { treatment } = useTreatment();
  const hasTake = useSyncExternalStore(noteLooper.subscribe, () => noteLooper.getSnapshot().hasTake);
  const motionPath = useSynthStore((s) => s.motionPath);
  const motionPlaying = useSynthStore((s) => s.motionPlaying);
  const motionProgress = useSynthStore((s) => s.motionProgress);
  const motionBpm = useSynthStore((s) => s.motionBpm);
  const motionBeats = useSynthStore((s) => s.motionBeats);
  const armed = useSynthStore((s) => hasPlayableMotionRoute(s.motionRoutes, Boolean(s.slotA && s.slotB)));
  const setLiveMotionPath = useSynthStore((s) => s.setLiveMotionPath);
  const finishMotionGesture = useSynthStore((s) => s.finishMotionGesture);
  const auditionMotion = useSynthStore((s) => s.auditionMotion);
  const stopMotion = useSynthStore((s) => s.stopMotion);

  const pathRef = useRef(motionPath);
  const armedRef = useRef(armed);
  const playingRef = useRef(motionPlaying);
  const progressRef = useRef(motionProgress);
  const durationRef = useRef(motionDurationSeconds(motionBpm, motionBeats));
  const drawingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const lastIndexRef = useRef<number | null>(null);
  const lastValueRef = useRef<number | null>(null);
  const originRef = useRef<number[] | null>(null);

  armedRef.current = armed;
  playingRef.current = motionPlaying;
  progressRef.current = motionProgress;
  durationRef.current = motionDurationSeconds(motionBpm, motionBeats);
  if (!drawingRef.current) pathRef.current = motionPath;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const pw = Math.floor(w * dpr);
    const ph = Math.floor(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const tokens = readCanvasTreatmentTokens(canvas);
    ctx.fillStyle = tokens.plot;
    ctx.fillRect(0, 0, w, h);

    const innerW = w - PAD_X * 2;
    const innerH = h - PAD_Y * 2;
    const xAt = (t: number) => PAD_X + clamp(t, 0, 1) * innerW;
    const yAt = (value: number) => PAD_Y + (1 - clamp(value, 0, 1)) * innerH;

    drawPlotGrid(ctx, PAD_X, PAD_Y, innerW, innerH, tokens);

    const path = pathRef.current;
    const n = path.length || MOTION_SIZE;
    ctx.save();
    ctx.globalAlpha = armedRef.current ? 1 : 0.32;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = tokens.tracePrimary;
    ctx.lineWidth = tokens.traceWidth;
    ctx.shadowColor = tokens.tracePrimary;
    ctx.shadowBlur = armedRef.current ? tokens.traceGlow : 0;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = xAt(i / Math.max(1, n - 1));
      const y = yAt(path[i] ?? 0);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    if (playingRef.current) {
      const progress = progressRef.current;
      const x = xAt(progress);
      const y = yAt(sampleMotionPath(path, progress));
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = tokens.traceSecondary;
      ctx.fillStyle = tokens.traceSecondary;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(x, PAD_Y);
      ctx.lineTo(x, PAD_Y + innerH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = tokens.annotation;
    ctx.font = "11px 'IBM Plex Mono', ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("100%", 6, yAt(1));
    ctx.fillText("0%", 14, yAt(0));
    ctx.textBaseline = "top";
    ctx.fillText("0 s", PAD_X, PAD_Y + innerH + 8);
    ctx.textAlign = "right";
    ctx.fillText(formatSeconds(durationRef.current), PAD_X + innerW, PAD_Y + innerH + 8);
  }, []);

  useEffect(() => {
    pathRef.current = motionPath;
    armedRef.current = armed;
    playingRef.current = motionPlaying;
    progressRef.current = motionProgress;
    durationRef.current = motionDurationSeconds(motionBpm, motionBeats);
    paint();
  }, [motionPath, armed, motionPlaying, motionProgress, motionBpm, motionBeats, paint]);

  useEffect(() => {
    paint();
  }, [treatment, paint]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => paint());
    ro.observe(canvas);
    paint();
    return () => ro.disconnect();
  }, [paint]);

  const eventToHit = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const innerW = Math.max(1, rect.width - PAD_X * 2);
    const innerH = Math.max(1, rect.height - PAD_Y * 2);
    const x = clamp((e.clientX - rect.left - PAD_X) / innerW, 0, 1);
    const y = clamp((e.clientY - rect.top - PAD_Y) / innerH, 0, 1);
    return {
      index: clamp(Math.round(x * (MOTION_SIZE - 1)), 0, MOTION_SIZE - 1),
      value: clamp(1 - y, 0, 1),
    };
  };

  const paintSpan = (from: number, to: number, v0: number, v1: number, path: number[]) => {
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    const span = Math.max(1, b - a);
    for (let i = a; i <= b; i++) {
      const u = (i - a) / span;
      const startV = from <= to ? v0 : v1;
      const endV = from <= to ? v1 : v0;
      path[i] = startV + (endV - startV) * u;
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!armedRef.current || drawingRef.current) return;
    const hit = eventToHit(e);
    if (!hit) return;
    synth.unlock();
    stopMotion();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    pointerIdRef.current = e.pointerId;
    originRef.current = pathRef.current.slice();
    const path = pathRef.current.slice();
    path[hit.index] = hit.value;
    pathRef.current = path;
    lastIndexRef.current = hit.index;
    lastValueRef.current = hit.value;
    setLiveMotionPath(path);
    auditionMotion(hit.value, false);
    paint();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || pointerIdRef.current !== e.pointerId) return;
    const hit = eventToHit(e);
    if (!hit) return;
    const path = pathRef.current.slice();
    const last = lastIndexRef.current;
    if (last === null || last === hit.index) {
      path[hit.index] = hit.value;
    } else {
      paintSpan(last, hit.index, path[last] ?? hit.value, hit.value, path);
    }
    pathRef.current = path;
    lastIndexRef.current = hit.index;
    lastValueRef.current = hit.value;
    setLiveMotionPath(path);
    auditionMotion(hit.value, false);
    paint();
  };

  const finishActiveGesture = useCallback(() => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    pointerIdRef.current = null;
    lastIndexRef.current = null;
    const origin = originRef.current ?? pathRef.current;
    const lastValue = lastValueRef.current;
    originRef.current = null;
    lastValueRef.current = null;
    finishMotionGesture(origin, pathRef.current);
    if (lastValue !== null) auditionMotion(lastValue, true);
  }, [auditionMotion, finishMotionGesture]);

  const endDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || pointerIdRef.current !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    finishActiveGesture();
  };

  useEffect(() => () => finishActiveGesture(), [finishActiveGesture]);

  return (
    <div className="phosphor-editor rounded-xl bg-plot shadow-border">
      <div className="phosphor-editor-head">
        <EditorTabs />
        <div className="phosphor-editor-description">
          <span className="phosphor-editor-title">
            Motion · shared automation
          </span>
        <span className="phosphor-editor-status-detail">
          {motionBeats} {motionBeats === 1 ? "beat" : "beats"} ·{" "}
          {formatSeconds(motionDurationSeconds(motionBpm, motionBeats))}
        </span>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className="phosphor-editor-canvas touch-none cursor-crosshair"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDraw}
        onPointerCancel={endDraw}
        aria-label="Draw shared Motion automation"
        aria-disabled={!armed}
      />
        <p className="phosphor-editor-caption" aria-live="polite">
          {!armed ? "Enable Cutoff below to sweep the filter, or capture A and B in Cycle to automate their blend."
            : hasTake ? "Play with notes starts the take and this drawing together. Drag the filter dot to take over."
            : "Choose a shape or draw a path. Hold a note and press Play."}
        </p>
    </div>
  );
}
