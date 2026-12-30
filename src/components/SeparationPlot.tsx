import { proximityCandidatePairs } from "#/sim/rules";
import type { AlertSeverity, SimState } from "#/sim/types";
import { TIER_COLOR } from "./RadarMap";

/** The plot reaches twice the rule's box on each axis, so a pair is seen coming before it is inside. */
const REACH_NM = 4;
const REACH_FT = 2000;
/** The proximity rule's box. */
const BOX = { nm: 2, ft: 1000 };
/**
 * Under this height apart a pair can turn critical, anywhere across the box:
 * the rule's other two conditions are about where the pair will be (inside
 * 0.5 NM within 45 seconds), not where it is, so only this one can be drawn.
 */
const CRITICAL_UNDER_FT = 200;
/**
 * Drawing units. The plot is as wide as the column beside the lanes, so a unit
 * is about two pixels on a 3840 px wall screen and one on a 1920 px one.
 * Lettering is 14 units: at 10 it was the smallest type on the wall screen,
 * 20 px beside the lanes' 35.
 */
const W = 420;
const H = 140;
const L = 34;
const B = 40;
const T = 10;
const R = 8;
const TYPE = 16;

/**
 * Every airborne pair the proximity rule looks at, placed by how far apart
 * the two are: across the ground along the bottom, in height up the side.
 * The bottom left corner is two aircraft in the same place. The rule's box is
 * drawn, so what is seen is each pair's distance from it and, from the tail,
 * which way the pair has been moving.
 *
 * Always drawn, whatever the rule says. A pair is coloured only when a
 * warning or critical the screen is given names it, and the tower picture
 * leaves out the ones it sets aside; the picture is the same measurement
 * before and after.
 *
 * ponytail: a tail pairs the two aircraft's trails from their newest points
 * back, which is the same moment for both only while neither missed a
 * snapshot. Timestamped trails would make it exact.
 */
export function SeparationPlot({ state }: { state: SimState }) {
  const x = (nm: number) => L + (Math.min(nm, REACH_NM) / REACH_NM) * (W - L - R);
  const y = (ft: number) => H - B - (Math.min(ft, REACH_FT) / REACH_FT) * (H - B - T);
  const tierOf = new Map<string, AlertSeverity>();
  for (const a of state.alerts)
    if (a.category === "proximity-conflict" && a.lookaheadMin === undefined && (a.severity === "warning" || a.severity === "critical"))
      tierOf.set([...a.flightIds].sort().join("-"), a.severity);
  const pairs = proximityCandidatePairs(state)
    .filter((c) => c.horizNm < REACH_NM && c.vertFt < REACH_FT)
    .map((c) => {
      const ta = state.trails[c.a.id] ?? [];
      const tb = state.trails[c.b.id] ?? [];
      const n = Math.min(ta.length, tb.length, 6);
      const tail = Array.from({ length: n }, (_, k) => {
        const p = ta[ta.length - n + k];
        const q = tb[tb.length - n + k];
        return { nm: Math.hypot(p.x - q.x, p.y - q.y), ft: Math.abs(p.alt - q.alt) };
      }).filter((p) => p.nm < REACH_NM && p.ft < REACH_FT);
      return { ...c, tail, tier: tierOf.get([c.a.id, c.b.id].sort().join("-")) };
    })
    // Coloured pairs last, so they are drawn over the rest.
    .sort((p, q) => Number(p.tier !== undefined) - Number(q.tier !== undefined));
  const ink = "var(--color-text)";
  const dim = "var(--color-text-dim)";
  const faint = "var(--color-line)";
  const inside = pairs.filter((p) => p.withinHorizontal && p.withinVertical).length;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full flex-none"
      role="img"
      aria-label={`Separation of airborne pairs: ${pairs.length} within ${REACH_NM} NM and ${REACH_FT} feet, ${inside} inside ${BOX.nm} NM and ${BOX.ft} feet${pairs
        .filter((p) => p.tier)
        .map((p) => `; ${p.a.callsign} and ${p.b.callsign} ${p.horizNm.toFixed(1)} NM and ${Math.round(p.vertFt)} feet apart`)
        .join("")}`}
    >
      <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke={faint} />
      <line x1={L} x2={L} y1={T} y2={H - B} stroke={faint} />
      {[1, 2, 3, 4].map((nm) => (
        <text key={nm} x={x(nm)} y={H - B + TYPE + 2} textAnchor="middle" fontSize={TYPE} fill={dim}>
          {nm}
        </text>
      ))}
      {[1000, 2000].map((ft) => (
        <text key={ft} x={L - 5} y={y(ft) + 5} textAnchor="end" fontSize={TYPE} fill={dim}>
          {ft / 1000}k
        </text>
      ))}
      <text x={W - R} y={H - 3} textAnchor="end" fontSize={TYPE} fill={dim}>
        NM apart
      </text>
      <text x={L + 6} y={T + 10} fontSize={TYPE} fill={dim}>
        ft apart
      </text>
      <text x={W - R} y={T + 10} textAnchor="end" fontSize={TYPE} fill={dim}>
        each dot is two aircraft
      </text>
      <rect x={x(0)} y={y(BOX.ft)} width={x(BOX.nm) - x(0)} height={y(0) - y(BOX.ft)} fill="none" stroke={dim} strokeDasharray="3 3" />
      <line x1={x(0)} x2={x(BOX.nm)} y1={y(CRITICAL_UNDER_FT)} y2={y(CRITICAL_UNDER_FT)} stroke={dim} />
      {pairs.map((p) => {
        const color = p.tier ? TIER_COLOR[p.tier] : ink;
        return (
          <g key={`${p.a.id}-${p.b.id}`} opacity={p.tier ? 1 : 0.7}>
            {p.tail.length > 1 && (
              <polyline points={p.tail.map((t) => `${x(t.nm)},${y(t.ft)}`).join(" ")} fill="none" stroke={color} strokeWidth={p.tier ? 2 : 1} opacity={0.6} />
            )}
            <circle cx={x(p.horizNm)} cy={y(p.vertFt)} r={p.tier ? 4.5 : 2.5} fill={color} />
            {p.tier &&
              (() => {
                const words = `${p.a.callsign} / ${p.b.callsign}`;
                // To the left where the words fit there: a closing pair's tail lies to its right.
                // Where they do not, the words stand on the tail, so they carry a black edge
                // that breaks the line behind them.
                const left = x(p.horizNm) - L > words.length * 9.8 + 12;
                return (
                  <text x={x(p.horizNm) + (left ? -8 : 8)} y={Math.max(T + 13, y(p.vertFt) - 6)} textAnchor={left ? "end" : "start"} fontSize={TYPE + 2} fontWeight="bold" fill={color} stroke="var(--color-bg)" strokeWidth="4" paintOrder="stroke">
                    {words}
                  </text>
                );
              })()}
          </g>
        );
      })}
    </svg>
  );
}
