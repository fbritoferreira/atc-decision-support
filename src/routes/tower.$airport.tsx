import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { GuideStrip } from "#/components/GuideStrip";
import { TowerPicture } from "#/components/TowerPicture";
import { listAirports, lookupAirport, type Airport } from "#/sim/airports";
import { formatClock } from "#/sim/engine";
import { useLiveSim } from "#/sim/live-store";
import { OLD_AFTER_S, pictureAge } from "#/sim/picture-age";
import { seo } from "#/lib/seo";

// A second way of drawing the same live picture, organised by runway and
// meant to be read from across a tower cab. Kept apart from /live while it is
// being tried, and out of the index.
export const Route = createFileRoute("/tower/$airport")({
  component: TowerRoute,
  head: ({ params }) =>
    seo({
      path: `/tower/${String(params.airport ?? "").toUpperCase()}`,
      title: "Tower screen, by runway",
      description: "An experimental layout of the live picture: each runway drawn from the side.",
      noIndex: true,
    }),
});

function TowerRoute() {
  const { airport } = Route.useParams();
  const apt = lookupAirport(airport);
  if (!apt)
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--color-bg)] font-mono text-[var(--color-text)]">
        Unknown airport {airport.toUpperCase()}.&nbsp;<Link to="/live" className="underline">Browse airports</Link>
      </div>
    );
  return <TowerScreen apt={apt} />;
}

function TowerScreen({ apt }: { apt: Airport }) {
  const { state } = useLiveSim(apt);
  const navigate = useNavigate();
  // The age of the picture counts up between polls.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const { ageS, old, words: oldWords } = pictureAge(state, now);
  const w = state.weather;
  const observed = state.weatherObservedFor === apt.icao;
  return (
    <div className="tower-display flex min-h-screen w-full flex-col bg-[var(--color-bg)] font-mono text-[var(--color-text)] lg:h-screen lg:overflow-hidden">
      <h1 className="sr-only">{apt.name} tower screen, by runway</h1>
      {/* Opened cold, this reads as a real tower position. The strip says it is not. */}
      <div className="font-sans">
        <GuideStrip mode="live" screen="lanes" />
      </div>
      <header className="flex flex-wrap items-baseline gap-x-8 gap-y-1 border-b border-[var(--color-line)] px-6 py-3">
        {/* The airport's name is the switch: a wall screen has no room for a separate control. */}
        <select
          name="airport"
          aria-label="Airport"
          value={apt.icao}
          onChange={(e) => navigate({ to: "/tower/$airport", params: { airport: e.target.value } })}
          className="cursor-pointer appearance-none bg-transparent text-3xl font-bold text-[var(--color-text)]"
        >
          {listAirports().map((a) => (
            <option key={a.icao} value={a.icao} className="bg-[var(--color-panel)] text-base font-normal">
              {a.icao}
            </option>
          ))}
        </select>
        <span suppressHydrationWarning className="text-3xl tabular-nums">{formatClock(state.clockMin)}</span>
        <span className="text-xl">
          {observed ? (
            <>
              {w.windDirDeg}°/{w.windKts}
              {w.gustsKts > w.windKts ? `G${w.gustsKts}` : ""}
              <span className="text-[var(--color-text-dim)]"> kt · vis {w.visibilityNm} NM · ceiling {w.ceilingFt} ft · </span>
              {w.condition}
            </>
          ) : (
            <span className="text-[var(--color-text-dim)]">no weather observation yet</span>
          )}
        </span>
        {/* What the picture is made from and how old it is, always in view:
            an empty runway below means no transponder was heard on it. */}
        <span suppressHydrationWarning className="ml-auto text-base text-[var(--color-text-dim)]">
          {state.liveError ? (
            <span className="font-bold text-[var(--color-text)]">FEED ERROR: {state.liveError}</span>
          ) : (
            <>
              {state.flights.length + (state.surface?.length ?? 0)} aircraft heard ·{" "}
              <span className={state.liveStale || (ageS ?? 0) > OLD_AFTER_S ? "font-bold text-[var(--color-text)]" : ""}>
                {ageS === undefined ? "age unknown" : `${state.liveStale ? "STALE, " : ""}${ageS} s old`}
              </span>
            </>
          )}
        </span>
      </header>

      {old && (
        <p role="status" className="m-0 border-b border-[var(--color-text)] px-6 py-2 text-xl font-bold lg:text-2xl">
          {oldWords}
        </p>
      )}
      <main className={`flex min-h-0 flex-1 flex-col ${old ? "opacity-40" : ""}`}>
        <TowerPicture state={state} nowS={now / 1000} ageS={ageS} radar={{ center: apt.arp, mapIcao: apt.icao, fitKey: apt.icao, openRangeNm: 10 }} />
      </main>
      <div className="px-6 pb-1 text-sm">
        <Link to="/live/$airport" params={{ airport: apt.icao }} className="text-[var(--color-text-dim)] underline underline-offset-4">
          Map display
        </Link>
      </div>
    </div>
  );
}
