/**
 * Replays of recent events made from recorded ADS-B positions, not from a
 * scripted scenario.
 *
 * Each one is a file under public/replays written by
 * `scripts/replay-archive.mjs --screen`: the positions an open archive holds
 * for the minutes around the event, served through the unmodified live
 * pipeline, with the display state kept at every five-second snapshot. The
 * replay screen draws those frames as they are. Nothing in a frame is
 * authored, and nothing is added for an aircraft or vehicle the archive does
 * not hold; where that leaves the event itself out of the picture, the entry
 * says so.
 *
 * These are not in SCENARIOS, and the counts the papers state for the
 * scenario corpus do not include them.
 */
import { DCA_2025_RADIO } from "./dca-radio-data";
import type { ReplayEvent } from "./replay-tracks";

export type RecordedReplay = {
  id: string;
  /** As listed in the replay picker. */
  name: string;
  place: string;
  year: number;
  summary: string;
  icao: string;
  /** The range the scope opens at. */
  rangeNm: number;
  /** UTC time of the archived radar scan shown, "HH:MM"; the image is public/replays/<name>-radar.png. */
  radarAt?: string;
  /** Said beside the radar label when the scan is close to empty, so a blank layer is not read as a broken one. */
  radarNote?: string;
  /** Seconds from the first frame to the instant the timeline calls zero. */
  zeroS: number;
  zeroLabel: string;
  /** The aircraft the event is about, by ICAO address. Their alerts are listed first. */
  focus: string[];
  caveats: string[];
  /** Slug of the post that measures the same event from the same data. */
  post?: string;
  /**
   * The tower frequency, where the investigation has published it: the
   * transcript's lines, timed in seconds from zero, and the recording itself
   * under public/replay-audio/<id>/, with the second its first sample is at.
   */
  radio?: { events: ReplayEvent[]; tape: string; tapeStartS: number; note: string };
};

/**
 * `observed` is the routine weather report in force at zero, read from the
 * Iowa Environmental Mesonet archive of airport observations and replayed
 * through the display's own weather parser.
 */
const common = (observed: string) => [
  "Traffic is what the adsb.lol open archive holds for these minutes, within 12 NM of the airport. The archive keeps a steady aircraft about every twenty seconds, so each airborne position is advanced along its recorded track to the frame time. An aircraft the archive does not hear again within a minute is not drawn past its last recorded position.",
  `One weather observation is replayed for the whole recording, ${observed}. It gives the software the altimeter setting a live picture has, which is how it tells an aircraft on a runway from one flying low over it. The rain radar layer is one archived national scan from within five minutes of zero (Iowa Environmental Mesonet, NEXRAD base reflectivity); it is a picture only and no detector reads it.`,
  "The alerts are what the software raises on this data today. Nobody saw them at the time.",
];

export const RECORDED_REPLAYS: RecordedReplay[] = [
  {
    id: "recorded-lga-2026-03-22",
    name: "LaGuardia runway collision, 2026 (recorded)",
    place: "LaGuardia",
    year: 2026,
    summary:
      "A CRJ-900 landing on runway 4 struck an airport fire truck that was crossing the runway. Two people died.",
    icao: "KLGA",
    rangeNm: 3,
    radarAt: "03:35",
    zeroS: 360,
    zeroLabel: "Zero is 03:37:24 UTC on 23 March, about when the NTSB preliminary report places the collision.",
    focus: ["c06800"],
    caveats: [
      "The fire truck is not in the picture. It carried no transponder and was never in the archive, so the software had one aircraft on a clear runway and raised nothing about it.",
      "The aircraft's own track stops in the archive about five seconds before the collision.",
      ...common("the 02:51 UTC report: wind 060 degrees at 7 knots, visibility 7 miles in light rain, overcast at 9,500 feet, altimeter 29.73"),
    ],
    post: "laguardia-runway-collision",
  },
  {
    id: "recorded-lga-2025-05-06",
    name: "LaGuardia rejected take-off, 2025 (recorded)",
    place: "LaGuardia",
    year: 2025,
    summary:
      "An Embraer 175 began its take-off on runway 13 while a Boeing 737 that had landed four minutes earlier was still taxiing on the same runway, and stopped. Nobody was reported seriously hurt.",
    icao: "KLGA",
    rangeNm: 3,
    radarAt: "04:35",
    zeroS: 360,
    zeroLabel: "Zero is 04:35:17 UTC on 6 May, the first archived position of the take-off roll, at 49 knots.",
    focus: ["a03f84", "a43e5b"],
    caveats: common("the 03:51 UTC report: wind 040 degrees at 11 knots, visibility 6 miles in light rain and mist, overcast at 600 feet, altimeter 30.11"),
    post: "laguardia-rejected-takeoff",
  },
  {
    id: "recorded-jfk-2026-04-20",
    name: "Kennedy parallel approaches, 2026 (recorded)",
    place: "Kennedy",
    year: 2026,
    summary:
      "Two Embraer 175s on approach to the parallel runways 31L and 31R came within about half a nautical mile, and both went around. Nobody was hurt.",
    icao: "KJFK",
    rangeNm: 10,
    radarAt: "18:30",
    radarNote: "3.9% of cells within 40 NM show an echo",
    zeroS: 360,
    zeroLabel: "Zero is 18:33:05 UTC on 20 April, the closest horizontal point in the archive: 0.50 NM.",
    focus: ["a08714", "c00b8a"],
    caveats: common("the 17:51 UTC report: wind 340 degrees at 16 knots gusting 24, visibility 10 miles, broken cloud at 8,500 feet, altimeter 30.15"),
    post: "jfk-parallel-approach-incident",
  },
  {
    id: "recorded-dca-2025-01-29",
    name: "Potomac mid-air collision, 2025 (recorded)",
    place: "Washington National",
    year: 2025,
    summary:
      "A regional jet on approach to runway 33 and an Army helicopter collided over the Potomac River. Sixty-seven people died.",
    icao: "KDCA",
    rangeNm: 5,
    radarAt: "01:45",
    radarNote: "clear sky: 0.1% of cells within 40 NM show an echo",
    zeroS: 360,
    zeroLabel: "Zero is 01:47:59 UTC on 30 January, the collision time in the NTSB final report.",
    focus: ["a97753"],
    caveats: [
      "The helicopter is not in the picture. It is missing from the archive, so the software saw the jet and not the aircraft it collided with.",
      ...common("the 00:52 UTC report: wind 290 degrees at 15 knots gusting 25, visibility 10 miles, sky clear, altimeter 29.87"),
    ],
    post: "potomac-midair-collision",
    radio: {
      events: DCA_2025_RADIO,
      tape: "tower.mp3",
      tapeStartS: -360,
      note:
        "The sound is the tower's own recording and the text its transcript, both published by the NTSB in docket DCA25MA108 (exhibit 22-A and the docket's audio files). The recording is placed on the transcript's clock by matching the start of each transmission, and it stops 1.4 s before zero, where the transcript's last line begins.",
    },
  },
];

/**
 * Recordings of minutes that were not chosen for anything: what the screen
 * does when nothing is known to be wrong. Kept apart from RECORDED_REPLAYS,
 * which is the set of events and the set the papers count over.
 *
 * The two of 28 December were made by polling the live feed the display
 * reads, every ten seconds from one computer, saving each position once, and
 * running the file through `scripts/replay-archive.mjs --screen --metar`, so
 * the altimeter setting is known as it is on a live picture.
 *
 * The Kennedy one is the rest of the archive file the Kennedy event replay
 * was cut from. It is here because the software calls a critical in it on a
 * pair that, as far as the archive shows, flew an ordinary pair of parallel
 * approaches: the screen with the detector wrong.
 */
export const ORDINARY_RECORDINGS: RecordedReplay[] = [
  {
    id: "recorded-atl-2026-12-28",
    name: "Atlanta, ordinary traffic, 2026 (recorded)",
    place: "Atlanta",
    year: 2026,
    summary:
      "Seven minutes of arrivals and departures at Atlanta on the afternoon of 28 December 2026, not chosen for any event. It is here to show what the screen does when nothing is known to be wrong.",
    icao: "KATL",
    rangeNm: 10,
    zeroS: 0,
    zeroLabel: "Zero is 20:07:48 UTC on 28 December, the first frame. There is no event in this recording.",
    focus: [],
    caveats: [
      "Traffic is what the adsb.lol live feed returned for these minutes, asked every ten seconds from one computer, within 12 NM of the airport. Each airborne position is advanced along its recorded track to the frame time.",
      "One weather observation is replayed for the whole recording, the 19:52 UTC report: wind 310 degrees at 14 knots, visibility 10 miles, altimeter 30.06.",
      "Nothing is known to have gone wrong in these minutes, and no report or tower recording was checked to confirm it. Ordinary here means not chosen for an event.",
      "The alerts are what the software raises on this data today. Nobody saw them at the time.",
    ],
  },
  {
    id: "recorded-lga-2026-12-28",
    name: "LaGuardia in rain and gusts, ordinary traffic, 2026 (recorded)",
    place: "LaGuardia",
    year: 2026,
    summary:
      "Seven minutes at LaGuardia on the afternoon of 28 December 2026, in rain with gusts to 30 knots, not chosen for any event. The same minutes as the Atlanta recording, at a field with crossing runways and worse weather.",
    icao: "KLGA",
    rangeNm: 5,
    zeroS: 0,
    zeroLabel: "Zero is 20:08:07 UTC on 28 December, the first frame. There is no event in this recording.",
    focus: [],
    caveats: [
      "Traffic is what the adsb.lol live feed returned for these minutes, asked every ten seconds from one computer, within 12 NM of the airport. Each airborne position is advanced along its recorded track to the frame time.",
      "One weather observation is replayed for the whole recording, the 19:51 UTC report: wind 030 degrees at 17 knots gusting 30, visibility 4 miles in light rain and mist, ceiling 2,000 feet, altimeter 29.44.",
      "Kennedy's arrivals pass nine to ten miles to the south-east, inside the 12 miles recorded. They are another airport's traffic and the software raises nothing between them.",
      "Nothing is known to have gone wrong in these minutes, and no report or tower recording was checked to confirm it. Ordinary here means not chosen for an event.",
      "The alerts are what the software raises on this data today. Nobody saw them at the time.",
    ],
  },
  {
    id: "recorded-jfk-2026-04-20-after",
    name: "Kennedy, the five minutes after, 2026 (recorded)",
    place: "Kennedy",
    year: 2026,
    summary:
      "The five minutes after the Kennedy replay ends, from the same archive. Arrivals go on to the parallel runways 31L and 31R. At 4:00 the software calls one pair critical for five seconds, the call it made on the pair that went around. This pair ends 1.1 nautical miles apart, which is the distance between the two runways.",
    icao: "KJFK",
    rangeNm: 10,
    zeroS: 0,
    zeroLabel: "Zero is 18:35:10 UTC on 20 April, five seconds after the last frame of the Kennedy replay.",
    focus: ["a79046", "aa4ac9"],
    caveats: [
      "Traffic is what the adsb.lol open archive holds for these minutes, within 12 NM of the airport. The archive keeps a steady aircraft about every twenty seconds, so each airborne position is advanced along its recorded track to the frame time. The archive file ends four seconds after the last frame.",
      "One weather observation is replayed for the whole recording, the 17:51 UTC report: wind 340 degrees at 16 knots gusting 24, visibility 10 miles, broken cloud at 8,500 feet, altimeter 30.15.",
      "The pair called critical is DAL510, an Airbus A321neo turning north-west onto the approach to 31L at 227 knots, and AAL374, an Airbus A319 already lined up on 31R. At the call they are 1.6 NM apart and 50 feet apart in height. Forty-six seconds later, where the archive ends, they are 1.12 NM apart on tracks of 300 and 302 degrees. The two centrelines are 1.10 NM apart.",
      "The software has no runway for DAL510 until it lines up, so its test for parallel approaches does not apply at the call. The pair that went around five minutes earlier was called the same way for the same reason. One thing on the screen differs. The call is a straight-line projection, and the screen says when an aircraft has changed track since its last position. On the pair that went around, neither changed by more than a degree in the four snapshots before one broke off. On this pair DAL510 had turned 6 degrees left on the snapshot called critical. That is two pairs, and the software tests nothing on it.",
      "Nothing public says this pair was an event, and no report or tower recording was checked. Whether the two aircraft were separated visually, as the weather allowed, is not in the data.",
      "The warnings in the first twenty seconds and at 2:45 are pairs of Bell helicopters ten to twelve miles west of the airport, which are not Kennedy's traffic.",
      "The alerts are what the software raises on this data today. Nobody saw them at the time.",
    ],
  },
];

/** Every recording the replay screen can open. */
export const ALL_RECORDINGS: RecordedReplay[] = [...RECORDED_REPLAYS, ...ORDINARY_RECORDINGS];
