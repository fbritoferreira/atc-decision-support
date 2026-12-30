import { useEffect, useRef, useState } from "react";
import type { Alert, AlertSeverity, Flight, Runway, SimState, TrailPoint, Weather } from "#/sim/types";
import { Cloud, CloudRain, CloudSnow, Zap } from "lucide-react";
import { FlightDetailCard } from "./FlightDetailCard";
import { latLonToLocalNm } from "#/sim/airports";
import { shownApproach } from "#/sim/rules";
import { RUNWAY_ENDS, type RunwayEnds } from "#/sim/runway-ends-data";

type Props = {
  state: SimState;
  highlightedIds: string[];
  /** Identity of the replay on screen. When it changes the range refits. */
  fitKey?: string;
  /** Width in CSS pixels kept clear on the right for the alerts that overlay the scope. */
  clearRight?: number;
  /** Width of whatever lies over the left of the picture, in the same units. */
  clearLeft?: number;
  /**
   * Airport reference point of a live picture. With it the scope can show
   * observed precipitation; a scripted scenario has no real place or time to
   * fetch weather for, so it passes nothing and gets no such control.
   */
  center?: { lat: number; lon: number };
  /** A real airport: draw its ground layout and its runways at their surveyed positions. */
  mapIcao?: string;
  /**
   * Runway end coordinates for a field outside the registry, keyed by runway
   * id. A replay of an accident at an airport the live display does not cover
   * passes its own.
   */
  runwayEnds?: Record<string, RunwayEnds>;
  /**
   * A recording of a past day. Today's rain radar does not belong on it; the
   * archived scan for that time does, as a square image centred on the field.
   */
  archivedRadar?: { url: string; halfNm: number; label: string };
  /**
   * The picture is of a past time. Without an archived scan there is no rain
   * to draw: the live image would put this hour's rain over that hour's traffic.
   */
  recorded?: boolean;
  /** The range the picture opens at, when the default fit would hide the event. */
  openRangeNm?: number;
  /**
   * Drawn beside the runway lanes, as the map that says where each lane's
   * aircraft is. Labels are the callsign alone, since the lanes carry height
   * and speed, and colour follows the lanes: warning and critical only.
   */
  companion?: boolean;
  /**
   * Aircraft that have stopped being heard, at their last position in local
   * NM, with the seconds since. Drawn as a dashed outline: where it was, not
   * where it is.
   */
  ghosts?: { id: string; callsign: string; x: number; y: number; agoS: number }[];
};

// Precipitation comes from NOAA's nowCOAST map service: the Multi-Radar
// Multi-Sensor base reflectivity mosaic, 1 km cells, refreshed about every
// four minutes, drawn in the Weather Service's standard reflectivity colours
// (blues below 20 dBZ, greens to 30, yellows to 45, reds to 60, magenta
// above). Its capabilities document lists fees "NONE" and access constraints
// "NONE" (read 2026-12-16).
const PRECIP_URL =
  "https://nowcoast.noaa.gov/geoserver/weather_radar/wms?service=WMS&version=1.1.1&request=GetMap&layers=base_reflectivity_mosaic&styles=&format=image/png&transparent=true&srs=EPSG:4326&width=1024&height=1024";
/** Half-width of the fetched square at the widest range, NM. */
const PRECIP_HALF_NM = 160;
/**
 * Half-width of the square to fetch for a given range: three times the range,
 * so the picture covers a wide canvas beyond the outer ring, and never more
 * than the widest. Each request is 1024 pixels across, so fetching a smaller
 * square when zoomed in is what keeps the cells sharp: at 5 NM the image
 * carries 34 pixels per mile where the fixed 160 NM square carried 3.
 */
const precipHalfNm = (rangeNm: number) => Math.min(PRECIP_HALF_NM, Math.max(15, rangeNm * 3));
const PRECIP_REFRESH_MS = 120_000;
const inConus = (c: { lat: number; lon: number }) =>
  c.lat > 24 && c.lat < 50 && c.lon > -125 && c.lon < -66;
/**
 * The image is requested as a square in nautical miles about the reference
 * point: one minute of latitude is one nautical mile, and a minute of
 * longitude is that times the cosine of the latitude. Drawn as a square on a
 * plane that treats the same distances as x and y, it lines up with the
 * traffic without reprojection, to within the error of treating the patch as
 * flat.
 */
export const precipBbox = (c: { lat: number; lon: number }, halfNm = PRECIP_HALF_NM) => {
  const dLat = halfNm / 60;
  const dLon = halfNm / (60 * Math.cos((c.lat * Math.PI) / 180));
  return [c.lon - dLon, c.lat - dLat, c.lon + dLon, c.lat + dLat]
    .map((n) => n.toFixed(4))
    .join(",");
};

type FlightHitbox = {
  id: string;
  px: number;
  py: number;
  blockX: number;
  blockY: number;
  blockW: number;
  blockH: number;
};

type DatablockColor = {
  fill: string;
  stroke: string;
  text: string;
};

const RAD = Math.PI / 180;
const DEFAULT_RANGE_NM = 25;
const MIN_RANGE = 1.5;
const MAX_RANGE = 80;
const RANGE_STEPS = [1.5, 3, 5, 10, 15, 25, 40, 60, 80];
const SCOPE_BUTTON =
  "min-w-[30px] rounded-sm border border-[var(--color-line)] px-1.5 py-0.5 text-[var(--color-text-dim)] hover:text-[var(--color-text)]";

// The tightest range, never wider than the default, that still holds every
// aircraft with a margin. A runway collision replay puts two aircraft within
// half a mile of the field; at the 25 NM default they were two overlapping
// boxes in the middle of an empty scope, on the one screen meant to show
// what the software sees.
const fitRangeNm = (flights: Flight[]): number => {
  const far = Math.max(0, ...flights.map((f) => Math.hypot(f.positionNm.x, f.positionNm.y)));
  return [3, 5, 10, 15].find((r) => r >= far * 1.25) ?? DEFAULT_RANGE_NM;
};
const EMERGENCY_SQUAWKS = new Set(["7500", "7600", "7700"]);

const isEmergency = (squawk: string): boolean => EMERGENCY_SQUAWKS.has(squawk);

const emergencyLabel = (squawk: string): string => {
  if (squawk === "7500") return "HIJACK";
  if (squawk === "7600") return "NORDO";
  if (squawk === "7700") return "EMRG";
  return "";
};

// Colour on the scope means one thing: an alert. Traffic is drawn in a single
// neutral tone and takes a tier's colour only while an alert names it. The
// scope used to colour each aircraft by its runway, which spent six hues on
// information the data block already carries and left none to mean "look
// here".
/**
 * Canvas cannot read a CSS variable, and the palette lives in styles.css so
 * that night (black) and day (grey) are one switch. A colour written as
 * var(--name) is looked up on the document each time it is painted.
 * ponytail: one getComputedStyle per paint; cache per frame if a profile ever shows it.
 */
const paint = (c: string): string =>
  c.startsWith("var(") ? getComputedStyle(document.documentElement).getPropertyValue(c.slice(4, -1)).trim() : c;

const NEUTRAL: DatablockColor = { fill: "var(--color-bg)", stroke: "var(--color-text)", text: "var(--color-text)" };
/**
 * The one alert colour scale. The alert card's text, the aircraft it names
 * (on the scope and in the strip rail) and the runway it is scoped to all
 * take the same colour from here, so a red card and a red aircraft are
 * visibly the same event.
 */
export const TIER_COLOR: Record<AlertSeverity, string> = {
  critical: "var(--color-critical)",
  warning: "var(--color-warning)",
  advisory: "var(--color-advisory)",
  info: "var(--color-info)",
};
export const TIER_TAG: Record<AlertSeverity, string> = {
  critical: "CRIT",
  warning: "WARN",
  advisory: "ADV",
  info: "INFO",
};
const TIER_RANK: Record<AlertSeverity, number> = { info: 0, advisory: 1, warning: 2, critical: 3 };
const SCOPE_LINE = "var(--color-line)";
const SCOPE_TEXT = "var(--color-text-dim)";

/** Worst tier among the alerts naming each aircraft and each runway. */
export const alertTiers = (alerts: Alert[]) => {
  const flights = new Map<string, AlertSeverity>();
  const runways = new Map<string, AlertSeverity>();
  const raise = (m: Map<string, AlertSeverity>, key: string, sev: AlertSeverity) => {
    const had = m.get(key);
    if (!had || TIER_RANK[sev] > TIER_RANK[had]) m.set(key, sev);
  };
  for (const a of alerts) {
    for (const id of a.flightIds) raise(flights, id, a.severity);
    if (a.runwayId) raise(runways, a.runwayId, a.severity);
  }
  return { flights, runways };
};

const colorFor = (highlighted: boolean, tier: AlertSeverity | undefined): DatablockColor => {
  if (tier) return { fill: TIER_COLOR[tier], stroke: TIER_COLOR[tier], text: TIER_COLOR[tier] };
  if (highlighted) return { fill: "var(--color-text)", stroke: "var(--color-text)", text: "var(--color-text)" };
  return NEUTRAL;
};

const splitRunwayId = (id: string): [string, string] => {
  if (id.includes("/")) {
    const [a, b] = id.split("/");
    return [a, b];
  }
  return [id, ""];
};

const drawBackground = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = paint("var(--color-bg)");
  ctx.fillRect(0, 0, w, h);
};

// The wall-screen magnification set in styles.css. The canvas is sized in
// device pixels, so CSS zoom does not reach what is drawn on it: without this
// the panels grew on a tower-size screen and the data blocks stayed at 9px.
const displayScale = (): number =>
  Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--display-scale"),
  ) || 1;

const ringStepFor = (rangeNm: number): number => {
  if (rangeNm <= 2) return 0.5;
  if (rangeNm <= 6) return 1;
  if (rangeNm <= 15) return 2;
  if (rangeNm <= 30) return 5;
  return 10;
};

/**
 * The bearing the range numbers are written along: of every 15 degrees, the
 * one farthest from any runway's axis in either direction. Along east, where
 * they were, Atlanta's numbers sat on its extended centrelines, under the
 * arrivals and their callsigns. No one bearing suits every field: Kennedy's
 * runways lie on both diagonals. East when there are no runways.
 */
export const ringLabelBearingDeg = (runwayCoursesDeg: number[]): number => {
  if (runwayCoursesDeg.length === 0) return 90;
  const apart = (a: number, b: number) => {
    const d = Math.abs(a - b) % 180;
    return Math.min(d, 180 - d);
  };
  const clear = (b: number) => Math.min(...runwayCoursesDeg.map((c) => apart(b, c)));
  // From east round, so a tie keeps the bearing nearest where the numbers used to be.
  return Array.from({ length: 24 }, (_, i) => (90 + i * 15) % 360).reduce((best, b) => (clear(b) > clear(best) ? b : best));
};

const drawRangeRings = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pxPerNm: number,
  rangeNm: number,
  labelBearingDeg = 90,
) => {
  const ringStep = ringStepFor(rangeNm);
  ctx.strokeStyle = paint(SCOPE_LINE);
  ctx.fillStyle = paint(SCOPE_TEXT);
  ctx.font = "14px 'B612 Mono', monospace";

  for (let r = ringStep; r <= rangeNm + 0.001; r += ringStep) {
    const px = r * pxPerNm;
    const last = Math.abs(r - rangeNm) < 0.001;
    ctx.lineWidth = last ? 1.2 : 0.8;
    ctx.beginPath();
    ctx.arc(cx, cy, px, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([]);
    // Inside its ring: outside, the outermost number landed on the "E" at the
    // picture's edge and the two read as "10E".
    const before = ctx.textAlign;
    const rad = (labelBearingDeg * Math.PI) / 180;
    ctx.textAlign = "center";
    ctx.fillText(`${r}`, cx + Math.sin(rad) * (px - 9), cy - Math.cos(rad) * (px - 9) + 4);
    ctx.textAlign = before;
  }
  ctx.setLineDash([]);
};

const drawCompassRose = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
) => {
  ctx.fillStyle = paint(SCOPE_TEXT);
  ctx.font = "14px 'B612 Mono', monospace";
  ctx.textAlign = "center";
  ctx.fillText("N", cx, 14);
  ctx.fillText("S", cx, h - 4);
  ctx.fillText("E", w - 10, cy + 4);
  ctx.fillText("W", 12, cy + 4);

  ctx.strokeStyle = paint(SCOPE_LINE);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 4, 0);
  ctx.lineTo(cx + 4, 0);
  ctx.moveTo(cx - 4, h);
  ctx.lineTo(cx + 4, h);
  ctx.moveTo(0, cy - 4);
  ctx.lineTo(0, cy + 4);
  ctx.moveTo(w, cy - 4);
  ctx.lineTo(w, cy + 4);
  ctx.stroke();

  ctx.textAlign = "start";
};

/** Shapes from public/airport-maps, flat [x, y, ...] in NM east and south of the reference point. */
type GroundMap = { taxiway: number[][]; apron: number[][]; terminal: number[][] };

const tracePath = (ctx: CanvasRenderingContext2D, cx: number, cy: number, pxPerNm: number, pts: number[]) => {
  ctx.moveTo(cx + pts[0] * pxPerNm, cy + pts[1] * pxPerNm);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(cx + pts[i] * pxPerNm, cy + pts[i + 1] * pxPerNm);
};

/**
 * The airport's ground layout in the scope's own tones: aprons a shade above
 * black, terminals a shade above that, taxiways as thin neutral lines. No
 * colour, because colour on this scope means an alert.
 */
const drawGround = (ctx: CanvasRenderingContext2D, cx: number, cy: number, pxPerNm: number, map: GroundMap) => {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (const p of map.apron) tracePath(ctx, cx, cy, pxPerNm, p);
  ctx.fillStyle = paint("var(--color-ground)");
  ctx.fill();
  ctx.beginPath();
  for (const p of map.terminal) tracePath(ctx, cx, cy, pxPerNm, p);
  ctx.fillStyle = paint("var(--color-ground-strong)");
  ctx.fill();
  ctx.beginPath();
  for (const p of map.taxiway) tracePath(ctx, cx, cy, pxPerNm, p);
  ctx.strokeStyle = paint("var(--color-text-dim)");
  ctx.lineWidth = Math.max(0.8, Math.min(3, pxPerNm * 0.012));
  ctx.stroke();
  ctx.restore();
};

const drawRunway = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pxPerNm: number,
  rwy: Runway,
  index: number,
  total: number,
  tier: AlertSeverity | undefined,
  takenLabels: { x: number; y: number }[],
  ends?: { a: { x: number; y: number }; b: { x: number; y: number } },
) => {
  const lengthNm = rwy.lengthFt / 6076;
  // With surveyed end coordinates the strip is drawn where it lies. Without
  // them (a scripted scenario) it is drawn through the reference point on its
  // heading, parallels spread 0.35 NM apart, which is the frame the scenario's
  // hand-placed traffic was authored in.
  //
  // The fallback heading prefers the TRUE course: traffic is projected in a
  // true-north frame, and a strip drawn on its magnetic heading sits rotated
  // from it by the local variation, 14 degrees at KLAX.
  let headingRad = ((rwy.trueCourseDeg ?? rwy.headingDeg) - 90) * RAD;
  let halfLen = (lengthNm / 2) * pxPerNm;
  let ox = Math.cos(headingRad + Math.PI / 2) * (index - (total - 1) / 2) * 0.35 * pxPerNm;
  let oy = Math.sin(headingRad + Math.PI / 2) * (index - (total - 1) / 2) * 0.35 * pxPerNm;
  if (ends) {
    const dx = ends.b.x - ends.a.x;
    const dy = ends.b.y - ends.a.y;
    headingRad = Math.atan2(dy, dx);
    halfLen = (Math.hypot(dx, dy) / 2) * pxPerNm;
    ox = ((ends.a.x + ends.b.x) / 2) * pxPerNm;
    oy = ((ends.a.y + ends.b.y) / 2) * pxPerNm;
  }
  const ax = cx + ox - Math.cos(headingRad) * halfLen;
  const ay = cy + oy - Math.sin(headingRad) * halfLen;
  const bx = cx + ox + Math.cos(headingRad) * halfLen;
  const by = cy + oy + Math.sin(headingRad) * halfLen;

  // An outline, the way a tower display draws a runway, in the scope's
  // neutral line colour. It takes a tier's colour only while an alert is
  // scoped to it.
  const width = Math.max(5, pxPerNm * 0.05);
  ctx.save();
  ctx.translate(cx + ox, cy + oy);
  ctx.rotate(headingRad);
  ctx.fillStyle = paint("var(--color-bg)");
  ctx.fillRect(-halfLen, -width / 2, halfLen * 2, width);
  ctx.strokeStyle = paint(tier ? TIER_COLOR[tier] : "var(--color-text-dim)");
  ctx.lineWidth = tier ? 2.5 : 1.2;
  ctx.strokeRect(-halfLen, -width / 2, halfLen * 2, width);
  ctx.restore();

  const [aEnd, bEnd] = splitRunwayId(rwy.id);
  const labelOffset = 14;
  ctx.font = "bold 14px 'B612 Mono', monospace";
  ctx.fillStyle = paint(tier ? TIER_COLOR[tier] : SCOPE_TEXT);
  ctx.textAlign = "center";

  // Parallel runways end within a few pixels of each other at tower range,
  // so their end labels were printed on top of one another ("28L" over
  // "28R"). A label that would land on one already drawn is pushed further
  // out along its own runway's axis until it is clear. One with no clear
  // place in four tries is left out: at O'Hare's eight runways and 10 NM the
  // names were printed over each other ("22L27L"), which names nothing. The
  // next range in has room for them.
  const drawEndLabel = (x: number, y: number, label: string, dirRad: number) => {
    let lx = 0;
    let ly = 0;
    let clash = true;
    for (let step = 0; step < 4 && clash; step++) {
      const off = labelOffset + step * 11;
      lx = x + Math.cos(dirRad) * off;
      ly = y + Math.sin(dirRad) * off + 3;
      clash = takenLabels.some((t) => Math.abs(t.x - lx) < 22 && Math.abs(t.y - ly) < 10);
    }
    if (clash) return;
    takenLabels.push({ x: lx, y: ly });
    ctx.fillText(label, lx, ly);
  };

  drawEndLabel(ax, ay, aEnd, headingRad + Math.PI);
  if (bEnd) drawEndLabel(bx, by, bEnd, headingRad);
  ctx.textAlign = "start";
};

type PlaneLayout = {
  flight: Flight;
  px: number;
  py: number;
  clamped: boolean;
  highlighted: boolean;
  emergency: boolean;
  tier: AlertSeverity | undefined;
  color: DatablockColor;
  line1: string;
  line2: string;
  blockW: number;
  blockH: number;
};

type Placed = PlaneLayout & {
  blockX: number;
  blockY: number;
};

const CANDIDATE_OFFSETS = [
  { dx: 14, dy: -28 },
  { dx: 14, dy: 0 },
  { dx: 14, dy: 14 },
  { dx: 0, dy: 18 },
  { dx: 0, dy: -38 },
  { dx: -14, dy: -28, leftAnchor: true },
  { dx: -14, dy: 0, leftAnchor: true },
  { dx: -14, dy: 14, leftAnchor: true },
  // Outer ring, tried only when every position above collides. Aircraft
  // parked or taxiing on the field sit within a few pixels of each other at
  // tower range, and eight positions around one point were not enough: three
  // blocks printed on top of one another. The leader line already joins a
  // block to its target, so a block can stand off further and stay readable.
  { dx: 44, dy: -58 },
  { dx: 44, dy: 34 },
  { dx: -44, dy: -58, leftAnchor: true },
  { dx: -44, dy: 34, leftAnchor: true },
  { dx: 0, dy: -72 },
  { dx: 0, dy: 52 },
  { dx: 90, dy: -12 },
  { dx: -90, dy: -12, leftAnchor: true },
] as const;

// Further out still, tried only for a block that every position above leaves
// on another block or cut by the edge. At Atlanta, ten miles shown in a
// picture 347 px wide, 26 pairs of callsigns were printed one over the other
// in 23 of 92 frames and 25 were cut: "DAL562" over "UAL567" read "DAL562 67".
const FAR_OFFSETS = [-78, 54, -98, 74, -118, 94].flatMap((dy) => [
  { dx: 14, dy },
  { dx: -14, dy, leftAnchor: true },
  { dx: 60, dy },
  { dx: -60, dy, leftAnchor: true },
]);
/** On another block (100) or cut by the edge (80 and up): worth standing further off for. */
const UNREADABLE = 80;

const candidateForPlane = (
  layout: PlaneLayout,
  offset: { dx: number; dy: number; leftAnchor?: boolean },
): { blockX: number; blockY: number } => {
  const dx = "leftAnchor" in offset && offset.leftAnchor
    ? offset.dx - layout.blockW
    : offset.dx;
  return { blockX: layout.px + dx, blockY: layout.py + offset.dy };
};

const rectsOverlap = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const preferredOffsetIndex = (heading: number): number => {
  const h = ((heading % 360) + 360) % 360;
  if (h >= 315 || h < 45) return 1;
  if (h < 135) return 2;
  if (h < 225) return 6;
  return 0;
};

const placeBlocks = (
  layouts: PlaneLayout[],
  canvasW: number,
  canvasH: number,
  // Fixed things a block must not cover: the runway-end labels.
  obstacles: { x: number; y: number; w: number; h: number }[],
): Placed[] => {
  const placed: Placed[] = [];
  const sorted = [...layouts].sort((a, b) => {
    if (a.emergency !== b.emergency) return a.emergency ? -1 : 1;
    if (a.highlighted !== b.highlighted) return a.highlighted ? -1 : 1;
    return Math.hypot(a.px - canvasW / 2, a.py - canvasH / 2) -
      Math.hypot(b.px - canvasW / 2, b.py - canvasH / 2);
  });

  for (const layout of sorted) {
    const preferred = preferredOffsetIndex(layout.flight.headingDeg);
    const order: { dx: number; dy: number; leftAnchor?: boolean }[] = [
      CANDIDATE_OFFSETS[preferred],
      ...CANDIDATE_OFFSETS.filter((_, i) => i !== preferred),
      ...FAR_OFFSETS,
    ];
    let best: { blockX: number; blockY: number; score: number } | undefined;
    for (const [n, offset] of order.entries()) {
      if (n === CANDIDATE_OFFSETS.length && best && best.score < UNREADABLE) break;
      const cand = candidateForPlane(layout, offset);
      const rect = {
        x: cand.blockX,
        y: cand.blockY,
        w: layout.blockW,
        h: layout.blockH,
      };
      const offCanvasPenalty =
        (rect.x < 0 ? -rect.x : 0) +
        (rect.x + rect.w > canvasW ? rect.x + rect.w - canvasW : 0) +
        (rect.y < 0 ? -rect.y : 0) +
        (rect.y + rect.h > canvasH ? rect.y + rect.h - canvasH : 0);
      let overlapPenalty = 0;
      for (const p of placed) {
        const r2 = { x: p.blockX, y: p.blockY, w: p.blockW, h: p.blockH };
        if (rectsOverlap(rect, r2)) overlapPenalty += 100;
      }
      for (const o of obstacles) {
        if (rectsOverlap(rect, o)) overlapPenalty += 40;
      }
      // A block must not sit on another aircraft's symbol: zoomed in on a
      // runway, one block covered the second aircraft of the pair in conflict.
      for (const other of layouts) {
        if (other === layout) continue;
        const symbol = { x: other.px - 7, y: other.py - 7, w: 14, h: 14 };
        if (rectsOverlap(rect, symbol)) overlapPenalty += 60;
      }
      // A callsign cut by the edge reads as another callsign ("A4524" for
      // RPA4524, seen on the companion view), which is worse than a block
      // standing on a runway name. So any cut costs more than that does.
      const score = overlapPenalty + (offCanvasPenalty > 0 ? 80 + offCanvasPenalty : 0);
      if (!best || score < best.score) {
        best = { blockX: cand.blockX, blockY: cand.blockY, score };
        if (score === 0) break;
      }
    }
    placed.push({ ...layout, blockX: best!.blockX, blockY: best!.blockY });
  }
  return placed;
};

const hexToRgb = (hex: string): [number, number, number] => {
  const m = hex.replace("#", "");
  const r = Number.parseInt(m.slice(0, 2), 16);
  const g = Number.parseInt(m.slice(2, 4), 16);
  const b = Number.parseInt(m.slice(4, 6), 16);
  return [r, g, b];
};

const drawTrail = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pxPerNm: number,
  points: TrailPoint[],
  strokeHex: string,
) => {
  if (points.length < 2) return;
  const [r, g, b] = hexToRgb(strokeHex);
  const len = points.length;
  for (let i = 0; i < len - 1; i++) {
    const p = points[i];
    const px = cx + p.x * pxPerNm;
    const py = cy + p.y * pxPerNm;
    const age = (len - 1 - i) / len;
    const alpha = Math.max(0.04, (1 - age) * 0.45);
    const size = Math.max(1, 2.5 * (1 - age));
    ctx.fillStyle = paint(`rgba(${r}, ${g}, ${b}, ${alpha})`);
    ctx.beginPath();
    ctx.arc(px, py, size, 0, Math.PI * 2);
    ctx.fill();
  }
};

const computeLayout = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pxPerNm: number,
  rangeNm: number,
  f: Flight,
  highlighted: boolean,
  tier: AlertSeverity | undefined,
  callsignOnly = false,
): PlaneLayout | null => {
  let { x, y } = { x: f.positionNm.x, y: f.positionNm.y };
  const distNm = Math.hypot(x, y);
  let clamped = false;
  if (distNm > rangeNm) {
    const scale = rangeNm / distNm;
    x *= scale;
    y *= scale;
    clamped = true;
  }
  const px = cx + x * pxPerNm;
  const py = cy + y * pxPerNm;
  const emergency = isEmergency(f.squawk);
  const color = emergency
    ? { fill: "var(--color-critical)", stroke: "var(--color-critical)", text: "var(--color-critical-ink)" }
    : colorFor(highlighted, tier);
  const line1 = f.callsign;
  const altFl = String(Math.round(f.altitudeFt / 100)).padStart(3, "0");
  const spd = String(Math.round(f.speedKts)).padStart(3, "0");
  const line2 = callsignOnly ? "" : `${f.aircraft} ${altFl} ${spd}`;
  ctx.font = "bold 18px 'B612 Mono', monospace";
  const w1 = ctx.measureText(line1).width;
  ctx.font = "16px 'B612 Mono', monospace";
  const w2 = ctx.measureText(line2).width;
  const blockW = Math.max(w1, w2) + 8;
  return {
    flight: f,
    px,
    py,
    clamped,
    highlighted,
    emergency,
    tier,
    color,
    line1,
    line2,
    blockW,
    blockH: callsignOnly ? 24 : 42,
  };
};

/**
 * An aircraft beyond the range: a tick on the rim along its bearing. One a
 * warning or a critical is about is named there with its distance, in the
 * tier's colour. The words under the lanes reach 12 NM and the picture opens
 * at 10, and at Dallas a pair was warned about in words with nothing on the
 * picture to say where it was.
 */
const drawClampedIndicator = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  px: number,
  py: number,
  named?: { words: string; color: string; taken: { x: number; y: number; w: number; h: number }[] },
): { x: number; y: number; w: number; h: number } | undefined => {
  const size = named ? 1.8 : 1;
  ctx.fillStyle = paint(named?.color ?? "var(--color-text-dim)");
  const rad = Math.atan2(py - cy, px - cx);
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px - Math.cos(rad) * 6 * size - Math.sin(rad) * 4 * size, py - Math.sin(rad) * 6 * size + Math.cos(rad) * 4 * size);
  ctx.lineTo(px - Math.cos(rad) * 6 * size + Math.sin(rad) * 4 * size, py - Math.sin(rad) * 6 * size - Math.cos(rad) * 4 * size);
  ctx.closePath();
  ctx.fill();
  if (!named) return undefined;
  // Written inward from the rim, so it is inside the picture on every bearing.
  ctx.save();
  ctx.font = "bold 16px 'B612 Mono', monospace";
  ctx.textAlign = Math.cos(rad) > 0.3 ? "right" : Math.cos(rad) < -0.3 ? "left" : "center";
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(named.words).width;
  // A warned pair is close together, so on the rim its two names want the
  // same place. The later one steps a line at a time, up or down toward the
  // middle, until it is free. Stepping along the bearing never cleared two
  // names due east or west: 18 px sideways against names over 100 px wide.
  // ponytail: six steps, then it is drawn where it is; more than six warned
  // aircraft beyond range on one bearing is not a picture anyone reads names off.
  let box = { x: 0, y: 0, w: tw + 4, h: 18 };
  let tx = 0;
  let ty = 0;
  for (let step = 0; step < 6; step++) {
    tx = px - Math.cos(rad) * 18;
    ty = py - Math.sin(rad) * 18 + step * 18 * (Math.sin(rad) > 0 ? -1 : 1);
    const left = ctx.textAlign === "right" ? tx - tw : ctx.textAlign === "left" ? tx : tx - tw / 2;
    box = { x: left - 2, y: ty - 9, w: tw + 4, h: 18 };
    if (!named.taken.some((t) => box.x < t.x + t.w && t.x < box.x + box.w && box.y < t.y + t.h && t.y < box.y + box.h)) break;
  }
  ctx.lineWidth = 4;
  ctx.strokeStyle = paint("var(--color-bg)");
  ctx.strokeText(named.words, tx, ty);
  ctx.fillText(named.words, tx, ty);
  ctx.restore();
  // Where the name is, for the callsign blocks and the next name to keep off.
  return box;
};

const drawPlaneSymbol = (
  ctx: CanvasRenderingContext2D,
  layout: Placed,
  flashOn: boolean,
) => {
  const { px, py, color, highlighted, emergency, flight } = layout;
  ctx.lineWidth = 1;
  ctx.fillStyle = paint(color.stroke);
  ctx.strokeStyle = paint(color.stroke);

  if (emergency) {
    ctx.save();
    ctx.strokeStyle = paint(flashOn ? "var(--color-critical)" : "rgba(239, 68, 68, 0.35)");
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, flashOn ? 16 : 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.fillRect(px - 5, py - 5, 10, 10);
  } else {
    // Hollow for ordinary traffic, solid while an alert names the aircraft.
    ctx.fillStyle = paint(layout.tier ? color.stroke : "var(--color-bg)");
    ctx.lineWidth = 1.5;
    ctx.fillRect(px - 4.5, py - 4.5, 9, 9);
    ctx.strokeRect(px - 4.5, py - 4.5, 9, 9);
  }

  const speedScale = Math.max(8, Math.min(24, flight.speedKts / 14));
  const hdgRad = (flight.headingDeg - 90) * RAD;
  ctx.lineWidth = highlighted ? 1.6 : 1.1;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + Math.cos(hdgRad) * speedScale, py + Math.sin(hdgRad) * speedScale);
  ctx.stroke();
};

const drawDatablock = (ctx: CanvasRenderingContext2D, layout: Placed) => {
  const { px, py, blockX, blockY, blockW, blockH, color, highlighted, emergency, line1, line2, flight } = layout;

  const blockMidY = blockY + blockH / 2;
  const blockMidX = blockX + blockW / 2;
  const isRight = blockMidX > px;
  const isAbove = blockMidY < py;
  const leaderStartX = px + (isRight ? 3 : -3);
  const leaderEndX = isRight ? blockX : blockX + blockW;
  const leaderEndY = isAbove ? blockY + blockH : blockY;

  ctx.strokeStyle = paint(color.stroke);
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = highlighted ? 1.4 : 0.8;
  ctx.beginPath();
  ctx.moveTo(leaderStartX, py);
  ctx.lineTo(leaderEndX, leaderEndY);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // No box: two lines of text on black, as a tower display sets a data
  // block. A patch of black behind them keeps a ring or a rain cell from
  // running through the characters.
  ctx.fillStyle = paint("var(--color-bg)");
  ctx.fillRect(blockX, blockY, blockW, blockH);
  ctx.fillStyle = paint(color.text);
  ctx.font = "bold 18px 'B612 Mono', monospace";
  ctx.fillText(line1, blockX + 4, blockY + 18);
  ctx.font = "16px 'B612 Mono', monospace";
  ctx.fillText(line2, blockX + 4, blockY + 36);
  if (layout.tier && !emergency && line2) {
    ctx.font = "bold 14px 'B612 Mono', monospace";
    ctx.fillText(TIER_TAG[layout.tier], blockX + 4, blockY - 3);
  }

  if (emergency) {
    const label = emergencyLabel(flight.squawk);
    ctx.font = "bold 14px 'B612 Mono', monospace";
    // Steady: text shall not flash on and off (FAA-HF-STD-010A 4.9). The ring beside it flashes.
    ctx.fillStyle = paint("var(--color-critical)");
    ctx.fillText(`⚠ ${label} ${flight.squawk}`, blockX + 4, blockY - 4);
  }
};

const drawWeatherLayer = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pxPerNm: number,
  rangeNm: number,
  weather: Weather,
) => {
  const radius = rangeNm * pxPerNm;
  const fromRad = ((weather.windDirDeg - 90) * RAD) - Math.PI;
  const lineLen = Math.max(36, Math.min(radius * 0.45, 110));
  const headLen = 9;
  const tailX = cx + Math.cos(fromRad) * lineLen;
  const tailY = cy + Math.sin(fromRad) * lineLen;
  ctx.strokeStyle = paint("var(--color-text)");
  ctx.shadowColor = "rgba(0, 0, 0, 0)";
  ctx.shadowBlur = 6;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(tailX, tailY);
  ctx.stroke();

  const arrowRad = fromRad + Math.PI;
  const headBaseX = cx + Math.cos(arrowRad) * (lineLen * 0.18);
  const headBaseY = cy + Math.sin(arrowRad) * (lineLen * 0.18);
  ctx.fillStyle = paint("var(--color-text)");
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(
    headBaseX + Math.cos(arrowRad + Math.PI / 2) * (headLen * 0.6),
    headBaseY + Math.sin(arrowRad + Math.PI / 2) * (headLen * 0.6),
  );
  ctx.lineTo(
    headBaseX - Math.cos(arrowRad + Math.PI / 2) * (headLen * 0.6),
    headBaseY - Math.sin(arrowRad + Math.PI / 2) * (headLen * 0.6),
  );
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.font = "bold 14px 'B612 Mono', monospace";
  ctx.fillStyle = paint("var(--color-text)");
  const labelX = tailX + Math.cos(fromRad) * 12;
  const labelY = tailY + Math.sin(fromRad) * 12 + 3;
  // Marked T because it is true-referenced and sits beside magnetic runway
  // identifiers. METAR reports wind against true north; a tower or ATIS
  // reports it against magnetic, which is what a reader seeing a bare "350°"
  // next to runway 28 would assume. The two differ by the local variation, 14
  // degrees at KLAX. Converting it to magnetic instead would need a variation
  // this repository does not carry as a field, and deriving one from the
  // registry headings would inherit the contradictions five airports are
  // already pinned for, so the honest fix is to say which reference it is.
  const windLabel = weather.gustsKts > weather.windKts
    ? `${String(weather.windDirDeg).padStart(3, "0")}°T/${weather.windKts}G${weather.gustsKts}`
    : `${String(weather.windDirDeg).padStart(3, "0")}°T/${weather.windKts}`;
  ctx.fillText(windLabel, labelX - 30, labelY);

};

export function RadarMap({ state, highlightedIds, fitKey, clearRight = 0, clearLeft = 0, center, mapIcao, runwayEnds, archivedRadar, recorded = false, openRangeNm, companion = false, ghosts }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const ref = useRef<HTMLCanvasElement | null>(null);
  const hitboxesRef = useRef<FlightHitbox[]>([]);
  const [rangeNm, setRangeNm] = useState(DEFAULT_RANGE_NM);
  // Refit when a different replay is loaded, not on every tick: the range is
  // the controller's to set once the picture is up.
  useEffect(() => {
    // A replay on a real runway is a ground picture: open on the airfield.
    if (fitKey !== undefined) setRangeNm(openRangeNm ?? (runwayEnds ? MIN_RANGE : fitRangeNm(state.flights)));
    // Keyed on the replay alone, on purpose.
  }, [fitKey]);
  const [weatherOn, setWeatherOn] = useState(false);
  // Today's rain has no place on a replay of another day.
  const canShowPrecip = Boolean(state.live) && center !== undefined && inConus(center) && (!recorded || archivedRadar !== undefined);
  // On a recording the archived scan is part of the picture, so it starts on.
  // Not beside the lanes: there colour is kept for a warning, and a field of
  // green behind the plan view is the loudest thing on the screen.
  const [precipOn, setPrecipOn] = useState(Boolean(archivedRadar) && !companion);
  const halfNm = archivedRadar?.halfNm ?? precipHalfNm(rangeNm);
  // The image, when it was fetched, and whether the last fetch failed. Kept in
  // state so a new image redraws the scope.
  const [precip, setPrecip] = useState<{ img: HTMLImageElement; at: Date; halfNm: number } | "failed" | null>(null);
  useEffect(() => {
    if (!precipOn || !center || !canShowPrecip) {
      setPrecip(null);
      return;
    }
    let live = true;
    const load = () => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => live && setPrecip({ img, at: new Date(), halfNm });
      img.onerror = () => live && setPrecip("failed");
      // The timestamp defeats the two-minute cache so a refresh is a new image.
      img.src = archivedRadar?.url ?? `${PRECIP_URL}&bbox=${precipBbox(center, halfNm)}&_=${Date.now()}`;
    };
    load();
    // An archived scan does not change.
    const id = archivedRadar ? undefined : setInterval(load, PRECIP_REFRESH_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
    // Keyed on the coordinates, not the object, which is new on every render.
  }, [precipOn, canShowPrecip, center?.lat, center?.lon, halfNm, archivedRadar?.url]);
  const [selected, setSelected] = useState<{ flight: Flight; pos: { x: number; y: number } } | null>(null);
  const [flashOn, setFlashOn] = useState(false);
  // The whole display is magnified to fit the window: designed at 1600 by
  // 900, scaled by whichever of width and height is the tighter fit, between
  // 0.7 and 3. The stylesheet's stepped values are what shows before this
  // runs. Each resize also redraws the canvas, which otherwise repaints only
  // when the traffic changes.
  const [, setResized] = useState(0);
  useEffect(() => {
    const fit = () => {
      // Below 1024 wide the layout stacks and scrolls and is not magnified.
      const scale =
        window.innerWidth < 1024
          ? 1
          : Math.max(0.7, Math.min(3, window.innerWidth / 1600, window.innerHeight / 900));
      document.documentElement.style.setProperty("--display-scale", scale.toFixed(3));
      setResized((n) => n + 1);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const [ground, setGround] = useState<GroundMap | null>(null);
  useEffect(() => {
    setGround(null);
    if (!mapIcao) return;
    let live = true;
    fetch(`/airport-maps/${mapIcao}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((m: GroundMap | null) => live && setGround(m))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [mapIcao]);

  const hasEmergency = state.flights.some((f) => isEmergency(f.squawk));

  useEffect(() => {
    if (!hasEmergency) return;
    const id = setInterval(() => setFlashOn((v) => !v), 250); // 2 Hz, half on: inside the 2 to 5 Hz of FAA HF-STD-001B 5.6.6.11.3
    return () => clearInterval(id);
  }, [hasEmergency]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const zoom = displayScale();
    ctx.scale(dpr * zoom, dpr * zoom);

    const w = rect.width / zoom;
    const h = rect.height / zoom;
    // The alerts sit over the right-hand side of the scope. Centre the picture
    // in what is left of it, as far as that costs the scope no size, so the
    // airport and the traffic around it are not under the alert cards. The
    // shift depends on the canvas alone, not on whether an alert is showing:
    // a picture that jumped sideways when one was raised would be worse.
    const inset = Math.max(0, Math.min(clearRight, w - h));
    // The same on the left, where a replay's card lies, out of what the right
    // has left over: at Kennedy an aircraft eight miles north-west was under
    // that card with half its callsign showing.
    const insetLeft = Math.max(0, Math.min(clearLeft, w - h - inset));
    const cx = insetLeft + (w - inset - insetLeft) / 2;
    const cy = h / 2;
    const radius = Math.min(w - inset - insetLeft, h) / 2 - 16;
    // Before layout the canvas has no height; an arc of negative radius throws.
    if (radius <= 0) return;
    const pxPerNm = radius / rangeNm;

    drawBackground(ctx, w, h);
    if (precip && precip !== "failed") {
      // Under the rings, runways and traffic. Alerted aircraft keep a black
      // patch behind their labels, so a red cell cannot hide a red alert.
      // Sized by the square this image was fetched for, not the one the
      // current range asks for: after a zoom the old picture stays correctly
      // placed until the sharper one arrives.
      const half = precip.halfNm * pxPerNm;
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(precip.img, cx - half, cy - half, half * 2, half * 2);
      ctx.restore();
    }
    drawRangeRings(ctx, cx, cy, pxPerNm, rangeNm, ringLabelBearingDeg(state.runways.map((r) => r.trueCourseDeg ?? r.headingDeg)));
    drawCompassRose(ctx, cx, cy, w, h);

    // Seeded with the reference-point label so runway ends avoid it too.
    const takenLabels = [{ x: cx + 14, y: cy - 6 }];
    const tiers = alertTiers(companion ? state.alerts.filter((a) => a.severity === "warning" || a.severity === "critical") : state.alerts);
    if (ground) drawGround(ctx, cx, cy, pxPerNm, ground);
    const surveyed = runwayEnds ?? (mapIcao && center ? RUNWAY_ENDS[mapIcao] : undefined);
    const surfaceLabels: { x: number; y: number; w: number }[] = [];
    // An aircraft at an intersection is a contact on both runways, and was marked and named twice.
    const surfaceDrawn = new Set<string>();
    // Drawn after every strip: drawn with its own runway, a mark and its
    // callsign went under the next runway's line where two cross.
    const surfaceMarks: (() => void)[] = [];
    state.runways.forEach((rwy, i) => {
      const e = surveyed?.[rwy.id];
      const ends = e && center
        ? { a: latLonToLocalNm(e.leLat, e.leLon, center), b: latLonToLocalNm(e.heLat, e.heLon, center) }
        : undefined;
      drawRunway(ctx, cx, cy, pxPerNm, rwy, i, state.runways.length, tiers.runways.get(rwy.id), takenLabels, ends);
      // Aircraft on this runway that the feed reports on the ground. They are
      // not flights with a phase and a data block, so they get a small mark
      // where they are along the strip, and a callsign once the range is
      // close enough to read one.
      if (!ends) return;
      const len = Math.hypot(ends.b.x - ends.a.x, ends.b.y - ends.a.y);
      for (const c of state.surface ?? []) {
        if (c.runwayId !== rwy.id || surfaceDrawn.has(c.id) || state.flights.some((f) => f.id === c.id)) continue;
        surfaceDrawn.add(c.id);
        const k = c.alongNm / len;
        const x = cx + (ends.a.x + (ends.b.x - ends.a.x) * k) * pxPerNm;
        const y = cy + (ends.a.y + (ends.b.y - ends.a.y) * k) * pxPerNm;
        surfaceMarks.push(() => {
        const tier = tiers.flights.get(c.id);
        const ink = tier ? TIER_COLOR[tier] : NEUTRAL.stroke;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = paint(tier ? ink : "var(--color-bg)");
        ctx.strokeStyle = paint(ink);
        ctx.lineWidth = 1.5;
        ctx.fillRect(-4, -4, 8, 8);
        ctx.strokeRect(-4, -4, 8, 8);
        ctx.restore();
        if (rangeNm <= 5) {
          ctx.font = "bold 16px 'B612 Mono', monospace";
          ctx.fillStyle = paint(ink);
          ctx.textAlign = "left";
          // Two aircraft a few hundred feet apart would be written over each other: the later one drops a line.
          const text = `${c.callsign} ${Math.round(c.speedKts)}`;
          const w = ctx.measureText(text).width;
          let ty = y - 8;
          while (surfaceLabels.some((l) => Math.abs(l.y - ty) < 15 && x + 10 < l.x + l.w && l.x < x + 10 + w)) ty += 15;
          surfaceLabels.push({ x: x + 10, y: ty, w });
          // On black of its own: at LaGuardia a callsign on runway 13 ended at
          // the range number and the two read as "RPA4736 492", and one moved
          // down a line lay along the red runway and could not be read.
          ctx.fillStyle = paint("var(--color-bg)");
          ctx.fillRect(x + 8, ty - 11, w + 14, 14); // a character past the text, so a number just after it goes too
          ctx.fillStyle = paint(ink);
          ctx.fillText(text, x + 10, ty);
        }
        });
      }
    });
    for (const draw of surfaceMarks) draw();

    const arrivals = state.flights.filter((f) => f.type === "arrival");
    const departures = state.flights.filter((f) => f.type === "departure");
    const all = [...departures, ...arrivals];

    for (const f of all) {
      const trail = state.trails[f.id];
      if (trail && trail.length > 1) {
        const baseColor = colorFor(false, tiers.flights.get(f.id)).stroke;
        drawTrail(ctx, cx, cy, pxPerNm, trail, baseColor);
      }
    }

    // Beside the lanes: the projection a proximity call rests on, drawn. Each
    // aircraft of a warned pair gets a dashed line to where the two would be
    // closest if neither turned, with the distance between them there and the
    // seconds to it. The rule projects straight lines; an aircraft turning
    // onto a final leaves a curved trail behind a straight line ahead, and the
    // reader can see the call is of that kind. In the Kennedy archive the same
    // call was made on the pair that went around and on a pair that lined up
    // 1.1 NM apart.
    // Drawn on the map display too: its card states the projection in words,
    // and words about a line the picture does not show ask to be taken on trust.
    const projectionWords: { words: string; x: number; y: number; ink: string }[] = [];
    {
      for (const a of state.alerts) {
        if (a.category !== "proximity-conflict" || a.lookaheadMin !== undefined || a.flightIds.length !== 2) continue;
        if (a.severity !== "warning" && a.severity !== "critical") continue;
        const [p, q] = a.flightIds.map((id) => state.flights.find((f) => f.id === id));
        if (!p || !q) continue;
        const c = shownApproach(p, q, a.severity === "critical");
        if (!c) continue;
        const end = (f: typeof p) => {
          const rad = (f.headingDeg * Math.PI) / 180;
          const nm = (f.speedKts / 60) * c.tauMin;
          return { x: cx + (f.positionNm.x + Math.sin(rad) * nm) * pxPerNm, y: cy + (f.positionNm.y - Math.cos(rad) * nm) * pxPerNm };
        };
        const ink = TIER_COLOR[a.severity];
        const ends = [p, q].map(end);
        ctx.save();
        ctx.strokeStyle = paint(ink);
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        [p, q].forEach((f, i) => {
          ctx.beginPath();
          ctx.moveTo(cx + f.positionNm.x * pxPerNm, cy + f.positionNm.y * pxPerNm);
          ctx.lineTo(ends[i].x, ends[i].y);
          ctx.stroke();
        });
        ctx.setLineDash([]);
        for (const e of ends) {
          ctx.beginPath();
          ctx.arc(e.x, e.y, 3, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
        // Numbers for a pair outside the picture would be held at its rim, beside nothing.
        const mid = { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2 };
        if (mid.x < 0 || mid.x > w || mid.y < 0 || mid.y > h) continue;
        projectionWords.push({
          words: `${c.missNm.toFixed(1)} NM in ${Math.round(c.tauMin * 60)} s`,
          x: (ends[0].x + ends[1].x) / 2,
          y: Math.min(ends[0].y, ends[1].y) - 8,
          ink,
        });
      }
    }

    const visibleLayouts: PlaneLayout[] = [];
    const rimNames: { x: number; y: number; w: number; h: number }[] = [];
    for (const f of all) {
      const layout = computeLayout(
        ctx,
        cx,
        cy,
        pxPerNm,
        rangeNm,
        f,
        highlightedIds.includes(f.id),
        tiers.flights.get(f.id),
        companion,
      );
      if (!layout) continue;
      if (layout.clamped) {
        const tier = tiers.flights.get(f.id);
        const loud = tier === "warning" || tier === "critical";
        const name = drawClampedIndicator(
          ctx,
          cx,
          cy,
          layout.px,
          layout.py,
          loud ? { words: `${f.callsign} ${Math.round(Math.hypot(f.positionNm.x, f.positionNm.y))} NM`, color: TIER_COLOR[tier], taken: rimNames } : undefined,
        );
        if (name) rimNames.push(name);
      } else {
        visibleLayouts.push(layout);
      }
    }

    const placed = placeBlocks(
      visibleLayouts,
      w,
      h,
      // Label positions are text centres; a runway-end label is about 20 by 10.
      [...takenLabels.slice(1).map((t) => ({ x: t.x - 11, y: t.y - 9, w: 22, h: 11 })), ...rimNames],
    );
    const hits: FlightHitbox[] = [];
    for (const p of placed) {
      drawPlaneSymbol(ctx, p, flashOn);
    }
    for (const p of placed) {
      drawDatablock(ctx, p);
      hits.push({
        id: p.flight.id,
        px: p.px,
        py: p.py,
        blockX: p.blockX,
        blockY: p.blockY,
        blockW: p.blockW,
        blockH: p.blockH,
      });
    }
    hitboxesRef.current = hits;

    // After the callsigns, so none of them covers the projection's numbers.
    for (const pw of projectionWords) {
      ctx.save();
      ctx.font = "bold 14px 'B612 Mono', monospace";
      const tw = ctx.measureText(pw.words).width;
      // Kept inside the canvas (the pair is often near its edge) and off the
      // callsigns and marks: of a grid of places around the closest point,
      // the nearest that touches neither.
      // ponytail: 33 places within 75 px, then the nearest whatever it
      // covers. A plan view too crowded for that is one nobody reads numbers off.
      const side = tw / 2 + 16;
      const tries = [0, -side, side]
        .flatMap((dx) => [0, -15, 15, -30, 30, -45, 45, -60, 60, -75, 75].map((dy) => ({ dx, dy })))
        .sort((p, q) => Math.hypot(p.dx / 2, p.dy) - Math.hypot(q.dx / 2, q.dy))
        .map(({ dx, dy }) => ({
          x: Math.max(4, Math.min(w - tw - 4, pw.x + dx - tw / 2)),
          y: Math.max(14, Math.min(h - 6, pw.y + dy)),
        }));
      const clear = ({ x, y }: { x: number; y: number }) =>
        hits.every(
          (b) =>
            (x + tw + 2 < b.blockX || x - 2 > b.blockX + b.blockW || y + 4 < b.blockY || y - 11 > b.blockY + b.blockH) &&
            // nor the aircraft's own mark, which is about 12 px across
            (b.px < x - 8 || b.px > x + tw + 8 || b.py < y - 17 || b.py > y + 10),
        );
      const { x: tx, y: ty } = tries.find(clear) ?? tries[0];
      ctx.fillStyle = paint("var(--color-bg)");
      ctx.fillRect(tx - 2, ty - 11, tw + 4, 15);
      ctx.fillStyle = paint(pw.ink);
      ctx.textAlign = "left";
      ctx.fillText(pw.words, tx, ty);
      ctx.restore();
    }

    for (const g of ghosts ?? []) {
      if (Math.hypot(g.x, g.y) > rangeNm) continue;
      const gx = cx + g.x * pxPerNm;
      const gy = cy + g.y * pxPerNm;
      ctx.save();
      ctx.strokeStyle = paint(NEUTRAL.stroke);
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(gx - 6, gy - 6, 12, 12);
      ctx.setLineDash([]);
      ctx.font = "14px 'B612 Mono', monospace";
      ctx.textAlign = "left";
      const words = `${g.callsign} not heard ${g.agoS} s`;
      // Backed in black: the last position is often on the airfield, over the runways' own lines.
      ctx.globalAlpha = 1;
      ctx.fillStyle = paint("var(--color-bg)");
      ctx.fillRect(gx + 9, gy - 8, ctx.measureText(words).width + 4, 16);
      ctx.fillStyle = paint(NEUTRAL.stroke);
      ctx.globalAlpha = 0.7;
      ctx.fillText(words, gx + 11, gy + 4);
      ctx.restore();
    }

    if (weatherOn) {
      // Not drawn on a live picture until an observation exists for the
      // airport on screen. The weather block is seeded with a calm westerly
      // before the first METAR and carried over from the previous field across
      // an airport switch, so the arrow would otherwise point somewhere on the
      // strength of a value nobody measured. The panel says the same thing in
      // words; this is the same gate on the canvas.
      const weatherObserved =
        !state.live || state.weatherObservedFor === state.sectorId.split(" ")[0];
      if (weatherObserved) {
        drawWeatherLayer(ctx, cx, cy, pxPerNm, rangeNm, state.weather);
      }
    }

  });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15;
      setRangeNm((r) => {
        const next = r * factor;
        return Math.max(MIN_RANGE, Math.min(MAX_RANGE, Math.round(next * 10) / 10));
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const findHit = (x: number, y: number): FlightHitbox | null => {
    let closest: FlightHitbox | null = null;
    let closestDist = Number.POSITIVE_INFINITY;
    for (const h of hitboxesRef.current) {
      if (
        x >= h.blockX &&
        x <= h.blockX + h.blockW &&
        y >= h.blockY &&
        y <= h.blockY + h.blockH
      ) {
        return h;
      }
      const d = Math.hypot(h.px - x, h.py - y);
      if (d < closestDist) {
        closestDist = d;
        closest = h;
      }
    }
    return closest && closestDist <= 28 ? closest : null;
  };

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / displayScale();
    const y = (e.clientY - rect.top) / displayScale();
    const hit = findHit(x, y);
    if (hit) {
      const flight = state.flights.find((f) => f.id === hit.id);
      if (flight) {
        setSelected({ flight, pos: { x: e.clientX, y: e.clientY } });
        return;
      }
    }
    setSelected(null);
  };

  const onCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / displayScale();
    const y = (e.clientY - rect.top) / displayScale();
    canvas.style.cursor = findHit(x, y) ? "pointer" : "crosshair";
  };

  useEffect(() => {
    if (!selected) return;
    const fresh = state.flights.find((f) => f.id === selected.flight.id);
    if (!fresh) {
      setSelected(null);
      return;
    }
    if (fresh !== selected.flight) {
      setSelected({ flight: fresh, pos: selected.pos });
    }
  }, [state.flights, selected]);

  const PrecipIcon =
    state.weather.precipitation === "thunderstorm"
      ? Zap
      : state.weather.precipitation === "snow"
        ? CloudSnow
        : state.weather.precipitation === "rain"
          ? CloudRain
          : Cloud;

  // Range and weather controls. The buttons step through fixed ranges; the
  // wheel still zooms continuously.
  const controls = (
    <>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setRangeNm((r) => RANGE_STEPS.find((x) => x > r + 0.01) ?? MAX_RANGE)}
            className={SCOPE_BUTTON}
          >
            −
          </button>
          <span className="min-w-[5.5ch] px-1 text-center text-[var(--color-text)] tabular-nums">
            {rangeNm.toFixed(rangeNm < 10 ? 1 : 0)} NM
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() =>
              setRangeNm((r) => RANGE_STEPS.filter((x) => x < r - 0.01).pop() ?? MIN_RANGE)
            }
            className={SCOPE_BUTTON}
          >
            +
          </button>
          {[5, 10, 25, 40].map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={Math.abs(rangeNm - r) < 0.01}
              onClick={() => setRangeNm(r)}
              className={`${SCOPE_BUTTON} aria-pressed:border-[var(--color-phosphor)] aria-pressed:text-[var(--color-phosphor)]`}
            >
              {r}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={weatherOn}
            onClick={() => setWeatherOn((v) => !v)}
            title="Show or hide the weather overlay"
            className={`${SCOPE_BUTTON} ml-1 flex items-center gap-1 aria-pressed:border-[var(--color-text)] aria-pressed:text-[var(--color-text)]`}
          >
            <PrecipIcon size={12} />
            Weather
          </button>
          {/* The observation in words, beside the button that draws the wind
              arrow. It was a box on the canvas, which the screen's title
              plate covered. A category the report did not state is marked,
              so an invented value is never shown like a measured one. A live
              screen already carries this on the line under the scope. */}
          {weatherOn && !state.live && (
            <span className="px-1 font-mono text-[12px] text-[var(--color-text)]">
              vis {state.weather.visibilityNm} NM, ceiling{" "}
              {state.weather.ceilingFt >= 12000 ? "none" : `${state.weather.ceilingFt} ft`},{" "}
              {state.weather.conditionObserved === false
                ? `${state.weather.condition} (assumed)`
                : state.weather.condition}
            </span>
          )}
          {canShowPrecip && (
            <button
              type="button"
              aria-pressed={precipOn}
              onClick={() => setPrecipOn((v) => !v)}
              title="Show or hide observed precipitation from weather radar"
              className={`${SCOPE_BUTTON} flex items-center gap-1 aria-pressed:border-[var(--color-text)] aria-pressed:text-[var(--color-text)]`}
            >
              <CloudRain size={12} />
              <span className="whitespace-nowrap">Rain radar</span>
            </button>
          )}
          {precipOn && precip && (
            <span className="px-1 text-[11px] text-[var(--color-text-dim)]">
              {precip === "failed"
                ? "Radar image unavailable"
                : (archivedRadar?.label ?? `NOAA radar, ${precip.at.toISOString().slice(11, 16)}Z`)}
            </span>
          )}
          {ground && (
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
              className="px-1 text-[11px] whitespace-nowrap text-[var(--color-text-dim)]"
            >
              Map © OpenStreetMap contributors
            </a>
          )}
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={wrapRef} className="radar-canvas flex-1 relative overflow-hidden">
        <canvas
          ref={ref}
          onClick={onCanvasClick}
          onMouseMove={onCanvasMove}
          className="absolute inset-0 w-full h-full cursor-crosshair"
        />
        {selected && (
          <FlightDetailCard
            flight={selected.flight}
            pos={selected.pos}
            runways={state.runways}
            isLive={state.live}
            onClose={() => setSelected(null)}
          />
        )}
        {/* On the scope, bottom left, where they cost the picture no height.
            Beside the lanes the plan view is small and the box hid the traffic
            south of the field, so there they go under it. */}
        {!companion && (
          <div className="panel absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1 px-2 py-1.5 font-mono text-[12px]">
            {controls}
          </div>
        )}
      </div>
      {companion && (
        <div className="flex flex-none flex-wrap items-center gap-1 border-t border-[var(--color-line)] px-2 py-1 font-mono text-[12px]">{controls}</div>
      )}
    </div>
  );
}
