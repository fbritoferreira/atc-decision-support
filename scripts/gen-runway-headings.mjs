#!/usr/bin/env node
/**
 * Derive every registry runway's magnetic `headingDeg` from surveyed threshold
 * coordinates and the airport's magnetic declination, and rewrite
 * src/sim/airports.ts in place.
 *
 * Usage, with the repo's tsx because this imports the TypeScript registry:
 *   ./node_modules/.bin/tsx scripts/gen-runway-headings.mjs           # rewrites
 *   ./node_modules/.bin/tsx scripts/gen-runway-headings.mjs --verify  # reports drift only
 *
 * The arithmetic is one line: magnetic = true - declination, where the true
 * course is the initial great-circle bearing from the first-named threshold to
 * the second, both from `runway-ends-data.ts`, and declination comes from
 * `magnetic-declination-data.ts`.
 *
 * Why this exists rather than hand-entry. On 2026-09-02, 29 of the 62 strips
 * disagreed with the derived value by more than three degrees and the worst by
 * 13.9, because the headings had been typed. Two causes, both diagnosable from
 * the numbers: some strips carried the true course with no declination applied,
 * and some carried the runway designator read as a bearing.
 *
 * What this deliberately does NOT do. It does not touch `lengthFt`, `mode` or
 * `surfaceFriction`, and it does not touch the scenario corpus in
 * `scenarios.ts`. Scenario runways are encodings of particular events and
 * several of them are deliberately not the registry's geometry; rewriting them
 * from a survey would silently re-encode the events.
 *
 * A note on rounding. Headings are written as integers, because a magnetic
 * runway heading published to a tenth of a degree implies a precision that the
 * declination model's own 0.35 degree uncertainty does not support.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { AIRPORTS } from "../src/sim/airports";
import { RUNWAY_ENDS } from "../src/sim/runway-ends-data";
import { MAGNETIC_DECLINATION_DEG } from "../src/sim/magnetic-declination-data";

const HERE = dirname(fileURLToPath(import.meta.url));
const REGISTRY = resolve(HERE, "../src/sim/airports.ts");
const VERIFY = process.argv.includes("--verify");
const TOLERANCE_DEG = 3;

const RAD = Math.PI / 180;

/** Initial great-circle bearing, degrees true, from one threshold to the other. */
const trueCourse = (aLat, aLon, bLat, bLon) => {
  const p1 = aLat * RAD;
  const p2 = bLat * RAD;
  const dLon = (bLon - aLon) * RAD;
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  return ((Math.atan2(y, x) / RAD) + 360) % 360;
};

/** Signed smallest angle between two bearings, degrees. */
const delta = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

const derived = [];
const skipped = [];

for (const airport of Object.values(AIRPORTS)) {
  const ends = RUNWAY_ENDS[airport.icao];
  const declination = MAGNETIC_DECLINATION_DEG[airport.icao];
  if (!ends || declination === undefined) {
    skipped.push(`${airport.icao}: no ${!ends ? "surveyed ends" : "declination"}`);
    continue;
  }
  for (const runway of airport.runways) {
    const end = ends[runway.id];
    if (!end) {
      skipped.push(`${airport.icao} ${runway.id}: no surveyed ends`);
      continue;
    }
    const tc = trueCourse(end.leLat, end.leLon, end.heLat, end.heLon);
    const magnetic = Math.round((((tc - declination) % 360) + 360) % 360);
    derived.push({
      icao: airport.icao,
      id: runway.id,
      stored: runway.headingDeg,
      trueCourse: Number(tc.toFixed(1)),
      magnetic,
      off: Number(delta(magnetic, runway.headingDeg).toFixed(1)),
    });
  }
}

const drifted = derived.filter((d) => d.off > TOLERANCE_DEG);

for (const d of drifted) {
  console.log(
    `  ${d.icao} ${d.id.padEnd(9)} stored ${String(d.stored).padStart(3)}` +
      `  true ${String(d.trueCourse).padStart(5)}  derived ${String(d.magnetic).padStart(3)}` +
      `  off ${d.off.toFixed(1)}`,
  );
}
for (const s of skipped) console.log(`  skipped ${s}`);

const summary =
  `${drifted.length} of ${derived.length} strips differ from the derived heading by more than ` +
  `${TOLERANCE_DEG} degrees` +
  (drifted.length ? `, worst ${Math.max(...drifted.map((d) => d.off)).toFixed(1)}` : "");

if (VERIFY) {
  console.log(summary);
  if (drifted.length) {
    console.log("  run without --verify to rewrite src/sim/airports.ts");
    process.exit(1);
  }
  console.log("  registry headings match the survey");
  process.exit(0);
}

// Rewrite in place. Each runway literal is matched on its own id within the
// airport's block, so two airports sharing a runway id do not collide.
let src = readFileSync(REGISTRY, "utf8");
let rewritten = 0;
for (const d of derived) {
  if (d.off === 0) continue;
  const icaoAt = src.indexOf(`icao: "${d.icao}"`);
  if (icaoAt === -1) throw new Error(`registry has no icao literal for ${d.icao}`);
  // Bound the search to this airport's object: up to the next icao literal.
  const nextIcao = src.indexOf('icao: "', icaoAt + 8);
  const end = nextIcao === -1 ? src.length : nextIcao;
  const block = src.slice(icaoAt, end);
  const pattern = new RegExp(
    `(id: "${d.id.replace("/", "\\/")}",\\s*headingDeg:\\s*)(-?[\\d.]+)`,
  );
  if (!pattern.test(block)) throw new Error(`no headingDeg literal for ${d.icao} ${d.id}`);
  src = src.slice(0, icaoAt) + block.replace(pattern, `$1${d.magnetic}`) + src.slice(end);
  rewritten++;
}
writeFileSync(REGISTRY, src);
console.log(summary);
console.log(`  rewrote ${rewritten} headingDeg value(s) in src/sim/airports.ts`);
