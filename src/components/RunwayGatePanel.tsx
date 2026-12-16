import type { AlertSeverity, SimState } from "#/sim/types";
import { alertTiers, TIER_COLOR } from "./RadarMap";

type Props = {
  state: SimState;
};

// One line under the scope: runways in use and the weather. It was a
// three-column panel with a gate grid in the middle; gates are ground
// control's, not the tower's, and the panel cost the scope a fifth of its
// height.
export function RunwayGatePanel({ state }: Props) {
  const w = state.weather;
  const field = state.sectorId.split(" ")[0];
  const rwyTiers = alertTiers(state.alerts).runways;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-[var(--color-line)] bg-[var(--color-panel)] px-4 py-2 font-mono text-[13px]">
      {state.runways.map((r) => {
        // A runway an alert is scoped to takes that alert's colour, as on the scope.
        const using = state.flights.find(
          (f) => f.assignedRunway === r.id && (f.phase === "final" || f.phase === "queued"),
        );
        return (
          <span key={r.id} className="flex items-baseline gap-2 whitespace-nowrap">
            <span
              className="font-bold text-[var(--color-text)]"
              style={rwyTiers.get(r.id) ? { color: TIER_COLOR[rwyTiers.get(r.id) as AlertSeverity] } : undefined}
            >
              {r.id}
            </span>
            <span className="text-[var(--color-text-dim)]">{r.mode}</span>
            {using && <span className="text-[var(--color-text)]">{using.callsign}</span>}
          </span>
        );
      })}
      {/* On a live picture the weather block is seeded with a default before
          the first METAR arrives, and carried over from the previous airport
          across a switch, so it is shown only once an observation exists for
          the field on screen. Otherwise the line printed a fabricated calm
          VFR reading, or another airport's, in the same style as a measured
          one. */}
      <span className="whitespace-nowrap lg:ml-auto">
        {state.live && state.weatherObservedFor !== field ? (
          <span className="text-[var(--color-text-dim)]">
            awaiting weather observation for {field}
          </span>
        ) : (
          <>
            <span className="text-[var(--color-text)]">
              {w.windDirDeg}°T/{w.windKts}G{w.gustsKts}
            </span>
            <span className="text-[var(--color-text-dim)]">
              {" "}
              vis {w.visibilityNm} NM, ceiling {w.ceilingFt} ft,{" "}
            </span>
            <span
              className={
                // Bold when the field is below visual conditions; no hue,
                // since a low ceiling raises its own alert when it matters.
                w.condition === "VFR" ? "text-[var(--color-text)]" : "font-bold text-[var(--color-text)]"
              }
            >
              {w.conditionObserved === false ? `${w.condition} (assumed)` : w.condition}
            </span>
          </>
        )}
      </span>
    </div>
  );
}
