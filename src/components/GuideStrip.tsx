import { Link } from "@tanstack/react-router";
import { LayoutChooser } from "./ScreenLayout";
import type { ScreenKind } from "#/lib/screen-layout";

type Props = {
  /** What the picture below is made of, said plainly. */
  mode: "simulation" | "live" | "recorded";
  /** Which sections the layout chooser offers: the lane screen's, or a scope screen's. */
  screen: ScreenKind;
};

const MODE: Record<Props["mode"], { tag: string; text: string }> = {
  simulation: {
    tag: "Simulation",
    text: "Scripted traffic, not a live airport.",
  },
  recorded: {
    tag: "Recorded ADS-B",
    text: "Archived public broadcast data from a past date, incomplete.",
  },
  live: {
    tag: "Live ADS-B",
    text: "Public broadcast data, delayed and incomplete.",
  },
};

// The one place on the screen that speaks to a visitor and not to an
// operator. Everything below it is the instrument and is set in the mono
// face; this line is set in the text face and in sentence case, so the two
// voices cannot be confused. It exists because the display, opened cold,
// read as a real tower position: a sector name, a Zulu clock and traffic,
// with nothing saying what it was or that it was not operational.
export function GuideStrip({ mode, screen }: Props) {
  const m = MODE[mode];
  return (
    <div className="guide-strip flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b border-[var(--color-line)] bg-[var(--color-bg)] px-4 py-2 text-[13px] leading-snug">
      <p className="m-0 min-w-0 text-[var(--color-text)]">
        <span className="font-semibold">Tower conflict alerting</span>
        <span className="text-[var(--color-text-dim)]">
          , a research prototype. Not for operational use.
        </span>
      </p>
      <p className="m-0 text-[var(--color-text-dim)]">
        <span className="mr-1.5 border border-[var(--color-text)] px-1.5 py-px font-mono text-[11px] text-[var(--color-text)]">
          {m.tag}
        </span>
        {m.text}
      </p>
      <nav aria-label="About this prototype" className="flex gap-4 sm:ml-auto">
        <LayoutChooser screen={screen} />
        <Link to="/about">How it works</Link>
        <a href="https://www.fbritoferreira.com/research/atc-decision-support/">
          Write-up
        </a>
        <a href="https://github.com/fbritoferreira/atc-decision-support">Code</a>
      </nav>
    </div>
  );
}
