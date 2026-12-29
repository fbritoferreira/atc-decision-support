import { AIRPORTS } from "./airports";
import { ON_STRIP_NM } from "./rules";
import { airportEndGeometries, alongTrackToThresholdNm } from "./runway-geometry";
import type { SimState } from "./types";

/**
 * Where things are along each runway and its two approaches, for drawing. It
 * raises nothing and judges nothing: no mark is added, removed or changed by
 * a rule about what matters. It exists so the operator can watch a runway
 * fill and an arrival close on it before the occupancy rule has anything to
 * say, and can see how far the picture is from the point where that rule
 * would speak.
 *
 * Everything is a distance along the strip from its first-named end, in
 * nautical miles: zero to `lengthNm` is the runway, negative is the approach
 * to the first-named end, beyond `lengthNm` the approach to the other.
 *
 * It reads whatever the state carries, best source first. On the runway: the
 * surface contacts of a live or recorded picture, else flights at zero height
 * inside a surveyed strip. On final: the short-final contacts; else flights
 * in the final phase assigned to an end, placed from the airport's surveyed
 * thresholds or from the state's own strip. A runway with no geometry from
 * any of these is returned with `lengthNm` undefined and cannot be drawn.
 */
export type RunwayMark = {
  id: string;
  callsign: string;
  kind: "ground" | "over" | "final";
  alongNm: number;
  speedKts: number;
  /** 1 moving toward the second-named end, -1 toward the first, 0 neither or unknown. */
  direction: 1 | -1 | 0;
  /** Seconds to the threshold at present speed, arrivals only. */
  seconds?: number;
};

export type RunwayPicture = { lengthNm?: number; ends: [string, string?]; marks: RunwayMark[] };

/** How far out an arrival is drawn. The same 3 NM the short-final contacts use. */
export const FINAL_DRAWN_NM = 3;

type Reads = Pick<SimState, "runways" | "flights" | "surface" | "onFinal" | "runwayStrips" | "sectorId">;
type P = { x: number; y: number };

const secondsTo = (nm: number, kts: number) => (kts > 0 ? Math.round((nm / kts) * 3600) : undefined);

/** One picture per runway in `state.runways`, keyed by its id, in that order. */
export const runwayPictures = (state: Reads): Map<string, RunwayPicture> => {
  const airport = AIRPORTS[state.sectorId.slice(0, 4)];
  const surveyed = airport ? airportEndGeometries(airport) : [];
  const out = new Map<string, RunwayPicture>();
  for (const r of state.runways) {
    // A runway record is a strip ("13/31") on a live picture and may be one end ("27L") in a scenario.
    const ends = r.id.split("/") as [string, string?];
    const marks: RunwayMark[] = [];
    let lengthNm: number | undefined;

    for (const c of state.surface ?? [])
      // A contact reporting a height is in the air over the strip: lifting
      // off, flaring or going around. It is drawn, as a different mark,
      // because leaving it out would be this file deciding what matters.
      if (c.runwayId === r.id)
        marks.push({ id: c.id, callsign: c.callsign, kind: c.altitudeFt === undefined ? "ground" : "over", alongNm: c.alongNm, speedKts: c.speedKts, direction: c.direction });

    const first = surveyed.find((e) => e.runwayId === r.id && e.endLabel === ends[0]);
    const second = surveyed.find((e) => e.runwayId === r.id && e.endLabel === ends[1]);
    if (first && second) lengthNm = -alongTrackToThresholdNm(second.threshold, first);
    else if (state.surface || state.onFinal) lengthNm = r.lengthFt / 6076.12;

    if (state.onFinal) {
      for (const f of state.onFinal)
        if (f.runwayId === r.id)
          marks.push({
            id: f.id,
            callsign: f.callsign,
            kind: "final",
            alongNm: f.thresholdAlongNm - f.direction * f.toThresholdNm,
            speedKts: f.speedKts,
            direction: f.direction,
            seconds: secondsTo(f.toThresholdNm, f.speedKts),
          });
    } else if (first && second && lengthNm !== undefined) {
      // A recorded picture: ingest already attributed each arrival to an end.
      for (const f of state.flights) {
        if (f.phase !== "final" || f.altitudeFt <= 0) continue;
        // A script may give an arrival the strip ("15/33") and not an end. It
        // is then on final to the end it has not reached: the distance is
        // positive short of one threshold only.
        const end =
          f.assignedRunway === ends[0] ? first
          : f.assignedRunway === ends[1] ? second
          : f.assignedRunway === r.id ? [first, second].find((e) => alongTrackToThresholdNm(f.positionNm, e) > 0)
          : undefined;
        if (!end) continue;
        const toThresholdNm = alongTrackToThresholdNm(f.positionNm, end);
        if (toThresholdNm <= 0 || toThresholdNm > FINAL_DRAWN_NM) continue;
        marks.push({
          id: f.id,
          callsign: f.callsign,
          kind: "final",
          alongNm: end === first ? -toThresholdNm : lengthNm + toThresholdNm,
          speedKts: f.speedKts,
          direction: end === first ? 1 : -1,
          seconds: secondsTo(toThresholdNm, f.speedKts),
        });
      }
    }

    // A reconstruction's own strip. Its `b` is the first-named end: the
    // strips are built from records that list the higher-numbered end first.
    for (const [name, strip] of Object.entries(state.runwayStrips ?? {})) {
      if (name !== r.id && !ends.includes(name)) continue;
      const from: P = strip.b;
      const dx = strip.a.x - from.x;
      const dy = strip.a.y - from.y;
      const len = Math.hypot(dx, dy);
      lengthNm = len;
      for (const f of state.flights) {
        const px = f.positionNm.x - from.x;
        const py = f.positionNm.y - from.y;
        const along = (px * dx + py * dy) / len;
        const across = Math.abs(px * dy - py * dx) / len;
        const rad = (f.headingDeg * Math.PI) / 180;
        // North is minus y in this frame.
        const facing = (Math.sin(rad) * dx - Math.cos(rad) * dy) / len >= 0 ? 1 : -1;
        const overStrip = across <= ON_STRIP_NM && along >= -ON_STRIP_NM && along <= len + ON_STRIP_NM;
        // Low over the strip and not on it: past the threshold in the flare, or lifting off.
        if (overStrip && (f.altitudeFt === 0 || (f.altitudeFt < 200 && f.phase !== "enroute")))
          marks.push({ id: f.id, callsign: f.callsign, kind: f.altitudeFt === 0 ? "ground" : "over", alongNm: along, speedKts: f.speedKts, direction: f.speedKts >= 3 ? facing : 0 });
        else if (f.phase === "final" && f.altitudeFt > 0 && f.assignedRunway === name) {
          const toThresholdNm = facing > 0 ? -along : along - len;
          if (toThresholdNm > 0 && toThresholdNm <= FINAL_DRAWN_NM && across <= 0.5)
            marks.push({ id: f.id, callsign: f.callsign, kind: "final", alongNm: along, speedKts: f.speedKts, direction: facing, seconds: secondsTo(toThresholdNm, f.speedKts) });
        }
      }
    }
    out.set(r.id, { lengthNm, ends, marks: marks.sort((a, b) => a.alongNm - b.alongNm) });
  }
  return out;
};
