// Every number, table and figure input in the paper, from the window file.
//   node research/feed-quality/paper-numbers.mjs research/feed-quality/window-2026-12-26.jsonl <output directory>
// Writes macros.tex, tab-*.tex, hour.csv and late.csv. The paper holds no
// typed result: change the data and rebuild, and the paper changes with it.
// Intervals: 95% percentile, cluster bootstrap over airport-hours, 2,000
// resamples, fixed seed. Polls of one airport a few seconds
// apart share most of their aircraft, so a binomial interval over polls would
// be too narrow.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const [, , IN, OUT] = process.argv;
mkdirSync(OUT, { recursive: true });
const all = readFileSync(IN, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => !r.done);
const SOURCES = [["adsb.fi", "Fi"], ["adsb.lol", "Lol"]];
const sevs = ["critical", "warning", "advisory", "info"];
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const nAl = (r, v) => sum(sevs, (s) => r.alerts[v][s] ?? 0);
const int = (n) => n.toLocaleString("en-GB");
const q = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)] : NaN);
const stats = (src) => {
  const ok = all.filter((r) => r.src === src && r.records), failed = all.filter((r) => r.src === src && r.error).length;
  const blocks = new Map();
  for (const r of ok) { const k = r.k + r.t.slice(0, 13); (blocks.get(k) ?? blocks.set(k, []).get(k)).push(r); }
  const B = [...blocks.values()];
  let seed = 20261226;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  // One set of resampled block indices for every measure, so intervals are comparable.
  const draws = Array.from({ length: 2000 }, () => Array.from({ length: B.length }, () => Math.floor(rnd() * B.length)));
  const share = (num, den, dp = 2, xs = ok) => {
    const bn = B.map((b) => sum(b, num)), bd = B.map((b) => sum(b, den));
    const v = xs === ok ? draws.map((d) => { let n = 0, m = 0; for (const j of d) { n += bn[j]; m += bd[j]; } return m ? n / m : NaN; }).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b) : [];
    const n = sum(xs, num), d = sum(xs, den), f = (x) => (100 * x).toFixed(dp);
    return { n, d, pct: d ? f(n / d) : "n/a", ci: v.length ? `${f(v[Math.floor(v.length * 0.025)])} to ${f(v[Math.floor(v.length * 0.975)])}` : "n/a" };
  };
  const late = ok.flatMap((r) => r.lateAdmitted.map((f) => ({ ...f, k: r.k })));
  // Identity of an alert: airport, severity, category, aircraft. The forecast
  // flag in the stored key is left out, as replay.mjs leaves it out.
  const distinct = (v) => new Set(ok.flatMap((r) => r.keys[v].map((k) => { const [s, c, , ids] = k.split("|"); return `${r.k}|${s}|${c}|${ids}`; })));
  const D = { raw: distinct("raw"), copy: distinct("copy"), prod: distinct("prod") };
  const tally = (ks) => ks.reduce((m, k) => { const [, s, c] = k.split("|"); m[`${s} ${c}`] = (m[`${s} ${c}`] ?? 0) + 1; return m; }, {});
  const gaps = ok.map((r, i) => (i ? (Date.parse(r.t) - Date.parse(ok[i - 1].t)) / 1000 : 0)).filter((g) => g > 60);
  return { ok, failed, B, share, gaps, late, D, gone: tally([...D.raw].filter((k) => !D.prod.has(k))), added: tally([...D.prod].filter((k) => !D.raw.has(k))) };
};
const S = Object.fromEntries(SOURCES.map(([src, p]) => [p, stats(src)]));
const cell = (x) => `${x.pct} (${x.ci})`, cnt = (x) => `${int(x.n)} of ${int(x.d)}`;
const both = (f) => SOURCES.map(([, p]) => f(S[p]));
const table = (name, cols, head, rows) => writeFileSync(`${OUT}/tab-${name}.tex`, `\\begin{tabular}{${cols}}\n\\toprule\n${head} \\\\\n\\midrule\n${rows.map((r) => r.join(" & ") + " \\\\").join("\n")}\n\\bottomrule\n\\end{tabular}\n`);
const fi = (label, num, den, dp) => { const x = S.Fi.share(num, den, dp); return [label, cell(x), cnt(x)]; };
const HEAD1 = " & Share, \\% (95\\% interval) & Count";
const pair = (label, num, den, dp) => [label, ...both((s) => { const x = s.share(num, den, dp); return [cell(x), cnt(x)]; }).flat()];
const HEAD2 = " & \\multicolumn{2}{c}{adsb.fi} & \\multicolumn{2}{c}{adsb.lol} \\\\\n & Share, \\% (95\\% interval) & Count & Share, \\% (95\\% interval) & Count";

table("collection", "lrr", "& adsb.fi & adsb.lol", [
  ["Airport-polls analysed", ...both((s) => int(s.ok.length))],
  ["Airport-polls failed or empty", ...both((s) => int(s.failed))],
  ["Airport-hours (bootstrap clusters)", ...both((s) => int(s.B.length))],
  ["Records", ...both((s) => int(sum(s.ok, (r) => r.records)))],
  ["Airborne records", ...both((s) => int(sum(s.ok, (r) => r.airborne)))],
  ["Admitted aircraft, raw variant", int(sum(S.Fi.ok, (r) => r.flights.raw)), "not used"],
  ["Gaps longer than 60 s between polls", int(S.Fi.gaps.length), "n/a"],
  ["Time inside those gaps, minutes", (sum(S.Fi.gaps, (g) => g) / 60).toFixed(0), "n/a"],
]);
const TYPES = [["adsb_icao", "ADS-B, ICAO address"], ["adsr_icao", "ADS-R"], ["tisb_icao", "TIS-B, ICAO address"], ["mlat", "Multilateration"], ["adsb_other", "ADS-B, non-ICAO address"], ["tisb_other", "TIS-B, non-ICAO address"], ["tisb_trackfile", "TIS-B track file"]];
table("records", "lrrrr", HEAD2, [
  pair("Unnamed, of all records", (r) => r.unnamed, (r) => r.records, 3),
  pair("Removed as copies, of unnamed", (r) => r.copiesDropped, (r) => r.unnamed, 1),
  pair("Late, of unnamed", (r) => r.lateRecords.unnamed, (r) => r.unnamed, 1),
  ["\\addlinespace Late, of airborne records, by source type"],
  ...TYPES.filter(([t]) => both((s) => sum(s.ok, (r) => r.types[t]?.[0] ?? 0)).some(Boolean)).map(([t, label]) => pair("\\quad " + label, (r) => r.types[t]?.[1] ?? 0, (r) => r.types[t]?.[0] ?? 0)),
  pair("\\quad All source types", (r) => sum(Object.values(r.types), (g) => g[1]), (r) => r.airborne),
]);
table("admitted", "lrr", HEAD1, [
  fi("Late, of admitted (copies removed)", (r) => r.lateAdmitted.length, (r) => r.flights.copy),
  fi("Unnamed, of admitted (raw)", (r) => r.unnamedAdmitted.raw, (r) => r.flights.raw, 3),
  fi("Unnamed, of admitted (production)", (r) => r.unnamedAdmitted.prod, (r) => r.flights.prod, 3),
  fi("Removed by production, of admitted (raw)", (r) => r.flights.raw - r.flights.prod, (r) => r.flights.raw),
]);
const cw = (f, sv) => int(sum(S.Fi.ok, (r) => r[f].filter((k) => !sv || k.startsWith(sv)).length));
table("alerts", "lrrrrr", "Severity & Raw & Copies removed & Production & Unnamed & Late", [
  ...sevs.map((sv) => [sv[0].toUpperCase() + sv.slice(1), ...["raw", "copy", "prod"].map((v) => int(sum(S.Fi.ok, (r) => r.alerts[v][sv] ?? 0))), cw("alertsWithUnnamed", sv), cw("alertsWithLate", sv)]),
  ["\\addlinespace All", ...["raw", "copy", "prod"].map((v) => int(sum(S.Fi.ok, (r) => nAl(r, v)))), cw("alertsWithUnnamed"), cw("alertsWithLate")],
]);
table("alertshare", "lrr", HEAD1, [
  fi("Involving a late position, of alert-polls (copies removed)", (r) => r.alertsWithLate.length, (r) => nAl(r, "copy")),
  fi("Involving an unnamed track, of alert-polls (raw)", (r) => r.alertsWithUnnamed.length, (r) => nAl(r, "raw")),
  fi("Fewer in production than raw, all", (r) => nAl(r, "raw") - nAl(r, "prod"), (r) => nAl(r, "raw")),
  ...sevs.map((sv) => fi(`\\quad ${sv}`, (r) => (r.alerts.raw[sv] ?? 0) - (r.alerts.prod[sv] ?? 0), (r) => r.alerts.raw[sv] ?? 0)),
]);
const one = (f) => [f(S.Fi)];
const cats = [...new Set([...Object.keys(S.Fi.gone), ...Object.keys(S.Fi.added)])].sort();
table("distinct", "lr", "& Distinct alerts", [
  ["Raw", int(S.Fi.D.raw.size)],
  ["Copies removed", int(S.Fi.D.copy.size)],
  ["Production", int(S.Fi.D.prod.size)],
  ["\\addlinespace In raw and not in production", int(sum(Object.values(S.Fi.gone), (n) => n))],
  ...cats.filter((c) => S.Fi.gone[c]).map((c) => ["\\quad " + c.replace("-", " "), int(S.Fi.gone[c])]),
  ["\\addlinespace In production and not in raw", int(sum(Object.values(S.Fi.added), (n) => n))],
  ...cats.filter((c) => S.Fi.added[c]).map((c) => ["\\quad " + c.replace("-", " "), int(S.Fi.added[c])]),
]);
const ICAOS = [...new Set(all.filter((r) => r.records).map((r) => r.k))];
const apt = (k, num, den) => { const x = S.Fi.share(num, den, 2, S.Fi.ok.filter((r) => r.k === k)); return `${x.pct} (${cnt(x)})`; };
table("airport", "lrr", "Airport & Late, of admitted, \\% (count) & Alert-polls with a late position, \\% (count)", ICAOS.map((k) => [k,
  apt(k, (r) => r.lateAdmitted.length, (r) => r.flights.copy), apt(k, (r) => r.alertsWithLate.length, (r) => nAl(r, "copy"))]));

// Predictions written 2026-12-26 before the window (README.md), against adsb.fi.
const F = S.Fi, P = (num, den, dp) => F.share(num, den, dp);
table("predictions", "p{6.2cm}lr", "Measure & Predicted, \\% & Measured, \\% (95\\% interval)", [
  ["Unnamed, of all records", "0.2 to 0.4", cell(P((r) => r.unnamed, (r) => r.records, 3))],
  ["Late, of admitted aircraft", "1 to 2.5", cell(P((r) => r.lateAdmitted.length, (r) => r.flights.copy))],
  ["Alerts involving a late position", "5 to 10", cell(P((r) => r.alertsWithLate.length, (r) => nAl(r, "copy")))],
  ["Alerts involving an unnamed track", "under 1", cell(P((r) => r.alertsWithUnnamed.length, (r) => nAl(r, "raw")))],
  ["Critical alerts fewer in production than raw", "0", cell(P((r) => (r.alerts.raw.critical ?? 0) - (r.alerts.prod.critical ?? 0), (r) => r.alerts.raw.critical ?? 0))],
]);

const M = [];
const m = (name, v) => M.push(`\\newcommand{\\${name}}{${v}}`);
const ts = (t) => `${t.slice(11, 16)} UTC on ${Number(t.slice(8, 10))} December 2026`;
const okAll = all.filter((r) => r.records);
m("WinStart", ts(okAll[0].t)); m("WinEnd", ts(okAll.at(-1).t));
m("WinHours", ((Date.parse(okAll.at(-1).t) - Date.parse(okAll[0].t)) / 3600e3).toFixed(1));
for (const [, p] of SOURCES) {
  const s = S[p], sh = (name, num, den, dp) => { const x = s.share(num, den, dp); m(p + name + "Pct", x.pct); m(p + name + "Ci", x.ci); m(p + name + "N", int(x.n)); m(p + name + "D", int(x.d)); };
  m(p + "Polls", int(s.ok.length)); m(p + "Failed", int(s.failed)); m(p + "Hours", int(s.B.length));
  sh("Unnamed", (r) => r.unnamed, (r) => r.records, 3);
  sh("Copies", (r) => r.copiesDropped, (r) => r.unnamed, 1);
  sh("LateAir", (r) => sum(Object.values(r.types), (g) => g[1]), (r) => r.airborne);
  sh("LateAdm", (r) => r.lateAdmitted.length, (r) => r.flights.copy);
  sh("AlertLate", (r) => r.alertsWithLate.length, (r) => nAl(r, "copy"));
  sh("AlertUnnamed", (r) => r.alertsWithUnnamed.length, (r) => nAl(r, "raw"));
  sh("AlertFewer", (r) => nAl(r, "raw") - nAl(r, "prod"), (r) => nAl(r, "raw"));
  sh("Removed", (r) => r.flights.raw - r.flights.prod, (r) => r.flights.raw);
  const L = s.late, pc = (n) => (L.length ? ((100 * n) / L.length).toFixed(0) : "n/a");
  m(p + "LateAircraft", int(new Set(L.map((f) => f.k + f.id)).size));
  m(p + "LateArrPct", pc(L.filter((f) => f.type === "arrival").length));
  m(p + "LateLowPct", pc(L.filter((f) => f.alt < 1500 && f.dst < 5).length));
  m(p + "LateAgeMed", q(L.map((f) => f.age), 0.5)?.toFixed(0)); m(p + "LateAgeNinety", q(L.map((f) => f.age), 0.9)?.toFixed(0));
  m(p + "LateDispMed", q(L.map((f) => ((f.gs ?? 0) * f.age) / 3600), 0.5)?.toFixed(2)); m(p + "LateDispNinety", q(L.map((f) => ((f.gs ?? 0) * f.age) / 3600), 0.9)?.toFixed(2));
  for (const v of ["raw", "prod"]) m(p + "Crit" + v[0].toUpperCase() + v.slice(1), int(sum(s.ok, (r) => r.alerts[v].critical ?? 0)));
  m(p + "DistinctRaw", int(s.D.raw.size)); m(p + "DistinctProd", int(s.D.prod.size));
  m(p + "DistinctGone", int(sum(Object.values(s.gone), (n) => n))); m(p + "DistinctAdded", int(sum(Object.values(s.added), (n) => n)));
}
{
  const s = S.Fi, c = (f, p) => sum(s.ok, (r) => r[f].filter((k) => k.startsWith(p)).length), crit = (v) => sum(s.ok, (r) => r.alerts[v].critical ?? 0);
  m("FiGaps", s.gaps.length); m("FiGapMinutes", (sum(s.gaps, (g) => g) / 60).toFixed(0)); m("FiGapLongest", (Math.max(...s.gaps) / 60).toFixed(0));
  m("FiCritCopy", int(crit("copy"))); m("FiCritByCopies", int(crit("raw") - crit("copy"))); m("FiCritByAge", int(crit("copy") - crit("prod")));
  m("FiCritByCopiesPct", ((100 * (crit("raw") - crit("copy"))) / crit("raw")).toFixed(0)); m("FiCritByAgePct", ((100 * (crit("copy") - crit("prod"))) / crit("copy")).toFixed(0));
  m("FiCritUnnamed", int(c("alertsWithUnnamed", "critical"))); m("FiCritLate", int(c("alertsWithLate", "critical")));
  const L = s.late, n = (p) => L.filter(p).length, pc = (x) => ((100 * x) / L.length).toFixed(0);
  m("FiLateSamples", int(L.length)); m("FiLateAdsbPct", pc(n((f) => f.src === "adsb_icao"))); m("FiLateAdsrPct", pc(n((f) => f.src.startsWith("adsr")))); m("FiLateTisbPct", pc(n((f) => f.src.startsWith("tisb"))));
  m("FiLateFarPct", pc(n((f) => f.dst > 20))); m("FiLateNearPct", pc(n((f) => f.alt < 3000 && f.dst < 10)));
  // Night and day by UTC hour. The eight airports are 5 to 8 hours behind UTC, so 05 to 10 UTC is night at all of them and 17 to 22 UTC is daytime at all of them.
  for (const [name, lo, hi] of [["Night", 5, 10], ["Day", 17, 22]]) {
    const xs = s.ok.filter((r) => { const h = Number(r.t.slice(11, 13)); return h >= lo && h <= hi; });
    const B2 = new Set(xs.map((r) => r.k + r.t.slice(0, 13)));
    const x = s.share((r) => (B2.has(r.k + r.t.slice(0, 13)) ? r.lateAdmitted.length : 0), (r) => (B2.has(r.k + r.t.slice(0, 13)) ? r.flights.copy : 0));
    m("Fi" + name + "LatePct", x.pct); m("Fi" + name + "LateCi", x.ci); m("Fi" + name + "PerPoll", (sum(xs, (r) => r.flights.copy) / xs.length).toFixed(1));
  }
  const per = ICAOS.map((k) => { const xs = s.ok.filter((r) => r.k === k); return [k, s.share((r) => r.lateAdmitted.length, (r) => r.flights.copy, 2, xs).pct, s.share((r) => r.alertsWithLate.length, (r) => nAl(r, "copy"), 2, xs).pct]; }).sort((a, b) => a[1] - b[1]);
  m("FiAptRatio", (per.at(-1)[1] / per[0][1]).toFixed(0)); m("FiCopiesOfRecordsPct", ((100 * sum(s.ok, (r) => r.copiesDropped)) / sum(s.ok, (r) => r.records)).toFixed(2));
  m("FiGapSecond", ([...s.gaps].sort((x, y) => y - x)[1] / 60).toFixed(0));
  m("FiAptLowName", per[0][0]); m("FiAptHighName", per.at(-1)[0]);
  const ty = (t) => { const n = sum(s.ok, (r) => r.types[t]?.[1] ?? 0), d = sum(s.ok, (r) => r.types[t]?.[0] ?? 0); return [n, d]; };
  for (const [t, name] of [["adsb_icao", "Adsb"], ["adsr_icao", "Adsr"], ["tisb_icao", "Tisb"], ["tisb_trackfile", "Track"]]) m("FiType" + name + "Pct", ((100 * ty(t)[0]) / ty(t)[1]).toFixed(1));
  m("FiLateAirAdsbShare", ((100 * ty("adsb_icao")[0]) / sum(s.ok, (r) => sum(Object.values(r.types), (g) => g[1]))).toFixed(0));
  m("FiStandAlonePct", (100 - (100 * sum(s.ok, (r) => r.copiesDropped)) / sum(s.ok, (r) => r.unnamed)).toFixed(1));
  m("FiCritUnnamedLeft", int(c("alertsWithUnnamed", "critical") - (crit("raw") - crit("copy"))));
  m("FiAptLowLate", per[0][1]); m("FiAptHighLate", per.at(-1)[1]); m("FiAptHighAlertLate", per.at(-1)[2]);
}
writeFileSync(`${OUT}/macros.tex`, M.join("\n") + "\n");
const hours = ["hour,src,polls,admitted_per_poll,late_share_pct,alert_late_share_pct"];
for (const [src, p] of SOURCES.slice(0, 1)) for (let h = 0; h < 24; h++) {
  const xs = S[p].ok.filter((r) => Number(r.t.slice(11, 13)) === h);
  if (xs.length) hours.push([h, src, xs.length, (sum(xs, (r) => r.flights.copy) / xs.length).toFixed(2), S[p].share((r) => r.lateAdmitted.length, (r) => r.flights.copy, 3, xs).pct, S[p].share((r) => r.alertsWithLate.length, (r) => nAl(r, "copy"), 3, xs).pct].join(","));
}
writeFileSync(`${OUT}/hour.csv`, hours.join("\n") + "\n");
writeFileSync(`${OUT}/late.csv`, ["src,airport,type,alt_ft,dst_nm,gs_kt,age_s", ...SOURCES.flatMap(([src, p]) => S[p].late.map((f) => [src, f.k, f.type, f.alt, f.dst, f.gs ?? "", f.age].join(",")))].join("\n") + "\n");
console.log(`wrote ${M.length} macros, 8 tables, 2 csv to ${OUT}`);
