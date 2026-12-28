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
import { AIRPORTS, latLonToLocalNm } from "./airports";
import { RUNWAY_ENDS, type RunwayEnds } from "./runway-ends-data";
import type { ScenarioId } from "./scenarios";
import type { SimState } from "./types";

type Keyframe = {
  /** Seconds relative to the moment the scenario encodes; negative is before. */
  t: number;
  /** Metres along the runway from `ends.he`, towards `ends.le`. */
  along: number;
  /** Metres left of the centreline, facing from `ends.he` to `ends.le`. Absent is on it. */
  offsetM?: number;
  /** Feet above the field, for an aircraft in the air. Absent is on the ground. */
  altFt?: number;
  /** True heading held from this keyframe to the next. */
  headingDeg: number;
  /** How the aircraft gets from this keyframe to the next. */
  to?: "linear" | "accelerate-from-rest";
  /** What the report says here, and where. */
  source: string;
  /** Set when the report does not state this and it was assumed. */
  assumed?: string;
};

/**
 * What a transmission does to a runway. Entered by hand beside the event it
 * belongs to, from the same page of the report; nothing here is recognised
 * from audio. `flight` is the scenario's flight id.
 */
export type RadioCall = {
  flight: string;
  runway: string;
  does: "hold-short" | "occupy" | "land" | "takeoff" | "vacated";
  by: "tower" | "pilot";
};

export type ReplayEvent = {
  t: number;
  who: string;
  text: string;
  source: string;
  call?: RadioCall;
  /**
   * The transmission as it would sound on the frequency, for the replay's
   * synthetic voice. On a track marked `quoted` it is the report's quotation
   * of the call; on the others it is standard phraseology written from
   * `text`. Absent where the event is not a radio call, or where neither the
   * quotation nor the callsign is to hand.
   */
  say?: string;
};

export type ReplayTrack = {
  icao: string;
  arp: { lat: number; lon: number };
  runwayId: string;
  /** The runway as the replay draws it. */
  ends: RunwayEnds;
  /** Range the scope opens at, where the runway alone would hide an approach. */
  openRangeNm?: number;
  /** What second zero is, where it is not a collision. */
  zero?: string;
  /**
   * Set where every `say` below is the report's own quotation of the call.
   * Elsewhere `say` is phraseology written from the report's account.
   */
  quoted?: true;
  /** Printed on the replay screen: what the picture is and is not. */
  caveats: string[];
  flights: Record<string, Keyframe[]>;
  events: ReplayEvent[];
};

const M_PER_NM = 1852;

/**
 * A point `metres` from `from` along the line towards `to`, and `left` metres
 * to the left of that direction, in degrees. Flat-earth over a runway's length.
 */
const alongLine = (
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  metres: number,
  left = 0,
) => {
  const k = Math.cos((from.lat * Math.PI) / 180);
  const dy = (to.lat - from.lat) * 60 * M_PER_NM;
  const dx = (to.lon - from.lon) * 60 * M_PER_NM * k;
  const len = Math.hypot(dx, dy);
  return {
    lat: from.lat + ((dy / len) * metres + (dx / len) * left) / (60 * M_PER_NM),
    lon: from.lon + ((dx / len) * metres - (dy / len) * left) / (60 * M_PER_NM * k),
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
    "The runway alert reads where the aircraft are. It is a warning from the moment the second aircraft enters the runway, 4 min 45 s before the collision, while both taxi at under 40 kt. It becomes critical 25 s before the collision, about 12 s after the take-off roll began, when the KLM passes 40 kt with the Pan Am ahead of it. That time rests on the constant acceleration assumed here. Until 17 December 2026 the alert stood at critical from the first moment and never changed; this replay is what showed that.",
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
    { t: at(17, 2, 3.6), who: "Pan Am", text: "Asks the tower to confirm it should taxi down the runway.", source: "p. 49", say: "Tenerife, Clipper one seven three six, confirm you want us to taxi down the runway?" },
    { t: at(17, 2, 8.4), who: "Tower", text: "Tells Pan Am to leave the runway at the third exit on its left.", source: "p. 49", call: { flight: "paa-1736", runway: "12/30", does: "occupy", by: "tower" }, say: "Clipper one seven three six, affirmative. Taxi down the runway and leave it at the third exit on your left." },
    { t: at(17, 2, 55.6), who: "KLM", text: "Reports it has just passed taxiway C-4.", source: "p. 50", call: { flight: "klm-4805", runway: "12/30", does: "occupy", by: "pilot" }, say: "K L M four eight zero five, we have just passed Charlie four." },
    { t: at(17, 4, 26.4), who: "Pan Am", text: "Crew identify the first exit, the ninety-degree one.", source: "pp. 53, 56" },
    { t: at(17, 5, 22.0), who: "Pan Am", text: "Crew identify the second exit.", source: "pp. 55, 57" },
    { t: at(17, 5, 27.08), who: "KLM", text: "Completes its turn at the end of the runway, facing the take-off direction.", source: "p. 42" },
    { t: at(17, 5, 44.6), who: "KLM", text: "Says it is ready for take-off and waiting for its route clearance.", source: "p. 3", say: "K L M four eight zero five is now ready for take-off, and we are waiting for our A T C clearance." },
    { t: at(17, 5, 53.41), who: "Tower", text: "Reads the route clearance. It is not a take-off clearance.", source: "p. 4", say: "K L M four eight zero five, you are cleared to the Papa beacon." },
    { t: at(17, 6, 9.61), who: "KLM", text: "Reads the clearance back and adds that it is now at take-off.", source: "p. 4", call: { flight: "klm-4805", runway: "12/30", does: "takeoff", by: "pilot" }, say: "Roger, cleared to the Papa beacon, K L M four eight zero five. We are now at take-off." },
    { t: at(17, 6, 11.7), who: "KLM", text: "Begins its take-off roll.", source: "p. 43" },
    { t: at(17, 6, 18.19), who: "Tower", text: "Tells KLM to stand by for take-off. A squeal on the frequency covers part of it.", source: "p. 4", say: "O K. Stand by for take-off. I will call you." },
    { t: at(17, 6, 23.6), who: "Pan Am", text: "Says it is still taxiing down the runway.", source: "p. 57", say: "And we are still taxiing down the runway, Clipper one seven three six." },
    { t: at(17, 6, 25.47), who: "Tower", text: "Asks Pan Am to report the runway clear.", source: "p. 4", say: "Papa Alpha one seven three six, report the runway clear." },
    { t: at(17, 6, 29.59), who: "Pan Am", text: "Says it will report when clear.", source: "p. 4", say: "O K, will report when we are clear." },
    { t: at(17, 6, 43.49), who: "KLM", text: "First officer calls V1.", source: "p. 45" },
    { t: -8.5, who: "Pan Am", text: "Crew see the KLM and turn to leave the runway.", source: "pp. 46, 57" },
    { t: 0, who: "Both", text: "The aircraft collide.", source: "pp. 5, 25" },
  ],
};

// Los Angeles, 1 February 1991. Source: NTSB/AAR-91/08, 168 scanned pages;
// page numbers below are the printed ones. Times are Pacific standard time.
// The narrative follows the tower tape, and so do these; the cockpit voice
// recorder extract runs one or two seconds off it and its tape speed varied
// (p. 21). Zero is the sound of impact on that recorder, 18:06:59 (p. 97).
const LAX_IMPACT = 18 * 3600 + 6 * 60 + 59;
const pst = (h: number, m: number, s: number) => h * 3600 + m * 60 + s - LAX_IMPACT;

const FT = 0.3048;
const KT = 0.514444;
const LAX_24L = RUNWAY_ENDS.KLAX["06R/24L"];
// True bearing of the landing direction along today's surveyed ends.
const LANDING_24L = 263;
/** "a scrape on the concrete ... 2,354 feet from the threshold", beside taxiway 45 (p. 30). */
const SCRAPE_M = 2354 * FT;
// The recorder holds about 135 kt for the last 45 s except the final 7, in
// which it falls to 117.73 kt (p. 22). Flown back from the scrape, that fixes
// where the 737 was 7 s and 45 s before the end of the recording.
const AT_MINUS_7 = SCRAPE_M - 7 * ((135 + 117.73) / 2) * KT;
const AT_MINUS_45 = AT_MINUS_7 - 38 * 135 * KT;
/** ROMEN, "about 6.2 miles from the 24L threshold" (p. 3). */
const ROMEN_M = -6.2 * M_PER_NM;
const T_ROMEN = pst(18, 4, 33);
/** Where the straight leg from ROMEN to the 45-second point is at time `t`. */
const onFinal = (t: number) => ROMEN_M + ((AT_MINUS_45 - ROMEN_M) * (t - T_ROMEN)) / (-45 - T_ROMEN);

const LAX: ReplayTrack = {
  quoted: true,
  icao: "KLAX",
  arp: AIRPORTS.KLAX.arp,
  // The reconstruction names the strip by the end in use.
  runwayId: "24L",
  ends: LAX_24L,
  openRangeNm: 5,
  caveats: [
    "The 737 has two fixes from the report: inside the ROMEN fix when it first called the tower, and the collision point. Between them it is placed by its recorded airspeed, taken as ground speed, flown back from the collision.",
    "The report does not time the touchdown. The recorder shows the descent ending 7 s before the recording does, and the first officer recalled touching down about 1,500 ft from the threshold; at the recorded speed those two do not agree. The replay puts the wheels on the ground for the last 7 s.",
    "The Metroliner is shown holding short 90 m south of the centreline and lined up 30 s after it acknowledged the instruction. Both numbers are assumed: the report gives no hold-line distance and does not say when it entered the runway.",
    "Distances are measured from today's surveyed runway end. The 1991 runway was 10,285 ft long and today's is about 600 ft longer; which end was extended is not established here, so every along-runway position carries up to that much error.",
    "Heights are the two the captain called out, a thousand and five hundred feet, read as feet above the field. The report does not say which they were.",
    "The other aircraft the tower was working are not drawn. The report times their calls and not their positions.",
    "The runway alert reads where the aircraft are. There is none while the Metroliner holds short. It is a warning once the Metroliner is standing on the runway with the 737 on final, 1 min 40 s before the collision, and critical 55 s before it, when the 737 at its speed then is under 40 s from the threshold; the landing clearance had been given 11 s earlier. The 40 s is a parameter of the software, and the warning's start rests on the 30 s assumed for lining up. On six ordinary airport-days of archived traffic at LaGuardia, Kennedy and Newark the critical condition did not occur. Until 17 December 2026 the alert was raised while the Metroliner was still holding short and never rose above warning; this replay is what showed that.",
  ],
  flights: {
    "us-1493": [
      {
        t: T_ROMEN,
        along: ROMEN_M,
        altFt: 2270,
        headingDeg: LANDING_24L,
        to: "linear",
        source: "p. 5: first call to the tower, 'inside ROMEN'; p. 3: ROMEN is about 6.2 miles from the threshold",
        assumed: "placed at ROMEN itself, miles read as nautical; height interpolated between 'out of four' at 18:03:00 and a thousand feet at 18:05:41",
      },
      {
        t: pst(18, 5, 41),
        along: onFinal(pst(18, 5, 41)),
        altFt: 1000,
        headingDeg: LANDING_24L,
        to: "linear",
        source: "p. 95: captain calls out of a thousand feet",
        assumed: "position is on the straight leg between the fixes either side",
      },
      {
        t: pst(18, 6, 9),
        along: onFinal(pst(18, 6, 9)),
        altFt: 500,
        headingDeg: LANDING_24L,
        to: "linear",
        source: "p. 96: captain calls five hundred feet, sink seven hundred a minute",
        assumed: "position is on the straight leg between the fixes either side",
      },
      {
        t: -45,
        along: AT_MINUS_45,
        altFt: 440,
        headingDeg: LANDING_24L,
        to: "linear",
        source: "p. 22: about 135 kt over the last 45 s of the recording",
        assumed: "the recording is taken to end at the impact; the report does not say so",
      },
      {
        t: -7,
        along: AT_MINUS_7,
        headingDeg: LANDING_24L,
        to: "linear",
        source: "p. 22: descent ends and airspeed falls over the final 7 s, to 117.73 kt",
      },
      {
        t: 0,
        along: SCRAPE_M,
        headingDeg: LANDING_24L,
        source: "p. 30: first mark on the runway 2,354 ft from the threshold, beside taxiway 45",
      },
    ],
    "skw-5569": [
      {
        t: pst(18, 3, 38),
        along: SCRAPE_M,
        offsetM: 90,
        headingDeg: LANDING_24L + 90,
        to: "linear",
        source: "p. 5: tells the tower it is at taxiway 45 and would like to depart from there",
        assumed: "90 m south of the centreline; the report gives no distance for the hold line",
      },
      {
        t: pst(18, 4, 49),
        along: SCRAPE_M,
        offsetM: 90,
        headingDeg: LANDING_24L + 90,
        to: "linear",
        source: "p. 5: acknowledges 'position and hold', its last transmission",
      },
      {
        t: pst(18, 4, 49) + 30,
        along: SCRAPE_M,
        headingDeg: LANDING_24L,
        to: "linear",
        source: "p. 5: 'in the center of runway 24 left at the intersection with taxiway 45'",
        assumed: "lined up 30 s after the acknowledgement; the report does not time it",
      },
      {
        t: 0,
        along: SCRAPE_M,
        headingDeg: LANDING_24L,
        source: "p. 30: first mark on the runway 2,354 ft from the threshold, beside taxiway 45",
      },
    ],
  },
  events: [
    { t: pst(18, 3, 38), who: "SkyWest", text: "Tells the tower it is at taxiway 45 and would like to depart from there.", source: "p. 5", say: "Skywest ah five sixty nine at forty five, we'd like to go from here if we can." },
    { t: pst(18, 3, 40), who: "Tower", text: "Tells SkyWest to taxi up to and hold short of 24L.", source: "p. 5", call: { flight: "skw-5569", runway: "24L", does: "hold-short", by: "tower" }, say: "Skywest five sixty nine taxi up to and hold short of two four left." },
    { t: pst(18, 4, 33), who: "USAir", text: "Calls the tower inside ROMEN. The call is not acknowledged.", source: "p. 5", say: "USAir fourteen ninety three inside ROMEN." },
    { t: pst(18, 4, 44), who: "Tower", text: "Tells SkyWest to taxi into position and hold on 24L; traffic will cross downfield.", source: "p. 5", call: { flight: "skw-5569", runway: "24L", does: "occupy", by: "tower" }, say: "Skywest five sixty nine taxi into position and hold runway two four left, traffic will cross downfield." },
    { t: pst(18, 4, 49), who: "SkyWest", text: "Acknowledges position and hold. Its last transmission.", source: "p. 5", say: "okay two four left position and hold, Skywest five sixty nine." },
    { t: pst(18, 5, 16), who: "Tower", text: "Clears another aircraft to cross 24L at midfield.", source: "p. 5; tower transcript, pp. 136-139" },
    { t: pst(18, 5, 29), who: "USAir", text: "Calls again, for the left side. Not answered directly.", source: "p. 5", say: "USAir fourteen ninety three for the left side, two four left." },
    { t: pst(18, 5, 41), who: "USAir", text: "Captain calls out of a thousand feet.", source: "p. 95" },
    { t: pst(18, 5, 53), who: "Tower", text: "Clears USAir to land on 24L.", source: "p. 5", call: { flight: "us-1493", runway: "24L", does: "land", by: "tower" }, say: "USAir fourteen ninety three cleared to land runway two four left." },
    { t: pst(18, 5, 55), who: "USAir", text: "Reads the landing clearance back. Its last transmission.", source: "p. 5", say: "Cleared to land two four left, fourteen ninety three." },
    { t: pst(18, 6, 9), who: "USAir", text: "Captain calls five hundred feet.", source: "p. 96" },
    { t: pst(18, 6, 55), who: "Tower", text: "Tells the next departure to taxi into position and hold on 24L.", source: "tower transcript, pp. 136-139" },
    { t: 0, who: "Both", text: "The aircraft collide at the taxiway 45 intersection.", source: "pp. 30, 97" },
  ],
};

// Milan Linate, 8 October 2001. Source: ANSV final report N. A/1/04 of
// 20 January 2004, English edition, 196 pages; page numbers are the printed
// ones. Times are UTC. Zero is the collision, 06:10:21 (pp. 6, 8).
const LINATE_IMPACT = 6 * 3600 + 10 * 60 + 21;
const utc = (h: number, m: number, s: number) => h * 3600 + m * 60 + s - LINATE_IMPACT;

// Today's surveyed ends of what was runway 18L/36R and is now 17/35
// (OurAirports, public domain, read 2026-12-15): 2,442 m apart, against the
// report's 2,440 m (p. 31).
const END_36R = { lat: 45.434307, lon: 9.278228 };
const END_18L = { lat: 45.456215, lon: 9.275867 };
const TAKEOFF_36R = 356;
/** "at approximately 1.500 meters from RWY 36R threshold" (p. 27). */
const LINATE_COLLISION_M = 1500;
// The recorder puts nose-gear lift-off 37 s after the start of the take-off
// run (p. 65) and the cockpit recorder hears the nose gear leave the ground
// about 3 s before impact (p. 138), so the run began about 40 s before it.
// From rest to the recorded 146 kt in 40 s at constant acceleration covers
// 1,502 m, which agrees with the 1,500 m the report gives for the collision.
const LINATE_ROLL_S = 40;
// The Cessna was crossing the runway on a heading of 135 degrees, give or
// take 10 (p. 6): 139 degrees off the take-off direction, so each metre of its
// path is 0.755 m back towards the threshold and 0.656 m towards the east side.
const CESSNA_HEADING = 135;
const CESSNA_OFF_AXIS = ((CESSNA_HEADING - TAKEOFF_36R + 360) % 360) * (Math.PI / 180);
/** Where the Cessna is `metres` of its own path before the collision point. */
const cessnaBefore = (metres: number) => ({
  along: LINATE_COLLISION_M - metres * Math.cos(CESSNA_OFF_AXIS),
  offsetM: metres * Math.sin(CESSNA_OFF_AXIS),
});
// The runway is 60 m wide (p. 31), so its edge is 30 m from the centreline,
// 45.7 m back along the Cessna's path. The report has it entering the runway
// "at the same time" as a tower call timed 06:09:59 (p. 6), 22 s before the
// collision: 2.1 m/s, about 4 kt.
const CESSNA_EDGE_M = 30 / Math.sin(CESSNA_OFF_AXIS);
const T_CESSNA_ENTERS = utc(6, 9, 59);
const CESSNA_MS = CESSNA_EDGE_M / -T_CESSNA_ENTERS;
const T_CESSNA_CONTINUES = utc(6, 9, 19);

const LINATE: ReplayTrack = {
  icao: "LIML",
  arp: { lat: 45.445099, lon: 9.27674 },
  runwayId: "36R/18L",
  ends: { leLat: END_18L.lat, leLon: END_18L.lon, heLat: END_36R.lat, heLon: END_36R.lon },
  caveats: [
    "The MD-87 has two fixes from the report: the start of its take-off run and the collision. Between them it is placed by constant acceleration, which reproduces the recorded 146 kt at the reported 1,500 m to within 2 m.",
    "The Cessna has one fix, the collision, and a heading there of 135 degrees give or take 10. The report says it entered the runway at the same time as a tower call timed 22 s earlier. Everything before that is drawn by carrying the same 4 kt back along a straight line to the moment it was told to continue, 62 s before the collision. The report gives no taxi speed and does not say whether it stopped.",
    "The Cessna is not drawn before that moment. Its two position reports name a marking, S4, that was on no chart, and the report gives no distance for it.",
    "The MD-87 is shown holding short 90 m east of the centreline, the side today's parallel taxiway is on, when it was cleared to line up, and lined up 30 s later. Both are assumed: the report gives the clearance time, and the recorder says only that it lined up and stopped.",
    "The report gives two times for the take-off clearance: 06:09:28 in its narrative and 06:09:24 from the cockpit recorder, which also puts the collision 57 s after it. The narrative time is used.",
    "Visibility along the runway was 175 to 225 m. Taxiways, aprons and buildings are today's, from OpenStreetMap, not the 2001 layout; the taxiway the Cessna used has been rebuilt.",
    "The runway alert reads where the aircraft are. It is critical for the 22 s from the Cessna reaching the runway to the collision, because the MD-87 is by then rolling above 40 kt. Before that the one-minute look-ahead carries it: an advisory from 62 s out that the Cessna will be on the runway with the MD-87 standing, and a warning from 29 s out, once the MD-87 is rolling at 40 kt. Until 17 December 2026 the look-ahead read only the full minute, lost the Cessna out the far side of the runway 36 s before the collision, and showed nothing for 14 s; this replay is what showed that. It still carries the MD-87 forward at the speed it has now and not the speed it is accelerating to, which is why the warning waits for 40 kt. Both figures rest on where the Cessna is drawn, which is one sentence of the report and an assumed speed.",
  ],
  flights: {
    "sas-686": [
      {
        t: utc(6, 7, 41),
        along: 0,
        offsetM: -90,
        headingDeg: TAKEOFF_36R - 90,
        to: "linear",
        source: "p. 127: cleared to line up on runway 36R at 06:07:41",
        assumed: "holding short 90 m east of the centreline, the side today's parallel taxiway is on, at that moment; the report gives neither",
      },
      {
        t: utc(6, 7, 41) + 30,
        along: 0,
        headingDeg: TAKEOFF_36R,
        to: "linear",
        source: "p. 65: taxied into the runway, lined up and stopped",
        assumed: "lined up 30 s after the clearance, at the threshold; the report does not time or place it",
      },
      {
        t: -LINATE_ROLL_S,
        along: 0,
        headingDeg: TAKEOFF_36R,
        to: "accelerate-from-rest",
        source: "p. 65: nose gear lifts off 37 s after the start of the take-off run; p. 138: about 3 s before impact",
      },
      {
        t: 0,
        along: LINATE_COLLISION_M,
        headingDeg: TAKEOFF_36R,
        source: "p. 27: collision point about 1,500 m from the runway 36R threshold; p. 8: 146 kt",
      },
    ],
    "d-ievx": [
      {
        t: T_CESSNA_CONTINUES,
        ...cessnaBefore(CESSNA_EDGE_M + CESSNA_MS * (T_CESSNA_ENTERS - T_CESSNA_CONTINUES)),
        headingDeg: CESSNA_HEADING,
        to: "linear",
        source: "p. 5: told to continue its taxi at 06:09:19",
        assumed: "position carried back from the runway edge at 4 kt on a straight line; the report fixes none",
      },
      {
        t: T_CESSNA_ENTERS,
        ...cessnaBefore(CESSNA_EDGE_M),
        headingDeg: CESSNA_HEADING,
        to: "linear",
        source: "p. 6: entered the runway at the same time as a tower call at 06:09:59",
        assumed: "at the runway edge at that second; the report says 'at the same time'",
      },
      {
        t: 0,
        ...cessnaBefore(0),
        headingDeg: CESSNA_HEADING,
        source: "pp. 6, 27: crossing the runway on a heading of 135 degrees, on the centreline 1,500 m from the threshold",
      },
    ],
  },
  events: [
    { t: utc(6, 7, 41), who: "Tower", text: "Clears Scandinavian 686 to line up on 36R.", source: "p. 127", say: "Scandinavian six eight six, line up, runway three six right." },
    { t: utc(6, 8, 23), who: "Cessna", text: "Reports approaching Sierra 4, a marking on no chart. It is on taxiway R6, not R5 as cleared.", source: "p. 4", say: "Delta Victor X-ray, approaching Sierra four." },
    { t: utc(6, 8, 36), who: "Ground", text: "Tells the Cessna to maintain the stop bar.", source: "p. 4", say: "Delta Victor X-ray, maintain the stop bar." },
    { t: utc(6, 9, 19), who: "Ground", text: "Tells the Cessna to continue on the main apron and follow the Alpha line.", source: "p. 5", say: "Delta Victor X-ray, continue your taxi on the main apron, follow the Alpha line." },
    { t: utc(6, 9, 28), who: "Tower", text: "Clears Scandinavian 686 for take-off on 36.", source: "pp. 5-6", say: "Scandinavian six eight six, cleared for take-off, runway three six." },
    { t: utc(6, 9, 37), who: "SAS", text: "Reports rolling.", source: "p. 78", say: "Scandinavian six eight six, rolling." },
    { t: -LINATE_ROLL_S, who: "SAS", text: "Take-off run begins.", source: "pp. 65, 138" },
    { t: T_CESSNA_ENTERS, who: "Cessna", text: "Enters the runway. The tower is reading visibility to another flight: 225, 200 and 175 m.", source: "p. 6" },
    { t: -3, who: "SAS", text: "Nose gear leaves the ground.", source: "p. 138" },
    { t: 0, who: "Both", text: "The aircraft collide.", source: "pp. 6, 8" },
  ],
};

// Lexington, 27 August 2006. Source: NTSB/AAR-07/05, 174 pages; page numbers
// below are the printed ones. Times are eastern daylight time, from the
// flight data and cockpit voice recorders as the report correlates them
// (p. 35). Zero is the sound of impact with the berm on the cockpit voice
// recorder, 06:06:33.0 (p. 4).
const LEX_IMPACT = 6 * 3600 + 6 * 60 + 33;
const edt = (h: number, m: number, s: number) => h * 3600 + m * 60 + s - LEX_IMPACT;

// Runway 8/26 as it was in 2006 no longer exists: today's crosswind runway,
// 09/27, was built later and elsewhere, and no survey of the old ends was
// found. The strip is rebuilt from the report and from runway 4/22, whose
// ends are today's (OurAirports, public domain, read 2026-12-17) and whose
// length the report gives as 7,003 ft against today's 7,004.
const LEX_END_22 = { lat: 38.042099, lon: -84.598999 };
const LEX_END_04 = { lat: 38.0276985, lon: -84.615097 };
/** Compass bearing from one point to another, flat-earth over a runway's length. */
const bearingDeg = (from: { lat: number; lon: number }, to: { lat: number; lon: number }) => {
  const k = Math.cos((from.lat * Math.PI) / 180);
  return (Math.atan2((to.lon - from.lon) * k, to.lat - from.lat) * 180) / Math.PI + 360;
};
/** A point `metres` from `from` on a true bearing. */
const onBearing = (from: { lat: number; lon: number }, deg: number, metres: number) => {
  const k = Math.cos((from.lat * Math.PI) / 180);
  const r = (deg * Math.PI) / 180;
  return {
    lat: from.lat + (Math.cos(r) * metres) / (60 * M_PER_NM),
    lon: from.lon + (Math.sin(r) * metres) / (60 * M_PER_NM * k),
  };
};
// The report gives magnetic headings: 227 for runway 22 (p. 60) and 266 for
// the aircraft lined up on runway 26 (p. 4). The surveyed ends of 22 give its
// true course, and the difference is the variation to take off the other.
const TAKEOFF_22 = bearingDeg(LEX_END_22, LEX_END_04) % 360;
const TAKEOFF_26 = 266 - (227 - TAKEOFF_22);
const LEX_26_LENGTH_M = 3501 * FT; // p. 16
/** "Runway 8/26 crossed runway 4/22 about 700 feet south of the runway 4/22 threshold" (p. 17). */
const LEX_CROSSING = alongLine(LEX_END_22, LEX_END_04, 700 * FT);
/** Maximum braking had to start by 103 kt, reached 1,834 ft down runway 26 (p. 36), at about 06:06:24 (pp. 4, 60). */
const LEX_LAST_STOP_M = 1834 * FT;
const T_LAST_STOP = edt(6, 6, 24);
/** "began the takeoff roll about 0606:06" (p. 35). */
const T_ROLL = edt(6, 6, 6);
// Constant acceleration from rest at 06:06:06 that reaches 103 kt at 06:06:24
// covers 477 m, which starts the roll 82 m down the runway.
const LEX_ROLL_START_M = LEX_LAST_STOP_M - (103 * KT * (T_LAST_STOP - T_ROLL)) / 2;
// "At that time", 06:06:16, "the airplane was passing through the
// intersection of runway 26 with runway 22" (p. 60). Where the same roll puts
// the aircraft at that second is taken as the crossing's distance from the
// runway 26 threshold: 229 m.
const T_CROSSING = edt(6, 6, 16);
const LEX_CROSSING_M = LEX_ROLL_START_M + (LEX_LAST_STOP_M - LEX_ROLL_START_M) * ((T_CROSSING - T_ROLL) / (T_LAST_STOP - T_ROLL)) ** 2;
const LEX_END_26 = onBearing(LEX_CROSSING, TAKEOFF_26 + 180, LEX_CROSSING_M);
const LEX_END_08 = onBearing(LEX_END_26, TAKEOFF_26, LEX_26_LENGTH_M);
/** The berm, "about 265 feet from the end of runway 26" (p. 4). */
const LEX_BERM_M = LEX_26_LENGTH_M + 265 * FT;
// Where the aircraft waited, south of the runway and so to the left of the
// take-off direction. The report gives no distance for the hold line.
const LEX_HOLD = { along: 40, offsetM: 75 };

const LEXINGTON: ReplayTrack = {
  quoted: true,
  icao: "KLEX",
  arp: { lat: 38.0365, lon: -84.6059 },
  // The reconstruction names the strip by the end in use.
  runwayId: "26",
  ends: { leLat: LEX_END_08.lat, leLon: LEX_END_08.lon, heLat: LEX_END_26.lat, heLon: LEX_END_26.lon },
  zero: "the impact with the berm 265 ft past the end of runway 26",
  caveats: [
    "Runway 8/26 as drawn is rebuilt from the accident report, not surveyed: it no longer exists. Its direction is the recorded heading of 266 magnetic less the variation that runway 22's surveyed ends give; its place is fixed by the crossing with runway 22, which the report puts about 700 ft from the runway 22 threshold and which the aircraft passed at 06:06:16.",
    "The map beneath is today's airport from OpenStreetMap. It shows a crosswind runway, 09/27, that was built after 2006 somewhere else, and not the taxiways of that morning.",
    "The take-off roll is constant acceleration from rest at 06:06:06 to the 103 kt the report gives at 1,834 ft down the runway, at about 06:06:24. That starts it 82 m down the runway. The report says the aircraft did not stop after the hold line, so it was moving a little at 06:06:06, and a rolling start would pass 40 kt up to about 4 s sooner than drawn.",
    "The last 9 s are drawn at a steady 127 kt, the average from that point to the berm. The recorded speed rose from 103 to 137 kt, which puts the drawn aircraft up to about 35 m ahead of the report at the call to rotate.",
    "The hold line is drawn 75 m south of the centreline and the path from it onto the runway is assumed. The report times the stop, the start and the line-up, and gives no distances for them.",
    "The alert reads heading and speed, not the runway under the aircraft. It appears when the aircraft passes 40 kt on a heading more than 20 degrees from the runway it was cleared for, 20 s before the impact and 11 s before the last point from which the report says maximum braking would have stopped it on the runway. From 06:06:00 the aircraft was lined up on the wrong runway at taxi speed. For those 13 s a warning is shown, read from its position on the strip and not from its speed; until 2026-12-22 nothing was.",
    "In live mode this alert cannot be raised. It needs the runway an aircraft was cleared for, which no public feed carries.",
  ],
  flights: {
    "com-5191": [
      {
        t: edt(6, 4, 33),
        ...LEX_HOLD,
        headingDeg: (TAKEOFF_22 + 180) % 360,
        to: "linear",
        source: "p. 3: stopped at the hold short line for runway 26",
        assumed: "75 m south of the centreline, facing along the taxiway parallel to runway 22; the report gives the time, not the place",
      },
      {
        t: edt(6, 5, 24),
        ...LEX_HOLD,
        headingDeg: (TAKEOFF_22 + 180) % 360,
        to: "linear",
        source: "p. 4: began to taxi across the runway 26 hold short line",
      },
      {
        t: edt(6, 5, 41),
        along: 45,
        offsetM: 25,
        headingDeg: 330,
        to: "linear",
        source: "p. 4: began turning onto runway 26",
        assumed: "position and the heading through the turn",
      },
      {
        t: edt(6, 6, 0),
        along: 60,
        headingDeg: TAKEOFF_26,
        to: "linear",
        source: "pp. 35, 60: aligned with the runway 26 centreline",
        assumed: "22 m short of where the roll is taken to begin",
      },
      {
        t: T_ROLL,
        along: LEX_ROLL_START_M,
        headingDeg: TAKEOFF_26,
        to: "accelerate-from-rest",
        source: "p. 35: began the take-off roll about 06:06:06",
        assumed: "from rest, 82 m down the runway; see the note on the roll",
      },
      {
        t: T_LAST_STOP,
        along: LEX_LAST_STOP_M,
        headingDeg: TAKEOFF_26,
        to: "linear",
        source: "pp. 36, 60: 103 kt, 1,834 ft down runway 26, the last point from which it could have stopped on the runway",
      },
      {
        t: 0,
        along: LEX_BERM_M,
        headingDeg: TAKEOFF_26,
        source: "p. 4: struck a berm about 265 ft from the end of runway 26",
      },
    ],
  },
  events: [
    { t: edt(6, 4, 33), who: "Comair", text: "Stops at the hold short line for runway 26. At 06:02:01 the tower had cleared it to taxi to runway 22, an instruction that allowed it to cross runway 26 without stopping.", source: "p. 3" },
    { t: edt(6, 5, 15), who: "Comair", text: "Says it is ready to depart, giving its number as one twenty one.", source: "p. 3", say: "Comair one twenty one ready to go." },
    { t: edt(6, 5, 18), who: "Tower", text: "Clears it for take-off. Neither names the runway.", source: "pp. 3-4", say: "Comair one ninety one, fly runway heading. Cleared for takeoff." },
    { t: edt(6, 5, 24), who: "Comair", text: "Taxis across the runway 26 hold short line.", source: "p. 4" },
    { t: edt(6, 5, 41), who: "Comair", text: "Begins turning onto runway 26.", source: "p. 4" },
    { t: edt(6, 6, 0), who: "Comair", text: "Lined up on runway 26, heading 266 magnetic. Runway 22 is 227.", source: "pp. 4, 35, 60" },
    { t: T_ROLL, who: "Comair", text: "Take-off roll begins.", source: "p. 35" },
    { t: T_CROSSING, who: "Comair", text: "Passes the crossing with runway 22. The first officer remarks on the absence of lights.", source: "pp. 4, 60" },
    { t: T_LAST_STOP, who: "Comair", text: "Captain calls one hundred knots. Past 103 kt, maximum braking would no longer stop the aircraft on the runway.", source: "pp. 4, 36, 60" },
    { t: edt(6, 6, 31.2), who: "Comair", text: "Captain calls V1 and rotate at 131 kt, 236 ft from the end of the runway.", source: "pp. 4, 60" },
    { t: 0, who: "Comair", text: "Strikes the berm past the end of the runway.", source: "p. 4" },
  ],
};

export const REPLAY_TRACKS: Partial<Record<ScenarioId, ReplayTrack>> = {
  "incident-tenerife-1977": TENERIFE,
  "incident-lax-1991": LAX,
  "incident-linate-2001": LINATE,
  "incident-comair5191-2006": LEXINGTON,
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
  let offset = a.offsetM ?? 0;
  let altFt = a.altFt ?? 0;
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
    const side = (b.offsetM ?? 0) - offset;
    altFt += ((b.altFt ?? 0) - altFt) * f;
    if (a.to === "accelerate-from-rest") {
      along = a.along + dist * f * f;
      speedMs = Math.abs((2 * dist * f) / span);
    } else {
      along = a.along + dist * f;
      speedMs = Math.hypot(dist, side) / span;
    }
    offset += side * f;
  }
  const he = { lat: track.ends.heLat, lon: track.ends.heLon };
  const le = { lat: track.ends.leLat, lon: track.ends.leLon };
  return { ...alongLine(he, le, along, offset), headingDeg: a.headingDeg, speedKts: speedMs * 1.943844, altFt };
};

/**
 * The scenario's state as it stood `t` seconds from the encoded moment: its
 * own flights with the track's position, heading, speed and height
 * substituted, an aircraft absent until its first fix, and the track's runway
 * given in the same frame so the runway rule can read who is on it.
 */
export const trackedState = (track: ReplayTrack, base: SimState, t: number): SimState => ({
  ...base,
  runwayStrips: {
    [track.runwayId]: {
      a: latLonToLocalNm(track.ends.heLat, track.ends.heLon, track.arp),
      b: latLonToLocalNm(track.ends.leLat, track.ends.leLon, track.arp),
    },
  },
  flights: base.flights.flatMap((f) => {
    const at = trackAt(track, f.id, t);
    if (!at) return [];
    return [{ ...f, positionNm: latLonToLocalNm(at.lat, at.lon, track.arp), headingDeg: at.headingDeg, speedKts: Math.round(at.speedKts), altitudeFt: Math.round(at.altFt) }];
  }),
});

/** First and last keyframe times across the track's aircraft. */
/**
 * The runway picture the radio alone gives at time `t`: who has been put on a
 * runway and not yet taken off it, and every landing or take-off that was
 * cleared or announced onto a runway someone else still holds. It reads the
 * hand-entered calls and no positions.
 */
export const radioPicture = (events: ReplayEvent[], t: number) => {
  const heard = events.filter((e) => e.t <= t).sort((a, b) => a.t - b.t);
  // Each aircraft's latest call; a later call replaces an earlier one.
  const latest = new Map<string, ReplayEvent & { call: RadioCall }>();
  for (const e of heard) if (e.call) latest.set(e.call.flight, e as ReplayEvent & { call: RadioCall });
  const calls = [...latest.values()];
  const holding = calls.filter((e) => e.call.does === "occupy");
  // ponytail: two landings or take-offs cleared onto one runway are not paired
  // here; add that when a transcript in the set needs it.
  const findings = calls
    .filter((e) => e.call.does === "land" || e.call.does === "takeoff")
    .flatMap((use) => holding.filter((h) => h.call.runway === use.call.runway).map((occupant) => ({ use, occupant })));
  return { heard, holding, findings };
};

export const trackSpan = (track: ReplayTrack) => {
  const all = Object.values(track.flights).flat();
  return { start: Math.min(...all.map((k) => k.t)), end: Math.max(...all.map((k) => k.t)) };
};
