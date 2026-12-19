import assert from "node:assert/strict";
import { it } from "node:test";
import { readFileSync } from "node:fs";
import { factoryEntries } from "../../presets/factory.ts";
import { blueHour } from "./blue-hour.ts";
import { cutoffHz, cutoffFromHz, lowpassDb, DEFAULT_RESONANCE } from "./filter.ts";
import { hasPlayableMotionRoute, mapMotionRoute } from "./motion-routing.ts";
import { motionDestinationsAt } from "./phrase-render.ts";
import { motionTimingOf } from "./chord-loop-render.ts";
import { applySession, captureSession, createFactorySession, restoreLocalSession, writeLocalSession } from "./session-apply.ts";
import { parseSessionDocument, SESSION_STORAGE_KEY } from "./session-file.ts";
import { parseSound, soundFromSession, soundToSession } from "./sound-file.ts";
import { SoundLibrary, SOUND_LIBRARY_KEY } from "./sound-library.ts";
import { useSynthStore } from "./store.ts";
import { synth } from "./engine.ts";

const raw = JSON.parse(readFileSync(new URL("../../presets/favorites.pack.json", import.meta.url), "utf8"));
const strings = factoryEntries().find(e => e.id === "favorites:string-machine")!.sound;

it("maps Hz logarithmically and reads lowpass Q in dB at cutoff", () => {
  assert.equal(cutoffHz(0), 180);
  assert.equal(cutoffHz(1), 18000);
  for (const hz of [180,390,1800,5200,18000]) {
    assert.ok(Math.abs(cutoffHz(cutoffFromHz(hz)) - hz) < 1e-9);
    for (const q of [-3,0.7,9]) assert.ok(Math.abs(lowpassDb(hz,hz,q,48000) - q) < 1e-8);
  }
  assert.ok(lowpassDb(8000,1000,0.7,44100) < -30);
  assert.equal(lowpassDb(17000,18000,9,32000), -Infinity);
  assert.equal(lowpassDb(900,18000,9,32000), 0);
  const range = { enabled:true, from:cutoffFromHz(3600), to:cutoffFromHz(400) };
  assert.ok(Math.abs(cutoffHz(mapMotionRoute("cutoff",range,0.5)) - 1200) < 1e-8);
  assert.equal(mapMotionRoute("resonance",{enabled:true,from:40,to:-12},1),-3);
  assert.equal(mapMotionRoute("resonance",{enabled:true,from:40,to:-12},0),9);
});

it("sweeps an eight-bar String Machine take without A/B and keeps the original unchanged", () => {
  const before = structuredClone(strings);
  const s = blueHour(strings);
  assert.deepEqual(strings, before);
  assert.equal(s.cycle.slotA,null);
  assert.equal(s.cycle.slotB,null);
  assert.equal(s.noteLoop.bars,8);
  assert.equal(s.motion.beats,32);
  assert.deepEqual(motionTimingOf(s),{active:true,beats:32,mode:"loop"});
  const a = motionDestinationsAt(s,0);
  const b = motionDestinationsAt(s,17*60/80);
  assert.equal(a.morph,null);
  assert.equal(a.cutoff,s.filter.cutoff);
  assert.equal(a.resonance,s.filter.resonance);
  assert.ok(cutoffHz(b.cutoff!) > 5190);
  assert.ok(b.resonance! < 1.11);
  assert.deepEqual(motionDestinationsAt(s,24),a);
  assert.deepEqual(parseSessionDocument(JSON.parse(JSON.stringify(s))),s);
  const sound = parseSound(JSON.parse(JSON.stringify(soundFromSession(s))));
  assert.deepEqual(soundToSession(sound,s),s);
  s.motion.routes.cutoff.enabled = false;
  assert.ok(hasPlayableMotionRoute(s.motion.routes,false));
  s.motion.routes.resonance.enabled = false;
  assert.equal(motionDestinationsAt(s,0).resonance,null);
  assert.equal(motionDestinationsAt(s,0).cutoff,null);
  assert.ok(!hasPlayableMotionRoute(s.motion.routes,false));
});

it("holds filter values at stop, rejects an old tick and respects manual takeover", () => {
  const s = blueHour(strings);
  s.motion.routes.resonance.enabled = false;
  applySession(s);
  const store = useSynthStore.getState;
  const writes: number[] = [];
  const original = synth.setParams;
  synth.setParams = patch => { if (patch.cutoff !== undefined) writes.push(patch.cutoff); };
  try {
    store().playMotion();
    const id = store().motionRunId;
    store().setMotionPlaybackPosition(0.5,0.1,false,id);
    store().setMotionPlaybackPosition(0.5,0.2,false,id);
    assert.equal(writes.length,1);
    store().setParam("resonance",6);
    assert.ok(store().motionPlaying);
    store().stopMotion();
    assert.equal(store().cutoff,writes[0]);
    store().playMotion();
    store().setMotionPlaybackPosition(1,1,true,id);
    assert.ok(store().motionPlaying);
    assert.equal(store().cutoff,s.filter.cutoff);
    store().setParam("cutoff",0.27);
    assert.equal(store().motionPlaying,false);
    assert.equal(captureSession().filter.cutoff,0.27);
    assert.equal(captureSession().filter.resonance,6);
    assert.deepEqual(store().motionRoutes,s.motion.routes);
  } finally {
    synth.setParams = original;
    applySession(createFactorySession());
  }
});

it("imports untouched v2 sounds, sessions and shelf data without writing over v2", () => {
  const old = JSON.parse(JSON.stringify(createFactorySession()));
  old.version = 2;
  delete old.gesture;
  delete old.lfos;
  delete old.filter.resonance;
  delete old.motion.routes.cutoff;
  delete old.motion.routes.resonance;
  const data = new Map<string,string>();
  const storage = {getItem:(k:string) => data.get(k) ?? null, setItem:(k:string,v:string)=>{ data.set(k,v); }, removeItem:(k:string)=>{ data.delete(k); }};
  const file = JSON.stringify(old);
  data.set("phosphor.session.v2",file);
  assert.equal(restoreLocalSession(storage),"migrated");
  writeLocalSession(storage);
  assert.equal(data.get("phosphor.session.v2"),file);
  assert.equal(JSON.parse(data.get(SESSION_STORAGE_KEY)!).filter.resonance,DEFAULT_RESONANCE);
  const entry = raw.entries.find((e: {id:string}) => e.id === "favorites:string-machine");
  const shelf = JSON.stringify({entries:[{entry,editable:true}],favorites:[entry.id]});
  data.set("phosphor.sounds.v2",shelf);
  const library = new SoundLibrary(storage,[]);
  assert.equal(library.warning,"");
  assert.deepEqual(library.favorites(),[entry.id]);
  assert.deepEqual(library.list()[0].entry.sound,strings);
  assert.ok(data.get(SOUND_LIBRARY_KEY));
  assert.equal(data.get("phosphor.sounds.v2"),shelf);
  for (const preset of factoryEntries()) {
    assert.equal(preset.sound.voice.resonance,0.7);
    assert.equal(preset.sound.motion.routes.cutoff.enabled,false);
    assert.equal(preset.sound.motion.routes.resonance.enabled,false);
  }
  old.motion.routes.cutoff = {};
  assert.throws(()=>parseSessionDocument(old));
});

it("rejects invalid filter settings before changing the instrument", () => {
  const before = captureSession();
  for (const change of [
    (s: typeof before) => {s.filter.resonance = Infinity;},
    (s: typeof before) => {s.motion.routes.resonance.to = 9.1;},
    (s: typeof before) => {s.motion.routes.cutoff.from = -0.01;},
    (s: typeof before) => {s.motion.routes.resonance.from = -3.1;},
  ]) {
    const doc = blueHour(strings);
    change(doc);
    assert.throws(() => applySession(doc));
    assert.deepEqual(captureSession(),before);
  }
});
