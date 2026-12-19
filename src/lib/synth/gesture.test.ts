import assert from "node:assert/strict";
import { it } from "node:test";
import { factoryEntries } from "../../presets/factory.ts";
import {
  atGesture, emptyGesture, GestureCapture, gestureValues, GESTURE_SIZE,
  paintGesture, transformGesture,
} from "./gesture.ts";
import { shoreLights } from "./shore-lights.ts";
import { applySession, captureSession, createFactorySession, restoreLocalSession, writeLocalSession } from "./session-apply.ts";
import { parseSessionDocument, SESSION_STORAGE_KEY } from "./session-file.ts";
import { soundFromSession, soundToSession } from "./sound-file.ts";
import { useSynthStore } from "./store.ts";
import { MidiKeys } from "./midi-input.ts";
import { PerformanceInput } from "./performance.ts";

const strings = factoryEntries().find(e => e.id === "favorites:string-machine")!.sound;

it("records against the downbeat, holds after lift, and rejects late events", () => {
  const pass = new GestureCapture(40, 8, .5);
  pass.move(39.98, .2);
  pass.move(40.0625, .8);
  assert.equal(pass.path.length, GESTURE_SIZE);
  assert.ok(Math.abs(atGesture(pass.path, 1/256) - .5) < 1e-9);
  pass.lift();
  pass.move(40.125, 1.5);
  assert.equal(pass.path[31], .8);
  assert.equal(pass.path[32], 1);
  pass.move(46, -.5);
  assert.equal(atGesture(pass.path, .7), 1);
  assert.equal(atGesture(pass.path, .75), 0);
  pass.move(48, .8);
  assert.equal(atGesture(pass.path, 1), 0);
  assert.equal(pass.progress(129), 1);
});

it("edits backwards and transforms the drawing without touching the original", () => {
  const path = [0, 0, 0, 0, 1];
  paintGesture(path, 4, 0, 0);
  assert.deepEqual(path, [0,.25,.5,.75,1]);
  assert.deepEqual(transformGesture(path, "Reverse"), [1,.75,.5,.25,0]);
  assert.ok(transformGesture(path, "Expand")[1] < .25);
  assert.ok(transformGesture([0,1,0], "Smooth")[1] < 1);
  assert.deepEqual(path, [0,.25,.5,.75,1]);
  for (const t of ["cutoff", "swell", "level", "pan"] as const) {
    for (const v of [-5,0,.5,1,3]) {
      const { tone, gain, pan } = gestureValues(t, v);
      assert.ok(gain <= 0 && gain >= -1 && Math.abs(pan) <= 1 && Math.abs(tone) <= 2400);
    }
  }
});

it("keeps a performance in the workspace and preserves both the notes and the sound on undo", () => {
  const s = shoreLights(strings);
  const get = useSynthStore.getState;
  try {
    applySession(s);
    assert.deepEqual(captureSession(), s);
    const preset = soundFromSession(s);
    assert.ok(!("gesture" in preset));
    assert.deepEqual(soundToSession(preset, createFactorySession()).gesture, emptyGesture());
    assert.deepEqual(soundToSession(strings, s).gesture, s.gesture);
    get().editGesture({ target: "pan" });
    get().editGesture({ path: null });
    assert.equal(get().gesture.enabled, false);
    get().undo();
    assert.equal(get().gesture.target, "pan");
    get().undo();
    assert.deepEqual(captureSession(), s);
    get().redo();
    assert.deepEqual(captureSession().noteLoop, s.noteLoop);
    assert.deepEqual(soundFromSession(captureSession()), preset);
  } finally { applySession(createFactorySession()); }
});

it("migrates v4 with no gesture and rejects invalid performances atomically", () => {
  const s = shoreLights(strings);
  const { gesture, ...old } = s;
  const raw = JSON.stringify({ ...old, domain: "lfo", version: 4 });
  const data = new Map([["phosphor.session.v4", raw]]);
  const storage = { getItem:(k:string) => data.get(k) ?? null, setItem:(k:string,v:string) => { data.set(k,v); },
    removeItem:(k:string) => { data.delete(k); } };
  try {
    assert.equal(restoreLocalSession(storage), "migrated");
    assert.deepEqual(captureSession().gesture, emptyGesture());
    writeLocalSession(storage);
    assert.equal(data.get("phosphor.session.v4"), raw);
    assert.equal(JSON.parse(data.get(SESSION_STORAGE_KEY)!).version, 5);
    assert.throws(() => parseSessionDocument({ ...s, version: 4 }));
    applySession(s);
    for (const patch of [{ path:null }, { path:[] }, { target:"midi" }, { hz: 10 }, { enabled:1 },
      { path:Array(GESTURE_SIZE).fill(NaN) }, { path:Array(GESTURE_SIZE).fill(-1) }]) {
      assert.throws(() => applySession({ ...s, gesture:{ ...gesture, ...patch } }));
      assert.deepEqual(captureSession(), s);
    }
  } finally { applySession(createFactorySession()); }
});

it("MIDI sustain, all-notes-off and disconnect respect other channels and held QWERTY notes", () => {
  const log: number[] = [], wheel: number[] = [];
  const input = new PerformanceInput({ unlock:() => true, now:() => 0,
    noteOn:n => log.push(n), noteOff:n => log.push(-n), limitNote:() => {} });
  const keys = new MidiKeys(input, v => wheel.push(v));
  input.noteOn("keyboard", 60);
  keys.receive([144,60,110]);
  keys.receive([176,64,127]);
  keys.receive([144,64,100]);
  keys.receive([144,64,0]);
  keys.receive([145,67,100]);
  keys.receive([176,1,127]);
  assert.deepEqual(log,[60,64,67]);
  assert.deepEqual(wheel,[1]);
  keys.receive([176,64,0]);
  keys.receive([176,123,0]);
  assert.deepEqual(log,[60,64,67,-64]);
  keys.dispose();
  input.noteOff("keyboard");
  assert.deepEqual(log,[60,64,67,-64,-67,-60]);
});
