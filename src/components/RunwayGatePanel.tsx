import { runwayPictures } from "#/sim/runway-picture";
import type { SimState } from "#/sim/types";
import { alertTiers, TIER_COLOR } from "./RadarMap";

type Props = {
  state: SimState;
  /** False where the state carries no observation to print, as a replay's does not. */
  weather?: boolean;
};

// One line under the scope: each runway, who is on it and who is about to
// be, then the weather. It was a three-column panel with a gate grid in the
// middle; gates are ground control's, not the tower's, and the panel cost the
// scope a fifth of its height.
export function RunwayGatePanel({ state, weather = true }: Props) {
  const w = state.weather;
  const field = state.sectorId.split(" ")[0];
  const rwyTiers = alertTiers(state.alerts).runways;
  const pictures = runwayPictures(state);
  // Alerts name a runway by its strip ("13/31") or by one end ("13").
  const tierOf = (id: string) => [id, ...id.split("/")].map((k) => rwyTiers.get(k)).find(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-[var(--color-line)] bg-[var(--color-panel)] px-4 py-2 font-mono text-[13px]">
      {/* Always on, and never an alert: who is on each runway and who is
          about to be. No hue of its own, since colour is the alerts'; a
          runway with an aircraft on it and an arrival closing is set bold.
          The feed carries transponders only, so an empty runway shows
          nothing after its name and is never called clear. */}
      {state.runways.map((r) => {
        const p = pictures.get(r.id);
        const tier = tierOf(r.id);
        // A departure holding for the runway, where the state models one.
        const queued = state.flights.find(
          (f) => f.assignedRunway === r.id && f.phase === "queued" && !p?.on.some((c) => c.id === f.id),
        );
        return (
          <span key={r.id} className={`flex items-baseline gap-2 whitespace-nowrap ${p?.closing ? "font-bold" : ""}`}>
            <span className="font-bold text-[var(--color-text)]" style={tier ? { color: TIER_COLOR[tier] } : undefined}>
              {r.id}
            </span>
            <span className="font-normal text-[var(--color-text-dim)]">{r.mode}</span>
            {p?.on.map((c) => (
              <span key={c.id} className="text-[var(--color-text)]">
                <span className="font-normal text-[var(--color-text-dim)]">on runway </span>
                {c.callsign} {Math.round(c.speedKts)} kt
              </span>
            ))}
            {p?.final.map((f) => (
              <span key={f.id} className="text-[var(--color-text)]">
                <span className="font-normal text-[var(--color-text-dim)]">final{f.landing === r.id ? "" : ` ${f.landing}`} </span>
                {f.callsign}
                {f.toThresholdNm !== undefined && ` ${f.toThresholdNm.toFixed(1)} NM`}
                {f.seconds !== undefined && ` ${f.seconds} s`}
                {f.etaMin !== undefined && ` ${f.etaMin.toFixed(1)} min`}
              </span>
            ))}
            {queued && (
              <span className="text-[var(--color-text)]">
                <span className="font-normal text-[var(--color-text-dim)]">holding </span>
                {queued.callsign}
              </span>
            )}
          </span>
        );
      })}
      {/* On a live picture the weather block is seeded with a default before
          the first METAR arrives, and carried over from the previous airport
          across a switch, so it is shown only once an observation exists for
          the field on screen. Otherwise the line printed a fabricated calm
          VFR reading, or another airport's, in the same style as a measured
          one. */}
      {weather && (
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
      )}
    </div>
  );
}
