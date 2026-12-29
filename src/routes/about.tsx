import { AIRPORTS } from "#/sim/airports";
import { ALL_RECORDINGS, ORDINARY_RECORDINGS, RECORDED_REPLAYS } from "#/sim/recorded-replays";
import { Link, createFileRoute } from "@tanstack/react-router";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/about")({
  component: About,
  head: () =>
    seo({
      path: "/about",
      title: "About this prototype",
      description:
        "What this air traffic control prototype is and is not: a research system composing conflict alerting from small independent deterministic detectors, its data sources, and its documented limitations.",
      breadcrumb: [{ name: "About", path: "/about" }],
    }),
});

// The honest framing lives here: what this prototype is, what it is not, and
// where its data comes from. A reviewer who wanders off the operator screen
// should land on the limitations, not on template boilerplate.
function About() {
  return (
    <main className="h-screen overflow-y-auto bg-[var(--color-bg)] text-[var(--color-text)]">
      <div className="mx-auto max-w-3xl px-6 py-12">
        <div className="mb-3 font-mono text-xs text-[var(--color-text-dim)]">
          About this prototype
        </div>
        <h1 className="mb-6 font-mono text-2xl font-bold text-[var(--color-phosphor)]">
          ATC Decision Support
        </h1>

        <p className="mb-4 text-[15px] leading-relaxed">
          A research prototype testing whether air traffic control conflict
          alerting can be composed from a population of small, independent,
          deterministic detector functions rather than a single monolithic rule
          engine. Every alerting rule is a plain function a domain expert can
          read; the same traffic picture produces the same alerts every time.
        </p>

        <div className="panel mb-8 border-[var(--color-warning)] p-4">
          <div className="mb-2 font-mono text-xs text-[var(--color-warning)]">
            Not operational software
          </div>
          <p className="m-0 text-[14px] leading-relaxed text-[var(--color-text-dim)]">
            This is not certified software and is not usable for operational air
            traffic control. Thresholds are untuned. Live mode classifies only a
            fraction of nearby traffic, several detector inputs are synthesised
            because ADS-B does not carry them, and the incident scenarios are
            reconstructions with the outcome already known. Everything here is
            designed to sit underneath a controller's judgment, never in place
            of it.
          </p>
        </div>

        <h2 className="mb-3 font-mono text-sm text-[var(--color-text-dim)]">
          What you can do here
        </h2>
        <ul className="mb-8 list-none space-y-2 p-0 text-[14px] leading-relaxed">
          <li>
            <Link to="/" className="text-[var(--color-advisory)] underline">
              Scenarios
            </Link>
            <span className="text-[var(--color-text-dim)]">
              : twenty-eight deterministic scenarios, of which nine reconstruct
              documented incidents (Tenerife 1977 through the 2025 Potomac
              midair, sources cited per scenario), eleven form a negative-control
              corpus that must stay quiet, the rest are synthetic stress cases.
              Each loads paused.
            </span>
          </li>
          <li>
            <Link to="/live" className="text-[var(--color-advisory)] underline">
              Live mode
            </Link>
            <span className="text-[var(--color-text-dim)]">
              : the same detector population running on live ADS-B and METAR for{" "}
              {Object.keys(AIRPORTS).length} airports. No key required.
            </span>
          </li>
          <li>
            <Link to="/tower/$airport" params={{ airport: "KATL" }} className="text-[var(--color-advisory)] underline">
              By runway
            </Link>
            <span className="text-[var(--color-text-dim)]">
              : the same live picture drawn one runway to a line, seen from the
              side, with the distances, heights and seconds written on it. Colour
              is kept for a warning or a critical, there is no sound, and no line
              says what to do about anything. Made for a wall screen.
            </span>
          </li>
          <li>
            <Link to="/replay/$id" params={{ id: "recorded-jfk-2026-04-20" }} search={{ view: "runway" }} className="text-[var(--color-advisory)] underline">
              Recordings
            </Link>
            <span className="text-[var(--color-text-dim)]">
              : {ALL_RECORDINGS.length} stretches of recorded public ADS-B around
              Kennedy, LaGuardia, Washington National and Atlanta, replayed
              through the same code, as a map or by runway. Of them,{" "}
              {RECORDED_REPLAYS.length} hold an accident or a close call and{" "}
              {ORDINARY_RECORDINGS.length} were kept because nothing is known to
              have gone wrong in them, to show what the screen says then.
            </span>
          </li>
          <li>
            <Link to="/squawks" className="text-[var(--color-advisory)] underline">
              Squawks
            </Link>
            <span className="text-[var(--color-text-dim)]">
              : transponder code reference.
            </span>
          </li>
        </ul>

        <h2 className="mb-3 font-mono text-sm text-[var(--color-text-dim)]">
          Data sources
        </h2>
        <p className="mb-8 text-[14px] leading-relaxed text-[var(--color-text-dim)]">
          Live traffic from{" "}
          <a href="https://adsb.lol" className="text-[var(--color-advisory)] underline">
            adsb.lol
          </a>{" "}
          and{" "}
          <a href="https://adsb.fi" className="text-[var(--color-advisory)] underline">
            adsb.fi
          </a>
          , volunteer ADS-B networks. Weather from the{" "}
          <a
            href="https://aviationweather.gov"
            className="text-[var(--color-advisory)] underline"
          >
            NOAA Aviation Weather Center
          </a>
          . Neither endorses this work. Incident reconstructions draw on
          published NTSB, ICAO, CIAIAC and ANSV reports.
        </p>

        <h2 className="mb-3 font-mono text-sm text-[var(--color-text-dim)]">
          Author
        </h2>
        <p className="mb-8 text-[14px] leading-relaxed text-[var(--color-text-dim)]">
          Filipe Brito Ferreira ·{" "}
          <a
            href="mailto:me@fbritoferreira.com"
            className="text-[var(--color-advisory)] underline"
          >
            me@fbritoferreira.com
          </a>{" "}
          ·{" "}
          <a
            href="https://www.fbritoferreira.com"
            className="text-[var(--color-advisory)] underline"
          >
            fbritoferreira.com
          </a>
          . The whitepaper documenting the architecture, the measurement
          methodology and the findings that ran against the design is published
          at{" "}
          <a
            href="https://www.fbritoferreira.com/research/atc-decision-support/"
            className="text-[var(--color-advisory)] underline"
          >
            A Multi-Detector Decision-Support Architecture for Air Traffic
            Control
          </a>
          . The source is published under Apache-2.0 at{" "}
          <a
            href="https://github.com/fbritoferreira/atc-decision-support"
            className="text-[var(--color-advisory)] underline"
          >
            github.com/fbritoferreira/atc-decision-support
          </a>
          .
        </p>

        <Link
          to="/"
          className="rounded border border-[var(--color-line)] px-3 py-2 font-mono text-xs text-[var(--color-text-dim)] no-underline hover:text-[var(--color-text)]"
        >
          ← Back to scenarios
        </Link>
      </div>
    </main>
  );
}
