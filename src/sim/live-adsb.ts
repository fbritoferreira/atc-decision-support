import { type Airport, latLonToLocalNm } from "./airports";
import { inferRunway } from "./runway-infer";
import {
  airportEndGeometries,
  alongTrackToThresholdNm,
  crossTrackToEndNm,
} from "./runway-geometry";
import { wakeFromType } from "./wake-lookup";
import type { FinalContact, Flight, SurfaceContact } from "./types";

type AdsbRecord = {
  hex: string;
  flight?: string;
  r?: string;
  t?: string;
  type?: string;
  lat?: number;
  lon?: number;
  alt_baro?: number | "ground";
  gs?: number;
  track?: number;
  mag_heading?: number;
  true_heading?: number;
  squawk?: string;
  dst?: number;
  dir?: number;
  emergency?: string;
  /** Seconds since this position was received. */
  seen_pos?: number;
};

type AdsbResponse = { ac?: AdsbRecord[] };

const RANGE_NM = 40;
const RADIANS = Math.PI / 180;

/**
 * Exported for the phase-vocabulary guard in the test suite. Live ingest can
 * only ever produce a subset of the nine declared phases, and several
 * detectors gate on phases outside that subset; see
 * docs/phase-vocabulary-audit.md. The guard fails if this function starts
 * producing a phase the audit did not account for.
 */
export const phaseFromAlt = (altFt: number, gs: number, dst: number): Flight["phase"] => {
  if (altFt === 0 && gs < 30) return "queued";
  if (altFt === 0 && gs >= 30) return "taxi-out";
  if (altFt < 2000 && dst < 5) return "final";
  if (altFt < 6000 && dst < 20) return "approach";
  if (altFt > 25000) return "enroute";
  return "approach";
};

const bearingFromArp = (
  lat: number,
  lon: number,
  arp: { lat: number; lon: number },
): number => {
  const phi1 = arp.lat * RADIANS;
  const phi2 = lat * RADIANS;
  const dLambda = (lon - arp.lon) * RADIANS;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const brng = Math.atan2(y, x) * (180 / Math.PI);
  return (brng + 360) % 360;
};

/**
 * The aircraft's ground track in TRUE degrees, or undefined when the record
 * carries neither field.
 *
 * Order matters and used to be backwards. The expression here was
 * `rec.mag_heading ?? rec.track ?? 0`, wrong on three counts at once.
 * `mag_heading` is magnetic where every comparison downstream is true, so it is
 * out by the local variation, up to about fourteen degrees against gates of
 * twenty and thirty. It is also the aircraft's HEADING, where the nose points,
 * while `track` is where the aircraft is going, so the two differ by drift as
 * well. And `?? 0` handed a record carrying neither field a heading of due
 * north rather than treating it as having none, which was then compared against
 * runway courses like any measured value.
 *
 * Returning undefined rather than a number is the point: absence is
 * representable now, and the two callers that classify by geometry decline a
 * contact they cannot orient instead of guessing north for it. Measured against
 * adsb.lol on 2026-08-29, mag_heading is rare but real: absent at KATL and
 * KORD, one record of 62 at KJFK, two of 22 at KDFW, and one aircraft carrying
 * both read track 180.0 against mag_heading 174.4.
 */
const trueTrackOf = (rec: AdsbRecord): number | undefined => rec.track ?? rec.mag_heading;

// The `?? 0` on lat and lon in these two classifiers cannot fire. Both are
// called only from adsbToFlight, which rejects a record with either missing
// before it gets here, so the fallback exists to satisfy the optional fields on
// AdsbRecord rather than to handle a case. Stated because it reads as the
// opposite: a reader meets `rec.lat ?? 0` and reasonably concludes that a
// positionless record is given a bearing computed from the Gulf of Guinea, and
// then either trusts an attribution that never happens or removes a line the
// compiler needs. Checked 2026-09-01 by following the call sites.
/** Track within this of the bearing to (or from) the field admits a contact. */
const ADMIT_GATE_DEG = 60;
/** Runway attribution, and the class hold, apply inside this distance. */
const ATTRIBUTION_RANGE_NM = 12;

const isArrival = (
  rec: AdsbRecord,
  distNm: number,
  arp: { lat: number; lon: number },
  gateDeg = ADMIT_GATE_DEG,
): boolean => {
  const alt = typeof rec.alt_baro === "number" ? rec.alt_baro : 0;
  const heading = trueTrackOf(rec);
  if (heading === undefined) return false;
  const bearingToAirport = (bearingFromArp(rec.lat ?? 0, rec.lon ?? 0, arp) + 180) % 360;
  const headingDelta = Math.min(
    Math.abs(heading - bearingToAirport),
    360 - Math.abs(heading - bearingToAirport),
  );
  const descending = alt > 0 && alt < 12000 && distNm < 30;
  const headingToward = headingDelta < gateDeg;
  return descending && headingToward;
};

const isDeparture = (
  rec: AdsbRecord,
  distNm: number,
  arp: { lat: number; lon: number },
  gateDeg = ADMIT_GATE_DEG,
): boolean => {
  const alt = typeof rec.alt_baro === "number" ? rec.alt_baro : 0;
  const climbing = alt > 0 && alt < 10000;
  const close = distNm < 25;
  const heading = trueTrackOf(rec);
  if (heading === undefined) return false;
  const bearingFromAirport = bearingFromArp(rec.lat ?? 0, rec.lon ?? 0, arp);
  const headingDelta = Math.min(
    Math.abs(heading - bearingFromAirport),
    360 - Math.abs(heading - bearingFromAirport),
  );
  const headingAway = headingDelta < gateDeg;
  return climbing && close && headingAway;
};

/**
 * Positions the feed no longer vouches for, and radar tracks it cannot name.
 *
 * Every record carries `seen_pos`, the age of its position, and the feed goes
 * on serving a record for up to a minute after the last position arrived.
 * Until 2026-12-24 only the surface contacts were aged out; an airborne
 * record was drawn where it had last been heard, so the picture could keep an
 * aircraft frozen on final while the traffic behind it moved.
 *
 * Measured on 288 polls at eight airports through the production pipeline:
 * 123 of 7,841 admitted aircraft (1.6 per cent) had a position older than
 * 15 s. 102 of the 123 were arrivals, and 57 were below 1,500 ft inside 5 NM
 * of the field, where receivers lose them. 74 of 1,008 alerts (7.3 per cent)
 * involved one; I had predicted under 5 per cent. With those records removed
 * the same polls raised 935 alerts: warnings 455 to 418, advisories 483 to
 * 447, and all 7 criticals stayed. At 140 kt, 15 s is 0.6 NM.
 *
 * So a record older than `POSITION_MAX_AGE_S` is dropped, named or not. The
 * cost: an aircraft with patchy reception leaves the picture and comes back
 * (27 of the 83 late aircraft were late in more than one poll), and on return
 * it is classified afresh, without the hold in `heldClass`.
 *
 * The archive replay passes its own limit, because it advances each position
 * along its track to the replay time before serving it.
 *
 * Radar tracks the feed cannot name.
 *
 * The feed carries radar tracks rebroadcast by ground stations (TIS-B). When
 * the station cannot tie a radar track to an aircraft's own broadcast, the
 * track arrives under a temporary address written with a leading "~" and no
 * callsign. Two things go wrong with these, and both were admitted as traffic.
 *
 * The first is one aircraft reported twice: the "~" track sits next to the
 * aircraft's own record, and the proximity rule pairs the aircraft with
 * itself. Seen live at Atlanta on 2026-12-24: a warning between a Korean Air
 * arrival and a "~" track 0.01 to 0.09 NM from it at the same height.
 *
 * The second is a track that has stopped updating. The feed keeps repeating
 * its last position for up to a minute while `seen_pos` climbs: the same
 * height, speed, track and distance were served at 9 s and again at 45 s. The
 * aircraft is no longer there, and the age limit above removes it.
 *
 * A "~" record is also dropped when an addressed record is at the same height
 * within `SHADOW_NM` of it. The position allowance grows with the gap between
 * the two position ages, because the aircraft keeps moving while the radar
 * copy waits. Speed and track are not compared: the radar's own estimate of
 * them is too rough, and copies 0.15 NM from their aircraft at the same
 * height were measured 48 kt and 133 degrees away from it.
 *
 * A fresh "~" track with no addressed aircraft on top of it is kept. It is an
 * aircraft the feed cannot name, and hiding it would hide real conflicts.
 *
 * Measured over 40 minutes at eight airports, 63,863 track samples: 171 were
 * "~" tracks (0.27 per cent), and 71 of those were older than 15 s.
 *
 * ponytail: an unnamed aircraft inside 0.2 NM and 200 ft of a named one is
 * dropped as its copy. By then the two are closer than any alert could help
 * with, and the pair was visible on the way in. Compare over several polls
 * before dropping if that case ever matters.
 */
export const POSITION_MAX_AGE_S = 15;
const SHADOW_NM = 0.2;
const SHADOW_ALT_FT = 200;
/** Height allowance per second of age gap: 3,000 ft per minute. */
const SHADOW_FT_PER_S = 50;

const isShadowOf = (shadow: AdsbRecord, named: AdsbRecord): boolean => {
  if (shadow.lat === undefined || shadow.lon === undefined) return false;
  if (named.lat === undefined || named.lon === undefined) return false;
  if (typeof shadow.alt_baro !== "number" || typeof named.alt_baro !== "number") return false;
  const lagS = Math.abs((shadow.seen_pos ?? 0) - (named.seen_pos ?? 0));
  if (Math.abs(shadow.alt_baro - named.alt_baro) > SHADOW_ALT_FT + SHADOW_FT_PER_S * lagS) return false;
  const { x, y } = latLonToLocalNm(shadow.lat, shadow.lon, { lat: named.lat, lon: named.lon });
  return Math.hypot(x, y) <= SHADOW_NM + ((named.gs ?? 0) * lagS) / 3600;
};

export const currentRecords = (
  records: readonly AdsbRecord[],
  maxAgeS = POSITION_MAX_AGE_S,
): AdsbRecord[] => {
  const current = records.filter((r) => (r.seen_pos ?? 0) <= maxAgeS);
  const named = current.filter((r) => !r.hex.startsWith("~"));
  return current.filter((r) => !r.hex.startsWith("~") || !named.some((n) => isShadowOf(r, n)));
};

/**
 * A contact already in the picture keeps its class through a turn near the
 * field.
 *
 * `isArrival` and `isDeparture` each need the track within sixty degrees of
 * the bearing to or from the field, so a contact whose track sits further off
 * than that is neither, and `adsbToFlight` returned null for it. Stateless,
 * that is a defensible way to leave out overflights. Applied every poll to an
 * aircraft the picture already holds, it removes an arrival from every
 * detector while it flies across the field's bearing, which is what an
 * aircraft does on a base leg and through an overshoot of its final course.
 *
 * Found by replaying archived ADS-B of the 20 April 2026 event at Kennedy
 * through this pipeline. The aircraft that flew through its 31L course toward
 * the 31R traffic was dropped for fourteen seconds, from 18:32:39 to 18:32:52
 * UTC, while the pair closed from 2.1 NM to 1.0 NM.
 *
 * The first repair, on 2026-12-15, held any known contact for as long as it
 * stayed airborne inside its class's altitude and distance limits, and that
 * was too wide. Measured the same day on twenty minutes of Kennedy traffic,
 * it kept passing light aircraft that had once pointed at the field: the
 * picture grew from a median of 21 aircraft to 27, proximity alerts from 38
 * to 48, and a third pair reached critical. So the hold has two bounds now.
 * It applies inside the radius where runway attribution starts, which is
 * where arrivals manoeuvre onto final, and only while the track is within
 * ninety degrees of the bearing, which is to say while the aircraft is still
 * getting closer to the field (or, for a departure, further from it). On the
 * same twenty minutes that is a median of 23 aircraft, 39 proximity alerts
 * and the original two criticals, and the Kennedy aircraft is still held.
 *
 * Not covered: a circling approach, which flies away from the field for part
 * of the manoeuvre and is dropped for that part.
 */
const HELD_GATE_DEG = 90;

const heldClass = (
  rec: AdsbRecord,
  distNm: number,
  arp: { lat: number; lon: number },
  previous: Flight["type"] | undefined,
): Flight["type"] | undefined => {
  if (distNm >= ATTRIBUTION_RANGE_NM) return undefined;
  if (previous === "arrival") return isArrival(rec, distNm, arp, HELD_GATE_DEG) ? "arrival" : undefined;
  if (previous === "departure") return isDeparture(rec, distNm, arp, HELD_GATE_DEG) ? "departure" : undefined;
  return undefined;
};

const adsbToFlight = (
  rec: AdsbRecord,
  airport: Airport,
  previous?: Flight["type"],
  /** The runway this contact had in the previous picture, when it was a departure there. */
  leftFrom?: string,
): Flight | null => {
  if (rec.lat === undefined || rec.lon === undefined) return null;
  if (typeof rec.alt_baro !== "number" && rec.alt_baro !== "ground") return null;
  // Distance from the field, declined rather than defaulted. This read
  // `rec.dst ?? 0` until 2026-08-31, the same fabrication shape the heading
  // resolution carried until 2026-08-30 and worse where it bit: zero means AT
  // the field, so a record with no distance passed every distance gate and
  // phaseFromAlt read it as "final" below 2,000 ft.
  //
  // Measured before changing, against adsb.lol across all fourteen registry
  // airports: 1,181 records carried `dst` and none omitted it. The only caller
  // queries the radius endpoint /v2/lat/{lat}/lon/{lon}/dist/{range}, which
  // reports a distance per aircraft because that is what a radius query is
  // for, so this branch is unreachable on that path rather than merely
  // believed to be, and declining costs nothing measured.
  //
  // The measurement also ruled out the repair that looked better. lat and lon
  // are required two lines above and airports.ts exports distanceNm, so the
  // distance is derivable and a computed value could replace the field
  // outright, declining no contact. It should not. distanceNm is
  // equirectangular, exact at the reference point and drifting with range, and
  // against the provider's own dst the residual reached 0.154 NM at the 40 NM
  // query radius, 0.4 per cent. Small, and not small enough: over the 672
  // records of the second sample it changed the answer to one of the 4,032
  // gate comparisons, because twenty-four of those contacts sat within 0.2 NM
  // of one of the six distance gates this file applies. A fabrication that
  // fires zero times is a better trade than a projection error that fires
  // once.
  const distNm = rec.dst;
  if (distNm === undefined) return null;
  if (distNm > RANGE_NM) return null;

  const admitted = isArrival(rec, distNm, airport.arp)
    ? "arrival"
    : isDeparture(rec, distNm, airport.arp)
      ? "departure"
      : heldClass(rec, distNm, airport.arp, previous);
  if (admitted === undefined) return null;
  const arrival = admitted === "arrival";
  const departure = admitted === "departure";

  const alt = typeof rec.alt_baro === "number" ? rec.alt_baro : 0;
  const gs = rec.gs ?? 0;
  // Reached only for a contact isArrival or isDeparture accepted, and both
  // now decline a record with no track, so this is defined by construction.
  // Kept as a guard rather than an assertion so a future caller cannot
  // reintroduce the fabricated north silently.
  const heading = trueTrackOf(rec);
  if (heading === undefined) return null;
  const pos = latLonToLocalNm(rec.lat, rec.lon, airport.arp);
  const callsign = (rec.flight ?? rec.r ?? rec.hex).trim();
  const aircraft = rec.t ?? "UNKN";
  const wake = wakeFromType(rec.t);
  const phase = arrival ? phaseFromAlt(alt, gs, distNm) : alt === 0 ? "queued" : "departed";
  // ETA is dst/gs, and a near-stationary contact (helicopter, ground return
  // with residual speed) makes it degenerate: hundreds of minutes that then
  // poison the ingest EMA and can drag a smoothed ETA far above the
  // synthesised fuel figure, tripping fuel criticals the live pipeline is
  // supposed to be unable to produce (19 were measured in one KLAX window).
  // 40 NM at 120 kts is 20 minutes; 60 caps every plausible arrival while
  // clipping the degenerate tail.
  const ETA_CAP_MIN = 60;
  const etaMin = arrival && gs > 0 ? Math.min(ETA_CAP_MIN, Math.max(0, (distNm / gs) * 60)) : 0;
  // Departures are attributed too, within 12 NM, by running the same centreline
  // geometry backwards. Until 2026-08-26 only arrivals were, which left the
  // departure population with no runway and therefore no way to triage the
  // departure-versus-departure proximity pairs the blind-spot fix exposed
  // (docs/departure-fix-cost.md).
  //
  // AIRBORNE departures only, and the exclusion of ground ones is deliberate
  // rather than incidental. Attributing a departure still on the roll made the
  // runway-identity doctrine fire a false critical, measured at KBOS: that
  // doctrine compares the aircraft's heading against the registry's MAGNETIC
  // runway heading, while attribution compares against the TRUE course derived
  // from the threshold coordinates, and Boston's registry heading is about nine
  // degrees off its coordinate-derived course. An aircraft correctly lined up
  // on 04L was therefore 24 degrees from its "assigned" heading against a
  // 20-degree tolerance, and was reported as rolling on the wrong runway.
  //
  // The scope this fix keeps is the one the attribution was built for: airborne
  // proximity triage. Ground departures gain nothing from a runway label here,
  // and giving them one requires first making the identity doctrine compare
  // like with like, which is a data-model change to carry true courses on the
  // runway record. See docs/departure-attribution-identity.md.
  const attributable = arrival || phase === "departed";
  // A departure keeps the runway it was first given. Inferred afresh from each
  // position, the label followed the aircraft's turn after take-off onto
  // whichever runway's line it happened to be crossing: in the Atlanta
  // recording of 2026-12-28, six departures changed runway in the air, one of
  // them twice (27R, then 27L, then 28).
  // ponytail: the label is carried by the previous picture, so a departure
  // missing from one snapshot is inferred afresh in the next; two of that
  // recording's eleven still change runway that way. A per-aircraft memory in
  // the reducer would close it.
  const assignedRunway =
    attributable && distNm < ATTRIBUTION_RANGE_NM
      ? ((departure ? leftFrom : undefined) ?? inferRunway(heading, alt, airport.runways, airportEndGeometries(airport), pos, departure))
      : undefined;

  return {
    id: rec.hex,
    callsign,
    type: arrival ? "arrival" : "departure",
    aircraft,
    wake,
    origin: arrival ? "----" : airport.icao,
    destination: arrival ? airport.icao : "----",
    phase,
    altitudeFt: alt,
    speedKts: gs,
    headingDeg: heading,
    positionNm: pos,
    assignedRunway,
    fuelMin: arrival ? Math.max(30, etaMin + 60) : 240,
    etaMin,
    squawk: rec.squawk ?? "----",
  };
};

/** A runway is 150 ft wide at most of these fields; 100 ft each side allows for position error. */
const SURFACE_HALF_WIDTH_NM = 100 / 6076.12;
/** Track within this of a runway's course counts as moving along it. */
const SURFACE_COURSE_GATE_DEG = 20;
/**
 * The most a magnetic heading is taken to differ from a true one. The vendored
 * declinations run from -13.95 to 14.97 over the 45 airports here.
 * ponytail: one number, not the airport's own declination; converting the
 * heading with MAGNETIC_DECLINATION_DEG is the upgrade, and wants costing on
 * recorded traffic first.
 */
const MAX_VARIATION_DEG = 20;
/**
 * A position older than this is not placed on a runway. A taxiing aircraft
 * leaves the rectangle in a few seconds, and an old position would hold it
 * there. Costed on two archive days at three fields with this limit at 30 s
 * and no speed limit on the aircraft ahead: 330 pairs, against 2 at 10 s and
 * taxi speed.
 */
const SURFACE_MAX_AGE_S = 10;

/** The runways this record's position lies on: none, one, or two at an intersection. */
export const surfaceContactsOf = (rec: AdsbRecord, airport: Airport): SurfaceContact[] => {
  if (rec.lat === undefined || rec.lon === undefined) return [];
  if (typeof rec.alt_baro !== "number" && rec.alt_baro !== "ground") return [];
  if ((rec.seen_pos ?? 0) > SURFACE_MAX_AGE_S) return [];
  const pos = latLonToLocalNm(rec.lat, rec.lon, airport.arp);
  // Heading stands in for track on the ground, and only here. One live
  // response around Kennedy on 2026-12-16 held 57 aircraft on the ground:
  // 4 carried a track and 54 a true heading, including all 12 moving at
  // 10 kt or more. An aircraft rolling along a runway points where it goes.
  const track = rec.track ?? rec.true_heading ?? rec.mag_heading;
  const off = (courseDeg: number) =>
    track === undefined ? 180 : Math.abs(((track - courseDeg + 540) % 360) - 180);
  const ends = airportEndGeometries(airport);
  const out: SurfaceContact[] = [];
  for (const first of ends) {
    if (first.endLabel !== first.runwayId.split("/")[0]) continue;
    const second = ends.find((e) => e.runwayId === first.runwayId && e !== first);
    if (!second || crossTrackToEndNm(pos, first) > SURFACE_HALF_WIDTH_NM) continue;
    const alongNm = -alongTrackToThresholdNm(pos, first);
    if (alongNm < 0 || alongNm > -alongTrackToThresholdNm(second.threshold, first)) continue;
    const direction = off(first.trueCourseDeg) < SURFACE_COURSE_GATE_DEG ? 1 : off(second.trueCourseDeg) < SURFACE_COURSE_GATE_DEG ? -1 : 0;
    // "Along neither" from a magnetic heading alone is not a finding when it
    // is near the gate: the courses are true and variation reaches 13 degrees
    // at New York. It is reported as not known, like no heading at all. Well
    // off both ends it is a finding whatever the variation: 90 degrees off
    // magnetic is at least 70 off true.
    const onlyMagnetic = rec.track === undefined && rec.true_heading === undefined;
    const nearGate = Math.min(off(first.trueCourseDeg), off(second.trueCourseDeg)) < SURFACE_COURSE_GATE_DEG + MAX_VARIATION_DEG;
    out.push({
      id: rec.hex,
      callsign: (rec.flight ?? rec.r ?? rec.hex).trim(),
      runwayId: first.runwayId,
      alongNm,
      speedKts: rec.gs ?? 0,
      direction,
      ...((track === undefined || (direction === 0 && onlyMagnetic && nearGate)) && { noHeading: true as const }),
      altitudeFt: rec.alt_baro === "ground" ? undefined : rec.alt_baro,
    });
  }
  return out;
};

/** How far out an arrival is read as on short final to a runway. */
const FINAL_MAX_NM = 3;
/** Above this over the field an aircraft on the centreline is not about to land on it. */
const FINAL_MAX_HEIGHT_FT = 1500;
/** Below this an aircraft over the centreline is not a landing aeroplane. */
const FINAL_MIN_KTS = 90;

/**
 * The runway ends this record is on short final to. The gates are the ones
 * the rule that reads these was costed with on six archive days, and they are
 * narrow on purpose: 100 ft of the centreline keeps an arrival to a parallel
 * runway off this one.
 */
export const finalContactsOf = (rec: AdsbRecord, airport: Airport): FinalContact[] => {
  if (rec.lat === undefined || rec.lon === undefined || typeof rec.alt_baro !== "number") return [];
  if ((rec.seen_pos ?? 0) > SURFACE_MAX_AGE_S || rec.track === undefined) return [];
  if (rec.alt_baro >= airport.elevationFt + FINAL_MAX_HEIGHT_FT || (rec.gs ?? 0) < FINAL_MIN_KTS) return [];
  const pos = latLonToLocalNm(rec.lat, rec.lon, airport.arp);
  const track = rec.track;
  const ends = airportEndGeometries(airport);
  return ends.flatMap((end) => {
    const toThresholdNm = alongTrackToThresholdNm(pos, end);
    const first = ends.find((e) => e.runwayId === end.runwayId && e.endLabel === end.runwayId.split("/")[0]);
    if (
      !first ||
      crossTrackToEndNm(pos, end) > SURFACE_HALF_WIDTH_NM ||
      toThresholdNm <= 0 ||
      toThresholdNm > FINAL_MAX_NM ||
      Math.abs(((track - end.trueCourseDeg + 540) % 360) - 180) >= SURFACE_COURSE_GATE_DEG
    )
      return [];
    return [
      {
        id: rec.hex,
        callsign: (rec.flight ?? rec.r ?? rec.hex).trim(),
        runwayId: end.runwayId,
        direction: end === first ? 1 : -1,
        thresholdAlongNm: end === first ? 0 : -alongTrackToThresholdNm(end.threshold, first),
        toThresholdNm,
        speedKts: rec.gs ?? 0,
      } as const,
    ];
  });
};

export type LiveTrafficResult = {
  /** Contacts classified as arrivals or departures for this airport. */
  flights: Flight[];
  /** Raw ADS-B contacts inside RANGE_NM, before arrival/departure classification. */
  contacts: number;
  /** Every contact on a runway, classified or not. */
  surface: SurfaceContact[];
  /** Every airborne contact on short final to a runway. */
  onFinal: FinalContact[];
  /** The address of every contact whose position is fresh enough to place it on a runway or off one, classified or not. */
  heard: string[];
  /**
   * Seconds since the edge proxy fetched this picture from the upstream feed,
   * from its `x-proxy-age` header, or undefined when that header is absent
   * or unparseable. Not the age of the HTTP round trip: the
   * proxy serves a cached copy for 15 seconds and a stale one for up to five
   * minutes while adsb.lol refuses, so these can differ by minutes.
   */
  ageSeconds: number | undefined;
  /** The proxy served this after an upstream refusal (`x-proxy-stale`). */
  stale: boolean;
};

/**
 * As `fetchLiveTraffic`, but also reports how many raw contacts the feed
 * returned. The gap between `contacts` and `flights.length` is the share of
 * nearby traffic the heuristic classifier cannot attribute to this airport
 * (overflights, and traffic belonging to other fields in shared airspace);
 * those contacts are never seen by the detector population. Used by
 * `scripts/fp-analysis.mjs` to quantify ingest coverage.
 */
export const fetchLiveTrafficDetailed = async (
  airport: Airport,
  /**
   * The flights of the previous picture. A contact among them keeps its class
   * through a turn; see `heldClass`. Omitted, every contact is classified from
   * this response alone, which is what a first poll does.
   */
  previous: readonly Flight[] = [],
  /** Oldest position admitted, in seconds. Only the archive replay overrides it. */
  maxAgeS = POSITION_MAX_AGE_S,
): Promise<LiveTrafficResult> => {
  const url = `/api/adsb/v2/lat/${airport.arp.lat}/lon/${airport.arp.lon}/dist/${RANGE_NM}`;
  const res = await fetch(url);
  // Status only: the caller decides which upstream served this, and an
  // earlier revision hardcoding one name hid a ten-hour mirror outage.
  if (!res.ok) throw new Error(`ADS-B upstream ${res.status}`);
  const data: AdsbResponse = await res.json();
  const records = currentRecords(data.ac ?? [], maxAgeS);
  const flights: Flight[] = [];
  const before = new Map(previous.map((f) => [f.id, f]));
  for (const rec of records) {
    const was = before.get(rec.hex);
    const f = adsbToFlight(rec, airport, was?.type, was?.type === "departure" ? was.assignedRunway : undefined);
    if (f) flights.push(f);
  }
  // The proxy has always set these two headers and nothing has ever read them.
  // Its own comment said "the client surfaces the marker", and the client did
  // not: the operator surface timed its "updated Ns ago" from the moment the
  // response arrived, so a five-minute-old sky served during an upstream
  // refusal was labelled current. Reading them here makes that number describe
  // the traffic picture rather than the round trip.
  // Strictly, and undefined when it cannot be read. `Number(h ?? 0) || 0`
  // turned both a missing header and an unparseable one into zero, which is
  // the claim "fetched just now" and is exactly the defect described above
  // reappearing through the parse rather than through the timing. The proxy
  // always sets this, so the absent case means the response did not come from
  // the proxy, and the honest answer then is that the age is unknown rather
  // than nothing.
  const rawAge = res.headers.get("x-proxy-age");
  const parsedAge = rawAge === null ? Number.NaN : Number(rawAge);
  const ageSeconds = Number.isFinite(parsedAge) ? parsedAge : undefined;
  return {
    flights,
    contacts: records.length,
    surface: records.flatMap((rec) => surfaceContactsOf(rec, airport)),
    onFinal: records.flatMap((rec) => finalContactsOf(rec, airport)),
    // Held to the age a runway contact is held to. At the picture's own
    // limit, an aircraft on a runway whose position was eleven seconds old
    // was heard and on no list, and the screen took it to have left: in the
    // LaGuardia recording of 2025 both aircraft went from the runway's lane
    // for the ten seconds before the take-off roll.
    heard: records.filter((rec) => rec.lat !== undefined && rec.lon !== undefined && (rec.seen_pos ?? 0) <= SURFACE_MAX_AGE_S).map((rec) => rec.hex),
    ageSeconds,
    stale: res.headers.get("x-proxy-stale") === "true",
  };
};

export const fetchLiveTraffic = async (airport: Airport): Promise<Flight[]> =>
  (await fetchLiveTrafficDetailed(airport)).flights;

export const fetchLiveKJFK = (): Promise<Flight[]> => {
  return import("./airports").then(({ KJFK }) => fetchLiveTraffic(KJFK));
};
