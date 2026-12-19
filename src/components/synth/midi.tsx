import { useEffect, useState } from "react";
import { synth } from "@/lib/synth/engine";
import { MidiKeys } from "@/lib/synth/midi-input";
import { gestureTransport } from "@/lib/synth/gesture-runtime";
import { performanceInput } from "@/lib/synth/looper-runtime";
import { useSynthStore } from "@/lib/synth/store";
import { Button } from "@/components/ui/button";

export function MidiIn() {
  const [access, setAccess] = useState<MIDIAccess | null>(null);
  const [ports, setPorts] = useState<MIDIInput[]>([]);
  const [selected, select] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const port = ports.find(p => p.id === selected);
  const connect = async () => {
    synth.unlock();
    if (!navigator.requestMIDIAccess) {
      setMessage("MIDI unavailable here. Try desktop Chrome or use the keys below.");
      return;
    }
    setBusy(true);
    try {
      const midi = await navigator.requestMIDIAccess({ sysex: false });
      setAccess(midi);
      select(midi.inputs.values().next().value?.id ?? "");
      setMessage("");
    } catch {
      setMessage("MIDI access unavailable. The on-screen keys still work.");
    } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!access) return;
    const scan = () => setPorts(Array.from(access.inputs.values()).filter(p => p.state === "connected"));
    scan();
    access.addEventListener("statechange", scan);
    return () => access.removeEventListener("statechange", scan);
  }, [access]);
  useEffect(() => {
    if (!port) return;
    const keys = new MidiKeys(performanceInput, value => {
      if (useSynthStore.getState().domain === "perform") gestureTransport.move(value);
    });
    const receive = (event: MIDIMessageEvent) => {
      if (event.data && !document.hidden && document.hasFocus()) keys.receive(event.data);
    };
    port.addEventListener("midimessage", receive);
    return () => {
      port.removeEventListener("midimessage", receive);
      keys.dispose();
      gestureTransport.release();
      void port.close().catch(() => {});
    };
  }, [port]);
  return <div className="flex items-center gap-2 flex-wrap">
    {access ? <>
      <select aria-label="MIDI input" className="max-w-40 h-9 bg-surface-2 rounded-md text-xs px-1"
        value={port?.id ?? ""} onChange={e => select(e.target.value)}>
        <option value="">{ports.length ? "Select MIDI input" : "No MIDI device"}</option>
        {ports.map(p => <option key={p.id} value={p.id}>{p.name || "MIDI keys"}</option>)}
      </select>
      <Button variant="ghost" onClick={() => { setAccess(null); setPorts([]); select(""); }}>Disconnect</Button>
    </> : <Button variant="subtle" disabled={busy} onClick={() => void connect()}>Connect MIDI</Button>}
    <span role="status" className="text-xs text-muted">{message || (port ? "Keys · pedal · mod wheel" : "")}</span>
  </div>;
}
