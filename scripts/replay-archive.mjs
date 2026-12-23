#!/usr/bin/env node
// Replays recorded ADS-B positions through the production live pipeline and
// records every alert it raises. Nothing is reimplemented: each snapshot is
// served to the unmodified fetchLiveTrafficDetailed through a stubbed fetch,
// and the result goes through the exported liveReducer, which smooths ETAs,
// updates trails, runs runPredictiveRules and reconciles alerts exactly as the
// operator display does.
//
// Input is a CSV of positions near one airport (columns hex, reg, type,
// flight, ts, lat, lon, alt_baro, gs, trk, squawk), as written by the archive
// scanner used for the blog posts. Weather stays at the reducer's calm seed:
// no METAR is replayed, so the weather detectors have nothing to read.
//
// Usage (tsx is required, as for fp-analysis.mjs):
//   tsx scripts/replay-archive.mjs --airport=KDCA --csv=box.csv \
//     --from=1738201500 --to=1738201700 --step=5 --out=alerts.json
//
// --screen=<file> also writes what the replay screen draws: the display state
// at every snapshot, cut to the aircraft within --screen-nm (default 12) of
// the airport and the alerts that are wholly about them. --screen-from starts
// the written frames later than --from, so the pipeline has run for a while
// and holds its smoothed state before the first frame shown.
import { readFileSync, writeFileSync } from "node:fs";
import { argv } from "node:process";

const arg = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const ICAO = arg("airport");
const FROM = Number(arg("from"));
const TO = Number(arg("to"));
const STEP = Number(arg("step", "5"));
// A position older than this is dropped from the snapshot, as a live feed drops
// a silent aircraft. Sixty seconds, because the archive is thinner than a live
// feed: it stores a steady aircraft about every twenty seconds. At the fifteen
// this used at first, an aircraft flying straight and level left the replayed
// picture for five seconds at a time, and the alerts on it were withdrawn by
// the replay and not by the pipeline.
const MAX_AGE_S = Number(arg("max-age", "60"));
// The archive is thinner than the feed it was recorded from. It keeps a
// steady aircraft about every twenty seconds, where the live feed reported
// every airborne aircraft above 100 kt within a second of its last position
// (adsb.lol around Kennedy, 2026-12-15: 30 such aircraft, median position age
// 0.5 s, none displaced more than 0.05 NM by it). Served as stored, a snapshot
// therefore mixes a position from this second with one twenty seconds old and
// treats them as simultaneous, which at 153 kt puts one aircraft 0.85 NM
// behind where it was. So each airborne position is
// advanced along its recorded track at its recorded ground speed to the
// snapshot time. Pass --no-dead-reckon to serve positions as stored.
const DEAD_RECKON = !argv.includes("--no-dead-reckon");

const { AIRPORTS, distanceNm } = await import("../src/sim/airports.ts");
const { fetchLiveTrafficDetailed } = await import("../src/sim/live-adsb.ts");
const { liveReducer } = await import("../src/sim/live-store.ts");

const airport = AIRPORTS[ICAO];
if (!airport) throw new Error(`${ICAO} is not in src/sim/airports.ts`);

const [header, ...lines] = readFileSync(arg("csv"), "utf8").trim().split("\n");
const col = Object.fromEntries(header.split(",").map((name, i) => [name, i]));
const byHex = new Map();
for (const line of lines) {
  const f = line.split(",");
  const ts = Number(f[col.ts]);
  if (ts < FROM - MAX_AGE_S || ts > TO) continue;
  const hex = f[col.hex];
  if (!byHex.has(hex)) byHex.set(hex, []);
  byHex.get(hex).push({ ts, f });
}
for (const rows of byHex.values()) rows.sort((a, b) => a.ts - b.ts);

const snapshot = (t) => {
  const ac = [];
  for (const [hex, rows] of byHex) {
    let last;
    for (const row of rows) {
      if (row.ts > t) break;
      last = row;
    }
    if (!last || t - last.ts > MAX_AGE_S) continue;
    const f = last.f;
    let lat = Number(f[col.lat]);
    let lon = Number(f[col.lon]);
    const alt = f[col.alt_baro];
    if (DEAD_RECKON && alt !== "ground" && f[col.gs] !== "" && f[col.trk] !== "") {
      const nm = (Number(f[col.gs]) * (t - last.ts)) / 3600;
      const track = (Number(f[col.trk]) * Math.PI) / 180;
      lat += (nm * Math.cos(track)) / 60;
      lon += (nm * Math.sin(track)) / (60 * Math.cos((lat * Math.PI) / 180));
    }
    ac.push({
      hex,
      flight: f[col.flight] || undefined,
      r: f[col.reg] || undefined,
      t: f[col.type] || undefined,
      lat,
      lon,
      alt_baro: alt === "ground" ? "ground" : Number(alt),
      gs: f[col.gs] === "" ? undefined : Number(f[col.gs]),
      track: f[col.trk] === "" ? undefined : Number(f[col.trk]),
      squawk: f[col.squawk] || undefined,
      dst: distanceNm({ lat, lon }, airport.arp),
      seen_pos: t - last.ts,
    });
  }
  return ac;
};

let current = [];
globalThis.fetch = async () => new Response(JSON.stringify({ ac: current }));

// A state for a different sector makes the reducer build its own initial state for this airport.
let state = { sectorId: "NONE", tick: 0, flights: [], trails: {}, trackedAlerts: [] };
const seen = new Map();
const frames = [];
const screen = [];
const SCREEN_NM = Number(arg("screen-nm", "12"));
const SCREEN_FROM = Number(arg("screen-from", String(FROM)));
const r2 = (n) => Math.round(n * 100) / 100;
let screenBase;
for (let t = FROM; t <= TO; t += STEP) {
  current = snapshot(t);
  // --no-hold classifies every contact from this snapshot alone, as ingest
  // did before a held contact kept its class, so the two can be compared.
  const { flights, surface, onFinal } = await fetchLiveTrafficDetailed(
    airport,
    argv.includes("--no-hold") ? [] : state.flights,
    // Positions here are advanced to the replay time, so the live age limit
    // does not apply; this script's own limit above already has.
    MAX_AGE_S,
  );
  const d = new Date(t * 1000);
  state = liveReducer(state, {
    type: "flights",
    icao: ICAO,
    flights,
    surface,
    onFinal,
    clockMin: d.getUTCHours() * 60 + d.getUTCMinutes(),
    ageSeconds: 0,
    stale: false,
  });
  if (arg("screen") && t >= SCREEN_FROM) {
    const { flights: _f, alerts: _a, trails: _t, trackedAlerts: _k, surface: _s, ...base } = state;
    screenBase ??= base;
    const shown = state.flights.filter((f) => Math.hypot(f.positionNm.x, f.positionNm.y) <= SCREEN_NM);
    // Aircraft on a runway are held as surface contacts, not flights.
    const surface = (state.surface ?? []).map((c) => ({ ...c, alongNm: Math.round(c.alongNm * 1000) / 1000 }));
    const ids = new Set([...shown.map((f) => f.id), ...surface.map((c) => c.id)]);
    screen.push({
      surface,
      flights: shown.map((f) => ({ ...f, positionNm: { x: r2(f.positionNm.x), y: r2(f.positionNm.y) }, headingDeg: Math.round(f.headingDeg), etaMin: r2(f.etaMin) })),
      alerts: state.alerts
        .filter((a) => a.flightIds.every((id) => ids.has(id)))
        .map(({ id, severity, category, title, detail, flightIds, runwayId, reason, suggestedAction, lookaheadMin }) => ({ id, severity, category, title, detail, flightIds, runwayId, reason, suggestedAction, lookaheadMin })),
    });
  }
  const active = state.alerts.map((a) => {
    const key = `${a.category}|${[...a.flightIds].sort().join("+")}`;
    if (!seen.has(key)) seen.set(key, { ...a, key, firstT: t, firstSeverity: a.severity });
    const first = seen.get(key);
    first.lastT = t;
    return { key, severity: a.severity, lookaheadMin: a.lookaheadMin, title: a.title };
  });
  frames.push({
    t,
    contacts: current.length,
    flights: flights.length,
    active,
    // --dump-flights keeps every modelled aircraft per snapshot, for measuring a rule on the whole population.
    ...(argv.includes("--dump-flights") && {
      state: state.flights.map((f) => ({
        id: f.id,
        type: f.type,
        runway: f.assignedRunway,
        pos: f.positionNm,
        hdg: f.headingDeg,
        alt: f.altitudeFt,
      })),
    }),
  });
  // --trace=<callsign or hex> prints that aircraft's modelled state at every snapshot.
  if (arg("trace")) {
    const f = state.flights.find((x) => x.id === arg("trace") || x.callsign === arg("trace"));
    const own = active.filter((a) => f && a.key.includes(f.id)).map((a) => a.severity);
    console.log(
      d.toISOString().slice(11, 19),
      f ? `${f.type} ${f.phase} rwy=${f.assignedRunway ?? "-"} alt=${f.altitudeFt} trk=${Math.round(f.headingDeg)}` : "absent",
      own.join(","),
    );
  }
}
writeFileSync(arg("out"), JSON.stringify({ icao: ICAO, from: FROM, to: TO, step: STEP, alerts: [...seen.values()], frames }));
if (arg("screen")) {
  writeFileSync(arg("screen"), JSON.stringify({ icao: ICAO, from: SCREEN_FROM, step: STEP, base: screenBase, frames: screen }));
}
console.log(`${frames.length} snapshots, ${seen.size} distinct alerts`);
