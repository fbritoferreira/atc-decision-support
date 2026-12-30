import { ALL_RECORDINGS } from "#/sim/recorded-replays";
import { projectionBasis } from "#/sim/alert-basis";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type CSSProperties, useState } from "react";
import { ResizeHandle } from "#/components/ScreenLayout";
import { useScreenLayout } from "#/lib/screen-layout";
import { AlertsSidebar } from "#/components/AlertsSidebar";
import { FlightStrips } from "#/components/FlightStrips";
import { GuideStrip } from "#/components/GuideStrip";
import { HeaderBar } from "#/components/HeaderBar";
import { IncidentBanner } from "#/components/IncidentBanner";
import { RadarMap } from "#/components/RadarMap";
import { RunwayGatePanel } from "#/components/RunwayGatePanel";
import { SCENARIOS, type ScenarioId } from "#/sim/scenarios";
import { useSim } from "#/sim/store";
import { seo } from "#/lib/seo";

// Width of the alert column that overlays the scope, in CSS pixels.
const ALERTS_WIDTH = 400;

export const Route = createFileRoute("/")({
  component: Dashboard,
  head: () =>
    seo({
      path: "/",
      title: "ATC Decision Support, live demo",
      description:
        "Interactive air traffic control decision-support prototype: eleven deterministic doctrinal detectors behind a predictive orchestrator, replayed against documented incidents including the 2025 Potomac mid-air.",
    }),
});

// Where a first visit should go. The page opens on routine traffic, which
// raises nothing, and the replays that do raise something sat unannounced in
// a menu. A short pick from the reconstructions of documented accidents,
// each of which the corpus tests assert an alert for.
const START_HERE: ScenarioId[] = [
  "incident-dca-2025",
  "incident-tenerife-1977",
  "incident-lax-1991",
];

function StartHere() {
  const picks = SCENARIOS.filter((s) => START_HERE.includes(s.id)).sort(
    (a, b) => START_HERE.indexOf(a.id) - START_HERE.indexOf(b.id),
  );
  return (
    <div className="mt-6 border-t border-[var(--color-line)] pt-5 text-left">
      <p className="m-0 mb-3 text-[14px] leading-snug text-[var(--color-text)]">
        This is routine traffic, so the display is quiet. Replay an accident
        to see what it flags.
      </p>
      <ul className="m-0 list-none p-0">
        {picks.map((s) => (
          <li key={s.id}>
            <Link
              to="/replay/$id"
              params={{ id: s.id }}
              className="group flex w-full items-baseline justify-between gap-3 border-b border-[var(--color-line)] px-1 py-2.5 text-left no-underline hover:bg-[var(--color-panel-strong)]"
            >
              <span className="text-[14px] font-semibold text-[var(--color-text)] underline decoration-[var(--color-text-dim)] underline-offset-4 group-hover:decoration-[var(--color-text)]">
                {s.name.replace(" · ", ", ")}
              </span>
              <span className="shrink-0 text-right text-[12px] text-[var(--color-text-dim)]">
                {s.incident?.location}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="m-0 mt-3 text-[12px] leading-snug text-[var(--color-text-dim)]">
        The scenario menu holds {SCENARIOS.length} in all, including ones
        built to raise nothing. Recorded traffic from{" "}
        {new Set(ALL_RECORDINGS.map((r) => r.icao)).size} airports replays
        through the same code,{" "}
        <Link to="/replay/$id" params={{ id: "recorded-jfk-2026-04-20" }} search={{ view: "runway" }} className="text-[var(--color-text)] underline underline-offset-2">
          drawn by runway
        </Link>
        .
      </p>
    </div>
  );
}

function Dashboard() {
  const { state, dispatch } = useSim();
  const layout = useScreenLayout();
  const [hovered, setHovered] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [scenario, setScenario] = useState<ScenarioId>("nominal");
  const highlighted = hovered.length > 0 ? hovered : selected;

  const toggleSelect = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );
  };

  const navigate = useNavigate();
  const loadScenario = (id: ScenarioId) => {
    // A documented accident has a screen of its own, with a timeline. The
    // menu used to load it here in place, frozen at one instant, while the
    // list beside it opened the replay: the same name led to two different
    // pictures depending on where it was clicked.
    if (id.startsWith("incident-")) {
      navigate({ to: "/replay/$id", params: { id } });
      return;
    }
    setScenario(id);
    setSelected([]);
    setHovered([]);
    dispatch({ type: "loadScenario", id });
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-[var(--color-bg)] text-[var(--color-text)] tower-display">
      <h1 className="sr-only">
        ATC decision support: live conflict-alerting demo
      </h1>
      <GuideStrip mode="simulation" screen="scope" />
      <HeaderBar
        state={state}
        scenario={scenario}
        onScenario={loadScenario}
        onSpeed={(speed) => dispatch({ type: "setSpeed", speed })}
        onReset={() => loadScenario(scenario)}
      />
      <IncidentBanner
        scenario={scenario}
        onDismiss={() => loadScenario("nominal")}
      />

      {/* From 1024px up: the scope fills the screen with the alerts over its
          top right corner, one status line under it and the flight strips in
          a rail. Below that everything stacks, alerts directly under the
          radar. */}
      <main className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row">
        <div className="flex flex-col lg:min-h-0 lg:flex-1">
          <div className="relative flex flex-col lg:min-h-0 lg:flex-1">
            <div className="flex h-[min(92vw,60vh)] flex-col lg:h-auto lg:min-h-0 lg:flex-1">
              <RadarMap state={state} highlightedIds={highlighted} fitKey={scenario} clearRight={ALERTS_WIDTH + 24} />
            </div>
            <div className="flex p-2 lg:absolute lg:top-3 lg:right-3 lg:bottom-3 lg:w-[400px] lg:items-start lg:p-0 lg:pointer-events-none lg:*:pointer-events-auto">
              <AlertsSidebar
                alerts={state.alerts}
                onHover={setHovered}
                basisOf={(a) => projectionBasis(a, state)}
                empty={
                  scenario === "nominal" ? (
                    <StartHere />
                  ) : undefined
                }
              />
            </div>
          </div>
          {layout.gates && <RunwayGatePanel state={state} />}
        </div>

        {layout.strips && <ResizeHandle field="stripsPct" from="right" label="Width of the flight strips" />}
        <div
          className={`flex max-h-[70vh] flex-col lg:max-h-none lg:min-h-0 lg:w-[var(--strips-w)] lg:shrink-0 ${layout.strips ? "" : "lg:hidden"}`}
          style={{ "--strips-w": `${layout.stripsPct}%` } as CSSProperties}
        >
          <FlightStrips
            state={state}
            highlightedIds={highlighted}
            onSelect={toggleSelect}
          />
        </div>
      </main>
    </div>
  );
}
