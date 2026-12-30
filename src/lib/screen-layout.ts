import { useSyncExternalStore } from "react";

/**
 * What a viewer may change about the lane screen, kept in this browser.
 *
 * The line of words under the lanes is not here on purpose: it is where a
 * warning is written, and a layout that could hide it would be a way to miss
 * one. Alert colours are not here either (FAA-HF-STD-010A 5.15.1).
 */
export type ScreenLayout = {
  /** The column on the left: title, replay picker and the key to the marks. */
  side: boolean;
  /** The plan view beside the lanes. */
  plan: boolean;
  /** The small plot of every pair's distance apart, under the plan view. */
  plot: boolean;
  /** The rows of alerts over time under a replay. The play controls stay. */
  timeline: boolean;
  /** Widths, as a share of the screen. */
  sidePct: number;
  planPct: number;
  /** Grey background for a tower in daylight; black otherwise. */
  day: boolean;
  /** The first-visit chooser has been answered. */
  seen: boolean;
};

export const DEFAULT_LAYOUT: ScreenLayout = { side: true, plan: true, plot: true, timeline: true, sidePct: 27, planPct: 30, day: false, seen: false };

export const STARTING_LAYOUTS: { name: string; what: string; layout: Partial<ScreenLayout> }[] = [
  { name: "Guided", what: "Everything, with the key to the marks beside the picture. For a first look.", layout: { side: true, plan: true, plot: true, timeline: true, sidePct: 27, planPct: 30 } },
  { name: "Tower wall", what: "Lanes and plan view only. The largest lettering.", layout: { side: false, plan: true, plot: false, timeline: false, planPct: 28 } },
  { name: "Lanes only", what: "One runway per row and the words under them. Nothing else.", layout: { side: false, plan: false, plot: false, timeline: false } },
  { name: "Plan first", what: "Half the screen is the plan view, with the pair plot under it.", layout: { side: false, plan: true, plot: true, timeline: true, planPct: 50 } },
];

const KEY = "screen-layout";
const listeners = new Set<() => void>();
let cached: ScreenLayout | undefined;

export const readScreenLayout = (): ScreenLayout => {
  if (cached) return cached;
  let stored: Partial<ScreenLayout> = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<ScreenLayout>;
  } catch {
    // Private mode, or a value someone edited by hand: the default screen.
  }
  cached = { ...DEFAULT_LAYOUT, ...stored };
  return cached;
};

export const setScreenLayout = (patch: Partial<ScreenLayout>) => {
  const clamp = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, v)));
  const next = { ...readScreenLayout(), ...patch };
  cached = { ...next, sidePct: clamp(next.sidePct, 15, 40), planPct: clamp(next.planPct, 15, 60) };
  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // Not saved; the screen still changes for this visit.
  }
  for (const l of listeners) l();
};

export const useScreenLayout = (): ScreenLayout =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readScreenLayout,
    () => DEFAULT_LAYOUT,
  );
