// Feed-quality collection. Run from the repository root:
//   ./node_modules/.bin/tsx research/feed-quality/collect.mjs <hours> <out.jsonl>
// Each poll of each airport goes through the production pipeline three times:
//   raw   every record admitted (unnamed "~" tracks renamed so the filter
//         cannot see them, no age limit)
//   copy  radar copies of named aircraft dropped, no age limit
//   prod  production: copies dropped and positions older than 15 s dropped
// Two public aggregators are asked directly. One JSON line per aggregator per
// airport per poll goes to <out.jsonl>, and the whole response to
// <out>-raw.jsonl.gz. Predictions are in README.md beside this file.
import { appendFileSync, createWriteStream } from "node:fs";
import { createGzip, constants } from "node:zlib";
const HOURS = Number(process.argv[2] ?? 24), OUT = process.argv[3], STEP_MS = 30000;
const cwd = process.cwd();
const { fetchLiveTrafficDetailed, currentRecords, POSITION_MAX_AGE_S } = await import(cwd + "/src/sim/live-adsb.ts");
const { liveReducer } = await import(cwd + "/src/sim/live-store.ts");
const { AIRPORTS } = await import(cwd + "/src/sim/airports.ts");
const real = globalThis.fetch;
// Every response is also kept whole, gzipped, beside the summary file, so
// the analysis can be rerun with other limits without collecting again.
const gz = createGzip();
gz.pipe(createWriteStream(OUT.replace(/\.jsonl$/, "") + "-raw.jsonl.gz", { flags: "a" })); // append: a restart adds a gzip member, readers must accept several
const keep = (line) => { gz.write(JSON.stringify(line) + "\n"); gz.flush(constants.Z_SYNC_FLUSH); };
const step = async (apt, st, ac, maxAge) => {
  globalThis.fetch = async () => new Response(JSON.stringify({ ac }));
  try {
    const { flights, surface, onFinal } = await fetchLiveTrafficDetailed(apt, st.flights, maxAge);
    const d = new Date();
    return liveReducer(st, { type: "flights", icao: apt.icao, flights, surface, onFinal, clockMin: d.getUTCHours() * 60 + d.getUTCMinutes(), ageSeconds: 0, stale: false });
  } finally { globalThis.fetch = real; }
};
const fresh = () => ({ sectorId: "NONE", tick: 0, flights: [], trails: {}, trackedAlerts: [] });
const bySev = (alerts) => alerts.reduce((m, a) => ((m[a.severity] = (m[a.severity] ?? 0) + 1), m), {});
// One key per alert, stable across polls and across the three variants, so
// distinct alerts and their durations can be counted afterwards.
const keys = (alerts) => alerts.map((a) => `${a.severity}|${a.category}|${a.lookaheadMin ? "f" : "n"}|${a.flightIds.map((id) => id.replace(/^x~/, "~")).sort().join("+")}`);
const SOURCES = [["adsb.fi", "https://opendata.adsb.fi/api", "aircraft"], ["adsb.lol", "https://api.adsb.lol", "ac"]];
const UA = "atc-decision-support-feed-quality/0.1 (+https://github.com/fbritoferreira/atc-decision-support)";
const ICAOS = ["KATL", "KDFW", "KJFK", "KLAX", "KORD", "KMIA", "KDEN", "KSEA"];
const S = Object.fromEntries(SOURCES.flatMap(([src]) => ICAOS.map((k) => [src + k, { raw: fresh(), copy: fresh(), prod: fresh() }])));

const end = Date.now() + HOURS * 3600e3;
// adsb.fi publishes one request per second and is asked once every 3.75 s:
// each airport every 30 s. adsb.lol allows 500 requests per client per day
// (its 429 answer carries "x-ratelimit-limit: 500;w=86400"), so it is asked
// once every 180 s, 480 a day: each airport every 24 minutes. That is enough
// for record-level measures and too sparse for alert measures.
const SLOT_MS = 3750, LOL_EVERY = 48;
const waitUntil = {}; // source -> time before which it is not asked again
const poll = async (src, base, key, k) => {
    if (Date.now() < (waitUntil[src] ?? 0)) return;
    const apt = AIRPORTS[k];
    let ac;
    try {
      const res = await real(`${base}/v2/lat/${apt.arp.lat}/lon/${apt.arp.lon}/dist/40`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(10000) });
      // A 429 says when the quota resets. Asking again before then only adds refused requests.
      if (res.status === 429) waitUntil[src] = Date.now() + 1000 * (Number(res.headers.get("x-ratelimit-reset") ?? res.headers.get("retry-after")) || 0); // no reset time in the answer (adsb.fi): no wait
      if (!res.ok) { appendFileSync(OUT, JSON.stringify({ t: new Date().toISOString(), src, k, error: res.status }) + "\n"); return; }
      const body = await res.json();
      ac = body[key] ?? [];
      keep({ t: new Date().toISOString(), src, k, now: body.now, ac });
    } catch (e) { appendFileSync(OUT, JSON.stringify({ t: new Date().toISOString(), src, k, error: String(e).slice(0, 80) }) + "\n"); return; }
    if (!ac.length) { appendFileSync(OUT, JSON.stringify({ t: new Date().toISOString(), src, k, error: "empty" }) + "\n"); return; }
    const s = S[src + k];
    s.raw = await step(apt, s.raw, ac.map((a) => (a.hex.startsWith("~") ? { ...a, hex: "x" + a.hex } : a)), Infinity);
    s.copy = await step(apt, s.copy, ac, Infinity);
    s.prod = await step(apt, s.prod, ac, POSITION_MAX_AGE_S);
    const air = ac.filter((a) => a.lat !== undefined && typeof a.alt_baro === "number");
    const late = new Set(ac.filter((a) => (a.seen_pos ?? 0) > POSITION_MAX_AGE_S).map((a) => a.hex));
    const types = {};
    for (const a of air) { const g = (types[a.type ?? "?"] ??= [0, 0]); g[0]++; if (late.has(a.hex)) g[1]++; }
    const lateAdmitted = s.copy.flights.filter((f) => late.has(f.id));
    appendFileSync(OUT, JSON.stringify({
      t: new Date().toISOString(), src, k, records: ac.length, airborne: air.length, types,
      unnamed: ac.filter((a) => a.hex.startsWith("~")).length,
      // Record level, before any classification into arrivals and departures.
      copiesDropped: ac.length - currentRecords(ac, Infinity).length,
      lateRecords: { named: ac.filter((a) => !a.hex.startsWith("~") && late.has(a.hex)).length, unnamed: ac.filter((a) => a.hex.startsWith("~") && late.has(a.hex)).length },
      ages: air.filter((a) => late.has(a.hex)).map((a) => Math.round(a.seen_pos)),
      keys: { raw: keys(s.raw.alerts), copy: keys(s.copy.alerts), prod: keys(s.prod.alerts) },
      unnamedIds: s.raw.flights.filter((f) => f.id.startsWith("x~")).map((f) => f.id.slice(1)),
      flights: { raw: s.raw.flights.length, copy: s.copy.flights.length, prod: s.prod.flights.length },
      unnamedAdmitted: { raw: s.raw.flights.filter((f) => f.id.startsWith("x~")).length, copy: s.copy.flights.filter((f) => f.id.startsWith("~")).length, prod: s.prod.flights.filter((f) => f.id.startsWith("~")).length },
      lateAdmitted: lateAdmitted.map((f) => { const a = ac.find((x) => x.hex === f.id); return { id: f.id, type: f.type, alt: a.alt_baro, dst: a.dst, gs: a.gs, age: a.seen_pos, src: a.type }; }),
      alerts: { raw: bySev(s.raw.alerts), copy: bySev(s.copy.alerts), prod: bySev(s.prod.alerts) },
      alertsWithUnnamed: s.raw.alerts.filter((al) => al.flightIds.some((id) => id.startsWith("x~"))).map((al) => al.severity + " " + al.category),
      alertsWithLate: s.copy.alerts.filter((al) => al.flightIds.some((id) => late.has(id))).map((al) => al.severity + " " + al.category),
    }) + "\n");
};
for (let i = 0; Date.now() < end; i++) {
  const t0 = Date.now();
  await poll(...SOURCES[0], ICAOS[i % 8]);
  if (i % LOL_EVERY === 0) await poll(...SOURCES[1], ICAOS[(i / LOL_EVERY) % 8]);
  await new Promise((r) => setTimeout(r, Math.max(200, SLOT_MS - (Date.now() - t0))));
}
await new Promise((r) => gz.end(r));
appendFileSync(OUT, JSON.stringify({ done: true, t: new Date().toISOString() }) + "\n");
