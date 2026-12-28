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
  radarAt: string;
  /** Said beside the radar label when the scan is close to empty, so a blank layer is not read as a broken one. */
  radarNote?: string;
  /** Seconds from the first frame to the instant the timeline calls zero. */
  zeroS: number;
  zeroLabel: string;
  /** The aircraft the event is about, by ICAO address. Their alerts are listed first. */
  focus: string[];
  caveats: string[];
  /** Slug of the post that measures the same event from the same data. */
  post: string;
  /**
   * The tower frequency, where the investigation has published it: the
   * transcript's lines, timed in seconds from zero, and the recording itself
   * under public/replay-audio/<id>/, with the second its first sample is at.
   */
  radio?: { events: ReplayEvent[]; tape: string; tapeStartS: number; note: string };
};

const COMMON = [
  "Traffic is what the adsb.lol open archive holds for these minutes, within 12 NM of the airport. The archive keeps a steady aircraft about every twenty seconds, so each airborne position is advanced along its recorded track to the frame time.",
  "No weather observation is replayed: the display shows calm, clear conditions that were not observed, and the weather detectors have nothing to read. The rain radar layer is one archived national scan from within five minutes of zero (Iowa Environmental Mesonet, NEXRAD base reflectivity); it is a picture only and no detector reads it.",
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
      ...COMMON,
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
    caveats: COMMON,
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
    caveats: COMMON,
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
      ...COMMON,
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
