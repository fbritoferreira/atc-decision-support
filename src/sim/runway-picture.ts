import { ON_STRIP_NM } from "./rules";
import type { SimState } from "./types";

/**
 * What is on each runway and what is about to be. It raises nothing. It
 * exists so the operator can watch a runway fill and an arrival close on it
 * before the occupancy rule has anything to say: that rule is silent until an
 * arrival is under 40 s from a threshold with an aircraft standing beyond it,
 * and an arrival behind a departure lined up is routine well before then.
 *
 * `closing` marks the one pairing worth the eye: an arrival on final to a
 * runway that has an aircraft on it. It is a statement about the picture and
 * not a judgement; most such pairings resolve when the departure rolls.
 *
 * It reads whatever the state carries, best source first. On the runway: the
 * surface contacts of a live or recorded picture, else flights at zero height
 * inside a surveyed strip. On final: the short-final contacts, which measure
 * to the threshold and so give seconds; else flights in the final phase
 * assigned to the runway, whose only time is the estimate to the field, given
 * in minutes because it is not a time to the threshold.
 */
export type RunwayPicture = {
  on: { id: string; callsign: string; speedKts: number }[];
  final: { id: string; callsign: string; landing: string; toThresholdNm?: number; seconds?: number; etaMin?: number }[];
  closing: boolean;
};

type Reads = Pick<SimState, "runways" | "flights" | "surface" | "onFinal" | "runwayStrips">;

/** One picture per runway in `state.runways`, keyed by its id, in that order. */
export const runwayPictures = (state: Reads): Map<string, RunwayPicture> => {
  const out = new Map<string, RunwayPicture>();
  for (const r of state.runways) {
    // A runway record is a strip ("13/31") on a live picture and one end ("27L") in a scenario.
    const ends = r.id.split("/");
    const on: RunwayPicture["on"] = [];
    // Airborne contacts over the strip are left out: a go-around or a
    // departure past rotation is not on the runway.
    for (const c of state.surface ?? [])
      if (c.runwayId === r.id && c.altitudeFt === undefined)
        on.push({ id: c.id, callsign: c.callsign, speedKts: c.speedKts });
    for (const [name, strip] of Object.entries(state.runwayStrips ?? {})) {
      if (name !== r.id && !ends.includes(name)) continue;
      const dx = strip.b.x - strip.a.x;
      const dy = strip.b.y - strip.a.y;
      const length = Math.hypot(dx, dy);
      for (const f of state.flights) {
        const px = f.positionNm.x - strip.a.x;
        const py = f.positionNm.y - strip.a.y;
        const along = (px * dx + py * dy) / length;
        const across = Math.abs(px * dy - py * dx) / length;
        if (f.altitudeFt === 0 && across <= ON_STRIP_NM && along >= -ON_STRIP_NM && along <= length + ON_STRIP_NM)
          on.push({ id: f.id, callsign: f.callsign, speedKts: f.speedKts });
      }
    }
    const final: RunwayPicture["final"] = state.onFinal
      ? state.onFinal
          .filter((f) => f.runwayId === r.id)
          .map((f) => ({
            id: f.id,
            callsign: f.callsign,
            landing: ends[f.direction === 1 ? 0 : 1] ?? r.id,
            toThresholdNm: f.toThresholdNm,
            seconds: f.speedKts > 0 ? Math.round((f.toThresholdNm / f.speedKts) * 3600) : undefined,
          }))
          .sort((a, b) => a.toThresholdNm - b.toThresholdNm)
      : state.flights
          .filter((f) => f.phase === "final" && f.altitudeFt > 0 && !!f.assignedRunway && ends.includes(f.assignedRunway))
          .map((f) => ({ id: f.id, callsign: f.callsign, landing: f.assignedRunway as string, etaMin: f.etaMin }))
          .sort((a, b) => a.etaMin - b.etaMin);
    out.set(r.id, { on, final, closing: on.length > 0 && final.length > 0 });
  }
  return out;
};
