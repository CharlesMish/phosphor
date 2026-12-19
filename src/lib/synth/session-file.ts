import { emptyGesture, GESTURE_SIZE, GESTURE_TARGETS, type Gesture } from "./gesture";
import { defaultLfos, LFO_BEATS, LFO_SIZE, type Lfo, type Lfos } from "./lfo";
import { CHORUS_SIZE, type ChorusPreset } from "./chorus";
import { DRIVE_SAFE_MAX_AMOUNT, DRIVE_SIZE, type DrivePreset } from "./drive";
import { cycleMorphSamples } from "./engine";
import {
  MOTION_BEAT_LENGTHS,
  MOTION_BPM_MAX,
  MOTION_BPM_MIN,
  MOTION_MODES,
  MOTION_SIZE,
  type MotionBeats,
  type MotionMode,
} from "./motion";
import { DEFAULT_MOTION_ROUTES, motionRouteFloor, motionRouteLimit, type MotionNumericRouteId } from "./motion-routing";
import { DEFAULT_RESONANCE, MAX_RESONANCE, MIN_RESONANCE } from "./filter";
import { LOOP_BARS, type LoopBars, type NoteEvent } from "./note-looper";
import {
  SPACE_MAX_SECONDS,
  SPACE_MIN_SECONDS,
  SPACE_SIZE,
  type SpacePreset,
} from "./space";
import { WAVE_SIZE, type WavePreset } from "./waveform";

export const SESSION_FORMAT = "phosphor-session";
export const SESSION_VERSION = 5;
export const SESSION_STORAGE_KEY = "phosphor.session.v5";
export const SESSION_EVENT_LIMIT = 4096;

const DOMAINS = ["cycle", "motion", "lfo", "perform", "drive", "chorus", "space"] as const;
const WAVE_PRESETS = ["sine", "triangle", "saw", "square", "wild", "custom"] as const;
const DRIVE_PRESETS = ["identity", "soft", "hard", "asym", "custom"] as const;
const CHORUS_PRESETS = ["sine", "triangle", "rise", "wild", "custom"] as const;
const SPACE_PRESETS = ["room", "long", "echo", "reverse", "metal", "custom"] as const;

export type SessionDomain = (typeof DOMAINS)[number];

export type SessionDocument = {
  format: typeof SESSION_FORMAT;
  version: typeof SESSION_VERSION;
  domain: SessionDomain;
  cycle: {
    samples: number[];
    preset: WavePreset | "custom";
    hasDrawn: boolean;
    slotA: number[] | null;
    slotB: number[] | null;
    morph: number;
    morphLive: boolean;
  };
  envelope: { attack: number; release: number };
  filter: { cutoff: number; resonance: number };
  output: { volume: number; octave: number; trimDb: number };
  drive: {
    curve: number[];
    preset: DrivePreset | "custom";
    amount: number;
    safe: boolean;
    hasDrawn: boolean;
  };
  chorus: {
    curve: number[];
    preset: ChorusPreset | "custom";
    period: number;
    mix: number;
  };
  space: {
    contour: number[];
    seed: number;
    preset: SpacePreset | "custom";
    metal: boolean;
    mix: number;
    seconds: number;
    hasDrawn: boolean;
  };
  gesture: Gesture;
  lfos: Lfos;
  motion: {
    path: number[];
    mode: MotionMode;
    bpm: number;
    beats: MotionBeats;
    routes: {
      cycle: { enabled: boolean; inverted: boolean };
      cutoff: { enabled: boolean; from: number; to: number };
      resonance: { enabled: boolean; from: number; to: number };
      driveAmount: { enabled: boolean; from: number; to: number };
      chorusMix: { enabled: boolean; from: number; to: number };
      spaceMix: { enabled: boolean; from: number; to: number };
    };
  };
  noteLoop: {
    bars: LoopBars;
    events: NoteEvent[];
  };
};

export class SessionFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionFileError";
  }
}

function fail(message: string): never {
  throw new SessionFileError(message);
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(`${label} is missing.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string) {
  const present = Object.keys(value);
  if (present.length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) {
    fail(`${label} has an unexpected shape.`);
  }
}

function booleanAt(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") fail(`${label} is missing.`);
  return value;
}

function numberIn(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    fail(`${label} is outside the instrument range.`);
  }
  return value;
}

function integerIn(value: unknown, min: number, max: number, label: string): number {
  const number = numberIn(value, min, max, label);
  if (!Number.isInteger(number)) fail(`${label} must be an integer.`);
  return number;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], label: string): T {
  if (typeof value !== "string" || !options.includes(value as T)) fail(`${label} is unsupported.`);
  return value as T;
}

function curve(value: unknown, length: number, min: number, max: number, label: string): number[] {
  if (!Array.isArray(value) || value.length !== length) fail(`${label} has the wrong length.`);
  return value.map((sample, index) => numberIn(sample, min, max, `${label} sample ${index}`));
}

function parseLfo(value: unknown): Lfo {
  const row = record(value, "LFO");
  exactKeys(row, ["enabled", "path", "sync", "beats", "hz", "phase", "reverse", "depth", "cutoff", "pitch", "tremolo", "pan"], "LFO");
  const beats = numberIn(row.beats, .25, 32, "LFO period") as Lfo["beats"];
  if (!LFO_BEATS.includes(beats)) fail("Unsupported LFO subdivision.");
  return {
    enabled: booleanAt(row.enabled, "LFO switch"),
    path: curve(row.path, LFO_SIZE, -1, 1, "LFO"),
    sync: booleanAt(row.sync, "LFO sync"), beats,
    hz: numberIn(row.hz, .02, 16, "LFO rate"),
    phase: numberIn(row.phase, 0, 360, "LFO phase"),
    reverse: booleanAt(row.reverse, "LFO direction"),
    depth: numberIn(row.depth, 0, 1, "LFO depth"),
    cutoff: numberIn(row.cutoff, -24, 24, "Filter modulation"),
    pitch: numberIn(row.pitch, -50, 50, "Pitch modulation"),
    tremolo: numberIn(row.tremolo, -100, 100, "Tremolo"),
    pan: numberIn(row.pan, -100, 100, "Pan"),
  };
}

function parseLfos(value: unknown): Lfos {
  if (!Array.isArray(value) || value.length !== 2) fail("Expected two LFOs.");
  return [parseLfo(value[0]), parseLfo(value[1])];
}

function slot(value: unknown, label: string): number[] | null {
  if (value === null) return null;
  return curve(value, WAVE_SIZE, -1, 1, label);
}

function sameCurve(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function numericRoute(
  value: unknown,
  id: MotionNumericRouteId,
  label: string,
): { enabled: boolean; from: number; to: number } {
  const route = record(value, label);
  exactKeys(route, ["enabled", "from", "to"], label);
  const floor = motionRouteFloor(id);
  const limit = motionRouteLimit(id);
  return {
    enabled: booleanAt(route.enabled, `${label} enabled`),
    from: numberIn(route.from, floor, limit, `${label} from`),
    to: numberIn(route.to, floor, limit, `${label} to`),
  };
}

/** Upgrade only the original four-route schema. Never discard unknown DSP fields. */
export function upgradeV2Motion(motion: Record<string, unknown>) {
  const routes = record(motion.routes, "Motion routes");
  exactKeys(routes, ["cycle", "driveAmount", "chorusMix", "spaceMix"], "Motion routes");
  integerIn(motion.beats, 1, 8, "Motion length");
  return {
    ...motion, routes: {
      ...routes, cutoff: { ...DEFAULT_MOTION_ROUTES.cutoff }, resonance: { ...DEFAULT_MOTION_ROUTES.resonance },
    },
  };
}

function noteEvents(value: unknown, bars: LoopBars): NoteEvent[] {
  if (!Array.isArray(value) || value.length > SESSION_EVENT_LIMIT) {
    fail("Note events are missing or too long.");
  }
  const boundary = bars * 4;
  const events: NoteEvent[] = value.map((entry, index) => {
    const event = record(entry, `Note event ${index}`);
    exactKeys(event, ["id", "type", "midi", "beat"], `Note event ${index}`);
    const type = event.type;
    if (type !== "on" && type !== "off") fail(`Note event ${index} has an unsupported type.`);
    return {
      id: integerIn(event.id, 0, 1_000_000, `Note event ${index} id`),
      type,
      midi: integerIn(event.midi, 0, 127, `Note event ${index} midi`),
      beat: numberIn(event.beat, 0, boundary, `Note event ${index} beat`),
    };
  });
  const pairs = new Map<number, { on?: number; off?: number; midi?: number }>();
  for (const event of events) {
    const pair = pairs.get(event.id) ?? {};
    if (pair.midi !== undefined && pair.midi !== event.midi) fail("Paired notes disagree on pitch.");
    pair.midi = event.midi;
    if (event.type === "on") {
      if (pair.on !== undefined) fail("A note repeats its note-on.");
      pair.on = event.beat;
    } else {
      if (pair.off !== undefined) fail("A note repeats its note-off.");
      pair.off = event.beat;
    }
    pairs.set(event.id, pair);
  }
  for (const pair of pairs.values()) {
    if (pair.on === undefined) fail("A note-off has no note-on.");
    if (pair.off !== undefined && pair.off < pair.on) fail("A note-off precedes its note-on.");
  }
  return events;
}

/**
 * Parse and validate a portable session. Throws before returning when the
 * document is malformed or outside the instrument's ranges. Callers must not
 * apply anything until this returns.
 */
export function parseSessionDocument(input: unknown): SessionDocument {
  let root = record(input, "Session");
  // v1 had no authored output trim. Its monitor volume remains a workspace setting.
  if (root.format === SESSION_FORMAT && root.version === 1) {
    const output = record(root.output, "Output");
    exactKeys(output, ["volume", "octave"], "Output");
    root = { ...root, version: 2, output: { ...output, trimDb: 0 } };
  }
  if (root.format === SESSION_FORMAT && root.version === 2) {
    const filter = record(root.filter, "Filter");
    const motion = record(root.motion, "Motion");
    exactKeys(filter, ["cutoff"], "Filter");
    root = {
      ...root, version: 3,
      filter: { ...filter, resonance: DEFAULT_RESONANCE },
      motion: upgradeV2Motion(motion),
    };
  }
  if (root.format === SESSION_FORMAT && root.version === 3) {
    if (Object.hasOwn(root, "lfos") || root.domain === "lfo") fail("Unexpected LFO data in old session.");
    root = { ...root, version: 4, lfos: defaultLfos() };
  }
  if (root.format === SESSION_FORMAT && root.version === 4) {
    if (Object.hasOwn(root, "gesture") || root.domain === "perform") fail("Unexpected performance in old session.");
    root = { ...root, version: SESSION_VERSION, gesture: emptyGesture() };
  }
  exactKeys(root, [
    "gesture", "lfos", "format", "version", "domain", "cycle", "envelope", "filter", "output",
    "drive", "chorus", "space", "motion", "noteLoop",
  ], "Session");
  if (root.format !== SESSION_FORMAT) fail("This file is not a Phosphor session.");
  if (root.version !== SESSION_VERSION) fail("This session version is unsupported.");

  const cycleIn = record(root.cycle, "Cycle");
  exactKeys(cycleIn, ["samples", "preset", "hasDrawn", "slotA", "slotB", "morph", "morphLive"], "Cycle");
  const cycle = {
    samples: curve(cycleIn.samples, WAVE_SIZE, -1, 1, "Cycle"),
    preset: oneOf(cycleIn.preset, WAVE_PRESETS, "Cycle preset"),
    hasDrawn: booleanAt(cycleIn.hasDrawn, "Cycle drawn"),
    slotA: slot(cycleIn.slotA, "Cycle A"),
    slotB: slot(cycleIn.slotB, "Cycle B"),
    morph: numberIn(cycleIn.morph, 0, 1, "Morph"),
    morphLive: booleanAt(cycleIn.morphLive, "Morph live"),
  };
  if (cycle.morphLive) {
    if (!cycle.slotA || !cycle.slotB) fail("A live morph needs both Cycle A and Cycle B.");
    const blend = cycleMorphSamples(cycle.slotA, cycle.slotB, cycle.morph);
    if (!sameCurve(blend, cycle.samples)) fail("The saved cycle does not match its A/B morph.");
  }

  const envelopeIn = record(root.envelope, "Envelope");
  exactKeys(envelopeIn, ["attack", "release"], "Envelope");
  const filterIn = record(root.filter, "Filter");
  exactKeys(filterIn, ["cutoff", "resonance"], "Filter");
  const outputIn = record(root.output, "Output");
  exactKeys(outputIn, ["volume", "octave", "trimDb"], "Output");
  const driveIn = record(root.drive, "Drive");
  exactKeys(driveIn, ["curve", "preset", "amount", "safe", "hasDrawn"], "Drive");
  const drive = {
    curve: curve(driveIn.curve, DRIVE_SIZE, -1, 1, "Drive"),
    preset: oneOf(driveIn.preset, DRIVE_PRESETS, "Drive preset"),
    amount: numberIn(driveIn.amount, 0, 1, "Drive amount"),
    safe: booleanAt(driveIn.safe, "Drive safe"),
    hasDrawn: booleanAt(driveIn.hasDrawn, "Drive drawn"),
  };
  if (drive.safe && drive.amount > DRIVE_SAFE_MAX_AMOUNT) {
    fail("Drive amount is outside the Safe range.");
  }

  const chorusIn = record(root.chorus, "Chorus");
  exactKeys(chorusIn, ["curve", "preset", "period", "mix"], "Chorus");
  const spaceIn = record(root.space, "Space");
  exactKeys(spaceIn, ["contour", "seed", "preset", "metal", "mix", "seconds", "hasDrawn"], "Space");
  const motionIn = record(root.motion, "Motion");
  exactKeys(motionIn, ["path", "mode", "bpm", "beats", "routes"], "Motion");
  const routesIn = record(motionIn.routes, "Motion routes");
  exactKeys(routesIn, ["cycle", "cutoff", "resonance", "driveAmount", "chorusMix", "spaceMix"], "Motion routes");
  const cycleRoute = record(routesIn.cycle, "Cycle route");
  exactKeys(cycleRoute, ["enabled", "inverted"], "Cycle route");
  const loopIn = record(root.noteLoop, "Note loop");
  exactKeys(loopIn, ["bars", "events"], "Note loop");
  const beats = integerIn(motionIn.beats, 1, 32, "Motion length") as MotionBeats;
  if (!MOTION_BEAT_LENGTHS.includes(beats)) fail("Motion length is unsupported.");
  const bars = integerIn(loopIn.bars, 1, 16, "Note loop length") as LoopBars;
  if (!LOOP_BARS.includes(bars)) fail("Note loop length is unsupported.");

  const gesture = record(root.gesture, "Performance");
  exactKeys(gesture, ["enabled", "target", "path"], "Performance");
  if (gesture.enabled && gesture.path === null) fail("An enabled gesture needs a drawing.");
  const document: SessionDocument = {
    gesture: {
      enabled: booleanAt(gesture.enabled, "Gesture switch"),
      target: oneOf(gesture.target, GESTURE_TARGETS, "Gesture destination"),
      path: gesture.path === null ? null : curve(gesture.path, GESTURE_SIZE, 0, 1, "Gesture"),
    },
    format: SESSION_FORMAT,
    version: SESSION_VERSION,
    lfos: parseLfos(root.lfos),
    domain: oneOf(root.domain, DOMAINS, "Editor"),
    cycle,
    envelope: {
      attack: numberIn(envelopeIn.attack, 0.004, 0.8, "Attack"),
      release: numberIn(envelopeIn.release, 0.03, 2.2, "Release"),
    },
    filter: {
      cutoff: numberIn(filterIn.cutoff, 0, 1, "Low-pass"),
      resonance: numberIn(filterIn.resonance, MIN_RESONANCE, MAX_RESONANCE, "Resonance"),
    },
    output: {
      trimDb: numberIn(outputIn.trimDb, -48, 0, "Sound trim"),
      volume: numberIn(outputIn.volume, 0, 1, "Volume"),
      octave: integerIn(outputIn.octave, -2, 3, "Octave"),
    },
    drive,
    chorus: {
      curve: curve(chorusIn.curve, CHORUS_SIZE, -1, 1, "Chorus"),
      preset: oneOf(chorusIn.preset, CHORUS_PRESETS, "Chorus preset"),
      period: numberIn(chorusIn.period, 0.25, 4, "Chorus period"),
      mix: numberIn(chorusIn.mix, 0, 1, "Chorus mix"),
    },
    space: {
      contour: curve(spaceIn.contour, SPACE_SIZE, 0, 1, "Space"),
      seed: integerIn(spaceIn.seed, 0, 0xffffffff, "Space seed"),
      preset: oneOf(spaceIn.preset, SPACE_PRESETS, "Space preset"),
      metal: booleanAt(spaceIn.metal, "Space metal"),
      mix: numberIn(spaceIn.mix, 0, 1, "Space mix"),
      seconds: numberIn(spaceIn.seconds, SPACE_MIN_SECONDS, SPACE_MAX_SECONDS, "Space length"),
      hasDrawn: booleanAt(spaceIn.hasDrawn, "Space drawn"),
    },
    motion: {
      path: curve(motionIn.path, MOTION_SIZE, 0, 1, "Motion"),
      mode: oneOf(motionIn.mode, MOTION_MODES, "Motion mode"),
      bpm: numberIn(motionIn.bpm, MOTION_BPM_MIN, MOTION_BPM_MAX, "Tempo"),
      beats,
      routes: {
        cycle: {
          enabled: booleanAt(cycleRoute.enabled, "Cycle route enabled"),
          inverted: booleanAt(cycleRoute.inverted, "Cycle route inverted"),
        },
        cutoff: numericRoute(routesIn.cutoff, "cutoff", "Cutoff route"),
        resonance: numericRoute(routesIn.resonance, "resonance", "Resonance route"),
        driveAmount: numericRoute(routesIn.driveAmount, "driveAmount", "Drive route"),
        chorusMix: numericRoute(routesIn.chorusMix, "chorusMix", "Chorus route"),
        spaceMix: numericRoute(routesIn.spaceMix, "spaceMix", "Space route"),
      },
    },
    noteLoop: {
      bars,
      events: noteEvents(loopIn.events, bars),
    },
  };
  return document;
}

export function serializeSession(document: SessionDocument): string {
  return JSON.stringify(document);
}
