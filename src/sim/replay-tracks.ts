/**
 * Lead-up tracks for the accident replays: where each aircraft was in the
 * minutes before the moment a scenario encodes.
 *
 * A scenario's `build()` is a single instant, and it is what the tests and the
 * papers pin. Nothing here changes it. A track sits beside it and is used only
 * by the replay screen, which substitutes the track's positions, headings and
 * speeds into the scenario's flights and runs the same detectors on each frame.
 * Phases, runway assignments and weather stay as the scenario has them, so no
 * alert on the replay comes from a judgement made in this file about what an
 * aircraft "was doing".
 *
 * The rule for what goes in: a keyframe exists only where the accident report
 * fixes a time and a place, and each one cites the page. Between keyframes the
 * position is interpolated, linearly, or at constant acceleration from rest
 * for a take-off roll. Where the report is silent and a value had to be
 * assumed, the keyframe says so in `assumed`, and the replay screen prints it.
 */
import type { RunwayEnds } from "./runway-ends-data";
import type { ScenarioId } from "./scenarios";

type Keyframe = {
  /** Seconds relative to the moment the scenario encodes; negative is before. */
  t: number;
  /** Metres along the runway from `ends.he`, towards `ends.le`. */
  along: number;
  /** True heading held from this keyframe to the next. */
  headingDeg: number;
  /** How the aircraft gets from this keyframe to the next. */
  to?: "linear" | "accelerate-from-rest";
  /** What the report says here, and where. */
  source: string;
  /** Set when the report does not state this and it was assumed. */
  assumed?: string;
};

export type ReplayEvent = { t: number; who: string; text: string; source: string };

export type ReplayTrack = {
  icao: string;
  arp: { lat: number; lon: number };
  runwayId: string;
  /** The runway as the replay draws it. */
  ends: RunwayEnds;
  /** Printed on the replay screen: what the picture is and is not. */
  caveats: string[];
  flights: Record<string, Keyframe[]>;
  events: ReplayEvent[];
};

const M_PER_NM = 1852;

/** A point `metres` from `from` along the line towards `to`, in degrees. Flat-earth over a runway's length. */
const alongLine = (
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  metres: number,
) => {
  const k = Math.cos((from.lat * Math.PI) / 180);
  const dy = (to.lat - from.lat) * 60 * M_PER_NM;
  const dx = (to.lon - from.lon) * 60 * M_PER_NM * k;
  const len = Math.hypot(dx, dy);
  return {
    lat: from.lat + ((dy / len) * metres) / (60 * M_PER_NM),
    lon: from.lon + ((dx / len) * metres) / (60 * M_PER_NM * k),
  };
};

// Los Rodeos, 27 March 1977. Source: the Spanish accident report, English
// version with the Spanish authorities' errata, as held by SKYbrary
// (bookshelf item 313), 63 scanned pages; page numbers below are the printed
// ones. Times are GMT. The report's own time base is the Pan Am cockpit voice
// recorder, tied to GMT by the tower tape (p. 34).
//
// Zero is the impact. The report prints it as 17:06:50 (p. 5); four of its
// "seconds before impact" figures (pp. 42-44) each put it at 17:06:49.03, and
// that is the value used, since the keyframes are stated against it.
const IMPACT = 17 * 3600 + 6 * 60 + 49.03;
const at = (h: number, m: number, s: number) => h * 3600 + m * 60 + s - IMPACT;

// Today's surveyed runway ends (OurAirports, public domain, read 2026-12-16)
// are 3,166 m apart. The report gives the 1977 runway as 3,400 m (p. 19).
// Which end has since been shortened is not established here, so the strip is
// drawn 3,400 m long from today's runway 30 end along today's axis, and every
// along-runway position carries up to about 230 m of error from that choice.
const END_30 = { lat: 28.477697, lon: -16.326586 };
const END_12_TODAY = { lat: 28.487755, lon: -16.356909 };
const LENGTH_1977_M = 3400;
const END_12_1977 = alongLine(END_30, END_12_TODAY, LENGTH_1977_M);

// True bearings of the two directions along that axis.
const TOWARDS_30 = 110.7;
const TAKEOFF_30 = 290.7;

/** "to the PANAM wreckage was about 1,385 meters" from the runway 30 approach end (p. 25). */
const WRECKAGE_M = 1385;

const TENERIFE: ReplayTrack = {
  icao: "GCXO",
  arp: { lat: 28.482752, lon: -16.341707 },
  runwayId: "12/30",
  ends: { leLat: END_12_1977.lat, leLon: END_12_1977.lon, heLat: END_30.lat, heLon: END_30.lon },
  caveats: [
    "Positions are fixed only where the accident report fixes them, and interpolated between: steady taxi, then constant acceleration for the take-off roll.",
    "The report gives no taxi speeds and no distances for the taxiways; its position diagrams are appendices missing from the copy used.",
    "The runway is drawn at its 1977 length of 3,400 m on today's surveyed axis. Taxiways, aprons and terminal are today's, from OpenStreetMap, not the 1977 layout.",
    "The collision is placed where the report puts the Pan Am wreckage, 1,385 m from the runway 30 end. It notes the aircraft may have moved after impact.",
    "What the alert does here is a limit of the software, not a success: it is raised when the second aircraft enters the runway, 4 min 45 s before the collision, and stays the same through the four minutes in which both were taxiing as instructed. It does not change when the KLM begins its take-off roll.",
  ],
  flights: {
    "klm-4805": [
      {
        t: at(16, 59, 10.0),
        along: LENGTH_1977_M,
        headingDeg: TOWARDS_30,
        to: "linear",
        source: "p. 41: reports it is now on the runway",
        assumed: "placed at the runway 12 end; the report gives the time, not the point of entry",
      },
      {
        t: at(17, 5, 27.08),
        along: 0,
        headingDeg: TAKEOFF_30,
        to: "linear",
        source: "p. 42: completes the turn to face the take-off direction, at the approach end of runway 30",
      },
      {
        t: at(17, 6, 11.7),
        along: 0,
        headingDeg: TAKEOFF_30,
        to: "accelerate-from-rest",
        source: "p. 43: begins to move, 37.33 s before impact",
      },
      {
        t: 0,
        along: WRECKAGE_M,
        headingDeg: TAKEOFF_30,
        source: "p. 25: Pan Am wreckage about 1,385 m from the runway 30 approach end",
      },
    ],
    "paa-1736": [
      {
        t: at(17, 2, 3.6),
        along: LENGTH_1977_M,
        headingDeg: TOWARDS_30,
        to: "linear",
        source: "p. 49: asks the tower to confirm it should taxi down the runway",
        assumed: "placed at the runway 12 end at the time of that call; the report does not state when or where it entered",
      },
      {
        // Seen 9.5 s before impact on p. 46 and about 8.5 s on p. 57. The
        // later figure is used for the turn; when the turn began is not stated.
        t: -8.5,
        along: WRECKAGE_M + 60,
        headingDeg: TOWARDS_30 - 45,
        to: "linear",
        source: "p. 57: crew see the KLM about 8.5 s before impact and accelerate to leave the runway; p. 25: wreckage at about 45 degrees to the centreline",
        assumed: "heading set to the wreckage's 45 degrees from the moment of sighting; the report does not time the turn",
      },
      {
        t: 0,
        along: WRECKAGE_M,
        headingDeg: TOWARDS_30 - 45,
        source: "p. 25: Pan Am wreckage about 1,385 m from the runway 30 approach end",
      },
    ],
  },
  events: [
    { t: at(17, 2, 3.6), who: "Pan Am", text: "Asks the tower to confirm it should taxi down the runway.", source: "p. 49" },
    { t: at(17, 2, 8.4), who: "Tower", text: "Tells Pan Am to leave the runway at the third exit on its left.", source: "p. 49" },
    { t: at(17, 2, 55.6), who: "KLM", text: "Reports it has just passed taxiway C-4.", source: "p. 50" },
    { t: at(17, 4, 26.4), who: "Pan Am", text: "Crew identify the first exit, the ninety-degree one.", source: "pp. 53, 56" },
    { t: at(17, 5, 22.0), who: "Pan Am", text: "Crew identify the second exit.", source: "pp. 55, 57" },
    { t: at(17, 5, 27.08), who: "KLM", text: "Completes its turn at the end of the runway, facing the take-off direction.", source: "p. 42" },
    { t: at(17, 5, 44.6), who: "KLM", text: "Says it is ready for take-off and waiting for its route clearance.", source: "p. 3" },
    { t: at(17, 5, 53.41), who: "Tower", text: "Reads the route clearance. It is not a take-off clearance.", source: "p. 4" },
    { t: at(17, 6, 9.61), who: "KLM", text: "Reads the clearance back and adds that it is now at take-off.", source: "p. 4" },
    { t: at(17, 6, 11.7), who: "KLM", text: "Begins its take-off roll.", source: "p. 43" },
    { t: at(17, 6, 18.19), who: "Tower", text: "Tells KLM to stand by for take-off. A squeal on the frequency covers part of it.", source: "p. 4" },
    { t: at(17, 6, 23.6), who: "Pan Am", text: "Says it is still taxiing down the runway.", source: "p. 57" },
    { t: at(17, 6, 25.47), who: "Tower", text: "Asks Pan Am to report the runway clear.", source: "p. 4" },
    { t: at(17, 6, 29.59), who: "Pan Am", text: "Says it will report when clear.", source: "p. 4" },
    { t: at(17, 6, 43.49), who: "KLM", text: "First officer calls V1.", source: "p. 45" },
    { t: -8.5, who: "Pan Am", text: "Crew see the KLM and turn to leave the runway.", source: "pp. 46, 57" },
    { t: 0, who: "Both", text: "The aircraft collide.", source: "pp. 5, 25" },
  ],
};

export const REPLAY_TRACKS: Partial<Record<ScenarioId, ReplayTrack>> = {
  "incident-tenerife-1977": TENERIFE,
};

/**
 * Where a tracked aircraft is at time `t`: degrees, true heading and ground
 * speed in knots. Before its first keyframe it has not appeared and the
 * result is undefined; after its last it stays there.
 */
export const trackAt = (track: ReplayTrack, flightId: string, t: number) => {
  const keys = track.flights[flightId];
  if (!keys || t < keys[0].t) return undefined;
  let i = keys.length - 1;
  while (i > 0 && keys[i].t > t) i--;
  const a = keys[i];
  const b = keys[i + 1];
  let along = a.along;
  let speedMs = 0;
  if (!b && i > 0) {
    // At the last fix, the speed the previous leg ended with.
    const before = keys[i - 1];
    const v = Math.abs((a.along - before.along) / (a.t - before.t));
    speedMs = before.to === "accelerate-from-rest" ? 2 * v : v;
  }
  if (b) {
    const span = b.t - a.t;
    const f = (t - a.t) / span;
    const dist = b.along - a.along;
    if (a.to === "accelerate-from-rest") {
      along = a.along + dist * f * f;
      speedMs = Math.abs((2 * dist * f) / span);
    } else {
      along = a.along + dist * f;
      speedMs = Math.abs(dist / span);
    }
  }
  const he = { lat: track.ends.heLat, lon: track.ends.heLon };
  const le = { lat: track.ends.leLat, lon: track.ends.leLon };
  return { ...alongLine(he, le, along), headingDeg: a.headingDeg, speedKts: speedMs * 1.943844 };
};

/** First and last keyframe times across the track's aircraft. */
export const trackSpan = (track: ReplayTrack) => {
  const all = Object.values(track.flights).flat();
  return { start: Math.min(...all.map((k) => k.t)), end: Math.max(...all.map((k) => k.t)) };
};
