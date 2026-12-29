import { AIRPORTS } from "./airports";
import { heightAboveFieldFt, LANDED_HEIGHT_FT } from "./height-above-field";
import { ON_STRIP_NM, wakeMinimumNm } from "./rules";
import { airportEndGeometries, alongTrackToThresholdNm } from "./runway-geometry";
import type { Flight, SimState } from "./types";

/**
 * Each runway seen from the side: distance along its centreline across, and
 * height above the field up. It is the data for a drawing and raises nothing.
 * No aircraft is added, dropped or marked by a rule about what matters; the
 * only tests are whether an aircraft is on this runway's line at all.
 *
 * `alongNm` runs from the first-named threshold toward the second: negative
 * is the approach to the first-named end, beyond `lengthNm` the approach to
 * the other.
 */
export const PROFILE_REACH_NM = 6;
/** A three-degree path is 1,900 ft up at six miles; anything above this is not yet on an approach. */
export const PROFILE_CEILING_FT = 2500;
/** An aircraft no runway has been attributed to is on a lane only this close to its centreline. 500 ft. */
const UNASSIGNED_HALF_WIDTH_NM = 500 / 6076.12;
/**
 * One attributed to this runway is on its lane out to here; further off it is
 * still turning onto the line. 1,500 ft.
 * ponytail: parallels closer than this (San Francisco's are 750 ft apart) put
 * an aircraft lined up on the wrong one on both lanes; narrow it per airport
 * if that picture is needed.
 */
const ASSIGNED_HALF_WIDTH_NM = 1500 / 6076.12;
/** Within thirty degrees of the runway's line, either way along it. */
const ALIGNED_COS = Math.cos((30 * Math.PI) / 180);

export type ProfileMark = {
  id: string;
  callsign: string;
  aircraft?: string;
  /** Set for the two wake categories a tower names on the radio. */
  wake?: "heavy" | "super";
  alongNm: number;
  heightFt: number;
  onGround: boolean;
  speedKts: number;
  /** 1 moving toward the second-named end, -1 toward the first. */
  direction: 1 | -1;
  /** Earlier positions, oldest first, in the same two measures. */
  trail: { alongNm: number; heightFt: number }[];
  /** Seconds to the threshold it is flying toward, when it is short of it and airborne. */
  seconds?: number;
  /** The picture has aged past `seconds`: the figure is gone, and that is not the same as never having had one. */
  past?: true;
  /**
   * On or over this pavement pointing along neither direction of the runway:
   * crossing it, on a taxiway or on or over the runway that crosses here, or
   * stopped across it.
   * Its speed is not speed along this runway, and `direction` says nothing.
   */
  across?: true;
  /**
   * An `across` mark that the same report places moving along another runway:
   * that runway's name. It is at the intersection, and what it is doing is
   * known: 6 of the 100 "across" labels in the recordings were departures at
   * 48 to 144 kt passing the runway that crosses theirs.
   */
  alongOther?: string;
  /**
   * On or over this pavement with neither track nor heading in its report:
   * which way it points is not known. `direction` says nothing, and nothing
   * is worked out from it.
   */
  wayUnknown?: true;
};

/** A ground speed no taxiing aircraft holds on a runway: at or above it the aircraft is rolling. */
const ROLLING_KT = 40;
/**
 * Longer on the pavement than a crossing takes. In fifteen minutes of the
 * Kennedy archive of 20 April 2026, nine aircraft crossed 04L/22R, which
 * nothing took off from or landed on, and none was on it more than 15 s.
 */
const CROSSING_TAKES_S = 30;

/**
 * Whether a runway is being taken off from or landed on, as far as its lane
 * shows: something in the air on it or coming to it, something rolling along
 * it, or something pointed along it that has stayed on the pavement longer
 * than a crossing takes.
 * A drawn mark alone does not say so: most marks on an idle runway are
 * aircraft taxiing across it.
 *
 * `onSince` is the caller's memory of when each aircraft was first and last
 * seen on the ground on this runway, in the same seconds as `nowS`. It is
 * updated here.
 */
export type OnSince = Map<string, { since: number; last: number }>;
export const takingTraffic = (p: { id: string; marks: ProfileMark[]; inbound: unknown[] }, onSince: OnSince, nowS: number): boolean => {
  const here = new Set<string>();
  let used = p.inbound.length > 0;
  for (const m of p.marks) {
    if (!m.onGround) {
      // In the air over it and flying across is a landing on the runway that
      // crosses here: RPA3534 at O'Hare, landing 28R over the end of 04R/22L.
      if (!m.across && !m.wayUnknown) used = true;
      continue;
    }
    const key = `${p.id}|${m.id}`;
    here.add(key);
    const before = onSince.get(key);
    // A time ahead of now is a replay moved backwards, and a gap longer than a
    // crossing takes is a replay moved forwards past whatever the aircraft did
    // in between: either way, start again.
    const since = before === undefined || before.since > nowS || nowS - before.last > CROSSING_TAKES_S ? nowS : before.since;
    onSince.set(key, { since, last: nowS });
    // Rolling is fast and along the runway. An aircraft landing on the other
    // runway passes through the crossing fast too, ASA227 at 96 kt in the same
    // Kennedy archive, and is marked as crossing. Before that mark existed
    // this asked for two sightings instead, which changed one snapshot in the
    // four archives once the mark was there, and that one for the worse.
    // Longer on it than a crossing takes is lined up, and lined up is pointed
    // along it too.
    // One whose way is not known may be either. Fast, it is rolling if it was
    // on this runway at the sighting before as well: a crosser at that speed
    // is over the pavement for a second or two. Stopped, it is counted after
    // the thirty seconds like one lined up, since a runway wrongly taken as
    // idle loses its crosswind warning.
    const rolling = m.speedKts >= ROLLING_KT && (!m.wayUnknown || since < nowS);
    if (!m.across && (rolling || nowS - since >= CROSSING_TAKES_S)) used = true;
  }
  for (const key of onSince.keys()) if (key.startsWith(`${p.id}|`) && !here.has(key)) onSince.delete(key);
  return used;
};

/** Required spacing behind a leader for the arrival following it, as the wake table gives it. */
export type SpacingBand = { fromNm: number; toNm: number; leadId: string; trailId: string };

export type Crossing = {
  alongNm: number;
  otherId: string;
  traffic: { id: string; callsign: string; feet: number; seconds?: number; past?: true }[];
};
/** Longest time to a crossing at which an aircraft on the other runway is named there. */
const CROSSING_SHOWN_S = 60;

export type SurfaceGap = { aId: string; bId: string; fromNm: number; toNm: number; feet: number; closingKts?: number; seconds?: number; past?: true };

/** Neighbouring pairs on the runway itself. `marks` must be in order along the runway. */
export const surfaceGaps = (marks: readonly ProfileMark[], lengthNm: number): SurfaceGap[] => {
  const on = marks.filter((m) => (m.onGround || m.heightFt < 50) && m.alongNm >= 0 && m.alongNm <= lengthNm);
  return on.slice(1).map((b, i) => {
    const a = on[i];
    const gapNm = b.alongNm - a.alongNm;
    const alongKts = (m: ProfileMark) => (m.across || m.wayUnknown ? 0 : m.speedKts * m.direction);
    const closingKts = alongKts(a) - alongKts(b);
    const blind = (m: ProfileMark) => (m.wayUnknown || m.across) && m.speedKts >= 3;
    return {
      aId: a.id,
      bId: b.id,
      fromNm: a.alongNm,
      toNm: b.alongNm,
      feet: Math.round((gapNm * 6076.12) / 10) * 10,
      // Under 5 kt of closure is taxi noise, not a trend. And no rate at all
      // when either is moving and its speed along the runway is not known,
      // because it sent no heading or is pointed across: it was counted as
      // standing still along the runway, so the rate written was the other
      // aircraft's speed alone. At LaGuardia "closing 13 kt" was one aircraft's
      // own 13 kt behind another pointed across at 16. Moving is 3 kt, where
      // the lane draws it as moving. One standing still needs no heading.
      ...(!blind(a) && !blind(b) && closingKts >= 5 && { closingKts: Math.round(closingKts), seconds: Math.round((gapNm / closingKts) * 3600) }),
    };
  });
};

export type RunwayProfile = {
  id: string;
  ends: [string, string];
  lengthNm: number;
  marks: ProfileMark[];
  bands: SpacingBand[];
  /**
   * Arrivals that ingest fits to this runway and that are not on its line
   * yet, soonest first, three at most for each end: `end` 0 lands the
   * first-named end, 1 the other. The fit is from heading and position, not
   * from a clearance: of 33 aircraft so named in the seven recordings, 3
   * changed runway while named, and none lined up on a runway it had not
   * been named for.
   */
  inbound: { id: string; callsign: string; etaMin: number; end: 0 | 1 }[];
  /**
   * The distance between neighbours that are both on the runway surface, and
   * how fast it is shrinking where it is. A measurement of every such pair,
   * drawn whether or not any rule has something to say about it.
   */
  gaps: SurfaceGap[];
  /**
   * Where another runway crosses this one, and what is on that runway's
   * surface or within a minute of the crossing. The other lane draws those
   * aircraft in full; here they are named at the point they would pass.
   */
  crossings: Crossing[];
  /**
   * The observed wind resolved on this runway, when there is an observation:
   * knots blowing from the first-named end toward the second (negative the
   * other way), and knots across.
   */
  wind?: { alongKts: number; crossKts: number; crossGustKts?: number };
};

/**
 * A lane's seconds as they stand `ageS` after its snapshot. Every "seconds"
 * on a lane is distance over speed at the snapshot, and a live snapshot is on
 * screen for twenty seconds: "22 s to the threshold" read eighteen seconds
 * later is a figure for an aircraft four seconds out. Taking the age off adds
 * no assumption; it is the same sum read at the present moment. Nothing is
 * moved: a mark stays where its last position put it.
 */
export const agedBy = (p: RunwayProfile, ageS: number): RunwayProfile => {
  if (!(ageS > 0)) return p;
  // Past its time the figure goes, and is not held at zero: an arrival 22 s
  // out in a picture 40 s old read "0 s" for 18 s with its mark still short
  // of the threshold. Where it is by then the picture does not say.
  // It is marked `past`, because with no seconds a crossing aircraft is
  // written by its distance and the forty-second tick goes to the next
  // arrival: both read as findings, and the distance is the snapshot's.
  const later = <T extends { seconds?: number; past?: true }>(x: T): T =>
    x.seconds === undefined ? x : x.seconds - ageS < 0 ? { ...x, seconds: undefined, past: true } : { ...x, seconds: Math.round(x.seconds - ageS) };
  return { ...p, marks: p.marks.map(later), gaps: p.gaps.map(later), crossings: p.crossings.map((c) => ({ ...c, traffic: c.traffic.map(later) })) };
};

type Reads = Pick<SimState, "runways" | "flights" | "surface" | "trails" | "sectorId" | "fieldElevationFt" | "weather" | "runwayStrips" | "live" | "weatherObservedFor">;
type P = { x: number; y: number };

/** "24L" seen from the other end is "06R". */
export const reciprocalEnd = (end: string) => {
  const m = /^(\d{1,2})([LRC]?)$/.exec(end);
  if (!m) return "";
  const n = ((Number(m[1]) + 17) % 36) + 1;
  return `${String(n).padStart(2, "0")}${{ L: "R", R: "L", C: "C", "": "" }[m[2] as "L" | "R" | "C" | ""]}`;
};
const circular = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * True when every aircraft named is in the picture and more than `nm` from
 * the field. The tower screen reads it to keep a warning on a pair that far
 * out from being put into words.
 */
export const whollyBeyondNm = (flights: readonly Flight[], ids: readonly string[], nm: number): boolean =>
  ids.length > 0 &&
  ids.every((id) => {
    const f = flights.find((g) => g.id === id);
    return f !== undefined && Math.hypot(f.positionNm.x, f.positionNm.y) > nm;
  });

// A scripted reconstruction gives heights above its own ground already.
const elevationOf = (state: Reads): number =>
  state.fieldElevationFt ?? (state.live ? AIRPORTS[state.sectorId.slice(0, 4)]?.elevationFt : 0) ?? 0;
const heightOver = (state: Reads) => {
  const elevation = elevationOf(state);
  return (altFt: number) =>
    Math.max(
      0,
      state.weather.altimeterHpa === undefined || !state.live
        ? altFt - elevation
        : heightAboveFieldFt(altFt, elevation, state.weather.altimeterHpa),
    );
};

/**
 * Aircraft off the ground, close in and low, that no lane draws: `onLane`
 * holds the ids the lanes draw. A lane shows an aircraft once ingest fits it
 * to a runway, and one turning between two approaches is fitted to neither.
 * In the Washington recording that was JIA5342 from 60 s to 20 s before the
 * collision, at 800 ft down to 450 ft above the field. In the seven recordings 31 of 574
 * snapshots have one such aircraft and none has two.
 */
export const LOW_OFF_LANE = { withinNm: 3, underFt: 1500 };
export const lowOffLane = (state: Reads, onLane: ReadonlySet<string>): { id: string; callsign: string; heightFt: number; nm: number }[] => {
  const height = heightOver(state);
  return state.flights.flatMap((f) => {
    const nm = Math.hypot(f.positionNm.x, f.positionNm.y);
    const heightFt = height(f.altitudeFt);
    return onLane.has(f.id) || nm > LOW_OFF_LANE.withinNm || heightFt > LOW_OFF_LANE.underFt || heightFt <= LANDED_HEIGHT_FT
      ? []
      : [{ id: f.id, callsign: f.callsign, heightFt, nm }];
  });
};

/** How far past a runway end an aircraft rolling along the centreline is still drawn on that runway. 1,500 ft. */
const RAN_OFF_NM = 1500 / 6076.12;

export const runwayProfiles = (state: Reads): RunwayProfile[] => {
  const airport = AIRPORTS[state.sectorId.slice(0, 4)];
  const surveyed = airport ? airportEndGeometries(airport) : [];
  const elevation = elevationOf(state);
  const height = heightOver(state);
  // The feed calls an aircraft airborne from early in its take-off roll and
  // until late in its landing one. At or under the landed height it is drawn
  // on the runway, which is how the rules read it. The altimeter setting has
  // to be known: without it a pressure altitude is good to a few hundred feet.
  const landed = (altFt: number) =>
    state.live === true &&
    state.weather.altimeterHpa !== undefined &&
    heightAboveFieldFt(altFt, elevation, state.weather.altimeterHpa) <= LANDED_HEIGHT_FT;
  const byId = new Map(state.flights.map((f) => [f.id, f] as const));
  const lines = new Map<string, { origin: P; course: P }>();

  const profiles = state.runways.flatMap((r) => {
    const named = r.id.split("/");
    let ends: [string, string] = [named[0], named[1] ?? reciprocalEnd(named[0])];
    // The lane's line: where the first-named threshold is, which way the
    // second lies, and how far. Surveyed ends where the airport has them,
    // else the reconstruction's own strip, whose `b` is the first-named end.
    let origin: P;
    let course: P;
    let lengthNm: number;
    const first = surveyed.find((e) => e.runwayId === r.id && e.endLabel === ends[0]);
    const second = surveyed.find((e) => e.runwayId === r.id && e.endLabel === ends[1]);
    const strip = Object.entries(state.runwayStrips ?? {}).find(([name]) => name === r.id || named.includes(name))?.[1];
    if (first && second) {
      origin = first.threshold;
      course = first.course;
      lengthNm = -alongTrackToThresholdNm(second.threshold, first);
    } else if (strip) {
      origin = strip.b;
      lengthNm = Math.hypot(strip.a.x - strip.b.x, strip.a.y - strip.b.y);
      course = { x: (strip.a.x - strip.b.x) / lengthNm, y: (strip.a.y - strip.b.y) / lengthNm };
      // Which end sits at the origin is read off the line itself: a runway
      // is numbered for the heading flown along it from that threshold.
      const headingDeg = ((Math.atan2(course.x, -course.y) * 180) / Math.PI + 360) % 360;
      const off = (end: string) => circular(Number.parseInt(end, 10) * 10, headingDeg);
      if (off(ends[1]) < off(ends[0])) ends = [ends[1], ends[0]];
    } else return [];
    // A runway with both ends in one place has no line to draw along, and every
    // position on its lane would come out as not-a-number.
    if (!(lengthNm > 0)) return [];
    lines.set(r.id, { origin, course });
    const along = (pos: P) => (pos.x - origin.x) * course.x + (pos.y - origin.y) * course.y;
    const across = (pos: P) => Math.abs((pos.x - origin.x) * course.y - (pos.y - origin.y) * course.x);
    const inReach = (a: number) => a >= -PROFILE_REACH_NM && a <= lengthNm + PROFILE_REACH_NM;
    const marks: ProfileMark[] = [];
    const seen = new Set<string>();

    for (const f of state.flights) {
      const mine = f.assignedRunway !== undefined && (f.assignedRunway === r.id || named.includes(f.assignedRunway));
      const a = along(f.positionNm);
      const off = across(f.positionNm);
      if (!inReach(a)) continue;
      const rad = (f.headingDeg * Math.PI) / 180;
      // North is minus y in this frame; `course` points from the first-named end to the second.
      const alongCourse = Math.sin(rad) * course.x - Math.cos(rad) * course.y;
      // Live ingest admits only airborne aircraft as flights; a script puts them on the ground at zero.
      const onGround = !state.live && f.altitudeFt <= 0;
      // Where it is decides the lane, ahead of which runway it was given:
      // an aircraft lined up on the wrong runway belongs on the one it is on.
      if (onGround) {
        // Past an end, still on the centreline, pointed along it and at
        // rolling speed: it has run off the pavement, and the lane is where
        // it was last. Lexington's last frame had the aircraft at 127 kt
        // beyond the end of 26 and the lane for 26 empty.
        // ponytail: 1,500 ft is a choice, not a surveyed overrun area.
        const offEnd = a < -ON_STRIP_NM || a > lengthNm + ON_STRIP_NM;
        const ranOff = f.speedKts >= ROLLING_KT && Math.abs(alongCourse) >= ALIGNED_COS && a > -RAN_OFF_NM && a < lengthNm + RAN_OFF_NM;
        if (off > ON_STRIP_NM || (offEnd && !ranOff)) continue;
      } else if (mine) {
        if (off > ASSIGNED_HALF_WIDTH_NM) continue;
      } else if (off > UNASSIGNED_HALF_WIDTH_NM || Math.abs(alongCourse) < ALIGNED_COS) continue;
      const h = height(f.altitudeFt);
      if (h > PROFILE_CEILING_FT) continue;
      const direction = alongCourse >= 0 ? 1 : -1;
      const toThresholdNm = direction === 1 ? -a : a - lengthNm;
      seen.add(f.id);
      marks.push({
        id: f.id,
        callsign: f.callsign,
        aircraft: f.aircraft,
        wake: f.wake === "heavy" || f.wake === "super" ? f.wake : undefined,
        alongNm: a,
        heightFt: h,
        onGround: onGround || (landed(f.altitudeFt) && off <= ON_STRIP_NM && a >= 0 && a <= lengthNm),
        speedKts: f.speedKts,
        direction,
        // Only the part of the trail that is on this lane: one that began outside it would run off the drawing.
        trail: (state.trails[f.id] ?? [])
          .slice(-6)
          .map((p) => ({ alongNm: along(p), heightFt: height(p.alt) }))
          .filter((p) => inReach(p.alongNm)),
        seconds: toThresholdNm > 0 && f.speedKts > 0 ? Math.round((toThresholdNm / f.speedKts) * 3600) : undefined,
      });
    }
    // Surface contacts are not flights: ingest admits an aircraft as a flight
    // only once it is airborne.
    for (const c of state.surface ?? []) {
      if (c.runwayId !== r.id || seen.has(c.id)) continue;
      marks.push({
        id: c.id,
        callsign: c.callsign,
        alongNm: c.alongNm,
        heightFt: c.altitudeFt === undefined ? 0 : height(c.altitudeFt),
        onGround: c.altitudeFt === undefined || landed(c.altitudeFt),
        speedKts: c.speedKts,
        direction: c.direction === -1 ? -1 : 1,
        trail: [],
        // "Neither" used to be read as "toward the second-named end". Over the
        // seven recordings that made 97 marks of aircraft pointed along
        // neither direction into aircraft rolling along the runway, 4 of them
        // at 40 kt or more, and from those 80 of the 482 crossing entries and
        // 1 of the 10 closing gaps: at Washington a departure on 01 passing
        // the intersection at 144 kt was "on 15/33, 7 s" from 04/22. (Another
        // 62 marks, 23 at 40 kt or more, had no heading at all: see below.)
        // Stopped ones too: seen live at Kennedy on 28 December with 33 kt
        // across 13L/31R, where an aircraft holding on that runway pointed
        // 239 degrees, 106 off its course, counted as lined up after thirty
        // seconds and turned the lane red for a runway nothing was using.
        ...(c.direction === 0 && !c.noHeading && { across: true as const }),
        ...(c.direction === 0 && !c.noHeading && { alongOther: state.surface?.find((o) => o.id === c.id && o.runwayId !== r.id && o.direction !== 0)?.runwayId }),
        // With neither track nor heading the report does not say which way it
        // points. It used to be drawn pointing at the second-named end, and
        // at 40 kt counted as rolling that way.
        ...(c.noHeading && { wayUnknown: true as const }),
      });
    }

    // Behind each arrival, the spacing the wake table asks of the one
    // following it to the same end. Drawn whether or not it is being kept.
    const bands: SpacingBand[] = [];
    for (const direction of [1, -1] as const) {
      const arriving = marks
        .filter((m) => m.direction === direction && m.seconds !== undefined && byId.get(m.id)?.type === "arrival")
        .sort((p, q) => (direction === 1 ? q.alongNm - p.alongNm : p.alongNm - q.alongNm));
      for (let i = 0; i + 1 < arriving.length; i++) {
        const lead = arriving[i];
        const trail = arriving[i + 1];
        const min = wakeMinimumNm(byId.get(lead.id) as Flight, byId.get(trail.id) as Flight);
        if (min === null) continue;
        bands.push({ fromNm: lead.alongNm, toNm: lead.alongNm - direction * min, leadId: lead.id, trailId: trail.id });
      }
    }
    const inbound = ([0, 1] as const).flatMap((end) =>
      state.flights
        .filter((f) => f.type === "arrival" && f.assignedRunway === ends[end] && !seen.has(f.id) && (f.phase === "approach" || f.phase === "final"))
        .sort((p, q) => p.etaMin - q.etaMin)
        .slice(0, 3)
        .map((f) => ({ id: f.id, callsign: f.callsign, etaMin: f.etaMin, end })),
    );
    // METAR wind is the true direction it blows from; the lane's course is true as well.
    let wind: RunwayProfile["wind"];
    if (state.weatherObservedFor !== undefined && state.weather.windKts > 0) {
      const courseRad = Math.atan2(course.x, -course.y);
      const fromRad = (state.weather.windDirDeg * Math.PI) / 180;
      wind = {
        alongKts: -state.weather.windKts * Math.cos(fromRad - courseRad),
        crossKts: Math.abs(state.weather.windKts * Math.sin(fromRad - courseRad)),
        crossGustKts:
          state.weather.gustsKts > state.weather.windKts ? Math.abs(state.weather.gustsKts * Math.sin(fromRad - courseRad)) : undefined,
      };
    }
    marks.sort((p, q) => p.alongNm - q.alongNm);
    return [{ id: r.id, ends, lengthNm, marks, bands, inbound, gaps: surfaceGaps(marks, lengthNm), crossings: [] as Crossing[], wind }];
  });

  for (const p of profiles)
    for (const q of profiles) {
      if (p === q) continue;
      const l1 = lines.get(p.id) as { origin: P; course: P };
      const l2 = lines.get(q.id) as { origin: P; course: P };
      const cross = l1.course.x * l2.course.y - l1.course.y * l2.course.x;
      // Under about six degrees apart the two are parallels, and their lines meet nowhere near the field.
      if (Math.abs(cross) < 0.1) continue;
      const d = { x: l2.origin.x - l1.origin.x, y: l2.origin.y - l1.origin.y };
      const t = (d.x * l2.course.y - d.y * l2.course.x) / cross;
      const u = (d.x * l1.course.y - d.y * l1.course.x) / cross;
      if (t < 0 || t > p.lengthNm || u < 0 || u > q.lengthNm) continue;
      const traffic = q.marks.flatMap((m) => {
        // One crossing the other runway is not coming along it, and one drawn
        // on this lane already is not named on it a second time.
        if (m.across || p.marks.some((own) => own.id === m.id)) return [];
        // Way not known: on the other runway and this far from the crossing,
        // and no more is said. Coming or going would be a guess.
        if (m.wayUnknown)
          return (m.onGround || m.heightFt < 50) && m.alongNm >= 0 && m.alongNm <= q.lengthNm
            ? [{ id: m.id, callsign: m.callsign, feet: Math.round((Math.abs(u - m.alongNm) * 6076.12) / 10) * 10, seconds: undefined }]
            : [];
        const toGo = (u - m.alongNm) * m.direction;
        const seconds = toGo > 0 && m.speedKts >= 5 ? Math.round((toGo / m.speedKts) * 3600) : undefined;
        const onSurface = (m.onGround || m.heightFt < 50) && m.alongNm >= 0 && m.alongNm <= q.lengthNm;
        // Past the crossing and moving away, it has no more to do with this runway.
        if (toGo < 0 && m.speedKts >= 5) return [];
        if (!(onSurface || (seconds !== undefined && seconds <= CROSSING_SHOWN_S))) return [];
        // A time is given only inside the horizon. One on the runway at taxi
        // speed is minutes from the crossing by division and seconds from it
        // once it rolls, so beyond the horizon it gets its distance alone.
        return [{ id: m.id, callsign: m.callsign, feet: Math.round((Math.abs(u - m.alongNm) * 6076.12) / 10) * 10, seconds: seconds !== undefined && seconds <= CROSSING_SHOWN_S ? seconds : undefined }];
      });
      p.crossings.push({ alongNm: t, otherId: q.id, traffic: traffic.sort((a, b) => (a.seconds ?? 1e9) - (b.seconds ?? 1e9) || a.feet - b.feet).slice(0, 2) });
    }
  return profiles;
};
