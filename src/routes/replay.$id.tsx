import { projectionBasis } from "#/sim/alert-basis";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { AlertsSidebar } from "#/components/AlertsSidebar";
import { RunwayGatePanel } from "#/components/RunwayGatePanel";
import { GuideStrip } from "#/components/GuideStrip";
import { ResizeHandle } from "#/components/ScreenLayout";
import { useScreenLayout } from "#/lib/screen-layout";
import { RadarMap } from "#/components/RadarMap";
import { LaneKey, TowerPicture } from "#/components/TowerPicture";
import { tick } from "#/sim/engine";
import { alertSubject } from "#/sim/lifecycle";
import { runPredictiveRules } from "#/sim/predict";
import { SCENARIOS, type Scenario } from "#/sim/scenarios";
import { AIRPORTS } from "#/sim/airports";
import { ALL_RECORDINGS, ORDINARY_RECORDINGS, RECORDED_REPLAYS, type RecordedReplay } from "#/sim/recorded-replays";
import { radioPicture, REPLAY_TRACKS, type ReplayEvent, trackedState, trackSpan } from "#/sim/replay-tracks";
import type { RunwayEnds } from "#/sim/runway-ends-data";
import type { Alert, AlertSeverity, SimState, TrailPoint } from "#/sim/types";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/replay/$id")({
  component: ReplayPage,
  // Which drawing of the frames is on screen is part of the address, so a
  // link, a reload and the next recording picked all keep it.
  validateSearch: (search: Record<string, unknown>): { view?: "runway" } => (search.view === "runway" ? { view: "runway" } : {}),
  head: ({ params }) => {
    const scenario = REPLAYS.find((s) => s.id === params.id);
    const rec = ALL_RECORDINGS.find((r) => r.id === params.id);
    if (rec) {
      return seo({
        path: `/replay/${rec.id}`,
        title: `${rec.place}, ${rec.year}: replay from recorded ADS-B`,
        description: `${rec.summary} Recorded public ADS-B positions replayed through the conflict-detection stack.`,
      });
    }
    if (!scenario?.incident) {
      return seo({
        path: `/replay/${params.id}`,
        title: "Unknown replay",
        description: "That replay is not in the set. Pick one from the list.",
        noIndex: true,
      });
    }
    return seo({
      path: `/replay/${scenario.id}`,
      title: `${placeOf(scenario)}, ${scenario.incident.year}: replay`,
      description: `${scenario.incident.summary} Replayed through the conflict-detection stack as a simulated reconstruction.`,
    });
  },
});

/** The reconstructions of documented events: the scenarios that carry a report. */
const REPLAYS = SCENARIOS.filter((s) => s.incident && s.id.startsWith("incident-"));

const placeOf = (s: Scenario) => s.incident?.location.replace(/ \(.*/, "") ?? s.name;

const STEP_S = 5;
const MAX_FRAMES = 96; // eight minutes
const TRAIL_FRAMES = 12;
const ALERTS_WIDTH = 400;
/** The replay's own card, top left over the map display. */
const CARD_WIDTH = 440;

const TIER_VAR: Record<AlertSeverity, string> = {
  critical: "var(--color-critical)",
  warning: "var(--color-warning)",
  advisory: "var(--color-advisory)",
  info: "var(--color-info)",
};
const TIER_WORD: Record<AlertSeverity, string> = {
  critical: "critical",
  warning: "warning",
  advisory: "advisory",
  info: "predicted",
};
const RANK: Record<AlertSeverity, number> = { info: 0, advisory: 1, warning: 2, critical: 3 };

/** Seconds from the encoded moment as a clock: "2:05" after it, "−2:05" before. */
const clockAt = (sec: number) => {
  const s = Math.abs(Math.round(sec));
  return `${sec < -0.5 ? "−" : ""}${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

type LaneCell = Pick<Alert, "severity" | "title" | "detail">;
type Lane = { key: string; label: string; cells: (LaneCell | undefined)[] };

type RadioFinding = ReturnType<typeof radioPicture>["findings"][number];
/** A radio finding in words, with the scenario's callsigns. */
const findingText = ({ use, occupant }: RadioFinding, callsign: Map<string, string>) => {
  const a = callsign.get(use.call.flight) ?? use.call.flight;
  const b = callsign.get(occupant.call.flight) ?? occupant.call.flight;
  const does =
    use.call.does === "land"
      ? "cleared to land"
      : use.call.by === "pilot"
        ? "says it is taking off"
        : "cleared for take-off";
  return {
    title: `${a} ${does} on ${use.call.runway}; by the radio ${b} still holds it`,
    detail: `${b} was put on ${occupant.call.runway} at ${clockAt(occupant.t)}. Since then the radio has no take-off clearance for it and no report that it is clear.`,
    flightIds: [use.call.flight, occupant.call.flight],
  };
};
/** `lane` tells apart two alerts of one kind that change on the same frame; their heads read the same. */
type Mark = { frame: number; tier: AlertSeverity | "event"; head: string; body: string; lane?: string };
const markColor = (m: Mark) => (m.tier === "event" ? "var(--color-text)" : TIER_VAR[m.tier]);
/** The marks of each frame together, gravest first; a radio line ranks under an advisory and over an information line or an "ends". */
const momentsOf = (marks: Mark[]): Mark[][] => {
  const rank = (m: Mark) => (m.tier === "event" ? 0.5 : RANK[m.tier]);
  const by = new Map<number, Mark[]>();
  for (const m of marks) by.set(m.frame, [...(by.get(m.frame) ?? []), m]);
  return [...by.values()].map((g) => g.sort((a, b) => rank(b) - rank(a)));
};

/** Everything the screen draws, whichever kind of replay it came from. */
type View = {
  id: string;
  mode: "simulation" | "recorded";
  /**
   * Whether heights in the frames come from a record: a recording, or a
   * reconstruction with a lead-up track. Without one the simulator steps an
   * arrival down to fixed floors, which is not a descent anyone flew, so the
   * side view, whose whole second axis is height, is not offered.
   */
  heights: boolean;
  title: string;
  blurb: string;
  caveats?: string[];
  /** The line beside the transport controls: what zero is. */
  note: string;
  frames: SimState[];
  /** What was said and done, from the report. */
  radio?: {
    events: ReplayEvent[];
    callsign: Map<string, string>;
    /** What the sound and the text are, printed under them. */
    note: string;
    /** One continuous recording in place of a clip per call. */
    tape?: { src: string; startS: number };
  };
  lanes: Lane[];
  /** Alert rows left off the timeline, on traffic the event is not about. */
  moreLanes: number;
  marks: Mark[];
  last: number;
  startFrame: number;
  radar: { center?: { lat: number; lon: number }; mapIcao?: string; runwayEnds?: Record<string, RunwayEnds>; archivedRadar?: { url: string; halfNm: number; label: string }; recorded?: boolean; openRangeNm?: number };
  post?: string;
};

/** The trail each aircraft has flown over the last minute of frames. */
const trailsAt = (frames: { flights: SimState["flights"] }[], i: number) => {
  const trails: Record<string, TrailPoint[]> = {};
  for (const f of frames[i].flights) {
    trails[f.id] = frames
      .slice(Math.max(0, i - TRAIL_FRAMES), i + 1)
      .flatMap((fr) => fr.flights.filter((g) => g.id === f.id))
      .map((g) => ({ x: g.positionNm.x, y: g.positionNm.y, alt: g.altitudeFt, track: g.headingDeg }));
  }
  return trails;
};

/** One lane per alert followed across the frames. */
const lanesOf = (frames: SimState[], last: number, callsign: Map<string, string>) => {
  const lanes = new Map<string, Lane>();
  for (let i = 0; i <= last; i++) {
    for (const a of frames[i].alerts) {
      const key = alertSubject(a);
      if (!lanes.has(key)) {
        const who =
          a.category === "weather-shift"
            ? ""
            : a.category === "cascading-delay"
              ? (a.runwayId ?? "")
              : a.flightIds.map((id) => callsign.get(id) ?? id).join(" / ");
        lanes.set(key, {
          key,
          label: `${a.category.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())}${who ? `, ${who}` : ""}`,
          cells: [],
        });
      }
      (lanes.get(key) as Lane).cells[i] = a;
    }
  }
  return [...lanes.values()];
};

const namesLowerEndFirst = (runwayId: string) => {
  const [first, second] = runwayId.split("/").map((n) => Number.parseInt(n, 10));
  return second !== undefined && first < second;
};

/** A mark wherever a lane's alert is raised, ends or changes tier. */
const marksOf = (lanes: Lane[], last: number) => {
  const marks: Mark[] = [];
  for (const lane of lanes) {
    // The whole label, callsigns included: seven changes at one moment read "Proximity conflict: ends" seven times.
    const name = lane.label;
    for (let i = 0; i <= last; i++) {
      const now = lane.cells[i];
      const before = i > 0 ? lane.cells[i - 1] : undefined;
      if (now && !before) {
        marks.push({ frame: i, tier: now.severity, head: `${name}: ${TIER_WORD[now.severity]} raised`, body: `${now.title}. ${now.detail}`, lane: lane.key });
      } else if (!now && before) {
        marks.push({ frame: i, tier: "info", head: `${name}: ends`, body: before.title, lane: lane.key });
      } else if (now && before && now.severity !== before.severity) {
        const dir = RANK[now.severity] > RANK[before.severity] ? "up" : "down";
        marks.push({ frame: i, tier: now.severity, head: `${name}: steps ${dir} to ${TIER_WORD[now.severity]}`, body: `${now.title}. ${now.detail}`, lane: lane.key });
      }
    }
  }
  return marks;
};

/**
 * Runs the scenario forward from its encoded moment and records every frame:
 * the same engine and the same detectors the scenario screen uses, sampled
 * every five seconds. Nothing here is authored; the timeline below is drawn
 * from what this returns.
 */
const buildReplay = (scenario: Scenario): View => {
  const track = REPLAY_TRACKS[scenario.id];
  const base = scenario.build();
  // With a lead-up track the replay runs from the track's first fix to the
  // encoded moment, on a five-second grid that ends exactly on it. Each frame
  // is the scenario's own flights with the track's position, heading and
  // speed substituted; an aircraft is absent until its first fix.
  const span = track ? trackSpan(track) : undefined;
  const startFrame = span ? Math.ceil(span.start / STEP_S) : 0;
  const tracked = (frameNo: number): SimState =>
    track ? trackedState(track, base, (startFrame + frameNo) * STEP_S) : base;
  let st: SimState = { ...(track ? tracked(0) : base), speed: 1, trails: {} };
  const callsign = new Map(base.flights.map((f) => [f.id, f.callsign]));
  const frames: SimState[] = [];
  let lastAlertFrame = 0;
  const frameCount = track ? -startFrame : MAX_FRAMES;
  for (let i = 0; i <= frameCount; i++) {
    const alerts = runPredictiveRules(st);
    if (alerts.length) lastAlertFrame = i;
    frames.push({ ...st, alerts, trails: {}, speed: 0 });
    frames[i].trails = trailsAt(frames, i);
    st = track ? { ...tracked(i + 1), speed: 1, trails: {} } : tick(st, STEP_S / 60);
  }
  // Long enough to see every alert end, never shorter than two minutes.
  const last = track ? frameCount : Math.min(MAX_FRAMES, Math.max(24, lastAlertFrame + 6));
  const lanes = lanesOf(frames, last, callsign);
  // One more lane for what the radio alone shows, on the same frames.
  const radio = track?.events.length
    ? {
        events: track.events,
        callsign,
        note: `The runway calls are entered by hand from the report. No speech recognition runs here, and no positions are read for this check. The sound is a synthetic voice, not the recording. ${
          track.quoted
            ? "Its words are the calls as the report quotes them."
            : "Its words are standard radio phraseology written from the report's account of each call, not a verbatim transcript."
        }`,
      }
    : undefined;
  if (radio) {
    const cells: Lane["cells"] = [];
    for (let i = 0; i <= last; i++) {
      const found = radioPicture(radio.events, (startFrame + i + 0.5) * STEP_S).findings[0];
      if (found) cells[i] = { severity: "warning", ...findingText(found, callsign) };
    }
    if (cells.length) lanes.unshift({ key: "radio", label: "Radio check, clearances alone", cells });
  }
  const marks = marksOf(lanes, last);
  // What was said and done, from the report, as marks of their own.
  for (const e of track?.events ?? []) {
    const frame = Math.round(e.t / STEP_S) - startFrame;
    if (frame >= 0 && frame <= last) marks.push({ frame, tier: "event", head: e.who, body: `${e.text} (${e.source})` });
  }
  return {
    id: scenario.id,
    mode: "simulation",
    heights: Boolean(track),
    title: `${placeOf(scenario)}, ${scenario.incident?.year}`,
    blurb: `${scenario.incident?.summary} Simulated reconstruction from ${scenario.incident?.report}.`,
    caveats: track?.caveats,
    note: track
      ? `Zero is ${track.zero ?? "the collision"}. Diamonds on the top row are what was said and done, from the accident report.`
      : "Time runs from the moment the reconstruction encodes. It does not show what led up to it.",
    frames,
    radio,
    lanes,
    moreLanes: 0,
    marks,
    last,
    startFrame,
    radar: track
      ? {
          center: track.arp,
          mapIcao: track.icao,
          // The scope labels the first of the two ends it is given with the
          // first name. A track's first end is the lower-numbered one, so a
          // strip named by one end, or with the higher number first as
          // Linate's 36R/18L is, has its ends exchanged to match its name.
          runwayEnds: {
            [track.runwayId]: namesLowerEndFirst(track.runwayId)
              ? track.ends
              : { leLat: track.ends.heLat, leLon: track.ends.heLon, heLat: track.ends.leLat, heLon: track.ends.leLon },
          },
          openRangeNm: track.openRangeNm,
        }
      : {},
  };
};

/** What `scripts/replay-archive.mjs --screen` writes. */
type RecordedFile = {
  step: number;
  base: Omit<SimState, "flights" | "alerts" | "trails">;
  /** `silent` names the aircraft in a frame that the recording does not hear again: see scripts/replay-archive.mjs. */
  frames: { flights: SimState["flights"]; alerts: Alert[]; surface?: SimState["surface"]; silent?: string[]; heard?: string[] }[];
};

const MAX_LANES = 8;

/** Turns a recorded file into the same view. The frames are drawn as written. */
const buildRecorded = (rec: RecordedReplay, recorded: RecordedFile): View => {
  // An aircraft past the end of its recorded track is not drawn flying on.
  const file: RecordedFile = {
    ...recorded,
    frames: recorded.frames.map((fr) =>
      fr.silent
        ? { ...fr, flights: fr.flights.filter((f) => !fr.silent?.includes(f.id)), surface: fr.surface?.filter((c) => !fr.silent?.includes(c.id)) }
        : fr,
    ),
  };
  const frames: SimState[] = file.frames.map((fr, i) => ({
    ...file.base,
    flights: fr.flights,
    alerts: fr.alerts,
    surface: fr.surface,
    // A file written before the builder recorded it has no list, and the screen then falls back to what is drawn.
    heard: fr.heard && [...fr.flights.map((f) => f.id), ...(fr.surface ?? []).map((c) => c.id), ...fr.heard],
    trails: trailsAt(file.frames, i),
    speed: 0,
  }));
  const last = frames.length - 1;
  const callsign = new Map(
    frames.flatMap((fr) => [...fr.flights, ...(fr.surface ?? [])].map((f) => [f.id, f.callsign] as const)),
  );
  const lanes = lanesOf(frames, last, callsign);
  // The event's own aircraft first; a busy airport raises alerts on others too.
  const about = (l: Lane) => (rec.focus.some((id) => l.key.includes(id)) ? 0 : 1);
  const shown = [...lanes].sort((a, b) => about(a) - about(b)).slice(0, MAX_LANES);
  return {
    id: rec.id,
    mode: "recorded",
    heights: true,
    title: `${rec.place}, ${rec.year}`,
    blurb: `${rec.summary} Recorded ADS-B positions, replayed through the software.`,
    caveats: rec.caveats,
    note: rec.zeroLabel,
    frames,
    radio: rec.radio && {
      events: rec.radio.events,
      callsign,
      note: rec.radio.note,
      tape: { src: `/replay-audio/${rec.id}/${rec.radio.tape}`, startS: rec.radio.tapeStartS },
    },
    lanes: shown,
    moreLanes: lanes.length - shown.length,
    marks: marksOf(shown, last),
    last,
    startFrame: -Math.round(rec.zeroS / file.step),
    radar: { center: AIRPORTS[rec.icao]?.arp, mapIcao: rec.icao, recorded: true,
      archivedRadar: rec.radarAt === undefined ? undefined : {
        url: `/replays/${rec.id.replace("recorded-", "")}-radar.png`,
        halfNm: 40,
        label: `NEXRAD via Iowa State, ${rec.radarAt}Z${rec.radarNote ? `, ${rec.radarNote}` : ""}`,
      },
      openRangeNm: rec.rangeNm,
    },
    post: rec.post,
  };
};

function ReplayPage() {
  const { id } = Route.useParams();
  const scenario = REPLAYS.find((s) => s.id === id);
  const rec = ALL_RECORDINGS.find((r) => r.id === id);
  if (rec) return <Recorded key={rec.id} rec={rec} />;
  if (!scenario) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-[var(--color-bg)] text-[var(--color-text)]">
        <p className="m-0">That replay is not in the set.</p>
        <Link to="/" className="underline underline-offset-4">
          Back to the display
        </Link>
      </div>
    );
  }
  return <Scripted key={scenario.id} scenario={scenario} />;
}

function Scripted({ scenario }: { scenario: Scenario }) {
  const view = useMemo(() => buildReplay(scenario), [scenario]);
  return <Replay view={view} />;
}

function Recorded({ rec }: { rec: RecordedReplay }) {
  const [file, setFile] = useState<RecordedFile | "failed" | null>(null);
  useEffect(() => {
    let on = true;
    fetch(`/replays/${rec.id.replace("recorded-", "")}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: RecordedFile) => on && setFile(d))
      .catch(() => on && setFile("failed"));
    return () => {
      on = false;
    };
  }, [rec.id]);
  const view = useMemo(() => (file && file !== "failed" ? buildRecorded(rec, file) : null), [rec, file]);
  if (!view) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-[var(--color-bg)] text-[var(--color-text)]">
        <p className="m-0">{file === "failed" ? "The recording did not load. Reload to try again." : "Loading the recording"}</p>
        <Link to="/" className="underline underline-offset-4">
          Back to the display
        </Link>
      </div>
    );
  }
  return <Replay view={view} />;
}

function Replay({ view }: { view: View }) {
  const navigate = useNavigate();
  const { frames, lanes, marks, last, startFrame } = view;
  const clock = (frame: number) => clockAt((startFrame + frame) * STEP_S);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [hovered, setHovered] = useState<string[]>([]);
  // The same frames drawn by runway, from the side, at `?view=runway`. It was
  // held in component state read from the address once: picking another
  // recording dropped back to the map display, and the button changed a view
  // no link could reach.
  const wantsRunway = Route.useSearch().view === "runway";
  const byRunway = wantsRunway && view.heights;
  const layout = useScreenLayout();
  const keyBeside = Boolean(byRunway) && view.radio === undefined && layout.side;
  const [tip, setTip] = useState<Mark[] | null>(null);
  const frame = Math.min(last, Math.floor(t));
  const state = frames[frame];
  const radio = view.radio && radioPicture(view.radio.events, (startFrame + t) * STEP_S);
  const callsignOf = (id: string) => view.radio?.callsign.get(id) ?? id;
  // Sound: each radio call has a clip made ahead of time by
  // scripts/gen-replay-voice.py, a synthetic voice speaking the call's `say`
  // wording. It is not the tape and not a quotation. Calls are spoken one
  // after another, as on a frequency: a clearance and its readback two
  // seconds apart land in the same frame, and both are heard, in order.
  const [voice, setVoice] = useState(false);
  const rateRef = useRef(1);
  const playingClip = useRef<HTMLAudioElement | null>(null);
  const queue = useRef<string[]>([]);
  const spokenTo = useRef(Number.NaN);
  // The replay's clock to the tenth of a second, so a call is spoken when it
  // was made and not at the next five-second frame.
  const cut = (startFrame + t) * STEP_S;
  const tape = view.radio?.tape;
  useEffect(() => {
    const events = view.radio?.events;
    if (!voice || !playing || !events) {
      queue.current = [];
      playingClip.current?.pause();
      playingClip.current = null;
      spokenTo.current = Number.NaN;
      return;
    }
    if (tape) {
      // A recording runs alongside the replay; it is pulled back onto the
      // replay's clock whenever the two are more than a second apart.
      const at = cut - tape.startS;
      const audio = playingClip.current ?? new Audio(tape.src);
      if (!playingClip.current) {
        playingClip.current = audio;
        audio.playbackRate = rateRef.current;
        audio.currentTime = Math.max(0, at);
        audio.play().catch(() => undefined);
      } else if (Math.abs(audio.currentTime - at) > 1 && !audio.ended) {
        audio.currentTime = Math.max(0, at);
      }
      return;
    }
    // Only the last five seconds' calls: a jump along the timeline does not
    // speak everything it skipped.
    const from = spokenTo.current >= cut - STEP_S && spokenTo.current <= cut ? spokenTo.current : cut - STEP_S;
    spokenTo.current = cut;
    events.forEach((e, i) => {
      if (e.say && e.t > from && e.t <= cut) queue.current.push(`/replay-audio/${view.id}/${i}.mp3`);
    });
    const next = () => {
      const clip = queue.current.shift();
      if (!clip) {
        playingClip.current = null;
        return;
      }
      const audio = new Audio(clip);
      audio.playbackRate = rateRef.current;
      audio.onended = next;
      playingClip.current = audio;
      // A blocked or missing clip is skipped; the text on screen covers it.
      audio.play().catch(next);
    };
    if (!playingClip.current) next();
  }, [voice, playing, cut, view, tape]);
  useEffect(() => () => playingClip.current?.pause(), []);
  // The voice runs at the replay's speed, and a change of speed reaches the
  // clip already playing. The browser keeps the pitch.
  useEffect(() => {
    rateRef.current = rate;
    if (playingClip.current) playingClip.current.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setT((prev) => {
        const next = prev + (rate * 0.1) / STEP_S;
        if (next >= last) {
          setPlaying(false);
          return last;
        }
        return next;
      });
    }, 100);
    return () => clearInterval(timer);
  }, [playing, rate, last]);

  const pct = (f: number) => `${(f / last) * 100}%`;
  // A label at each whole minute of the replay's own clock.
  const minutes = Array.from({ length: last + 1 }, (_, f) => f).filter(
    (f) => ((startFrame + f) * STEP_S) % 60 === 0,
  );

  return (
    <div className="tower-display flex min-h-screen w-full flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      <GuideStrip mode={view.mode} screen={byRunway ? "lanes" : "scope"} />

      <main className={`relative flex flex-col lg:min-h-0 lg:flex-1 ${byRunway ? "lg:flex-row" : ""}`}>
        {/* On the lane screen a viewer may put this column away or drag it wider; "Layout" in the strip above brings it back. Below 1024 px it stacks and is always shown. */}
        <div
          className={`flex flex-col gap-3 ${byRunway ? `lg:w-[var(--side-w)] lg:shrink-0 lg:overflow-y-auto lg:p-3 ${layout.side ? "" : "lg:hidden"}` : "lg:absolute lg:top-3 lg:left-3 lg:z-10 lg:max-w-[440px]"}`}
          style={{ "--side-w": `${layout.sidePct}%` } as CSSProperties}
        >
        <header className="panel px-4 py-3">
          <h1 className="m-0 text-[22px] leading-tight font-semibold">
            {view.title}
          </h1>
          <p className="m-0 mt-1.5 text-[13px] leading-snug text-[var(--color-text-dim)]">
            {view.blurb}
          </p>
          {view.caveats && (
            <details className="mt-2 text-[12px] leading-snug text-[var(--color-text-dim)]">
              <summary className="cursor-pointer text-[var(--color-text)]">What this picture is, and is not</summary>
              <ul className="m-0 mt-1.5 list-disc pl-4">
                {view.caveats.map((c) => (
                  <li key={c} className="mb-1">
                    {c}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
            <select
              name="replay"
              aria-label="Replay"
              value={view.id}
              onChange={(e) => navigate({ to: "/replay/$id", params: { id: e.target.value }, search: wantsRunway ? { view: "runway" } : {} })}
              className="max-w-full rounded-sm border border-[var(--color-line)] bg-[var(--color-panel-strong)] px-2 py-1 text-[var(--color-text)]"
            >
              <optgroup label="Recent events, from recorded ADS-B">
                {RECORDED_REPLAYS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name.replace(" (recorded)", "")}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Ordinary traffic, from recorded ADS-B">
                {ORDINARY_RECORDINGS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name.replace(" (recorded)", "")}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Documented accidents, reconstructed">
                {REPLAYS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name.replace(" · ", ", ")}
                  </option>
                ))}
              </optgroup>
            </select>
            {view.heights && <button
              type="button"
              aria-pressed={byRunway}
              onClick={() => navigate({ to: "/replay/$id", params: { id: view.id }, search: byRunway ? {} : { view: "runway" }, replace: true })}
              className="rounded-sm border border-[var(--color-line)] px-2 py-0.5 text-[var(--color-text-dim)] aria-pressed:border-[var(--color-text)] aria-pressed:text-[var(--color-text)]"
            >
              By runway
            </button>}
            {wantsRunway && !view.heights && (
              // The address asks for the side view and this replay has none: say so, since the map view arriving in its place looks like the answer.
              <span className="basis-full text-[var(--color-text-dim)]">
                No by-runway view of this replay: its heights are stepped by the simulator, not taken from a record.
              </span>
            )}
            <Link to="/" className="text-[var(--color-text-dim)] underline underline-offset-4 hover:text-[var(--color-text)]">
              Back to the display
            </Link>
            {view.post && (
              <a
                href={`https://www.fbritoferreira.com/blog/what-public-data-shows-about/${view.post}/`}
                className="text-[var(--color-text-dim)] underline underline-offset-4 hover:text-[var(--color-text)]"
              >
                The measurements
              </a>
            )}
          </div>
        </header>
        {radio && view.radio && (
          <section aria-label="Radio" className="panel px-4 py-3 text-[14px] leading-snug">
            <div className="flex items-center justify-between gap-3">
              <h2 className="m-0 text-[16px] font-semibold">Radio</h2>
              <button
                type="button"
                aria-pressed={voice}
                onClick={() => setVoice((v) => !v)}
                className="rounded-sm border border-[var(--color-line)] px-2 py-0.5 text-[12px] text-[var(--color-text-dim)] aria-pressed:border-[var(--color-text)] aria-pressed:text-[var(--color-text)]"
              >
                {voice ? "Sound on" : "Sound off"}
              </button>
            </div>
            {radio.heard.length === 0 ? (
              <p className="m-0 mt-1.5 text-[var(--color-text-dim)]">Nothing on the frequency yet.</p>
            ) : (
              <ol className="m-0 mt-1.5 list-none p-0">
                {radio.heard.slice(-3).map((e) => (
                  <li key={`${e.t}-${e.who}`} className="mb-1 text-[var(--color-text-dim)] last:text-[var(--color-text)]">
                    <span className="mr-2 font-mono">{clockAt(e.t)}</span>
                    {e.who}: {e.text}
                  </li>
                ))}
              </ol>
            )}
            {radio.holding.map((h) => (
              <p key={h.call.flight} className="m-0 mt-2">
                On {h.call.runway} by the radio: {callsignOf(h.call.flight)}, since {clockAt(h.t)}
              </p>
            ))}
            {radio.findings.map((f) => {
              const text = findingText(f, view.radio?.callsign ?? new Map());
              return (
                <p
                  key={text.title}
                  role="alert"
                  onMouseEnter={() => setHovered(text.flightIds)}
                  onMouseLeave={() => setHovered([])}
                  className="m-0 mt-2 border-l-4 border-[var(--color-warning)] pl-2.5 text-[15px] font-semibold"
                >
                  {text.title}.
                  <span className="mt-0.5 block text-[13px] font-normal text-[var(--color-text-dim)]">{text.detail}</span>
                </p>
              );
            })}
            <p className="m-0 mt-2 text-[12px] text-[var(--color-text-dim)]">{view.radio.note}</p>
          </section>
        )}
        {/* The column is free under the card, and whoever opens a recording
            is reading these marks for the first time. Wide screens only:
            stacked, it would push the lanes off the first screen. Not beside
            a radio panel: that takes the column as the replay runs (56 px
            left at Los Angeles 1991), and the key's names went under the
            fold. Those replays keep the key in the sheet under the lanes. */}
        {keyBeside && (
          <section aria-label="How to read the lanes" className="hidden px-1 text-[13px] leading-snug text-[var(--color-text-dim)] lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
            <LaneKey oneOpen />
          </section>
        )}
        </div>

        {byRunway && layout.side && <ResizeHandle field="sidePct" from="left" label="Width of the left column" />}
        {byRunway ? (
          <div className="flex min-h-[60vh] min-w-0 flex-col lg:min-h-0 lg:flex-1">
            <TowerPicture state={state} nowS={frame * STEP_S} keyBeside={keyBeside} radar={{ fitKey: view.id, ...view.radar }} />
          </div>
        ) : (
        <div className="flex flex-col lg:min-h-0 lg:flex-1">
          {/* The alert panel lies over the plan view only. It used to lie over
              this whole column, and at Kennedy the strip of the fourth runway,
              the one the recording is about, was under it. */}
          <div className="relative flex flex-col lg:min-h-0 lg:flex-1">
            <div className="flex h-[min(92vw,60vh)] flex-col lg:h-auto lg:min-h-0 lg:flex-1">
              <RadarMap
                state={state}
                highlightedIds={hovered}
                fitKey={view.id}
                clearRight={ALERTS_WIDTH + 24}
                clearLeft={CARD_WIDTH + 24}
                {...view.radar}
              />
            </div>
            <div className="flex p-2 lg:pointer-events-none lg:absolute lg:top-3 lg:right-3 lg:bottom-3 lg:w-[400px] lg:items-start lg:p-0 lg:*:pointer-events-auto">
              <AlertsSidebar key={view.id} alerts={state.alerts} onHover={setHovered} nowS={frame * STEP_S} basisOf={(a) => projectionBasis(a, state)} />
            </div>
          </div>
          {/* The replay's state carries no observation of its own to print. */}
          {layout.gates && <RunwayGatePanel state={state} weather={false} />}
        </div>
        )}
      </main>

      {/* The timeline: one lane per alert, coloured by tier along its length,
          with a mark at every change. Everything on it is computed from the
          frames above; time zero is the moment the scenario encodes. */}
      <section aria-label="Timeline" className="border-t border-[var(--color-line)] bg-[var(--color-panel)] px-4 pt-3 pb-2">
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            type="button"
            aria-label={playing ? "Pause" : "Play"}
            onClick={() => {
              if (!playing && t >= last) setT(0);
              setPlaying((p) => !p);
            }}
            className="h-9 w-9 rounded-full border border-[var(--color-line)] text-[13px] hover:bg-[var(--color-panel-strong)]"
          >
            {playing ? "❚❚" : "▶"}
          </button>
          {/* One snapshot at a time: the picture is a sequence of them, and what
              a lane read on the snapshot before an alert is the thing to look at. */}
          <span className="flex gap-1">
            {([[-1, "‹", "Back one snapshot"], [1, "›", "Forward one snapshot"]] as const).map(([by, sign, label]) => (
              <button
                key={label}
                type="button"
                aria-label={`${label}, ${STEP_S} seconds`}
                title={`${label}, ${STEP_S} s`}
                disabled={by < 0 ? frame <= 0 : frame >= last}
                onClick={() => {
                  setPlaying(false);
                  setT(Math.max(0, Math.min(last, frame + by)));
                }}
                className="h-9 w-7 rounded-sm border border-[var(--color-line)] text-[15px] hover:bg-[var(--color-panel-strong)] disabled:opacity-40"
              >
                {sign}
              </button>
            ))}
          </span>
          <span className="min-w-[5ch] font-mono text-xl tabular-nums">{clock(t)}</span>
          <span className="flex gap-1">
            {[1, 4, 8].map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={rate === r}
                onClick={() => setRate(r)}
                className="rounded-sm border border-[var(--color-line)] px-2 py-0.5 font-mono text-[12px] text-[var(--color-text-dim)] aria-pressed:border-[var(--color-text)] aria-pressed:text-[var(--color-text)]"
              >
                {r}×
              </button>
            ))}
          </span>
          <span className="text-[12px] text-[var(--color-text-dim)] lg:ml-auto">
            {view.note}
          </span>
        </div>

        {/* Wide enough from 1024 px for both callsigns of a pair: at 220 px
            every proximity row read "JZA554 / RPA44…". */}
        <div className={`grid grid-cols-[minmax(0,220px)_1fr] gap-x-3 lg:grid-cols-[minmax(0,300px)_1fr] ${layout.timeline ? "" : "lg:hidden"}`}>
          <div className="pt-[22px]">
            {lanes.map((l) => (
              <div key={l.key} className="h-4 truncate text-[12px] leading-3 text-[var(--color-text-dim)]" title={l.label}>
                {l.label}
              </div>
            ))}
            {lanes.length === 0 && (
              <div className="text-[12px] text-[var(--color-text-dim)]">No alerts in this replay</div>
            )}
            {view.moreLanes > 0 && (
              <div className="text-[11px] leading-3 text-[var(--color-text-dim)]">and {view.moreLanes} more on other traffic</div>
            )}
          </div>
          <div className="relative">
            <div className="relative h-[22px]">
              {/* One diamond for each moment, coloured by the gravest change in it and
                  listing them all: drawn one per change, 17 of the 99 across the
                  recordings lay exactly under another and could not be reached. */}
              {momentsOf(marks).map((g) => (
                <button
                  key={g[0].frame}
                  type="button"
                  aria-label={`${clock(g[0].frame)} ${g.map((m) => m.head).join("; ")}`}
                  onMouseEnter={() => setTip(g)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={() => setTip(g)}
                  onBlur={() => setTip(null)}
                  onClick={() => setT(g[0].frame)}
                  className="absolute top-0.5 z-[3] h-3.5 w-3.5 -translate-x-1/2 rotate-45 border-2 border-black p-0 hover:outline hover:outline-2 hover:outline-[var(--color-text)]"
                  style={{ left: pct(g[0].frame), background: markColor(g[0]) }}
                />
              ))}
              {tip && (
                <div
                  role="tooltip"
                  className="panel absolute bottom-full z-[4] mb-2 w-[320px] border-l-4 px-3 py-2 text-[13px] leading-snug"
                  style={{
                    left: `clamp(0px, calc(${pct(tip[0].frame)} - 160px), calc(100% - 320px))`,
                    borderLeftColor: markColor(tip[0]),
                  }}
                >
                  <span className="font-mono text-[var(--color-text-dim)]">{clock(tip[0].frame)}</span>
                  {tip.map((m, i) => (
                    <span key={`${i}-${m.lane ?? ""}-${m.head}`} className="mt-1 block">
                      {m.head}
                      {/* More than three and the detail is left to the rows below: seven with theirs stood 784 px tall. */}
                      {tip.length <= 3 && <span className="block text-[var(--color-text-dim)]">{m.body}</span>}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {lanes.map((l) => (
              <div key={l.key} className="relative mb-1 h-3 rounded-sm border border-[var(--color-line)] bg-[var(--color-bg)]">
                {l.cells.slice(0, last + 1).map((a, i) =>
                  a ? (
                    <span
                      // One cell per frame: cheap, and a tier change needs no run-length pass.
                      key={i}
                      className="absolute inset-y-0"
                      // A cell runs from its frame to the next. The last frame has no next: it is
                      // a sliver at the end, where a full cell hung ten pixels past the window.
                      style={i === last ? { right: 0, width: 3, background: TIER_VAR[a.severity] } : { left: pct(i), width: `calc(${100 / last}% + 1px)`, background: TIER_VAR[a.severity] }}
                    />
                  ) : null,
                )}
              </div>
            ))}
            <div className="pointer-events-none absolute top-0 bottom-4 z-[2] w-0.5 bg-[var(--color-text)]" style={{ left: pct(t) }} />
            <input
              type="range"
              name="time"
              aria-label="Replay time"
              min={0}
              max={last}
              step={1}
              value={frame}
              onChange={(e) => {
                setPlaying(false);
                setT(Number(e.target.value));
              }}
              className="absolute inset-x-0 top-[22px] z-[1] m-0 w-full cursor-ew-resize opacity-0"
              style={{ height: Math.max(16, lanes.length * 16) }}
            />
            <div className="relative h-4 font-mono text-[11px] text-[var(--color-text-dim)]">
              {minutes.map((f, i) => (
                <span
                  key={f}
                  // On a phone only the ends fit.
                  className={`absolute ${i === 0 || i === minutes.length - 1 ? "" : "hidden sm:inline"}`}
                  // The last one, set at its left edge, ran past the page's right edge and gave a phone a sideways scroll.
                  style={i === minutes.length - 1 && Number.parseFloat(pct(f)) > 92 ? { right: 0 } : { left: pct(f) }}
                >
                  {clock(f)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
