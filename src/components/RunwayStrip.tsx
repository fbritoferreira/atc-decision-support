import { FINAL_DRAWN_NM, type RunwayPicture } from "#/sim/runway-picture";

/** Seconds from a threshold inside which the occupancy rule treats an arrival as committed. Drawn, not judged, here. */
const COMMIT_S = 40;
/** How much past movement a mark's tail stands for. */
const TAIL_S = 15;

const W = 350;
const H = 56;
const PAD = 8;
const MID = 24;

/**
 * One runway drawn to scale with 3 NM of approach at each end. A filled
 * square is an aircraft on the runway, a hollow one an aircraft in the air
 * over it (lifting off, flaring or going around), a triangle an arrival, each with a tail as long
 * as the ground it covered in the last 15 s at its present speed, so a
 * standing aircraft has none and a closing one shows its rate. The tick
 * ahead of an arrival is where 40 s from the threshold lies at that speed.
 *
 * Nothing here is switched on by a rule. The only colour is `tierColor`, the
 * colour of an alert already scoped to this runway.
 */
export function RunwayStrip({ id, picture, tierColor }: { id: string; picture: RunwayPicture; tierColor?: string }) {
  const length = picture.lengthNm ?? 0;
  const span = length + 2 * FINAL_DRAWN_NM;
  const x = (alongNm: number) => PAD + ((alongNm + FINAL_DRAWN_NM) / span) * (W - 2 * PAD);
  const ink = "var(--color-text)";
  const dim = "var(--color-text-dim)";
  const said = picture.marks.map((m) => `${m.callsign} ${m.kind === "ground" ? "on the runway" : m.kind === "over" ? "airborne over the runway" : `on final, ${m.seconds ?? "?"} seconds`}`);
  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      className="shrink-0 font-mono"
      role="img"
      aria-label={`Runway ${id}: ${said.length ? said.join("; ") : "no aircraft seen"}`}
    >
      {/* The two approaches, with a tick at each nautical mile. */}
      <line x1={x(-FINAL_DRAWN_NM)} x2={x(span - FINAL_DRAWN_NM)} y1={MID} y2={MID} stroke="var(--color-line)" />
      {[1, 2, 3].flatMap((nm) => [-nm, length + nm]).map((at) => (
        <line key={at} x1={x(at)} x2={x(at)} y1={MID - 3} y2={MID + 3} stroke="var(--color-line)" />
      ))}
      <rect x={x(0)} y={MID - 6} width={x(length) - x(0)} height={12} fill="var(--color-panel)" stroke={tierColor ?? dim} strokeWidth={tierColor ? 2 : 1} />
      <text x={x(0) - 4} y={MID - 11} textAnchor="end" fontSize="12" fill={tierColor ?? ink} fontWeight="bold">{picture.ends[0]}</text>
      <text x={x(length) + 4} y={MID - 11} textAnchor="start" fontSize="12" fill={tierColor ?? ink} fontWeight="bold">{picture.ends[1]}</text>
      {picture.marks.map((m, i) => {
        const at = x(m.alongNm);
        const tail = at - m.direction * ((m.speedKts * TAIL_S) / 3600 / span) * (W - 2 * PAD);
        // Where 40 s out lies for this arrival: its threshold, less 40 s of travel.
        const threshold = m.direction === 1 ? 0 : length;
        const commit = x(threshold - m.direction * ((m.speedKts * COMMIT_S) / 3600));
        // Labels alternate between two rows so neighbours do not overprint.
        const row = H - 15 + (i % 2) * 13;
        return (
          <g key={m.id}>
            {m.direction !== 0 && <line x1={tail} x2={at} y1={MID} y2={MID} stroke={ink} strokeWidth={2} />}
            {m.kind === "ground" ? (
              <rect x={at - 5} y={MID - 5} width={10} height={10} fill={ink} />
            ) : m.kind === "over" ? (
              <rect x={at - 4.5} y={MID - 4.5} width={9} height={9} fill="var(--color-panel)" stroke={ink} strokeWidth={1.5} />
            ) : (
              <>
                <line x1={commit} x2={commit} y1={MID - 10} y2={MID + 10} stroke={dim} strokeDasharray="2 2" />
                <path d={`M ${at + m.direction * 7} ${MID} L ${at - m.direction * 6} ${MID - 6} L ${at - m.direction * 6} ${MID + 6} Z`} fill="var(--color-panel)" stroke={ink} strokeWidth={1.5} />
              </>
            )}
            <text x={at} y={row} textAnchor={at < 70 ? "start" : at > W - 70 ? "end" : "middle"} fontSize="12" fill={ink}>
              {m.callsign}
              <tspan fill={dim}>{m.kind === "final" ? (m.seconds === undefined ? "" : ` ${m.seconds} s`) : ` ${Math.round(m.speedKts)} kt`}</tspan>
            </text>
          </g>
        );
      })}
    </svg>
  );
}
