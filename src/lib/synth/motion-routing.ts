import { clampMotionValue } from "./motion";
import { DRIVE_SAFE_MAX_AMOUNT } from "./drive";
import { cutoffFromHz, DEFAULT_RESONANCE, MAX_RESONANCE, MIN_RESONANCE } from "./filter";

export type MotionNumericRoute = Readonly<{ enabled: boolean; from: number; to: number }>;
export type MotionRoutes = Readonly<{
  cycle: Readonly<{ enabled: boolean; inverted: boolean }>;
  cutoff: MotionNumericRoute;
  resonance: MotionNumericRoute;
  driveAmount: MotionNumericRoute;
  chorusMix: MotionNumericRoute;
  spaceMix: MotionNumericRoute;
}>;
export type MotionRouteId = keyof MotionRoutes;
export type MotionNumericRouteId = Exclude<MotionRouteId, "cycle">;
export type MotionRouteEndpoint = "from" | "to";

export const DEFAULT_MOTION_ROUTES: MotionRoutes = {
  cycle: { enabled: true, inverted: false },
  cutoff: { enabled: false, from: cutoffFromHz(450), to: cutoffFromHz(4200) },
  resonance: { enabled: false, from: DEFAULT_RESONANCE, to: 5 },
  driveAmount: { enabled: false, from: 0, to: 0.25 },
  chorusMix: { enabled: false, from: 0, to: 0.35 },
  spaceMix: { enabled: false, from: 0.15, to: 0.55 },
};

export function motionRouteFloor(route: MotionNumericRouteId): number {
  return route === "resonance" ? MIN_RESONANCE : 0;
}

export function motionRouteLimit(route: MotionNumericRouteId): number {
  if (route === "resonance") return MAX_RESONANCE;
  return route === "driveAmount" ? DRIVE_SAFE_MAX_AMOUNT : 1;
}

export function clampMotionEndpoint(route: MotionNumericRouteId, value: number): number {
  return Math.min(motionRouteLimit(route), Math.max(motionRouteFloor(route), Number.isFinite(value) ? value : 0));
}

export function mapMotionRoute(route: MotionNumericRouteId, range: MotionNumericRoute, value: number): number {
  const from = clampMotionEndpoint(route, range.from);
  const to = clampMotionEndpoint(route, range.to);
  const u = clampMotionValue(value);
  return u === 1 ? to : from + u * (to - from);
}

export function hasPlayableMotionRoute(routes: MotionRoutes, cycleAvailable: boolean): boolean {
  return (routes.cycle.enabled && cycleAvailable) || routes.cutoff.enabled ||
    routes.resonance.enabled || routes.driveAmount.enabled ||
    routes.chorusMix.enabled || routes.spaceMix.enabled;
}
