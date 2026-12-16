import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AlertsSidebar } from "#/components/AlertsSidebar";
import { GuideStrip } from "#/components/GuideStrip";
import { RadarMap } from "#/components/RadarMap";
import { tick } from "#/sim/engine";
import { runPredictiveRules } from "#/sim/predict";
import { SCENARIOS, type Scenario } from "#/sim/scenarios";
import type { Alert, AlertSeverity, SimState, TrailPoint } from "#/sim/types";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/replay/$id")({
  component: ReplayPage,
  head: ({ params }) => {
    const scenario = REPLAYS.find((s) => s.id === params.id);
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

const clock = (frame: number) => {
  const s = Math.floor(frame * STEP_S);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** One alert followed across frames. The detectors mint a new id each run, so identity is what the alert is about. */
const laneKey = (a: Alert) =>
  `${a.category}|${a.runwayId ?? ""}|${[...a.flightIds].sort().join(",")}`;

type Lane = { key: string; label: string; cells: (Alert | undefined)[] };
type Mark = { frame: number; tier: AlertSeverity; head: string; body: string };

/**
 * Runs the scenario forward from its encoded moment and records every frame:
 * the same engine and the same detectors the scenario screen uses, sampled
 * every five seconds. Nothing here is authored; the timeline below is drawn
 * from what this returns.
 */
const buildReplay = (scenario: Scenario) => {
  let st: SimState = { ...scenario.build(), speed: 1, trails: {} };
  const callsign = new Map(st.flights.map((f) => [f.id, f.callsign]));
  const frames: SimState[] = [];
  const lanes = new Map<string, Lane>();
  let lastAlertFrame = 0;
  for (let i = 0; i <= MAX_FRAMES; i++) {
    const alerts = runPredictiveRules(st);
    const trails: Record<string, TrailPoint[]> = {};
    for (const f of st.flights) {
      trails[f.id] = frames
        .slice(-TRAIL_FRAMES)
        .flatMap((fr) => fr.flights.filter((g) => g.id === f.id))
        .map((g) => ({ x: g.positionNm.x, y: g.positionNm.y, alt: g.altitudeFt }));
      trails[f.id].push({ x: f.positionNm.x, y: f.positionNm.y, alt: f.altitudeFt });
    }
    frames.push({ ...st, alerts, trails, speed: 0 });
    for (const a of alerts) {
      const key = laneKey(a);
      if (!lanes.has(key)) {
        const who = a.flightIds.map((id) => callsign.get(id) ?? id).join(" / ");
        lanes.set(key, {
          key,
          label: `${a.category.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())}${who ? `, ${who}` : ""}`,
          cells: [],
        });
      }
      (lanes.get(key) as Lane).cells[i] = a;
      lastAlertFrame = i;
    }
    st = tick(st, STEP_S / 60);
  }
  // Long enough to see every alert end, never shorter than two minutes.
  const last = Math.min(MAX_FRAMES, Math.max(24, lastAlertFrame + 6));
  const marks: Mark[] = [];
  for (const lane of lanes.values()) {
    const name = lane.label.split(",")[0];
    for (let i = 0; i <= last; i++) {
      const now = lane.cells[i];
      const before = i > 0 ? lane.cells[i - 1] : undefined;
      if (now && !before) {
        marks.push({ frame: i, tier: now.severity, head: `${name}: ${TIER_WORD[now.severity]} raised`, body: `${now.title}. ${now.detail}` });
      } else if (!now && before) {
        marks.push({ frame: i, tier: "info", head: `${name}: ends`, body: before.title });
      } else if (now && before && now.severity !== before.severity) {
        const dir = RANK[now.severity] > RANK[before.severity] ? "up" : "down";
        marks.push({ frame: i, tier: now.severity, head: `${name}: steps ${dir} to ${TIER_WORD[now.severity]}`, body: `${now.title}. ${now.detail}` });
      }
    }
  }
  return { frames, lanes: [...lanes.values()], marks, last };
};

function ReplayPage() {
  const { id } = Route.useParams();
  const scenario = REPLAYS.find((s) => s.id === id);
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
  return <Replay key={scenario.id} scenario={scenario} />;
}

function Replay({ scenario }: { scenario: Scenario }) {
  const navigate = useNavigate();
  const { frames, lanes, marks, last } = useMemo(() => buildReplay(scenario), [scenario]);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [hovered, setHovered] = useState<string[]>([]);
  const [tip, setTip] = useState<Mark | null>(null);
  const frame = Math.min(last, Math.floor(t));
  const state = frames[frame];
  const incident = scenario.incident;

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
  const minutes = Array.from({ length: Math.floor((last * STEP_S) / 60) + 1 }, (_, k) => k);

  return (
    <div className="tower-display flex min-h-screen w-full flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      <GuideStrip mode="simulation" />

      <div className="relative flex flex-col lg:min-h-0 lg:flex-1">
        <header className="panel px-4 py-3 lg:absolute lg:top-3 lg:left-3 lg:z-10 lg:max-w-[440px]">
          <h1 className="m-0 text-[22px] leading-tight font-semibold">
            {placeOf(scenario)}, {incident?.year}
          </h1>
          <p className="m-0 mt-1.5 text-[13px] leading-snug text-[var(--color-text-dim)]">
            {incident?.summary} Simulated reconstruction from {incident?.report}.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
            <select
              aria-label="Replay"
              value={scenario.id}
              onChange={(e) => navigate({ to: "/replay/$id", params: { id: e.target.value } })}
              className="max-w-full rounded-sm border border-[var(--color-line)] bg-[var(--color-panel-strong)] px-2 py-1 text-[var(--color-text)]"
            >
              {REPLAYS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name.replace(" · ", ", ")}
                </option>
              ))}
            </select>
            <Link to="/" className="text-[var(--color-text-dim)] underline underline-offset-4 hover:text-[var(--color-text)]">
              Back to the display
            </Link>
          </div>
        </header>

        <div className="flex h-[min(92vw,60vh)] flex-col lg:h-auto lg:min-h-0 lg:flex-1">
          <RadarMap state={state} highlightedIds={hovered} fitKey={scenario.id} clearRight={ALERTS_WIDTH + 24} />
        </div>
        <div className="flex p-2 lg:pointer-events-none lg:absolute lg:top-3 lg:right-3 lg:bottom-3 lg:w-[400px] lg:items-start lg:p-0 lg:*:pointer-events-auto">
          <AlertsSidebar alerts={state.alerts} onHover={setHovered} />
        </div>
      </div>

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
            Time runs from the moment the reconstruction encodes. It does not show what led up to it.
          </span>
        </div>

        <div className="grid grid-cols-[minmax(0,220px)_1fr] gap-x-3">
          <div className="pt-[22px]">
            {lanes.map((l) => (
              <div key={l.key} className="h-4 truncate text-[12px] leading-3 text-[var(--color-text-dim)] first-letter:">
                {l.label}
              </div>
            ))}
            {lanes.length === 0 && (
              <div className="text-[12px] text-[var(--color-text-dim)]">No alerts in this replay</div>
            )}
          </div>
          <div className="relative">
            <div className="relative h-[22px]">
              {marks.map((m) => (
                <button
                  key={`${m.frame}-${m.head}`}
                  type="button"
                  aria-label={`${clock(m.frame)} ${m.head}`}
                  onMouseEnter={() => setTip(m)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={() => setTip(m)}
                  onBlur={() => setTip(null)}
                  onClick={() => setT(m.frame)}
                  className="absolute top-0.5 z-[3] h-3.5 w-3.5 -translate-x-1/2 rotate-45 border-2 border-black p-0 hover:outline hover:outline-2 hover:outline-[var(--color-text)]"
                  style={{ left: pct(m.frame), background: TIER_VAR[m.tier] }}
                />
              ))}
              {tip && (
                <div
                  role="tooltip"
                  className="panel absolute bottom-full z-[4] mb-2 w-[320px] border-l-4 px-3 py-2 text-[13px] leading-snug"
                  style={{
                    left: `clamp(0px, calc(${pct(tip.frame)} - 160px), calc(100% - 320px))`,
                    borderLeftColor: TIER_VAR[tip.tier],
                  }}
                >
                  <span className="mr-2 font-mono text-[var(--color-text-dim)]">{clock(tip.frame)}</span>
                  <span className="first-letter:">{tip.head}</span>
                  <span className="mt-0.5 block text-[var(--color-text-dim)]">{tip.body}</span>
                </div>
              )}
            </div>
            {lanes.map((l) => (
              <div key={l.key} className="relative mb-1 h-3 rounded-sm border border-[var(--color-line)] bg-black">
                {l.cells.slice(0, last + 1).map((a, i) =>
                  a ? (
                    <span
                      // One cell per frame: cheap, and a tier change needs no run-length pass.
                      key={i}
                      className="absolute inset-y-0"
                      style={{ left: pct(i), width: `calc(${100 / last}% + 1px)`, background: TIER_VAR[a.severity] }}
                    />
                  ) : null,
                )}
              </div>
            ))}
            <div className="pointer-events-none absolute top-0 bottom-4 z-[2] w-0.5 bg-[var(--color-text)]" style={{ left: pct(t) }} />
            <input
              type="range"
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
              {minutes.map((m) => (
                <span
                  key={m}
                  // On a phone only the ends fit.
                  className={`absolute ${m === 0 || m === minutes.length - 1 ? "" : "hidden sm:inline"}`}
                  style={{ left: pct((m * 60) / STEP_S) }}
                >
                  {m}:00
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
