import { useState } from "react";
import { cutoffFromHz, cutoffHz, MIN_HZ, MAX_HZ, MIN_RESONANCE, MAX_RESONANCE } from "@/lib/synth/filter";
import {
  motionRouteLimit,
  type MotionNumericRoute,
  type MotionNumericRouteId,
  type MotionRouteEndpoint,
  type MotionRouteId,
} from "@/lib/synth/motion-routing";
import { useSynthStore } from "@/lib/synth/store";
import { cn } from "@/lib/utils";

function Endpoint({
  route,
  endpoint,
  value,
  label,
}: {
  route: MotionNumericRouteId;
  endpoint: MotionRouteEndpoint;
  value: number;
  label: string;
}) {
  const setEndpoint = useSynthStore((s) => s.setMotionRouteEndpoint);
  const hz = route === "cutoff";
  const db = route === "resonance";
  const units = hz ? "Hz" : db ? "dB" : "%";
  const display = hz ? Math.round(cutoffHz(value)) : db ? Number(value.toFixed(1)) : Math.round(value * 100);
  // Keep partial input (particularly a minus sign or the first digit of a
  // frequency) local until commit. Revert an empty edit to the saved value.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex items-center gap-1">
      <span className="sr-only">{label} ({units})</span>
      <input
        type="number"
        min={hz ? MIN_HZ : db ? MIN_RESONANCE : 0}
        max={hz ? MAX_HZ : db ? MAX_RESONANCE : motionRouteLimit(route) * 100}
        step={db ? 0.1 : 1}
        value={draft ?? display}
        onChange={e => setDraft(e.currentTarget.value)}
        onKeyDown={e => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setDraft(null);
        }}
        onBlur={e => {
          const n = e.currentTarget.valueAsNumber;
          if (draft !== null && Number.isFinite(n)) {
            setEndpoint(route, endpoint, hz ? cutoffFromHz(Math.round(n)) : db ? Math.round(n * 10) / 10 : n / 100);
          }
          setDraft(null);
        }}
        className={cn("h-9 rounded bg-surface-2 px-1 text-right font-mono text-xs tabular-nums text-fg shadow-border outline-none focus-visible:ring-2 focus-visible:ring-focus/50 disabled:opacity-75",
          hz ? "w-[4.5rem]" : "w-14")}
      />
      <span className="text-xs text-muted" aria-hidden>{units}</span>
    </label>
  );
}

function RouteToggle({
  route,
  checked,
  label,
}: {
  route: MotionRouteId;
  checked: boolean;
  label: string;
}) {
  const setEnabled = useSynthStore((s) => s.setMotionRouteEnabled);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => setEnabled(route, !checked)}
      className="flex min-w-20 items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus/50"
    >
      <span
        aria-hidden
        className={cn(
          "grid size-4 shrink-0 place-items-center rounded-sm border text-xs leading-none",
          checked
            ? "border-active bg-active text-active-ink"
            : "border-faint text-transparent",
        )}
      >
        ✓
      </span>
      <span
        className={cn(
          "font-mono text-xs uppercase tracking-[0.14em]",
          checked ? "text-active" : "text-faint",
        )}
      >
        {label}
      </span>
    </button>
  );
}

function NumericRouteRow({
  id,
  label,
  route,
}: {
  id: MotionNumericRouteId;
  label: string;
  route: MotionNumericRoute;
}) {
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-md bg-surface px-2 py-0.5 shadow-border">
      <RouteToggle route={id} checked={route.enabled} label={label} />
      <div className="ml-auto flex items-center gap-1 font-mono text-xs text-faint">
        <Endpoint
          route={id}
          endpoint="from"
          value={route.from}
          label={`${label} Motion from`}
        />
        <span aria-hidden>→</span>
        <Endpoint
          route={id}
          endpoint="to"
          value={route.to}
          label={`${label} Motion to`}
        />
      </div>
    </div>
  );
}

export function MotionRoutes() {
  const routes = useSynthStore((s) => s.motionRoutes);
  const playing = useSynthStore((s) => s.motionPlaying);
  const cycleAvailable = useSynthStore((s) => Boolean(s.slotA && s.slotB));

  return (
    <fieldset
      disabled={playing}
      className="min-w-0"
      aria-label="Motion routes"
    >
      <div className="mb-1 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.16em] text-faint">
        <span>Destinations</span>
        <span className="text-muted">One shared shape</span>
      </div>
      <div className="grid gap-1 sm:grid-cols-2">
        <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-md bg-surface px-2 py-0.5 shadow-border">
          <RouteToggle
            route="cycle"
            checked={routes.cycle.enabled}
            label="Cycle A/B"
          />
          <span className="ml-auto font-mono text-xs uppercase tracking-[0.12em] text-muted">
            {cycleAvailable
              ? routes.cycle.inverted
                ? "B → A"
                : "A → B"
              : "Needs A+B"}
          </span>
        </div>
        <NumericRouteRow id="driveAmount" label="Drive amount" route={routes.driveAmount} />
        <NumericRouteRow id="cutoff" label="Cutoff" route={routes.cutoff} />
        <NumericRouteRow id="resonance" label="Resonance" route={routes.resonance} />
        <NumericRouteRow
          id="chorusMix"
          label="Chorus wet"
          route={routes.chorusMix}
        />
        <NumericRouteRow
          id="spaceMix"
          label="Space wet"
          route={routes.spaceMix}
        />
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted">Ranges run from the bottom of the drawing to the top. Reverse a pair to move in the opposite direction. Drive is capped at 25%. Moving an automated control stops Motion.</p>
    </fieldset>
  );
}
