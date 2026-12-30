import { useEffect, useRef, useState } from "react";
import { PROFILE_CEILING_FT, PROFILE_REACH_NM, type ProfileMark, type RunwayProfile } from "#/sim/runway-profile";
import type { AlertSeverity } from "#/sim/types";
import { TIER_COLOR } from "./RadarMap";

/** Seconds from a threshold inside which the occupancy rule treats an arrival as committed. Drawn here, not judged. */
const COMMIT_S = 40;
/** Feet gained per nautical mile on a three-degree path. */
const GLIDE_FT_PER_NM = 6076.12 * Math.tan((3 * Math.PI) / 180);

/** Room each side for the height scale and for a label at the edge; less on a phone. */
const padFor = (w: number) => (w < 700 ? 30 : 70);
/** The share of the lane's width given to the runway itself. */
const RUNWAY_SHARE = 0.34;
const FT_PER_NM = 6076.12;
const TOP = 24;
/** The width of one character of B612 Mono, in ems. Measured in the page: 0.65. At 0.62 two labels placed as clear of each other touched. */
const CHAR_EM = 0.65;

// A rim of the background behind a word, so a line passing under it does not touch the letters.
const RIM = { paintOrder: "stroke", stroke: "var(--color-bg)", strokeWidth: 4, strokeLinejoin: "round" } as const;

/**
 * One runway from the side. Across is distance along the centreline, with
 * six miles of approach at each end; up is height above the field. The two
 * faint slopes are three-degree paths to each threshold, there to be compared
 * against and not to be obeyed. An aircraft is an arrowhead pointing the way
 * it is going, with the positions it came from trailing behind it; on the
 * ground it is a block on the runway line.
 *
 * Under the line, a band behind each arrival is the spacing the wake table
 * asks of the one following it, and a dashed tick is where forty seconds from
 * the threshold lies at the lead arrival's speed.
 *
 * A dashed outline is an aircraft that has stopped being heard, kept where it
 * last was with its age.
 *
 * Nothing changes shape or appears by rule. Colour comes only from `tiers`:
 * an alert already raised on that aircraft or this runway.
 */
export function RunwayLane({
  profile,
  tiers,
  runwayTier,
  lost = [],
  showWind = true,
  onHover,
  flat = false,
}: {
  profile: RunwayProfile;
  tiers: ReadonlyMap<string, AlertSeverity>;
  runwayTier?: AlertSeverity;
  /** Marks no longer heard, at their last position, with how long ago that was. */
  lost?: { mark: ProfileMark; agoS: number }[];
  showWind?: boolean;
  /** Pointing at a mark names it, so the plan view can pick the same aircraft out. */
  onHover?: (id: string | null) => void;
  /** Nothing on it or coming to it: the runway alone, as a strip, with its crossings and wind. */
  flat?: boolean;
}) {
  const { lengthNm, marks, bands, ends } = profile;
  // Drawn at the size of the box it is given, in pixels, so the lettering
  // stays one size whether the screen holds one runway or five.
  const box = useRef<HTMLDivElement | null>(null);
  const [{ W, H }, setSize] = useState({ W: 1400, H: 170 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ W: Math.max(300, el.clientWidth), H: Math.max(flat ? 50 : 120, el.clientHeight) });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [flat]);
  const PAD = padFor(W);
  // By the lane's height, and by its width: two lanes on a phone are each
  // tall and 374 px wide, and callsigns sized by height alone were 27 px
  // there, wider together than the lane.
  const fs = Math.max(14, Math.min(28, H / 6, W / 30));
  // Everything written under the runway line grows with the callsigns once a
  // lane is tall enough to give them more than 22 px: read from across a
  // tower cab, the wind and the next arrival are measurements, not captions.
  const k = flat ? 1 : Math.max(1, fs / 22);
  const BASE = flat ? 16 : H - 58 * k;
  // Three scales across: each approach is drawn at one scale and the runway,
  // a mile or two beside twelve miles of approach, at a larger one, or two
  // aircraft on it would sit on top of each other. Every segment is linear,
  // so straight paths stay straight, and the ticks say what a mile is where.
  const inner = W - 2 * PAD;
  const x0 = PAD + inner * (1 - RUNWAY_SHARE) / 2;
  const x1 = x0 + inner * RUNWAY_SHARE;
  const x = (alongNm: number) =>
    alongNm < 0
      ? x0 + (alongNm / PROFILE_REACH_NM) * (x0 - PAD)
      : alongNm > lengthNm
        ? x1 + ((alongNm - lengthNm) / PROFILE_REACH_NM) * (W - PAD - x1)
        : x0 + (alongNm / lengthNm) * (x1 - x0);
  const y = (heightFt: number) => BASE - (Math.min(heightFt, PROFILE_CEILING_FT) / PROFILE_CEILING_FT) * (BASE - TOP);
  const ink = "var(--color-text)";
  const dim = "var(--color-text-dim)";
  const faint = "var(--color-line)";
  const loud = (t: AlertSeverity | undefined) => (t === "warning" || t === "critical" ? TIER_COLOR[t] : undefined);
  const rwyColor = loud(runwayTier);
  // The spoken label carries what the lane writes: it had left out the bracket's
  // distance and closing rate, and the speed of an aircraft on the runway.
  const named = (id: string) => marks.find((m) => m.id === id)?.callsign ?? id;
  // A gap whose seconds have run out between positions keeps its rate and
  // loses its distance: the distance is the one figure the time since has
  // certainly changed. A crossing note drops its figure for the same reason.
  const saidGaps = profile.gaps.map((g) => `${named(g.aId)} and ${named(g.bId)} ${g.past ? "" : `${g.feet} feet apart `}on the runway${g.closingKts === undefined ? "" : `, closing ${g.closingKts} knots${g.seconds === undefined ? "" : `, ${g.seconds} seconds`}`}`);
  // Under 50 ft an aircraft is at the runway line: written, spoken and placed as one on it.
  const low = (m: { onGround: boolean; heightFt: number }) => m.onGround || m.heightFt < 50;
  // Feet outside the pavement, to the nearest 50; 0 when between the ends.
  const outside = (m: ProfileMark) => Math.round((Math.max(-m.alongNm, m.alongNm - lengthNm, 0) * 6076.12) / 50) * 50;
  const said = [...saidGaps, ...profile.crossings.flatMap((c) => c.traffic.map((t) => `${t.callsign} on crossing runway ${c.otherId}${t.past ? "" : t.seconds === undefined ? `, ${t.feet} feet from the crossing` : `, ${t.seconds} seconds from the crossing`}`)), ...lost.map((l) => `${l.mark.callsign} not heard for ${l.agoS} seconds`), ...marks.map((m) => `${m.callsign} ${m.across ? (!low(m) ? `crossing over the runway at ${Math.round(m.heightFt / 10) * 10} feet` : (m.alongOther ? `moving along runway ${m.alongOther} at ${Math.round(m.speedKts)} knots, where it crosses this one` : `pointed across the runway at ${Math.round(m.speedKts)} knots`)) : low(m) ? `${outside(m) ? `${outside(m)} feet beyond the runway end` : "on the runway"} at ${Math.round(m.speedKts)} knots${m.wayUnknown ? ", no heading sent" : ""}` : `${Math.round(m.heightFt / 10) * 10} feet${m.seconds === undefined ? "" : `, ${m.seconds} seconds from the threshold`}`}`)];
  // Which side of its tick a crossing's name is written. Centred unless that
  // would touch an end's name or another crossing's, and then on the side away
  // from it. The first rule moved a name aside anywhere within 70 px of an
  // end, and at Washington National, where 04/22 and 15/33 cross 01/19 near
  // opposite ends of a runway drawn 270 px long, it pushed the two names into
  // each other: "04/2215/33".
  type Crossing = (typeof profile.crossings)[number];
  const half = (letters: number, size: number) => (letters * size * 0.62) / 2;
  const sideGap = 6 * k;
  const crossingName = (c: Crossing, short: boolean) => (short ? c.otherId.split("/")[0] : c.otherId);
  // Where a crossing's name goes: beside its tick on the side away from an
  // end's name or another crossing's, under the tick when neither is near.
  const crossingLabel = (c: Crossing, short: boolean) => {
    const at = x(c.alongNm);
    const name = crossingName(c, short);
    const own = half(name.length, 16 * k);
    const crowds = (o: Crossing) => o !== c && Math.abs(x(o.alongNm) - at) < half(crossingName(o, short).length, 16 * k) + own + sideGap;
    const left = profile.crossings.some((o) => crowds(o) && o.alongNm < c.alongNm);
    const right = profile.crossings.some((o) => crowds(o) && o.alongNm > c.alongNm);
    const clear0 = x(0) + half(ends[0].length, 24 * k);
    const clear1 = x(lengthNm) - half(ends[1].length, 24 * k);
    // A short name with no other crossing near goes under its tick, moved
    // only as far as keeps it out from under an end's name.
    const under = short && !left && !right;
    const anchor: "start" | "end" | "middle" = under
      ? "middle"
      : at - clear0 < own + sideGap ? "start" : clear1 - at < own + sideGap ? "end" : left === right ? "middle" : right ? "end" : "start";
    const lx = under ? Math.min(Math.max(at, clear0 + 4 + own), clear1 - 4 - own) : anchor === "start" ? at + 5 : anchor === "end" ? at - 5 : at;
    const from = anchor === "start" ? lx : anchor === "end" ? lx - 2 * own : lx - own;
    return { x: lx, anchor, name, from, to: from + 2 * own };
  };
  // On a lane a phone's width, Kennedy's 04L/22R has two crossings 70 px apart
  // between its end names, and "13L/31R" lay on "13R/31L" whichever side each
  // took. Where full names land on each other a runway is named by one end:
  // "13L", "13R".
  const fullLabels = profile.crossings.map((c) => crossingLabel(c, false));
  const shortNames = fullLabels.some((p, i) => fullLabels.some((q, n) => n > i && p.from < q.to + 2 && q.from < p.to + 2));
  const crossingLabels = shortNames ? profile.crossings.map((c) => crossingLabel(c, true)) : fullLabels;
  // The lead arrival to each end: the one whose forty-second point is worth a tick.
  // No tick to an end whose front arrival has aged past its time: the next one's tick would stand for it.
  const leads = ([1, -1] as const).flatMap((d) => {
    if (marks.some((k) => k.direction === d && k.past && !k.onGround)) return [];
    const m = marks.filter((k) => k.direction === d && k.seconds !== undefined && !k.onGround).sort((p, q) => (p.seconds as number) - (q.seconds as number))[0];
    return m ? [m] : [];
  });
  return (
    <div ref={box} className={flat ? "h-[50px] w-full flex-none overflow-hidden" : "max-h-[240px] min-h-[120px] w-full flex-1 overflow-hidden lg:max-h-[400px]"}>
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      className="block font-mono"
      role="img"
      aria-label={`Runway ${profile.id}: ${said.length ? said.join("; ") : "no aircraft seen"}`}
    >
      {/* Height references. */}
      {!flat && [1000, 2000].map((ft) => (
        <g key={ft}>
          <line x1={PAD} x2={W - PAD} y1={y(ft)} y2={y(ft)} stroke={faint} strokeDasharray="1 7" />
          <text x={PAD - 8} y={y(ft) + 4} textAnchor="end" fontSize={16 * k} fill={dim}>{ft / 1000}k</text>
        </g>
      ))}
      {/* Three-degree paths to each threshold. */}
      {!flat && <>
      <line x1={x(-PROFILE_REACH_NM)} y1={y(PROFILE_REACH_NM * GLIDE_FT_PER_NM)} x2={x(0)} y2={y(0)} stroke={faint} />
      <line x1={x(lengthNm + PROFILE_REACH_NM)} y1={y(PROFILE_REACH_NM * GLIDE_FT_PER_NM)} x2={x(lengthNm)} y2={y(0)} stroke={faint} />
      </>}
      {/* The ground line, a tick each mile out. */}
      <line x1={PAD} x2={W - PAD} y1={BASE} y2={BASE} stroke={faint} />
      {!flat && [1, 2, 3, 4, 5, 6].flatMap((nm) => [-nm, lengthNm + nm]).map((at) => (
        <line key={at} x1={x(at)} x2={x(at)} y1={BASE} y2={BASE + (Math.round(Math.abs(at < 0 ? at : at - lengthNm)) % 2 ? 4 : 7)} stroke={faint} />
      ))}
      {!flat && [2, 4, 6].flatMap((nm) => [[-nm, nm], [lengthNm + nm, nm]]).map(([at, nm]) => (
        <text key={at} x={x(at)} y={BASE + 20 * k} textAnchor="middle" fontSize={16 * k} fill={dim}>{nm}</text>
      ))}
      {/* Required spacing behind each arrival. */}
      {bands.map((b) => (
        <rect key={`${b.leadId}-${b.trailId}`} x={Math.min(x(b.fromNm), x(b.toNm))} y={BASE + 24 * k} width={Math.abs(x(b.toNm) - x(b.fromNm))} height={5} fill={dim} opacity={0.55} />
      ))}
      {/* The runway. */}
      <rect x={x(0)} y={BASE - 4} width={x(lengthNm) - x(0)} height={8} fill={rwyColor ?? dim} />
      {/* Where another runway crosses this one. */}
      {profile.crossings.map((c, i) => (
        <g key={c.otherId}>
          <line x1={x(c.alongNm)} x2={x(c.alongNm)} y1={BASE - 11} y2={BASE + 11} stroke={ink} strokeWidth={2} />
          {/* Beside the tick, on the side away from an end's name, where the crossing is close to that end. */}
          <text x={crossingLabels[i].x} y={BASE + 24 * k} textAnchor={crossingLabels[i].anchor} fontSize={16 * k} fill={dim}>
            {crossingLabels[i].name}
          </text>
        </g>
      ))}
      {/* A notch each thousand feet of runway, from the first-named end. */}
      {Array.from({ length: Math.floor((lengthNm * FT_PER_NM) / 1000) }, (_, i) => (i + 1) * 1000).map((ft) => (
        <line key={ft} x1={x(ft / FT_PER_NM)} x2={x(ft / FT_PER_NM)} y1={BASE + 4} y2={BASE + 9} stroke={faint} />
      ))}
      <text x={x(0)} y={BASE + (flat ? 30 : 40 * k)} textAnchor="middle" fontSize={flat ? 18 : 24 * k} fontWeight="bold" fill={rwyColor ?? (flat ? dim : ink)}>{ends[0]}</text>
      <text x={x(lengthNm)} y={BASE + (flat ? 30 : 40 * k)} textAnchor="middle" fontSize={flat ? 18 : 24 * k} fontWeight="bold" fill={rwyColor ?? (flat ? dim : ink)}>{ends[1]}</text>
      {/* The wind on this runway: in words under the runway, and where there is room
          as an arrow between the end names, pointing the way it blows along the runway. */}
      {showWind &&
        profile.wind &&
        (() => {
          const { alongKts, crossKts, crossGustKts } = profile.wind;
          const mid = (x(0) + x(lengthNm)) / 2;
          const d = alongKts >= 0 ? 1 : -1;
          const half = 14 + Math.min(40, Math.abs(alongKts) * 2);
          const blows = Math.abs(alongKts) >= 1;
          return (
            <g>
              {!flat && blows && x(lengthNm) - x(0) >= 380 && profile.crossings.length === 0 && (
                <>
                  <line x1={mid - d * half} x2={mid + d * half} y1={BASE + 32 * k} y2={BASE + 32 * k} stroke={dim} strokeWidth={2} />
                  <path d={`M ${mid + d * (half + 8)} ${BASE + 32 * k} L ${mid + d * half} ${BASE + 32 * k - 5} L ${mid + d * half} ${BASE + 32 * k + 5} Z`} fill={dim} />
                </>
              )}
              <text x={flat ? PAD : mid} y={flat ? BASE + 30 : BASE + 54 * k} textAnchor={flat ? "start" : "middle"} fontSize={flat ? 13 : 16 * k} fill={dim}>
                wind {blows ? (d === 1 ? "→ " : "← ") : ""}
                {Math.round(Math.abs(alongKts))} kt along, {Math.round(crossKts)} across
                {crossGustKts === undefined || Math.round(crossGustKts) <= Math.round(crossKts) ? "" : `, gusting ${Math.round(crossGustKts)}`}
              </text>
            </g>
          );
        })()}
      {/* Fitted to this runway by ingest and not on its line yet: named at the edge they will come in from. */}
      {([0, 1] as const).map((end) => {
        const coming = profile.inbound.filter((f) => f.end === end);
        if (coming.length === 0) return null;
        // As many as fit between the edge and the end's name, soonest first; the rest are counted.
        const room = Math.floor((x0 - PAD - 36 * k) / (14 * CHAR_EM * k));
        // One a warning or critical names goes first, so it is never among those only counted.
        const order = [...coming].sort((p, q) => Number(loud(tiers.get(q.id)) !== undefined) - Number(loud(tiers.get(p.id)) !== undefined));
        // Which aircraft matters more than when: the names go without their
        // minutes wherever that names more of them. Three lanes on a 1920 px
        // screen at Washington had room for 18 letters and said "2 inbound"
        // for AAL472 and JIA5347, naming neither.
        const said = (ns: string[], n: number) => `then ${ns.slice(0, n).join(", ")}${n < ns.length ? `, +${ns.length - n}` : ""}`;
        // How many of these names fit, soonest first; none if not even one does.
        const fits = (ns: string[]) => {
          let n = ns.length;
          while (n > 1 && said(ns, n).length > room) n--;
          return said(ns, n).length > room ? 0 : n;
        };
        const timed = order.map((f) => `${f.callsign} ${Math.max(1, Math.round(f.etaMin))} min`);
        const bare = order.map((f) => f.callsign);
        const names = fits(bare) > fits(timed) ? bare : timed;
        const fit = fits(names);
        // A lane too narrow for even one name, as on a phone, says how many are coming.
        if (fit === 0) {
          // Smaller where even that would touch the end's name: 8 letters of room on a phone, 9 wanted.
          const count = `${names.length} inbound`;
          const size = Math.max(10, Math.min(16 * k, (x0 - PAD - 36 * k) / (count.length * CHAR_EM)));
          return (
            <text key={end} x={end === 0 ? PAD : W - PAD} y={BASE + 38 * k} textAnchor={end === 0 ? "start" : "end"} fontSize={size} fill={order.some((f) => loud(tiers.get(f.id))) ? loud(tiers.get(order[0].id)) : dim}>
              {count}
            </text>
          );
        }
        return (
          <text key={end} x={end === 0 ? PAD : W - PAD} y={BASE + 38 * k} textAnchor={end === 0 ? "start" : "end"} fontSize={16 * k} fill={dim}>
            then{" "}
            {order.slice(0, fit).map((f, i) => (
              <tspan key={f.id} fill={loud(tiers.get(f.id)) ?? dim} fontWeight={loud(tiers.get(f.id)) ? "bold" : undefined}>
                {i > 0 ? ", " : ""}
                {names[i]}
              </tspan>
            ))}
            {fit < names.length ? `, +${names.length - fit}` : ""}
          </text>
        );
      })}
      {leads.map((m) => {
        const at = x((m.direction === 1 ? 0 : lengthNm) - m.direction * ((m.speedKts * COMMIT_S) / 3600));
        return <line key={`c-${m.id}`} x1={at} x2={at} y1={BASE - 12} y2={BASE + 12} stroke={dim} strokeDasharray="3 3" />;
      })}
      {(() => {
        // Labels are stacked upward where two would land on each other.
        const placed: { x: number; y: number; w: number }[] = [];
        // The callsigns of aircraft on the runway, in the order placed: left to right.
        const onRunway: typeof placed = [];
        // An aircraft in the air keeps its own place first: a taxiing
        // aircraft's words, or a crossing note, landed on the mark of an
        // arrival passing over them. Its own words go a line above or below,
        // which this leaves free.
        for (const m of marks) if (!low(m)) placed.push({ x: x(m.alongNm), y: y(m.heightFt) + 6, w: 22 });
        // The two height figures in the left margin keep their place, so the
        // rest of that margin is free for a callsign moved aside.
        if (!flat) for (const ft of [1000, 2000]) placed.push({ x: PAD - 8 - 10 * k, y: y(ft) + 4, w: 20 * k });
        // Between two aircraft on the runway: how far apart, and how fast that is shrinking.
        // Written first, just over the runway, so the callsigns stack clear of it.
        const gaps = profile.gaps.map((g) => {
          const a = x(g.fromNm);
          const b = x(g.toNm);
          const words = g.past ? `closing ${g.closingKts} kt` : `${g.feet.toLocaleString("en-US")} ft apart${g.closingKts === undefined ? "" : `, closing ${g.closingKts} kt${g.seconds === undefined ? "" : `, ${g.seconds} s`}`}`;
          const gs = Math.max(16, fs * 0.8);
          const w = words.length * gs * CHAR_EM;
          const mid = Math.max(PAD + w / 2, Math.min(W - PAD - w / 2, (a + b) / 2));
          placed.push({ x: mid, y: BASE - 26, w });
          // The bracket's own line too: the callsign of the aircraft at either
          // end sat on it, and at Atlanta it ran through "14 kt".
          placed.push({ x: (a + b) / 2, y: BASE - 26, w: Math.abs(b - a) });
          return (
            <g key={`${g.aId}-${g.bId}`}>
              <path d={`M ${a} ${BASE - 13} V ${BASE - 19} H ${b} V ${BASE - 13}`} fill="none" stroke={ink} strokeWidth={1.5} />
              <text x={mid} y={BASE - 26} textAnchor="middle" fontSize={gs} fill={ink} {...RIM}>{words}</text>
            </g>
          );
        });
        // On the runway that crosses this one: named where it would pass, with how long until it does.
        // Placed after the words of aircraft in the air: a note placed first, and
        // lifted clear of an arrival's mark, stood between it and its callsign.
        const crossingNotes = () => profile.crossings.flatMap((c) =>
          c.traffic.map((t) => {
            const cs = Math.max(16, fs * 0.8);
            // Past its time it is named with no figure: its distance is the snapshot's, and it has had time to cover it.
            const words = `${t.callsign} on ${c.otherId}${t.past ? "" : `, ${t.seconds === undefined ? `${t.feet.toLocaleString("en-US")} ft away` : `${t.seconds} s`}`}`;
            const w = words.length * cs * CHAR_EM;
            const cx = x(c.alongNm);
            // A strip has no room over the runway: there the words go at its right end, one after another.
            let lx = flat ? W - PAD - w / 2 : Math.max(PAD + w / 2, Math.min(W - PAD - w / 2, cx));
            let ly = flat ? BASE + 30 : BASE - 20;
            const hit = (X: number, Y: number) => placed.some((p) => Math.abs(p.x - X) < (p.w + w) / 2 + 6 && Math.abs(p.y - Y) < fs + 2);
            while (hit(lx, ly)) {
              if (flat) lx -= w + 16;
              else ly -= fs + 3;
            }
            // Lifted off the top of a short lane (Washington, three lanes on a
            // screen): the lowest row with room beside is taken instead.
            if (!flat && ly < cs) {
              const home = lx;
              search: for (let row = BASE - 20; row >= cs; row -= fs + 3) {
                for (let d = 12; d <= W; d += 12) {
                  for (const X of [home + d, home - d]) {
                    if (X >= PAD + w / 2 && X <= W - PAD - w / 2 && !hit(X, row)) {
                      lx = X;
                      ly = row;
                      break search;
                    }
                  }
                }
              }
            }
            placed.push({ x: lx, y: ly, w });
            const color = loud(tiers.get(t.id)) ?? ink;
            return (
              <g key={`x-${c.otherId}-${t.id}`} onMouseEnter={() => onHover?.(t.id)} onMouseLeave={() => onHover?.(null)}>
                <path d={`M ${cx} ${BASE - 9} L ${cx + 7} ${BASE} L ${cx} ${BASE + 9} L ${cx - 7} ${BASE} Z`} fill="var(--color-bg)" stroke={color} strokeWidth={2} />
                <text x={lx} y={ly} textAnchor="middle" fontSize={cs} fill={color} {...RIM}>{words}</text>
              </g>
            );
          }),
        );
        const items = [...lost.map((l) => ({ m: l.mark, agoS: l.agoS as number | undefined })), ...marks.map((m) => ({ m, agoS: undefined as number | undefined }))];
        const draw = ({ m, agoS }: (typeof items)[number]) => {
          const cx = x(m.alongNm);
          const cy = m.onGround ? BASE : y(m.heightFt);
          const gone = agoS !== undefined;
          const color = gone ? dim : (loud(tiers.get(m.id)) ?? ink);
          // On the ground "across" with the speed, which is what is measured. It
          // read "crossing", and 55 of the 100 such labels in the recordings were on
          // an aircraft lining up on that runway or turning off it. In the air it
          // is crossing: nothing lines up at flying speed. One the same report
          // has moving along another runway is named for that runway.
          const note = gone ? ` not heard ${agoS} s` : m.across ? (low(m) ? ` ${m.alongOther ? `on ${m.alongOther}` : "across"} ${Math.round(m.speedKts)} kt` : " crossing") : low(m) ? ` ${Math.round(m.speedKts)} kt` : m.seconds !== undefined && m.seconds <= 120 ? ` ${m.seconds} s` : "";
          const wake = m.wake === "super" ? " J" : m.wake === "heavy" ? " H" : "";
          // An aircraft no longer heard is written smaller and lighter: most have only left the runway.
          const size = gone ? Math.max(12, fs * 0.7) : fs;
          const w = (m.callsign.length + wake.length + note.length) * size * CHAR_EM;
          // In the air the words start at the mark and run ahead of it: the trail lies behind, and would cross them.
          const ahead = gone || m.onGround || m.trail.length === 0 ? 0 : m.direction * (w / 2 - 10);
          // Above its mark, or under it when the mark is at the top of the lane.
          const step = cy - fs < fs ? fs + 3 : -(fs + 3);
          // Nine under, not eight: at eight it sat exactly one clear row from the place its own mark reserves, and rounding moved one label in six a row further down.
          const first = step > 0 ? cy + fs + 9 : cy - fs;
          const taken = (X: number, Y: number) => placed.some((p) => Math.abs(p.x - X) < (p.w + w) / 2 + 6 && Math.abs(p.y - Y) < fs + 2);
          let lx = Math.max(PAD + w / 2, Math.min(W - PAD - w / 2, cx + ahead));
          let ly = first;
          // On the runway the stack has an order a reader can use: over a
          // callsign already placed, which is an aircraft further left, this
          // one goes above. First-fit alone put it under about one time in three.
          if (low(m) && step < 0) for (const p of onRunway) if (Math.abs(p.x - lx) < (p.w + w) / 2 + 6 && p.y <= ly) ly = p.y + step;
          while (taken(lx, ly)) ly += step;
          // Three labels over one spot on a short lane run off its top. The
          // third goes beside the others instead, outward from the runway's
          // middle, tied to its mark by a line.
          // Downward the limit is the runway line, not the lane's foot: under
          // the line are the axis figures. A strip has its words under it.
          const floor = flat ? H - 4 : BASE - 8;
          const beside = ly < size || ly > floor;
          if (beside) {
            // Outward first, and inward when the lane's edge is reached with
            // the place still taken: a queue at an intersection near one end
            // of a short lane left the last name lying on the gap's figures.
            // And on a phone's lane, 374 px wide, neither side of the first
            // row may be free: the rows above it are tried the same way
            // before the name is left where it is.
            const from = lx;
            // Where the first row's search ended, kept for when no row is free:
            // the margins here are wide, and that place is the least bad.
            let last: [number, number] | undefined;
            // Sideways it may pass the end of the axis into the lane's margin:
            // "DAL832 across 16 kt" was 4 px short of a place beside the gap's
            // figures, and on a phone "ASL501 across 8 kt" 1 px short of any.
            search: for (let row = first; row >= size && row <= floor; row += step) {
              for (const out of cx >= W / 2 ? [1, -1] : [-1, 1]) {
                lx = from;
                ly = row;
                while (taken(lx, ly) && lx + out * 12 >= 8 + w / 2 && lx + out * 12 <= W - 8 - w / 2) lx += out * 12;
                if (!taken(lx, ly)) {
                  last = undefined;
                  break search;
                }
              }
              last ??= [lx, ly];
            }
            if (last) [lx, ly] = last;
          }
          placed.push({ x: lx, y: ly, w });
          if (low(m)) onRunway.push({ x: lx, y: ly, w });
          return (
            <g key={`${gone ? "lost-" : ""}${m.id}`} opacity={gone ? 0.8 : 1} onMouseEnter={() => onHover?.(m.id)} onMouseLeave={() => onHover?.(null)}>
              {gone ? (
                low(m) ? (
                  <rect x={cx - 8} y={cy - 10} width={16} height={20} fill="none" stroke={dim} strokeWidth={1.5} strokeDasharray="4 3" />
                ) : (
                  <path d={`M ${cx + m.direction * 10} ${cy} L ${cx - m.direction * 8} ${cy - 8} L ${cx - m.direction * 8} ${cy + 8} Z`} fill="none" stroke={dim} strokeWidth={1.5} strokeDasharray="4 3" />
                )
              ) : m.onGround ? (
                <>
                  {/* Where it came from, drawn just above the runway so it is not lost in it: its
                      recorded positions, or for a bare surface report fifteen seconds at this speed. */}
                  {m.speedKts >= 3 && !m.across && !m.wayUnknown && (
                    <line
                      x1={x(m.trail.length > 0 ? m.trail[0].alongNm : m.alongNm - m.direction * ((m.speedKts * 15) / 3600))}
                      x2={cx}
                      y1={BASE - 8}
                      y2={BASE - 8}
                      stroke={color}
                      strokeWidth={2}
                      opacity={0.7}
                    />
                  )}
                  {/* Stopped is a square; moving is pointed the way it goes. Ringed in black so a
                      coloured mark stays apart from a runway bar of the same colour. */}
                  {m.speedKts >= 3 && !m.across && !m.wayUnknown ? (
                    <path d={`M ${cx - m.direction * 8} ${BASE - 9} L ${cx + m.direction * 2} ${BASE - 9} L ${cx + m.direction * 11} ${BASE} L ${cx + m.direction * 2} ${BASE + 9} L ${cx - m.direction * 8} ${BASE + 9} Z`} fill={color} stroke="var(--color-bg)" strokeWidth={2} />
                  ) : (
                    <rect x={cx - 8} y={BASE - 9} width={16} height={18} fill={color} stroke="var(--color-bg)" strokeWidth={2} />
                  )}
                </>
              ) : m.across || m.wayUnknown ? (
                // Over the runway and flying across it, or its way not reported: no way along the lane to point.
                <rect x={cx - 7} y={cy - 7} width={14} height={14} fill={color} />
              ) : (
                <path d={`M ${cx + m.direction * 10} ${cy} L ${cx - m.direction * 8} ${cy - 8} L ${cx - m.direction * 8} ${cy + 8} Z`} fill={color} />
              )}
              {beside && <line x1={cx} y1={cy - 12} x2={lx - Math.sign(lx - cx) * (w / 2 + 3)} y2={ly - size * 0.35} stroke={dim} />}
              <text x={lx} y={ly} textAnchor="middle" fontSize={size} fontWeight={gone ? "normal" : "bold"} fill={color} {...RIM}>
                {m.callsign}
                {wake}
                <tspan fontWeight="normal" fill={color === ink ? dim : color}>{note}</tspan>
              </text>
            </g>
          );
        };
        // Every trail goes under every word: one aircraft's trail ran through
        // another's callsign (16 of about 2,800 labels over the recordings),
        // and the words carry a rim of the background so a line behind them
        // stops short of the letters, as on the map.
        const trails = marks
          .filter((m) => !m.onGround && m.trail.length > 0)
          .map((m) => (
            <polyline key={`trail-${m.id}`} points={[...m.trail, m].map((p) => `${x(p.alongNm)},${y(p.heightFt)}`).join(" ")} fill="none" stroke={loud(tiers.get(m.id)) ?? ink} strokeWidth={2} opacity={0.6} />
          ));
        // Words are placed in this order, and what is placed first sits nearest
        // its subject: an aircraft in the air has its callsign by its mark, then
        // the notes on crossing traffic take the row over the runway, then the
        // aircraft on the runway stack above those.
        const inAir = (i: (typeof items)[number]) => i.agoS === undefined && !low(i.m);
        // Highest first: placed by distance along, a lower aircraft's callsign stepped up over the mark above it into that aircraft's own place.
        const air = items.filter(inAir).sort((a, b) => b.m.heightFt - a.m.heightFt).map(draw);
        const notes = crossingNotes();
        const rest = items
          .filter((i) => !inAir(i))
          .sort((a, b) => a.m.alongNm - b.m.alongNm)
          .map(draw);
        return [...trails, ...gaps, ...rest, ...air, ...notes];
      })()}
    </svg>
    </div>
  );
}
