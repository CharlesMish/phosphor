import React from "react";
import ReactDOM from "react-dom/client";
import { PhosphorApp } from "@/components/synth/phosphor-app";
import { TreatmentProvider } from "@/lib/presentation/treatment";
import { blueHour } from "@/lib/synth/blue-hour";
import { factoryEntries } from "@/presets/factory";
import { applySession, restoreLocalSession } from "@/lib/synth/session-apply";
import "@/styles.css";
import "@/control-cabinet.css";

const restored = restoreLocalSession();
// The standalone listening copy can open on a study. Normal builds and
// returning players always retain the usual startup behaviour.
if (import.meta.env.VITE_PHOSPHOR_STUDY === "blue-hour" && (restored === "empty" || restored === "unavailable")) {
  const strings = factoryEntries().find(e => e.id === "favorites:string-machine");
  if (strings) applySession(blueHour(strings.sound));
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <TreatmentProvider>
      <PhosphorApp />
    </TreatmentProvider>
  </React.StrictMode>,
);
