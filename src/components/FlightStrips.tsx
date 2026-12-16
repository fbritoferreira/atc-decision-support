import type { AlertSeverity, Flight, SimState } from "#/sim/types";
import { alertTiers, TIER_COLOR, TIER_TAG } from "./RadarMap";

type Props = {
  state: SimState;
  highlightedIds: string[];
  onSelect: (id: string) => void;
};

// Phases an aircraft is moving through the runway environment read in full
// ink; the rest are dimmed. No hue: on this display colour is an alert.
const ACTIVE: Flight["phase"][] = ["approach", "final", "taxi-out", "queued"];

function Strip({
  f,
  tier,
  highlighted,
  isLive,
  onSelect,
}: {
  f: Flight;
  /** Worst tier among the alerts naming this aircraft: the strip takes that alert's colour. */
  tier: AlertSeverity | undefined;
  highlighted: boolean;
  isLive: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-left font-mono text-[13px] px-4 py-2.5 border-b border-l-4 border-b-[var(--color-line)] flex items-baseline gap-2 sm:gap-3 hover:bg-[var(--color-panel-strong)] ${
        highlighted ? "bg-[var(--color-panel-strong)] border-l-[var(--color-text)]" : "border-l-transparent"
      }`}
    >
      <span
        className="text-[var(--color-text)] text-[16px] font-bold w-[5.5rem] shrink-0 truncate"
        style={tier ? { color: TIER_COLOR[tier] } : undefined}
        title={tier ? `${TIER_TAG[tier]} alert` : undefined}
      >
        {f.callsign}
      </span>
      <span className="text-[var(--color-text-dim)] w-12">{f.aircraft}</span>
      <span className="hidden text-[var(--color-text-dim)] w-14 sm:inline">{f.wake}</span>
      <span className={`w-20 whitespace-nowrap ${ACTIVE.includes(f.phase) ? "text-[var(--color-text)]" : "text-[var(--color-text-dim)]"}`}>{f.phase}</span>
      <span className="text-[var(--color-text-dim)] w-12">
        {f.assignedRunway ?? "—"}
        {f.assignedGate ? `/${f.assignedGate}` : ""}
      </span>
      <span className="text-[var(--color-text)] tabular-nums w-12 text-right whitespace-nowrap">
        {f.type === "arrival" ? `${f.etaMin.toFixed(0)}m` : /^-+$/.test(f.destination) ? "—" : f.destination}
      </span>
      {/* ADS-B carries no fuel state, so on a live picture this figure is
          synthesised by the ingest as ETA plus sixty minutes. Printing it
          beside real altitudes and speeds presented an invented number in the
          same style as measured ones, and its warning colour could never
          trigger either, since the synthesis leaves a constant sixty-minute
          margin against a thirty-minute threshold. Shown only where fuel is
          actually known, which is the scenario corpus, where it comes from the
          official accident report. */}
      <span
        className={`tabular-nums w-12 text-right ${
          !isLive && f.fuelMin < f.etaMin + 30
            ? "text-[var(--color-red)]"
            : "text-[var(--color-text-dim)]"
        }`}
      >
        {isLive ? "—" : `${f.fuelMin.toFixed(0)}m`}
      </span>
    </button>
  );
}

export function FlightStrips({ state, highlightedIds, onSelect }: Props) {
  const arrivals = state.flights
    .filter((f) => f.type === "arrival")
    .sort((a, b) => a.etaMin - b.etaMin);
  const departures = state.flights.filter((f) => f.type === "departure");
  const tiers = alertTiers(state.alerts).flights;

  return (
    <div className="flex min-h-0 flex-col bg-[var(--color-panel)]">
      <div className="panel-header flex items-center justify-between gap-4">
        <span>Flight strips</span>
        <span className="text-[12px] font-normal text-[var(--color-text-dim)]">
          Click a strip to find it on the radar
        </span>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="flex items-baseline justify-between border-b border-[var(--color-line)] px-4 pt-3 pb-1.5 text-[13px] text-[var(--color-text-dim)]">
          <span>Arrivals, soonest first</span>
          <span className="font-mono tabular-nums">{arrivals.length}</span>
        </div>
        {arrivals.map((f) => (
          <Strip
            isLive={Boolean(state.live)}
            key={f.id}
            f={f}
            tier={tiers.get(f.id)}
            highlighted={highlightedIds.includes(f.id)}
            onSelect={() => onSelect(f.id)}
          />
        ))}
        <div className="flex items-baseline justify-between border-b border-[var(--color-line)] px-4 pt-5 pb-1.5 text-[13px] text-[var(--color-text-dim)]">
          <span>Departures</span>
          <span className="font-mono tabular-nums">{departures.length}</span>
        </div>
        {departures.map((f) => (
          <Strip
            isLive={Boolean(state.live)}
            key={f.id}
            f={f}
            tier={tiers.get(f.id)}
            highlighted={highlightedIds.includes(f.id)}
            onSelect={() => onSelect(f.id)}
          />
        ))}
      </div>
    </div>
  );
}
