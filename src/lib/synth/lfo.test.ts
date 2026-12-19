import assert from "node:assert/strict";
import { it } from "node:test";
import { factoryEntries } from "../../presets/factory.ts";
import { blueHour } from "./blue-hour.ts";
import { chordLoopPlan } from "./chord-loop-render.ts";
import { lastFerry } from "./last-ferry.ts";
import { defaultLfos, drawLfo, lfoHz, lfoShape, LFO_SIZE, sampleLfo } from "./lfo.ts";
import { demoSession } from "./preset-audition.ts";
import { applySession, captureSession, createFactorySession, restoreLocalSession, writeLocalSession } from "./session-apply.ts";
import { parseSessionDocument, SESSION_STORAGE_KEY } from "./session-file.ts";
import { parseSound, soundFromSession, soundToSession } from "./sound-file.ts";
import { SoundLibrary, SOUND_LIBRARY_KEY } from "./sound-library.ts";
import { useSynthStore } from "./store.ts";

const entry = factoryEntries().find(e => e.id === "favorites:string-machine")!;
const fresh = () => lastFerry(entry.sound);

it("interpolates in either direction, closing the right edge onto point zero", () => {
  const path = new Array(LFO_SIZE).fill(0);
  const edited = drawLfo(drawLfo(path, 0, 8, 1), 8, 4, -1);
  assert.deepEqual(edited.slice(0, 9), [0, .125, .25, .375, -1, -.5, 0, .5, 1]);
  assert.equal(path[4], 0);
  const edge = drawLfo(edited, 254, 256, 1);
  assert.equal(sampleLfo(edge, 1), 1);
  assert.equal(sampleLfo(edge, -1/512), .75);
  assert.equal(sampleLfo(edge, 1/512), .5625);
  const random = lfoShape("Random", () => .25);
  assert.ok(random.every(v => v === -.5));
});

it("keeps independent rates and preserves the saved steps through sound and session exchange", () => {
  const session = fresh();
  const [a,b] = session.lfos;
  b.sync = false;
  b.path = lfoShape("Random");
  b.reverse = true;
  b.pitch = -7;
  assert.equal(lfoHz(a,80),1/6);
  assert.equal(lfoHz(a,160),1/3);
  assert.equal(lfoHz(b,160),4.8);
  const sound = parseSound(JSON.parse(JSON.stringify(soundFromSession(session))));
  const workspace = createFactorySession();
  const loaded = soundToSession(sound, workspace);
  assert.deepEqual(loaded.lfos, session.lfos);
  assert.equal(loaded.motion.bpm, workspace.motion.bpm);
  assert.deepEqual(loaded.noteLoop, workspace.noteLoop);
  assert.ok(demoSession(sound, "pad", false).lfos.every(l => !l.enabled));
  assert.ok(demoSession(sound, "pad", true).lfos.every(l => l.enabled));
  assert.ok(sound.lfos.every(l => l.enabled));
});

it("saves only valid pairs and rejects unexpected fields in new and old formats", () => {
  const s = fresh();
  for (const invalid of [
    { path: [0] }, { path: [...s.lfos[0].path.slice(1), NaN] }, { phase: 361 },
    { beats: 3 }, { hz: .001 }, { depth: 2 }, { pan: -101 }, { pitch: 51 },
    { cutoff: -25 }, { tremolo: 101 }, { enabled: 1 }, { reverse: null }, { bpm: 110 },
  ]) {
    const lfos = [{ ...s.lfos[0], ...invalid }, s.lfos[1]];
    assert.throws(() => parseSessionDocument({ ...s, lfos }));
    assert.throws(() => parseSound({ ...soundFromSession(s), lfos }));
  }
  assert.throws(() => parseSessionDocument({ ...s, lfos: [s.lfos[0]] }));
  assert.throws(() => parseSessionDocument({ ...s, version: 3, domain: "cycle" }));
  assert.throws(() => parseSound({ ...soundFromSession(s), version: 3 }));
});

it("migrates v3 Blue Hour and its shelf with both channels off, retaining the originals", () => {
  const blue = blueHour(entry.sound);
  const { lfos: _pair, gesture: _gesture, ...old } = blue;
  const { lfos: _routes, ...patch } = soundFromSession(blue);
  const session = JSON.stringify({ ...old, version: 3 });
  const shelf = JSON.stringify({ entries: [{ editable: true, entry: {
    ...entry, id: "local:blue", sound: { ...patch, version: 3 },
  } }], favorites: ["local:blue"] });
  const map = new Map([["phosphor.session.v3", session], ["phosphor.sounds.v3", shelf]]);
  const storage = { getItem:(k:string) => map.get(k) ?? null, setItem:(k:string,v:string) => { map.set(k,v); },
    removeItem:(k:string) => { map.delete(k); } };
  try {
    assert.equal(restoreLocalSession(storage), "migrated");
    assert.deepEqual(captureSession(), blue);
    writeLocalSession(storage);
    const library = new SoundLibrary(storage, []);
    assert.equal(library.warning, "");
    assert.deepEqual(library.list()[0].entry.sound.lfos, defaultLfos());
    assert.deepEqual(JSON.parse(map.get(SOUND_LIBRARY_KEY)!).favorites, ["local:blue"]);
    assert.equal(JSON.parse(map.get(SESSION_STORAGE_KEY)!).version, 5);
    assert.equal(map.get("phosphor.session.v3"), session);
    assert.equal(map.get("phosphor.sounds.v3"), shelf);
  } finally { applySession(createFactorySession()); }
});

it("keeps LFO drawing history separate from Cycle and independent of amount edits", () => {
  const s = fresh();
  assert.equal(s.noteLoop.bars,16);
  assert.equal(s.motion.beats,32);
  assert.deepEqual(s.lfos.map(l => l.beats),[8,2]);
  assert.deepEqual(entry.sound.lfos, defaultLfos());
  const store = useSynthStore.getState;
  try {
    applySession(s);
    const path = lfoShape("Square");
    store().setLfo(1, { path });
    store().finishLfoGesture(1, s.lfos[1].path);
    store().setLfo(1, { pan: -36 });
    store().undo();
    assert.deepEqual(captureSession().lfos[1], { ...s.lfos[1], pan: -36 });
    store().redo();
    assert.deepEqual(captureSession().lfos[1].path, path);
    assert.deepEqual(captureSession().cycle, s.cycle);
    applySession(s);
    assert.equal(store().lfoPast.length, 0);
    assert.deepEqual(captureSession(), s);
  } finally { applySession(createFactorySession()); }
});

it("aligns chord-loop exports to audible synced periods and flags free rates", () => {
  const s = fresh();
  s.motion.routes.cutoff.enabled = false;
  s.motion.routes.resonance.enabled = false;
  const plan = () => chordLoopPlan(s, { times: 1, chords: [{ beats: 2, notes: [60] }, { beats: 1, notes: [63] }],
    transpose: 0, ending: "loop" });
  assert.equal(plan().times, 8);
  s.lfos[0].sync = false;
  assert.equal(plan().times, 2);
  assert.match(plan().note, /Free-running/);
  s.lfos[0].enabled = false;
  s.lfos[1].beats = .25;
  assert.equal(plan().times, 1);
  assert.equal(plan().note, "");
  s.lfos[1].beats = 32;
  s.lfos[1].depth = 0;
  assert.equal(plan().times, 1);
});
