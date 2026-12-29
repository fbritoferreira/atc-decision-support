import { runwayPictures } from "#/sim/runway-picture";
import { RunwayStrip } from "./RunwayStrip";
import type { SimState } from "#/sim/types";
import { alertTiers, TIER_COLOR } from "./RadarMap";

type Props = {
  state: SimState;
  /** False where the state carries no observation to print, as a replay's does not. */
  weather?: boolean;
};

// Under the scope: each runway drawn to scale with what is on it and what is
// closing on it, then the weather. It was a line of text; text has to be read
// one item at a time, and a drawing is taken in at a glance from across a
// room. Before that it was a three-column panel with a gate grid; gates are
// ground control's, not the tower's.
export function RunwayGatePanel({ state, weather = true }: Props) {
  const w = state.weather;
  const field = state.sectorId.split(" ")[0];
  const rwyTiers = alertTiers(state.alerts).runways;
  const pictures = runwayPictures(state);
  // Alerts name a runway by its strip ("13/31") or by one end ("13").
  // Only a warning or a critical colours a runway. An advisory is a remark
  // about flow, and painting the runway for it spends the one signal the
  // drawing has on the alert least likely to need it.
  const tierOf = (id: string) =>
    [id, ...id.split("/")].map((k) => rwyTiers.get(k)).find((t) => t === "warning" || t === "critical");
  const drawn = state.runways.some((r) => pictures.get(r.id)?.lengthNm !== undefined);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-0 border-t border-[var(--color-line)] bg-[var(--color-panel)] px-4 py-1 font-mono text-[13px]">
      {state.runways.map((r) => {
        const p = pictures.get(r.id);
        const tier = tierOf(r.id);
        if (p?.lengthNm !== undefined)
          return <RunwayStrip key={r.id} id={r.id} picture={p} tierColor={tier ? TIER_COLOR[tier] : undefined} />;
        // No surveyed strip for this runway: say it in words, as before.
        const using = state.flights.find(
          (f) => f.assignedRunway === r.id && (f.phase === "final" || f.phase === "queued"),
        );
        return (
          <span key={r.id} className="flex items-baseline gap-2 whitespace-nowrap">
            <span className="font-bold text-[var(--color-text)]" style={tier ? { color: TIER_COLOR[tier] } : undefined}>
              {r.id}
            </span>
            <span className="text-[var(--color-text-dim)]">{r.mode}</span>
            {using && <span className="text-[var(--color-text)]">{using.callsign}</span>}
          </span>
        );
      })}
      {/* What the drawing is made from and what it cannot hold, said once and
          always: an empty runway here means no transponder was heard on it,
          which is less than clear. */}
      {drawn && (
        <span className="text-xs text-[var(--color-text-dim)]">
          {/* A scripted reconstruction has no feed to be blind through. */}
          {state.live && "Transponders only: vehicles and silent aircraft are not drawn. "}
          Tail: last 15 s. Dashed tick: 40 s out.
        </span>
      )}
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
