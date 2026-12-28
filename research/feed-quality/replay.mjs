// Sensitivity of the result to the age limit, from the raw archive. Run from
// the repository root:
//   ./node_modules/.bin/tsx research/feed-quality/replay.mjs <window>-raw.jsonl.gz <output directory>
// Each archived response is run through the production pipeline once per age
// limit, with the clock taken from the time the response was received.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, constants } from "node:zlib";
const [, , IN, OUT] = process.argv, cwd = process.cwd();
const { fetchLiveTrafficDetailed } = await import(cwd + "/src/sim/live-adsb.ts");
const { liveReducer } = await import(cwd + "/src/sim/live-store.ts");
const { AIRPORTS } = await import(cwd + "/src/sim/airports.ts");
const LIMITS = [5, 10, 15, 20, 30, 45, Infinity], sevs = ["critical", "warning", "advisory", "info"];
// finishFlush lets a file that is still being written be read up to its last flush.
// The archive is one gzip member per collector run, and a stopped run leaves
// its member without a trailer. Cut at each sync marker followed by a gzip
// header and decode the pieces one by one. Lines are sliced from the bytes
// because a day of responses is longer than the longest string Node allows.
// ponytail: each member is decoded whole in memory (about 1 GB for 24 hours); stream it if a window grows past a few days.
const lines = { length: 0, *[Symbol.iterator]() {
  const gz = readFileSync(IN), mark = Buffer.from([0, 0, 0xff, 0xff, 0x1f, 0x8b, 0x08, 0x00]), cuts = [0];
  for (let i = 0; (i = gz.indexOf(mark, i)) >= 0; i++) cuts.push(i + 4);
  cuts.push(gz.length);
  for (let m = 0; m + 1 < cuts.length; m++) {
    const d = gunzipSync(gz.subarray(cuts[m], cuts[m + 1]), { finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength: 4e9 });
    for (let a = 0, e; (e = d.indexOf(10, a)) >= 0; a = e + 1) { this.length++; yield d.toString("utf8", a, e); }
  }
} };
const real = globalThis.fetch, fresh = () => ({ sectorId: "NONE", tick: 0, flights: [], trails: {}, trackedAlerts: [] });
const st = {}, tot = {};
for (const line of lines) {
  const { t, src, k, ac } = JSON.parse(line), apt = AIRPORTS[k], d = new Date(t);
  for (const T of LIMITS) {
    const id = `${src}|${T}`, s = (st[id + k] ??= fresh()), o = (tot[id] ??= { polls: 0, flights: 0, alerts: 0, keys: new Set(), ...Object.fromEntries(sevs.map((v) => [v, 0])) });
    globalThis.fetch = async () => new Response(JSON.stringify({ ac }));
    const { flights, surface, onFinal } = await fetchLiveTrafficDetailed(apt, s.flights, T);
    globalThis.fetch = real;
    const next = (st[id + k] = liveReducer(s, { type: "flights", icao: apt.icao, flights, surface, onFinal, clockMin: d.getUTCHours() * 60 + d.getUTCMinutes(), ageSeconds: 0, stale: false }));
    o.polls++; o.flights += next.flights.length; o.alerts += next.alerts.length;
    for (const a of next.alerts) { o[a.severity]++; o.keys.add(`${k}|${a.severity}|${a.category}|${[...a.flightIds].sort().join("+")}`); }
  }
}
const int = (n) => n.toLocaleString("en-GB"), rows = [];
const M = [], word = { 5: "Five", 10: "Ten", 15: "Fifteen", 20: "Twenty", 30: "Thirty", 45: "FortyFive", Infinity: "None" };
for (const src of ["adsb.fi"]) { // adsb.lol is polled every 24 minutes: too sparse for alert measures
  const base = tot[`${src}|Infinity`];
  if (!base) continue;
  for (const T of LIMITS) { const o = tot[`${src}|${T}`]; M.push(`\\newcommand{\\SensAdm${word[T]}}{${(100 * (1 - o.flights / base.flights)).toFixed(2)}}`, `\\newcommand{\\SensAlert${word[T]}}{${(100 * (1 - o.alerts / base.alerts)).toFixed(2)}}`, `\\newcommand{\\SensCrit${word[T]}}{${int(o.critical)}}`, `\\newcommand{\\SensDistinct${word[T]}}{${int(o.keys.size)}}`);
    rows.push([T === Infinity ? "None" : `${T}`, int(o.flights), (100 * (1 - o.flights / base.flights)).toFixed(2), int(o.alerts), (100 * (1 - o.alerts / base.alerts)).toFixed(2), int(o.critical), int(o.keys.size)].join(" & ") + " \\\\"); }
}
writeFileSync(`${OUT}/tab-sensitivity.tex`, `\\begin{tabular}{lrrrrrr}\n\\toprule\nAge limit, s & Admitted & Fewer, \\% & Alert-polls & Fewer, \\% & Critical & Distinct alerts \\\\\n\\midrule\n${rows.join("\n")}\n\\bottomrule\n\\end{tabular}\n`);
writeFileSync(`${OUT}/macros-sens.tex`, M.join("\n") + "\n");
console.log(`replayed ${lines.length} responses at ${LIMITS.length} limits`);
