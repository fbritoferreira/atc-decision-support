import { shownApproach } from "./rules";
import type { Alert, SimState } from "./types";

/**
 * A change of track between an aircraft's last two positions is put into
 * words from this many degrees. Neither Kennedy pair changed track by more
 * than 1 between snapshots five seconds apart before it turned; a turn at a
 * third of standard rate is 5 in that time.
 * ponytail: one number for any snapshot interval. Live snapshots are twenty
 * seconds apart, so the same 5 degrees there is a slower turn. Timestamped
 * trail points would let this be a rate.
 */
const TURN_SHOWN_DEG = 5;

/**
 * What a proximity alert's projection rests on, in words, or undefined when
 * there is no projection worth stating (not a pair, or the closest point is
 * over ninety seconds away, or under ten on anything short of a critical).
 *
 * The projection holds only while neither aircraft turns, and whether one has
 * is in the data: the track each reported at its last two positions. On the
 * Kennedy pair that went around, neither changed by more than a degree for
 * four snapshots. On the pair the software called five minutes later, which
 * lined up on the parallel runways, DAL510 had turned 6 degrees on the one
 * snapshot called critical. Two pairs are no basis for a rule, so this says
 * what was measured and the rule tests nothing.
 */
export const projectionBasis = (a: Alert, state: Pick<SimState, "flights" | "trails">): string | undefined => {
  if (a.category !== "proximity-conflict" || a.flightIds.length !== 2) return undefined;
  const [p, q] = a.flightIds.map((id) => state.flights.find((f) => f.id === id));
  const c = p && q ? shownApproach(p, q, a.severity === "critical") : undefined;
  if (!p || !q || !c) return undefined;
  const turned = [p, q].flatMap((f) => {
    const [was, now] = (state.trails[f.id] ?? []).slice(-2);
    if (!was || !now || was.track === undefined || now.track === undefined) return [];
    // The newest point is this position only if the aircraft moved since the one before.
    if (now.x !== f.positionNm.x || now.y !== f.positionNm.y) return [];
    const deg = ((now.track - was.track + 540) % 360) - 180;
    return Math.abs(deg) >= TURN_SHOWN_DEG ? [`${f.callsign} has turned ${Math.abs(Math.round(deg))}° ${deg < 0 ? "left" : "right"} since its last position`] : [];
  });
  return `${c.missNm.toFixed(1)} NM apart in ${Math.round(c.tauMin * 60)} s if neither turns${turned.map((t) => `; ${t}`).join("")}`;
};
