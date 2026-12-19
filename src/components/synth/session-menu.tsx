import { shoreLights } from "@/lib/synth/shore-lights";
import { lastFerry } from "@/lib/synth/last-ferry";
import { blueHour } from "@/lib/synth/blue-hour";
import { factoryEntries } from "@/presets/factory";
import { gestureTransport } from "@/lib/synth/gesture-runtime";
import { useRef, useState, useSyncExternalStore } from "react";
import { stopPhraseAudition, invalidatePhraseRenders } from "@/lib/synth/phrase-export";
import { Button } from "@/components/ui/button";
import {
  applySession,
  captureSession,
  createFactorySession,
  localRestoreReport,
  writeLocalSession,
} from "@/lib/synth/session-apply";
import { MAX_PACK_BYTES, parseJsonFile } from "@/lib/synth/sound-file";
import { serializeSession, SessionFileError } from "@/lib/synth/session-file";

const BOOT_MESSAGE = {
  migrated: "Earlier saved workspace restored. Playback stopped; the original storage is retained.",
  restored: "Saved session restored. Playback is stopped.",
  rejected: "The saved session could not be read.",
  empty: "",
  unavailable: "This browser is not keeping a local session.",
} as const;

const strings = factoryEntries().find(e => e.id === "favorites:string-machine")?.sound;

export function SessionMenu() {
  const writing = useSyncExternalStore(gestureTransport.subscribe, () => gestureTransport.getSnapshot().recording);
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string>(BOOT_MESSAGE[localRestoreReport]);
  const [open, setOpen] = useState(false);

  const download = () => {
    const session = captureSession();
    const blob = new Blob([serializeSession(session)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "phosphor-session.json";
    link.click();
    URL.revokeObjectURL(url);
    writeLocalSession();
    setMessage("Session file saved. Playback was not started.");
    setOpen(false);
  };

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > MAX_PACK_BYTES) throw new SessionFileError("File exceeds 4 MB.");
      const text = await file.text();
      const validated = parseJsonFile(text);
      applySession(validated);
      invalidatePhraseRenders(); stopPhraseAudition();
      writeLocalSession();
      setMessage("Session loaded. Playback is stopped.");
    } catch (error) {
      const reason = error instanceof SessionFileError || error instanceof SyntaxError
        ? "That file is not a supported Phosphor session."
        : "The session could not be loaded.";
      setMessage(`${reason} The current session was left unchanged.`);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
      setOpen(false);
    }
  };

  const study = (title: "Blue Hour" | "The Last Ferry" | "Shore Lights") => {
    if (!strings || !window.confirm(`Open ${title}? This replaces your current sound, note loop and gesture. Save a file first to keep them.`)) return;
    const document = title === "Shore Lights" ? shoreLights(strings) : title === "Blue Hour" ? blueHour(strings) : lastFerry(strings);
    document.output.volume = captureSession().output.volume;
    applySession(document);
    invalidatePhraseRenders();
    stopPhraseAudition();
    writeLocalSession();
    setMessage(title === "Shore Lights" ? "Shore Lights · Choose Play performance." : `${title} · String Machine. Choose Play with notes.`);
    setOpen(false);
  };

  const fresh = () => {
    if (!window.confirm("Start a new session? The current sound, note loop and gesture will be replaced.")) return;
    applySession(createFactorySession());
    invalidatePhraseRenders(); stopPhraseAudition();
    writeLocalSession();
    setMessage("New session. Playback is stopped.");
    setOpen(false);
  };

  return (
    <div className="relative" onPointerDown={(event) => event.stopPropagation()}>
      <Button
        variant="subtle"
        aria-expanded={open}
        aria-controls="session-menu"
        aria-label="Session"
        onClick={() => setOpen((value) => !value)}
      >
        Session
      </Button>
      {open ? (
        <div
          id="session-menu"
          className="absolute right-0 z-20 mt-1 flex w-56 flex-col gap-1 rounded-md bg-surface-2 p-2 shadow-border"
        >
          <Button variant="outline" aria-label="Save session file" disabled={writing} onClick={download}>{writing ? "Finish gesture to save" : "Save file"}</Button>
          <Button variant="outline" aria-label="Open session file" onClick={() => fileRef.current?.click()}>Open file</Button>
          {strings && <Button variant="outline" onClick={() => study("Blue Hour")}>Blue Hour · String Machine</Button>}
          {strings && <Button variant="outline" onClick={() => study("The Last Ferry")}>The Last Ferry · Twin LFOs</Button>}
          {strings && <Button variant="outline" onClick={() => study("Shore Lights")}>Shore Lights · Performance</Button>}
          <Button variant="subtle" aria-label="New session" onClick={fresh}>New</Button>
        </div>
      ) : null}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        aria-label="Choose session file"
        onChange={(event) => void openFile(event.currentTarget.files?.[0])}
      />
      <p id="session-status" className={message ? "mt-1 max-w-64 font-mono text-[11px] leading-snug text-muted" : "sr-only"} role="status">
        {message}
      </p>
    </div>
  );
}
