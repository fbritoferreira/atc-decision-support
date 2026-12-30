import { projectionBasis } from "#/sim/alert-basis";
import { pictureAge } from "#/sim/picture-age";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { ResizeHandle } from "#/components/ScreenLayout";
import { useScreenLayout } from "#/lib/screen-layout";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { AlertsSidebar } from "#/components/AlertsSidebar";
import { GuideStrip } from "#/components/GuideStrip";
import { FlightStrips } from "#/components/FlightStrips";
import { RadarMap } from "#/components/RadarMap";
import { RunwayGatePanel } from "#/components/RunwayGatePanel";
import { FeedUnavailable } from "#/components/FeedUnavailable";
import { AIRPORTS, listAirports, lookupAirport } from "#/sim/airports";
import { formatClock } from "#/sim/engine";
import { useLiveSim } from "#/sim/live-store";
import { canonicalFor, seo } from "#/lib/seo";

// Width of the alert column that overlays the scope, in CSS pixels.
const ALERTS_WIDTH = 400;

export const Route = createFileRoute("/live/$airport")({
  component: LiveAirport,
  head: ({ params }) => {
    const code = String(params.airport ?? "").toUpperCase();
    const airport = lookupAirport(code);
    // An unrecognised code renders the picker rather than an airport, so it is
    // a soft-404: keep it crawlable but out of the index.
    if (!airport) {
      return seo({
        path: `/live/${code}`,
        title: "Unknown airport",
        description:
          "That airport code is not in the live directory. Pick a monitored airport to open its live traffic picture.",
        breadcrumb: [{ name: "Live airports", path: "/live" }],
        noIndex: true,
      });
    }
    const runways = airport.runways.map((r) => r.id).join(", ");
    return seo({
      path: `/live/${airport.icao}`,
      title: `${airport.name} (${airport.icao}) live traffic`,
      description: `Live ADS-B traffic and METAR weather for ${airport.name} (${airport.icao} / ${airport.iata}) in ${airport.city}, run through the conflict-detection stack. Runways ${runways}.`,
      breadcrumb: [
        { name: "Live airports", path: "/live" },
        { name: `${airport.icao}`, path: `/live/${airport.icao}` },
      ],
      nodes: [
        {
          "@type": "Airport",
          "@id": `${canonicalFor(`/live/${airport.icao}`)}#airport`,
          name: airport.name,
          iataCode: airport.iata,
          icaoCode: airport.icao,
          address: { "@type": "PostalAddress", addressLocality: airport.city },
          geo: {
            "@type": "GeoCoordinates",
            latitude: airport.arp.lat,
            longitude: airport.arp.lon,
          },
        },
      ],
    });
  },
});

function AirportSwitcher({ active }: { active: string }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const airports = listAirports();
  const current = AIRPORTS[active];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded border border-[var(--color-line)] px-3 py-1 font-mono text-xs text-[var(--color-text)] hover:bg-[var(--color-panel-strong)]"
      >
        <span className="text-[10px] text-[var(--color-text-dim)]">
          Airport:
        </span>
        <span className="text-[var(--color-phosphor)]">
          {current ? `${current.iata} · ${current.icao}` : active}
        </span>
        <ChevronDown size={12} className="text-[var(--color-text-dim)]" />
      </button>
      {open && (
        <div className="panel absolute top-full left-0 z-20 mt-1 max-h-96 w-[320px] overflow-y-auto">
          {airports.map((a) => (
            <button
              key={a.icao}
              type="button"
              onClick={() => {
                navigate({ to: "/live/$airport", params: { airport: a.icao } });
                setOpen(false);
              }}
              className={`w-full border-b border-[var(--color-line)] px-3 py-2 text-left hover:bg-[var(--color-panel-strong)] ${
                a.icao === active ? "bg-[var(--color-panel-strong)]" : ""
              }`}
            >
              <div className="flex items-baseline gap-2">
                <span className="font-mono font-bold text-[var(--color-phosphor)]">
                  {a.iata}
                </span>
                <span className="font-mono text-[10px] text-[var(--color-text-dim)]">
                  {a.icao}
                </span>
              </div>
              <div className="text-[11px] text-[var(--color-text)]">
                {a.name}
              </div>
              <div className="text-[10px] text-[var(--color-text-dim)]">
                {a.city}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function LiveAirport() {
  const { airport } = Route.useParams();
  const apt = lookupAirport(airport);

  if (!apt) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[var(--color-bg)] text-[var(--color-text)]">
        <div className="mb-3 font-mono text-lg text-[var(--color-red)]">
          UNKNOWN AIRPORT · {airport.toUpperCase()}
        </div>
        <div className="mb-6 text-sm text-[var(--color-text-dim)]">
          No airport metadata in the registry. Try ICAO (KJFK) or IATA (JFK).
        </div>
        <Link
          to="/live"
          className="border border-[var(--color-phosphor)] px-3 py-1 font-mono text-xs text-[var(--color-phosphor)] no-underline"
        >
          BROWSE AIRPORTS
        </Link>
      </div>
    );
  }

  return <LiveDashboard icao={apt.icao} />;
}

function LiveDashboard({ icao }: { icao: string }) {
  const apt = useMemo(() => AIRPORTS[icao], [icao]);
  const { state } = useLiveSim(apt);
  const layout = useScreenLayout();
  const [hovered, setHovered] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const highlighted = hovered.length > 0 ? hovered : selected;
  // The age of the picture counts up between polls.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const { old, words: oldWords } = pictureAge(state, now);

  const toggleSelect = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-[var(--color-bg)] text-[var(--color-text)] tower-display">
      <h1 className="sr-only">
        {apt.name} ({apt.icao}) live air traffic
      </h1>
      <GuideStrip mode="live" screen="scope" />
      <main className="relative flex flex-col lg:min-h-0 lg:flex-1">
        {/* The position's nameplate sits on the scope, top left, in place of
            a header row: which tower, the time, and how fresh the feed is. */}
        <header className="panel flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 lg:absolute lg:top-3 lg:left-3 lg:z-10">
          <div className="font-mono text-lg font-bold text-[var(--color-text)]">
            {apt.icao} TWR
          </div>
          {/* Prerendered at build time, hydrated at visit time: the minute differs. */}
          <div
            suppressHydrationWarning
            className="font-mono text-lg text-[var(--color-text)] tabular-nums"
          >
            {formatClock(state.clockMin)}
          </div>
          <span className="font-mono text-xs text-[var(--color-text-dim)] tabular-nums">
            {state.liveError
              ? `feed error: ${state.liveError}`
              : state.liveUpdatedAt
                ? `${state.liveStale ? "STALE, " : "live, "}updated ${Math.max(0, Math.floor((now - state.liveUpdatedAt) / 1000))}s ago`
                : state.flights.length > 0
                  ? "live, age unknown"
                  : "connecting"}
          </span>
          <AirportSwitcher active={icao} />
          <Link
            to="/tower/$airport"
            params={{ airport: apt.icao }}
            className="text-[13px] text-[var(--color-text-dim)] underline underline-offset-4 hover:text-[var(--color-text)]"
          >
            By runway
          </Link>
          <Link to="/" className="text-[13px] text-[var(--color-text-dim)] underline underline-offset-4 hover:text-[var(--color-text)]">
            Replays
          </Link>
          <Link
            to="/squawks"
            target="_blank"
            className="text-[13px] text-[var(--color-text-dim)] underline underline-offset-4 hover:text-[var(--color-text)]"
          >
            Squawks
          </Link>
        </header>

      {/* Drawn as old, and said so across the scope: the cards below it tell a
          controller what to do, from wherever the aircraft were. */}
      {old && (
        <p role="status" className="pointer-events-none m-0 bg-[var(--color-bg)] px-4 py-2 text-center text-lg font-bold lg:absolute lg:inset-x-0 lg:top-1/3 lg:z-20 lg:text-2xl">
          {oldWords}
        </p>
      )}
      {/* A stale picture still has traffic in it and stays on screen labelled
          STALE; only a refusal with nothing cached behind it gets the panel,
          because that is the case where the scope would otherwise be blank. */}
      {state.liveError && state.flights.length === 0 ? (
        <FeedUnavailable error={state.liveError} />
      ) : (
      <div className={`flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row ${old ? "opacity-40" : ""}`}>
        <div className="flex flex-col lg:min-h-0 lg:flex-1">
          <div className="relative flex flex-col lg:min-h-0 lg:flex-1">
            <div className="flex h-[min(92vw,60vh)] flex-col lg:h-auto lg:min-h-0 lg:flex-1">
              <RadarMap state={state} highlightedIds={highlighted} clearRight={ALERTS_WIDTH + 24} center={apt.arp} mapIcao={apt.icao} />
            </div>
            <div className="flex p-2 lg:absolute lg:top-3 lg:right-3 lg:bottom-3 lg:w-[400px] lg:items-start lg:p-0 lg:pointer-events-none lg:*:pointer-events-auto">
              <AlertsSidebar
                alerts={state.alerts}
                tracked={state.trackedAlerts}
                onHover={setHovered}
                basisOf={(a) => projectionBasis(a, state)}
                storageKey={state.tick > 0 && state.sectorId.split(" ")[0] === apt.icao ? `atc-acks:${apt.icao}` : undefined}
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
      </div>
      )}
      </main>
    </div>
  );
}
