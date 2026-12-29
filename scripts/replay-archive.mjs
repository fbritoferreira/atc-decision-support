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
// --annotate=<screen file> adds to an existing screen file which aircraft in
// each frame are past the end of their recorded track, and changes nothing
// else in it: the frames, positions and alerts stay as they were written.
const annotate = arg("annotate") && JSON.parse(readFileSync(arg("annotate"), "utf8"));
const ICAO = annotate ? annotate.icao : arg("airport");
const STEP = annotate ? annotate.step : Number(arg("step", "5"));
const FROM = annotate ? annotate.from : Number(arg("from"));
const TO = annotate ? annotate.from + annotate.step * (annotate.frames.length - 1) : Number(arg("to"));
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
let recordingEnds = 0;
for (const line of lines) {
  const f = line.split(",");
  const ts = Number(f[col.ts]);
  recordingEnds = Math.max(recordingEnds, ts);
  // Past the window by the age limit, so the end of a track can be told from the end of the window.
  if (ts < FROM - MAX_AGE_S || ts > TO + Math.max(MAX_AGE_S, 60)) continue;
  const hex = f[col.hex];
  if (!byHex.has(hex)) byHex.set(hex, []);
  byHex.get(hex).push({ ts, f });
}
for (const rows of byHex.values()) rows.sort((a, b) => a.ts - b.ts);

// An archive row is one message, and not every kind of message carries a
// track: a row without one does not withdraw the track the aircraft reported
// just before. At LaGuardia on 6 May 2025 the departing aircraft's row at
// 04:35:17.31 has track 120.9 and its row at 04:35:19.71 has none, and with the
// newer row alone the aircraft was drawn for ten seconds of its take-off roll
// as pointing nowhere. A live response carries the last track the receiver
// heard; this does the same for as long as a position is trusted on a runway.
// Counted on the seven recordings: 25 of the 7,560 times a snapshot uses a
// row without a track, the aircraft had sent one within this limit; most of
// the rest are parked aircraft that never sent one.
const CARRY_TRACK_S = 10;
const trackAt = (rows, row, t) => {
  // Age from the snapshot, not from the row it uses: from the row, a track
  // 19.7 s old was carried onto a runway at Kennedy.
  // The row's own track stands for as long as the row does.
  if (row.f[col.trk] !== "") return Number(row.f[col.trk]);
  for (let i = rows.indexOf(row) - 1; i >= 0 && t - rows[i].ts <= CARRY_TRACK_S; i--) {
    if (rows[i].f[col.trk] !== "") return Number(rows[i].f[col.trk]);
  }
  return undefined;
};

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
    const trk = trackAt(rows, last, t);
    let lat = Number(f[col.lat]);
    let lon = Number(f[col.lon]);
    const alt = f[col.alt_baro];
    if (DEAD_RECKON && alt !== "ground" && f[col.gs] !== "" && trk !== undefined) {
      const nm = (Number(f[col.gs]) * (t - last.ts)) / 3600;
      const track = (trk * Math.PI) / 180;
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
      track: trk,
      squawk: f[col.squawk] || undefined,
      dst: distanceNm({ lat, lon }, airport.arp),
      seen_pos: t - last.ts,
    });
  }
  return ac;
};

/**
 * Aircraft that the snapshot at t still carries and the recording does not
 * hear again inside the age limit. A snapshot keeps a silent aircraft for that
 * long, moving along its last track, because the archive stores a steady
 * aircraft only every twenty seconds or so and the pipeline cannot know
 * which silence is the last. The recording does know. The screen file names
 * these aircraft so a replay can stop drawing them one step after their last
 * recorded position, where a live picture would have to wait.
 */
// A minute, whatever the age limit: a recording polled from one computer has
// gaps of half a minute in which nobody is heard, and those are not track ends.
const SILENT_S = Math.max(MAX_AGE_S, 60);
const heardAt = [...new Set([...byHex.values()].flatMap((rows) => rows.map((row) => row.ts)))].sort((a, b) => a - b);
/** True when the recording has a position from some aircraft at least every half age limit between two times. */
const listening = (from, to) => {
  let at = from;
  for (const ts of heardAt) {
    if (ts <= from) continue;
    if (ts > to) break;
    if (ts - at > SILENT_S / 2) return false;
    at = ts;
  }
  return to - at <= SILENT_S / 2;
};
const silentAt = (t) => {
  const out = [];
  for (const [hex, rows] of byHex) {
    const i = rows.findLastIndex((row) => row.ts <= t);
    if (i < 0 || t - rows[i].ts < STEP) continue;
    const next = rows[i + 1];
    // Heard again soon enough, or the recording stops before that could be known.
    if (next ? next.ts - rows[i].ts <= SILENT_S : recordingEnds < rows[i].ts + SILENT_S) continue;
    // Or the recording heard nobody for part of that time, which is a gap in the recording and not in the track.
    if (!listening(rows[i].ts, rows[i].ts + SILENT_S)) continue;
    out.push(hex);
  }
  return out;
};
if (annotate) {
  let frames = 0;
  annotate.frames.forEach((fr, i) => {
    const here = new Set([...fr.flights.map((f) => f.id), ...(fr.surface ?? []).map((c) => c.id)]);
    const silent = silentAt(FROM + i * STEP).filter((id) => here.has(id));
    delete fr.silent;
    if (silent.length > 0) {
      fr.silent = silent;
      frames++;
    }
  });
  writeFileSync(arg("annotate"), JSON.stringify(annotate));
  console.log(`${frames} of ${annotate.frames.length} frames carry an aircraft past the end of its track`);
  process.exit(0);
}

let current = [];
// --metar=<file> replays one saved weather observation for the whole window:
// the JSON the app's own weather call returns, parsed by the app's own
// function. Without it the weather stays at the calm seed, no altimeter
// setting is known, and every rule that needs a height above the field
// behaves as it does on a picture with no observation.
const metar = arg("metar") && readFileSync(arg("metar"), "utf8");
globalThis.fetch = async (url) =>
  new Response(metar && String(url).includes("/api/wx/") ? metar : JSON.stringify({ ac: current }));
const observed = metar && (await (await import("../src/sim/live-weather.ts")).fetchAirportWeather(ICAO));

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
  const { flights, surface, onFinal, heard } = await fetchLiveTrafficDetailed(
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
    heard,
    clockMin: d.getUTCHours() * 60 + d.getUTCMinutes(),
    ageSeconds: 0,
    stale: false,
  });
  // After the first traffic, which is what opens the airport's state.
  if (observed && t === FROM) state = liveReducer(state, { type: "weather", icao: ICAO, weather: observed });
  if (arg("screen") && t >= SCREEN_FROM) {
    // What changes from frame to frame stays out of the fixed part. The list of
    // arrivals on final is one of those: left in, a replay's runway strip
    // would show the first frame's arrivals for the whole recording.
    const { flights: _f, alerts: _a, trails: _t, trackedAlerts: _k, surface: _s, onFinal: _o, heard: _h, ...base } = state;
    screenBase ??= base;
    const shown = state.flights.filter((f) => Math.hypot(f.positionNm.x, f.positionNm.y) <= SCREEN_NM);
    // Aircraft on a runway are held as surface contacts, not flights.
    const surface = (state.surface ?? []).map((c) => ({ ...c, alongNm: Math.round(c.alongNm * 1000) / 1000 }));
    const ids = new Set([...shown.map((f) => f.id), ...surface.map((c) => c.id)]);
    const silent = silentAt(t).filter((id) => ids.has(id));
    // Heard, and in neither list above: taxiing off a runway, or not this
    // airport's traffic. The screen needs them to tell an aircraft that left
    // a runway from one that stopped being heard on it.
    const also = (state.heard ?? []).filter((id) => !ids.has(id) && !silentAt(t).includes(id));
    screen.push({
      ...(silent.length > 0 && { silent }),
      ...(also.length > 0 && { heard: also }),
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
