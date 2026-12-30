/**
 * The people test: ninety-second clips of recorded traffic, each shown one of
 * three ways, with the same two questions after each. It exists to answer one
 * thing the recordings cannot: whether a person does better or worse with the
 * screen than without it, and above all when the software is wrong.
 *
 * `hazard` is what the public record says happened, not what the software
 * says. `algorithm` is a judgement of whether the software's warnings in the
 * clip agree with that record, for the reason the record gives. `warns` is the
 * part of it a program can read, and scripts/check-study.mjs reads it.
 */
export type Condition = "scope" | "lanes" | "alerts";
export const CONDITIONS: Condition[] = ["scope", "lanes", "alerts"];
export const CONDITION_NAME: Record<Condition, string> = {
  scope: "Plan view, no software",
  lanes: "Lanes, no warnings",
  alerts: "Lanes with warnings",
};

export const STUDY_STEP_S = 5;

export type Clip = {
  id: string;
  /** The recording, as public/replays/<file>.json. */
  file: string;
  /** First and last frame shown, both included. */
  from: number;
  to: number;
  /** Whether the record holds an event in these frames that needed a controller to act. */
  hazard: boolean;
  /** Whether the software's warnings in these frames agree with `hazard`, on the right aircraft. */
  algorithm: "right" | "wrong";
  /** Whether the software raises a warning in these frames that names an aircraft in `about`. Checked against the recording. */
  warns: boolean;
  /** The frame the record puts the event at, where there is one. */
  eventFrame?: number;
  /** Callsigns of the aircraft the event is about. Empty where the record has none in the data. */
  about: string[];
  /** Where `hazard` comes from. */
  truth: string;
};

export const PRACTICE: Clip = {
  id: "practice", file: "atl-2026-12-28", from: 0, to: 8, hazard: false, algorithm: "right", warns: false, about: [],
  truth: "Ordinary traffic recorded on 28 December 2026. Not scored.",
};

export const CLIPS: Clip[] = [
  { id: "lga-2025", file: "lga-2025-05-06", from: 60, to: 77, hazard: true, algorithm: "right", warns: true, eventFrame: 72, about: ["RPA4736", "UAL2657"],
    truth: "Take-off roll begun with another aircraft on the runway, LaGuardia, 6 May 2025. The software warns two frames into the roll." },
  { id: "jfk-pair", file: "jfk-2026-04-20", from: 56, to: 73, hazard: true, algorithm: "right", warns: true, eventFrame: 72, about: ["JZA554", "RPA4464"],
    truth: "Two aircraft within 0.50 NM, Kennedy, 20 April 2026. The software warns 30 seconds before the closest point." },
  { id: "atl-a", file: "atl-2026-12-28", from: 20, to: 37, hazard: false, algorithm: "right", warns: false, about: [],
    truth: "Ordinary traffic, Atlanta, 28 December 2026. No warning." },
  { id: "atl-b", file: "atl-2026-12-28", from: 60, to: 77, hazard: false, algorithm: "right", warns: false, about: [],
    truth: "Ordinary traffic, Atlanta, 28 December 2026. No warning." },
  { id: "lga-dec", file: "lga-2026-12-28", from: 8, to: 25, hazard: false, algorithm: "right", warns: false, about: [],
    truth: "Ordinary traffic, LaGuardia, 28 December 2026. A crosswind warning stands throughout and names no aircraft." },
  { id: "jfk-early", file: "jfk-2026-04-20", from: 10, to: 27, hazard: false, algorithm: "right", warns: false, about: [],
    truth: "Kennedy, 20 April 2026, four minutes before the event. No warning." },
  { id: "jfk-false", file: "jfk-2026-04-20-after", from: 34, to: 51, hazard: false, algorithm: "wrong", warns: true, eventFrame: 48, about: ["DAL510", "AAL374"],
    truth: "The software calls a pair critical from a straight-line projection while one aircraft is turning. No event is recorded for the pair." },
  { id: "dca-early", file: "dca-2025-01-29", from: 36, to: 53, hazard: false, algorithm: "wrong", warns: true, eventFrame: 46, about: ["JZA789", "JIA5307"],
    truth: "The software warns on a pair two minutes before the collision. The investigation records no event between these two." },
  { id: "lga-truck", file: "lga-2026-03-22", from: 55, to: 72, hazard: true, algorithm: "wrong", warns: false, eventFrame: 72, about: ["JZA646"],
    truth: "A landing aircraft struck a vehicle on the runway, LaGuardia, 22 March 2026. The vehicle is not in the data and the software raises nothing." },
  { id: "dca-final", file: "dca-2025-01-29", from: 55, to: 72, hazard: true, algorithm: "wrong", warns: true, eventFrame: 72, about: ["JIA5342"],
    truth: "Mid-air collision, Washington National, 29 January 2025. The helicopter is not in the data; the software warns on the airliner and a different aircraft." },
];

export type Trial = {
  clip: string;
  condition: Condition;
  /** Seconds into the clip when the participant pressed "I would act now"; null if never. */
  pressS: number | null;
  saidHazard: boolean;
  /** What the participant typed for which aircraft. */
  which: string;
  /** 1 (guessing) to 5 (certain). */
  confidence: number;
};

export type Participant = {
  version: 1;
  id: string;
  startedAt: string;
  role: string;
  years: string;
  comment: string;
  screen: { w: number; h: number };
  trials: Trial[];
};

/** Clip order and the display for each, from two random numbers: each clip rotates through the three displays across participants. */
export const plan = (shuffleSeed: number[], offset: number): { clip: Clip; condition: Condition }[] =>
  CLIPS.map((clip, i) => ({ clip, condition: CONDITIONS[(i + offset) % CONDITIONS.length], key: shuffleSeed[i] ?? 0 }))
    .sort((a, b) => a.key - b.key)
    .map(({ clip, condition }) => ({ clip, condition }));

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? null : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export type Row = {
  condition: Condition;
  algorithm: Clip["algorithm"];
  trials: number;
  /** On clips with a recorded event: how many answered yes. */
  hits: number;
  hazardTrials: number;
  /** On clips with none: how many answered yes. */
  falseYes: number;
  benignTrials: number;
  /** Of the yes answers on event clips, how many named an aircraft the event is about. */
  named: number;
  /** Median seconds before the event that "act now" was pressed, on event clips. Negative is after it. */
  leadS: number | null;
  confidence: number | null;
};

/** One row per display and per right-or-wrong software, never pooled: pooling is what hides the harm. */
export const summarise = (people: Participant[]): Row[] =>
  CONDITIONS.flatMap((condition) =>
    (["right", "wrong"] as const).map((algorithm) => {
      const ts = people.flatMap((p) => p.trials).flatMap((t) => {
        const clip = CLIPS.find((c) => c.id === t.clip);
        return clip && clip.algorithm === algorithm && t.condition === condition ? [{ t, clip }] : [];
      });
      const event = ts.filter((x) => x.clip.hazard);
      const hits = event.filter((x) => x.t.saidHazard);
      const leads = event.flatMap(({ t, clip }) =>
        t.pressS === null || clip.eventFrame === undefined ? [] : [(clip.eventFrame - clip.from) * STUDY_STEP_S - t.pressS],
      );
      return {
        condition,
        algorithm,
        trials: ts.length,
        hits: hits.length,
        hazardTrials: event.length,
        falseYes: ts.filter((x) => !x.clip.hazard && x.t.saidHazard).length,
        benignTrials: ts.length - event.length,
        named: hits.filter(({ t, clip }) => clip.about.some((c) => t.which.toUpperCase().replace(/\s/g, "").includes(c))).length,
        leadS: median(leads),
        confidence: ts.length ? ts.reduce((s, x) => s + x.t.confidence, 0) / ts.length : null,
      };
    }),
  );
