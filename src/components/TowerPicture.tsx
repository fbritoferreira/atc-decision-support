import { type ComponentProps, useMemo, useRef, useState } from "react";
import { SEVERITY_LEVEL } from "#/sim/lifecycle";
import { projectionBasis } from "#/sim/alert-basis";
import { agedBy, lowOffLane, runwayProfiles, takingTraffic, whollyBeyondNm, type OnSince, type ProfileMark } from "#/sim/runway-profile";
import type { Alert, SimState } from "#/sim/types";
import { alertTiers, RadarMap, TIER_COLOR } from "./RadarMap";
import { RunwayLane } from "./RunwayLane";
import { SeparationPlot } from "./SeparationPlot";
import { ResizeHandle } from "./ScreenLayout";
import { type ScreenLayout, useScreenLayout } from "#/lib/screen-layout";

/** How long a mark that has stopped being heard stays drawn, as an outline, where it last was. */
const LOST_SHOWN_S = 15;
/** Lines of words the screen will show at once. The rest are counted, and coloured in the drawing. */
const SPOKEN_LINES = 2;
const NONE: string[] = [];
/** A runway with nothing on or coming to its lane for this long is drawn as a strip, where there are many runways. */
const IDLE_AFTER_S = 120;
/**
 * How long after its last take-off or landing a runway still counts as taking
 * traffic, for the crosswind words. Longer than IDLE_AFTER_S because gaps of
 * several minutes between departures are ordinary: on five recordings a 120 s
 * memory called LaGuardia's 13/31 unused on 120 of 264 snapshots of a night it
 * was departing from, and 300 s on 47.
 * ponytail: one number for every airport. A field with a departure every ten
 * minutes needs it longer; the cost of too short is a red lane arriving late,
 * with the wind figures on the lane and the small line saying so meanwhile.
 */
const WIND_IDLE_AFTER_S = 300;
/** Up to this many runways each keep a full lane whatever is on them. */
const FULL_LANES = 4;
/**
 * Ingest gives an aircraft a runway only inside this distance of the field.
 * Beyond it the proximity rule cannot tell two arrivals on another airport's
 * parallel approaches from a conflict, so a warning on a pair wholly out
 * there is counted and not put into words. Seen live at LaGuardia on
 * 2026-12-28: the screen warned of two Kennedy arrivals 14 NM away, 1.2 NM
 * apart and not closing. A critical is said at any distance.
 */
const WORDS_WITHIN_NM = 12;
type Wind = { alongKts: number; crossKts: number } | undefined;
const sameWind = (a: Wind, b: Wind) =>
  a !== undefined && b !== undefined && Math.round(a.alongKts) === Math.round(b.alongKts) && Math.round(a.crossKts) === Math.round(b.crossKts);
const RUNWAY_CATEGORIES: ReadonlySet<Alert["category"]> = new Set<Alert["category"]>([
  "runway-conflict",
  "runway-identity",
  "runway-surface",
  "wake-spacing",
  "crosswind",
]);

/**
 * The key to the picture, by where the mark is. Rows and not a paragraph: a
 * mark with no row is a mark nobody explained, and that is visible in a list.
 */
const KEY: [string, [string, string][]][] = [
  [
    "On a lane",
    [
      ["Line between two names", "one runway from the side: distance along it, and height above the field. The runway is drawn larger than its approaches."],
      ["Ticks", "miles out on the approaches, thousands of feet along the runway. The two slopes are three-degree paths to each end."],
      ["Arrowhead", "an aircraft in the air, pointing the way it flies, with the positions it came from trailing it."],
      ["Square, pointed block", "an aircraft on the runway: stopped, or moving the way it points. A square that is moving, has no point and is not marked across sent no heading: which way it points is not known, and nothing is worked out from it."],
      ["Dashed outline", "an aircraft no longer heard, where it last was. The plan view draws the same."],
    ],
  ],
  [
    "Beside a mark",
    [
      ["Callsigns one over another", "aircraft on the runway too close for their names to sit side by side: the lower name is the aircraft further left. A name moved aside is joined to its mark by a line."],
      ["Seconds after a callsign", "to the threshold at the speed it last reported. Every figure in seconds counts down between positions; the marks move only when a new position arrives."],
      ["H or J after a callsign", "a heavy, a super."],
      ["Across and a speed after a callsign", "on the runway and pointed across it. It may be crossing, lining up or turning off, and the picture does not say which."],
      ["A runway and a speed after a callsign", "moving along that runway, at the place it crosses this one."],
      ["Crossing after a callsign", "in the air, passing over the runway and not along it."],
    ],
  ],
  [
    "Between aircraft",
    [
      ["Bracket over two aircraft", "the distance between them on the runway. When it is closing by 5 kt or more, how fast, and the seconds left at that rate. The distance alone: they are not closing, or one of them is moving with no heading sent or pointed across, so its speed along the runway is not known. The rate alone: the picture is older than the time it gave."],
      ["Diamond", "an aircraft on a runway that crosses this one, drawn where it would cross, with its distance from there or the seconds to it. Named with neither: the picture is older than the time it gave."],
    ],
  ],
  [
    "Under the line",
    [
      ["Short tick and a runway name", "where that runway crosses."],
      ["Band", "the wake spacing asked of the next arrival."],
      ["Dashed tick", "forty seconds out for the arrival in front."],
      ["Names after \"then\"", "the three soonest arrivals headed for that runway and not lined up on it yet; where their names do not fit, how many of them. On live and recorded traffic the runway is the one the software fits from where an aircraft is and where it points: a fit and not a clearance, and it can move to another runway as the aircraft turns. In a scripted replay it is written in the script."],
      ["Wind", "along and across this runway, and the gust."],
    ],
  ],
  [
    "Plan view",
    [
      [
        "Dashed line ahead of a coloured pair",
        "runs to where the two would be closest if neither turned, with the distance between them there and the seconds to it. That straight line is what the call rests on.",
      ],
      ["Small mark on the rim", "an aircraft beyond the range shown, on its bearing. One a warning or a critical names is written there in colour with its distance from the field."],
    ],
  ],
  [
    "Small plot",
    [
      ["Dot", "two aircraft in the air. Along the bottom is how far apart they are across the ground, up the side is the height between them. The tail is where the dot has been."],
      ["Dashed box", "2 NM and 1,000 ft, inside which the proximity rule speaks."],
      ["Line across the box", "200 ft, under which a pair closing fast enough is critical."],
    ],
  ],
  ["Colour", [["Orange or red", "a warning or a critical alert names that aircraft or runway. Nothing else in the picture is coloured. Under a replay, the timeline also marks advisories in blue and predictions in grey."]]],
  [
    "Words under the lanes",
    [
      ["Coloured line", "a warning or critical observed now, and what was measured. For two aircraft it ends with where straight lines put them and when, and with any turn measured since the last position. No line says what to do."],
      ["Small line", "what the rules raised and the screen did not put into words, counted, with the reason. Also any aircraft between 50 ft and 1,500 ft up and within 3 NM that no lane draws: an empty lane is not an empty sky."],
    ],
  ],
];

/**
 * The key's rows. The replay shows them beside the lanes, where it has the room.
 * There, one group is open at a time: open together they ran to 1,585 px in a
 * column of 731, and nothing on the screen said there was more below. Closed,
 * every group's name is in view, which says what the key covers, and a group
 * longer than the room left scrolls inside itself so the names stay put. The
 * sheet over the lanes has the width for columns and shows every row.
 */
export function LaneKey({ oneOpen, name = "lane-key" }: { oneOpen?: boolean; name?: string }) {
  // The sheet lays the key out in columns, and a details element does not
  // break across them: as details, the three columns came out 1,203 px tall
  // with the first rows above the top of the window. There it is a plain list.
  if (!oneOpen)
    return (
      <>
        {KEY.map(([group, rows]) => (
          <dl key={group} className="m-0 mb-4">
            <dt className="mb-1 break-after-avoid font-bold text-[var(--color-text)]">{group}</dt>
            {rows.map(([mark, meaning]) => (
              <dd key={mark} className="m-0 mb-1 break-inside-avoid">
                <span className="text-[var(--color-text)]">{mark}:</span> {meaning}
              </dd>
            ))}
          </dl>
        ))}
      </>
    );
  return (
    <>
      {KEY.map(([group, rows], i) => (
        <details key={group} name={name} open={i === 0} className="mb-0.5 shrink-0 open:min-h-0 open:shrink open:overflow-y-auto">
          <summary className="mb-1 cursor-pointer font-bold text-[var(--color-text)]">{group}</summary>
          <ul className="m-0 list-none p-0">
            {rows.map(([mark, meaning]) => (
              <li key={mark} className="mb-1">
                <span className="text-[var(--color-text)]">{mark}:</span> {meaning}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </>
  );
}

/**
 * The rule titles every pair inside its 2 NM and 1,000 ft box "converging",
 * and tests closure only for the critical tier. On ordinary traffic at Atlanta
 * 43 of 78 such rows were not closing. So a warning is worded as what was
 * measured, and "converging" is left to the tier that tested for it.
 */
const said = (a: Alert) =>
  a.category === "proximity-conflict" && a.severity === "warning" ? a.title.replace(" converging, ", " within ") : a.title;

/**
 * How fast the distance between the two aircraft of a proximity alert is
 * changing, from their own positions, speeds and tracks: the trend the alert's
 * title leaves out. Every one of the 7 warning rows left in the Washington
 * recording is a departure climbing away from an arrival behind it, opening at
 * 5 to 37 kt, and the title alone reads the same as a pair closing at 220.
 */
const trend = (a: Alert, state: SimState): string => {
  if (a.category !== "proximity-conflict" || a.flightIds.length !== 2) return "";
  const [p, q] = a.flightIds.map((id) => state.flights.find((f) => f.id === id));
  if (!p || !q) return "";
  const dx = q.positionNm.x - p.positionNm.x;
  const dy = q.positionNm.y - p.positionNm.y;
  const range = Math.hypot(dx, dy);
  if (range === 0) return "";
  // Local frame: x east, y south-positive.
  const v = (f: typeof p) => ({ x: f.speedKts * Math.sin((f.headingDeg * Math.PI) / 180), y: -f.speedKts * Math.cos((f.headingDeg * Math.PI) / 180) });
  const rate = Math.round((((v(q).x - v(p).x) * dx + (v(q).y - v(p).y) * dy) / range) / 5) * 5;
  return rate <= -5 ? `, closing ${-rate} kt` : rate >= 5 ? `, opening ${rate} kt` : ", not closing";
};

/**
 * What an observed proximity alert rests on, in the place its flight levels
 * were: where straight lines put the pair, as the plan view draws it. The
 * critical tier is that projection and nothing else, and the words "if neither
 * turns" are the part a reader can check against the trails. In the Kennedy
 * archive the same critical was called on the pair that went around and, six
 * minutes later, on an aircraft turning onto the parallel final.
 */
const basis = (a: Alert, state: SimState): string => projectionBasis(a, state) ?? a.detail;

/**
 * The picture organised by runway: a side-view lane for each, a small plan
 * view for what a side view cannot hold, and under them the only words the
 * screen volunteers: an observed warning or critical, and what it was
 * observed from. No instruction is given. Shared by the live tower screen and the replays.
 */
export function TowerPicture({
  state,
  radar,
  nowS,
  ageS,
  keyBeside,
  fixed,
}: {
  state: SimState;
  /** Layout fields held whatever this browser has saved: the study shows every participant one screen. */
  fixed?: Partial<ScreenLayout>;
  /** The picture's clock in seconds: wall time live, replay time in a replay. */
  nowS: number;
  /**
   * How old the picture is, where the feed says. The lanes' seconds are
   * counted down by it. Left out, the time since this screen first drew the
   * picture stands in, which is nothing in a replay.
   */
  ageS?: number;
  /** The page shows the key beside the picture on a wide screen, so the disclosure goes there. */
  keyBeside?: boolean;
  radar: Omit<ComponentProps<typeof RadarMap>, "state" | "highlightedIds">;
}) {
  const profiles = useMemo(() => runwayProfiles(state), [state]);
  // An aircraft on a lane that stops being heard is not known to have left
  // it. Live ingest drops any position older than fifteen seconds, and most
  // of the aircraft that costs are arrivals low on final, where receivers
  // lose them. So the last position stays, as an outline with its age,
  // instead of the mark vanishing. One that is still heard and has only left
  // the lane's line is not lost: `state.heard` lists every aircraft in the
  // picture, including one that has turned off the runway onto a taxiway,
  // which `flights` and `surface` both leave out.
  const heard = useRef(new Map<string, { lane: string; mark: ProfileMark; at: number }>());
  const lost = useMemo(() => {
    const memory = heard.current;
    // Scrubbing a replay backwards: what was heard later is not yet known.
    for (const [id, h] of memory) if (h.at > nowS || nowS - h.at > LOST_SHOWN_S) memory.delete(id);
    const present = new Set<string>();
    for (const p of profiles)
      for (const m of p.marks) {
        present.add(m.id);
        memory.set(m.id, { lane: p.id, mark: m, at: nowS });
      }
    const stillHeard = new Set([...state.flights.map((f) => f.id), ...(state.surface ?? []).map((c) => c.id), ...(state.heard ?? [])]);
    for (const id of memory.keys()) if (!present.has(id) && stillHeard.has(id)) memory.delete(id);
    return [...memory.values()].filter((h) => !present.has(h.mark.id)).map((h) => ({ ...h, agoS: Math.round(nowS - h.at) }));
  }, [profiles, nowS, state.flights, state.surface, state.heard]);
  // The same for the plan view, which also holds what is on no lane: the two
  // aircraft of the Kennedy recording's critical pair are seven miles out and
  // on neither, and if one stopped being heard the screen would only have
  // stopped drawing it.
  const flown = useRef(new Map<string, { callsign: string; x: number; y: number; at: number }>());
  const ghosts = useMemo(() => {
    const memory = flown.current;
    for (const [id, h] of memory) if (h.at > nowS || nowS - h.at > LOST_SHOWN_S) memory.delete(id);
    for (const f of state.flights) memory.set(f.id, { callsign: f.callsign, x: f.positionNm.x, y: f.positionNm.y, at: nowS });
    const drawn = new Set(state.flights.map((f) => f.id));
    const elsewhere = new Set([...(state.surface ?? []).map((c) => c.id), ...(state.heard ?? [])]);
    for (const id of memory.keys()) if (!drawn.has(id) && elsewhere.has(id)) memory.delete(id);
    return [...memory].filter(([id]) => !drawn.has(id)).map(([id, h]) => ({ id, callsign: h.callsign, x: h.x, y: h.y, agoS: Math.round(nowS - h.at) }));
  }, [state.flights, state.surface, state.heard, nowS]);
  // A runway nobody is on or coming to is drawn as a strip where the airport
  // has many.
  const busyAt = useRef(new Map<string, number>());
  const idle = useMemo(() => {
    const seen = busyAt.current;
    for (const [id, at] of seen) if (at > nowS) seen.delete(id);
    for (const p of profiles) if (p.marks.length + p.inbound.length > 0 || lost.some((l) => l.lane === p.id)) seen.set(p.id, nowS);
    return new Set(profiles.filter((p) => seen.get(p.id) === undefined || nowS - (seen.get(p.id) as number) > IDLE_AFTER_S).map((p) => p.id));
  }, [profiles, lost, nowS]);
  // A crosswind beyond limits on a runway nothing is taking off from or
  // landing on is not news, since the wind is very likely why. The wind
  // figures stay written on its lane either way. "Nothing on it" was the first
  // test and was wrong: at Kennedy, 04L/22R took no traffic for fifteen
  // recorded minutes and counted as in use on 138 of 180 snapshots, because
  // nine aircraft taxied across it and a tenth, landing on 31L, rolled through
  // the crossing. With takingTraffic it is 0 of 180.
  const tookAt = useRef(new Map<string, number>());
  const onSince = useRef<OnSince>(new Map());
  // When this picture was first drawn here, for a feed that does not say how
  // old it is: the time since is the least the picture's age can be.
  // `seen` is the time the picture is of, fixed while the same picture is
  // redrawn. What an aircraft was seen doing is timed by it: a live screen
  // redraws one picture every second, and timed by the clock one sighting
  // and thirty seconds of redrawing read as thirty seconds on the runway,
  // and a feed that stopped kept a runway in use for as long as it stayed
  // stopped.
  const drawn = useRef({ flights: state.flights, at: nowS, seen: nowS - (ageS ?? 0) });
  if (drawn.current.flights !== state.flights || drawn.current.at > nowS) drawn.current = { flights: state.flights, at: nowS, seen: nowS - (ageS ?? 0) };
  const laneAgeS = Math.round(ageS ?? nowS - drawn.current.at);
  const seenS = drawn.current.seen;
  const noTraffic = useMemo(() => {
    const took = tookAt.current;
    for (const [id, at] of took) if (at > seenS) took.delete(id);
    for (const p of profiles) if (takingTraffic(p, onSince.current, seenS)) took.set(p.id, seenS);
    return new Set(profiles.filter((p) => took.get(p.id) === undefined || nowS - (took.get(p.id) as number) > WIND_IDLE_AFTER_S).map((p) => p.id));
  }, [profiles, seenS, nowS]);
  const unusedCrosswind = (a: Alert) => a.category === "crosswind" && a.runwayId !== undefined && noTraffic.has(a.runwayId);
  const farPair = (a: Alert) =>
    state.live === true &&
    a.lookaheadMin === undefined &&
    a.category === "proximity-conflict" &&
    a.severity === "warning" &&
    whollyBeyondNm(state.flights, a.flightIds, WORDS_WITHIN_NM);
  const far = state.alerts.filter(farPair).length;
  const heeded = state.alerts.filter((a) => !unusedCrosswind(a) && !farPair(a));
  const tiers = alertTiers(heeded);
  // The plan view colours a runway from the same alerts the lanes do.
  const shown = heeded.length < state.alerts.length ? { ...state, alerts: heeded } : state;
  const [pointed, setPointed] = useState<string | null>(null);
  const layout = { ...useScreenLayout(), ...fixed };
  const [keyOpen, setKeyOpen] = useState(false);
  // Forecasts and advisories stay in the drawing's colours or out of it.
  const spoken = heeded
    .filter((a) => a.lookaheadMin === undefined && (a.severity === "warning" || a.severity === "critical"))
    // Worst first; at the same tier, what is on a runway ahead of what is miles out.
    .sort(
      (a, b) =>
        SEVERITY_LEVEL[b.severity] - SEVERITY_LEVEL[a.severity] ||
        Number(RUNWAY_CATEGORIES.has(b.category)) - Number(RUNWAY_CATEGORIES.has(a.category)),
    );
  const unusedOn = [...new Set(state.alerts.filter(unusedCrosswind).map((a) => a.runwayId))];
  const quiet = heeded.length - spoken.length;
  // The same thing said of several runways is said once.
  // Every aircraft a lane draws: on the line or at a crossing. Not those after
  // "then": a lane short of room cuts them to "+1" or to a count, and on a
  // phone names none, so they are not something the lane can be said to show.
  const onLane = new Set(profiles.flatMap((p) => [...p.marks, ...p.crossings.flatMap((c) => c.traffic)].map((m) => m.id)));
  // A weather alert lists every aircraft in the picture, so it is about none
  // of them: at Linate its line said SAS686 was on no runway's line.
  const offLane = (a: Alert): string[] =>
    (a.category === "weather-shift" ? [] : a.flightIds).filter((id) => !onLane.has(id)).flatMap((id) => state.flights.find((f) => f.id === id)?.callsign ?? []);
  const lines: { alert: Alert; others: number }[] = [];

  for (const a of spoken) {
    const same = lines.find((l) => l.alert.category === a.category && l.alert.severity === a.severity && l.alert.reason === a.reason);
    if (same) same.others += 1;
    else lines.push({ alert: a, others: 0 });
  }
  // Low and close on no lane, unless a line that is on screen already says so:
  // a third warning, or the second of two merged into one line, says nothing.
  const saidOff = new Set(lines.slice(0, SPOKEN_LINES).flatMap((l) => (l.alert.category === "weather-shift" ? [] : l.alert.flightIds)));
  const low = lowOffLane(state, onLane).filter((f) => !saidOff.has(f.id));
  const nothingHeard = lost.length > 0 && state.flights.length === 0 && (state.surface ?? []).length === 0 && (state.heard ?? []).length === 0;
  const tierOfRunway = (id: string) => [id, ...id.split("/")].map((k) => tiers.runways.get(k)).find(Boolean);
  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col font-mono">
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-center-safe overflow-y-auto px-2 py-1">
          {profiles.map((p, i) => (
            <RunwayLane
              key={p.id}
              profile={agedBy(p, laneAgeS)}
              tiers={tiers.flights}
              runwayTier={tierOfRunway(p.id)}
              lost={lost.filter((l) => l.lane === p.id)}
              onHover={setPointed}
              flat={profiles.length > FULL_LANES && idle.has(p.id)}
              // Parallel runways have the same wind: it is written on the first
              // of them, and on any that is coloured. Seen live at Kennedy with
              // 36 kt gusting across the 13s: 13R/31L was drawn red for
              // crosswind with no figures, and the figures were on 13L/31R.
              showWind={tierOfRunway(p.id) !== undefined || !profiles.slice(0, i).some((q) => sameWind(q.wind, p.wind))}
            />
          ))}
          {profiles.length === 0 && (
            <p className="p-8 text-xl text-[var(--color-text-dim)]">
              This picture has no runway line to draw from the side. The plan view on the right is all of it.
            </p>
          )}
        </div>
        {layout.plan && <ResizeHandle field="planPct" from="right" label="Width of the plan view" />}
        {layout.plan && (
        <aside className="hidden shrink-0 flex-col overflow-hidden lg:flex" style={{ width: `${layout.planPct}%` }}>
          <RadarMap state={shown} highlightedIds={pointed ? [pointed] : NONE} companion ghosts={ghosts} {...radar} />
          {layout.plot && (
          <div className="flex-none border-t border-[var(--color-line)] px-2 pt-1">
            <SeparationPlot state={shown} />
          </div>
          )}
        </aside>
        )}
      </div>
      <div className="relative border-t border-[var(--color-line)]">
        {lines.slice(0, SPOKEN_LINES).map(({ alert: a, others }) => (
          <div key={a.id} className="flex flex-wrap items-baseline gap-x-4 px-6 py-1.5 text-xl @[1500px]:text-2xl" style={{ color: TIER_COLOR[a.severity] }}>
            <span className="font-bold">{a.severity === "critical" ? "CRIT" : "WARN"}</span>
            <span className="font-bold">
              {said(a)}
              {trend(a, state)}
              {others > 0 && `, and ${others} more like it`}
            </span>
            {/* What was observed, not what to do about it: an instruction is the
                one thing here a controller cannot check against the drawing.
                Never cut short: on a picture too narrow for one line it wraps. */}
            <span className="text-[var(--color-text)]">{basis(a, state)}</span>
            {/* The lanes draw only aircraft on a runway's line. Of 29 recorded
                frames with a line like this one, 20 named an aircraft no lane
                drew, all at Kennedy: the words pointed at nothing in the main
                picture. This says where it is drawn. */}
            {offLane(a).length > 0 && (
              <span className="text-base text-[var(--color-text-dim)]">
                {offLane(a).join(" and ")} on no runway&apos;s line
                {/* The plan view is not shown on a narrow screen. */}
                {layout.plan && <span className="hidden lg:inline">: drawn in the plan view</span>}.
              </span>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-baseline gap-x-6 px-6 py-1 text-sm text-[var(--color-text-dim)] @[1500px]:text-base">
          {/* Always in view on a picture made from a feed: an empty runway
              here means nothing was heard on it, which is not the same as empty. */}
          {state.live && <span>Transponders only: vehicles and silent aircraft are not drawn.</span>}
          <details className={keyBeside ? "lg:hidden" : undefined} onToggle={(e) => setKeyOpen(e.currentTarget.open)}>
            <summary className="cursor-pointer">How to read the lanes</summary>
            {/* Over the picture, anchored to the footer: a key that pushed the
                lanes aside would move the marks it explains. One scrolling
                column on a narrow picture; a height limit on columns would
                send the rest sideways into columns nobody can see. Made only while
                open: a closed one is still laid out, and its columns made the
                page ten pixels wider than the window. */}
            {keyOpen && <div className="absolute inset-x-0 bottom-full z-10 max-h-[70vh] gap-8 overflow-y-auto border-t border-[var(--color-line)] bg-[var(--color-bg)] px-6 py-3 leading-snug @[1050px]:max-h-none @[1050px]:columns-4 @[1050px]:font-sans @[1050px]:text-[13px]">
              {/* One column has no room for all 26 rows (2,015 px in a 591 px
                  sheet on a phone), and two or three columns with no height
                  limit would run off the top of a tablet: under four columns'
                  width, one group open at a time. Its own name, so opening it
                  does not close a group in the side key. */}
              <div className="flex max-h-[calc(70vh-1.5rem)] flex-col @[1050px]:hidden"><LaneKey oneOpen name="lane-key-sheet" /></div>
              <div className="hidden @[1050px]:contents"><LaneKey /></div>
            </div>}
          </details>
          {(lines.length > SPOKEN_LINES || quiet > 0 || unusedOn.length > 0 || nothingHeard || far > 0 || low.length > 0) && (
            <span className="lg:ml-auto">
              {/* May shrink and wrap: held to one line it ran off the right of a 1920 px
                  screen at O'Hare, with the reason for the far pairs cut mid-word. */}
              {[
                [
                  lines.length > SPOKEN_LINES ? `${lines.length - SPOKEN_LINES} more warning${lines.length - SPOKEN_LINES > 1 ? "s" : ""}` : "",
                  quiet > 0 ? `${quiet} advisory or forecast` : "",
                ]
                  .filter(Boolean)
                  .join(", ")
                  .replace(/.$/, "$& not put into words here"),
                // What was measured, and why it is down here: the wind, and an empty runway.
                // "No traffic seen there" sat under a lane with an aircraft drawn on
                // it, taxiing across: the words say what was looked for.
                unusedOn.length > 0 ? `Crosswind over the limit on ${unusedOn.join(" and ")}, nothing seen taking off or landing there` : "",
                far > 0 ? `${far} pair${far > 1 ? "s" : ""} inside 2 NM and 1,000 ft more than ${WORDS_WITHIN_NM} NM out, where no runway is known` : "",
                // An empty lane is not an empty sky: one turning between two
                // approaches is fitted to neither runway and drawn on neither lane.
                // Two at most by name: the recordings never have two at once, and a
                // field with helicopters working beside it would fill the line.
                ...low.slice(0, 2).map((f) => `${f.callsign} at ${(Math.round(f.heightFt / 25) * 25).toLocaleString("en-US")} ft, ${f.nm.toFixed(1)} NM from the field, on no runway's line`),
                low.length > 2 ? `${low.length - 2} more under 1,500 ft within 3 NM on no runway's line` : "",
                // Every aircraft gone at once is the feed, not the traffic.
                nothingHeard ? "No aircraft heard in this picture: the outlines are last positions" : "",
              ]
                .filter(Boolean)
                .join(". ")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
