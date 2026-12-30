import type { Alert, SimState, TrailPoint } from "#/sim/types";

export type RecordedFile = {
  step: number;
  base: Omit<SimState, "flights" | "alerts" | "trails">;
  /** `silent` names the aircraft in a frame that the recording does not hear again: see scripts/replay-archive.mjs. */
  frames: { flights: SimState["flights"]; alerts: Alert[]; surface?: SimState["surface"]; silent?: string[]; heard?: string[] }[];
};

const TRAIL_FRAMES = 12;

/** The trail each aircraft has flown over the last minute of frames. */
export const trailsAt = (frames: { flights: SimState["flights"] }[], i: number) => {
  const trails: Record<string, TrailPoint[]> = {};
  for (const f of frames[i].flights) {
    trails[f.id] = frames
      .slice(Math.max(0, i - TRAIL_FRAMES), i + 1)
      .flatMap((fr) => fr.flights.filter((g) => g.id === f.id))
      .map((g) => ({ x: g.positionNm.x, y: g.positionNm.y, alt: g.altitudeFt, track: g.headingDeg }));
  }
  return trails;
};

/** A recorded file as the frames the screen draws. The frames are drawn as written. */
export const recordedFrames = (recorded: RecordedFile): SimState[] => {
  // An aircraft past the end of its recorded track is not drawn flying on.
  const frames = recorded.frames.map((fr) =>
    fr.silent
      ? { ...fr, flights: fr.flights.filter((f) => !fr.silent?.includes(f.id)), surface: fr.surface?.filter((c) => !fr.silent?.includes(c.id)) }
      : fr,
  );
  return frames.map((fr, i) => ({
    ...recorded.base,
    flights: fr.flights,
    alerts: fr.alerts,
    surface: fr.surface,
    // A file written before the builder recorded it has no list, and the screen then falls back to what is drawn.
    heard: fr.heard && [...fr.flights.map((f) => f.id), ...(fr.surface ?? []).map((c) => c.id), ...fr.heard],
    trails: trailsAt(frames, i),
    speed: 0,
  }));
};
