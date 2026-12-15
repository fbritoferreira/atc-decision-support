#!/usr/bin/env node
// Puts the runway headings the registry carried before 2026-09-02 back into
// today's registry and reports which tests notice.
//
// The headings were hand-entered until that date and 27 of 62 were wrong by
// more than three degrees. Every test then in the suite passed. This script
// measures that claim against the suite as it is now, instead of leaving it
// as a recollection: scripts/pre-fix-headings.json holds the old values.
//
//   ./node_modules/.bin/tsx scripts/heading-mutation.mjs              # the differences
//   ./node_modules/.bin/tsx scripts/heading-mutation.mjs --run-suite  # and the suite
//
// --run-suite rewrites src/sim/airports.ts, runs vitest, and restores the file
// whether or not the run succeeds. Do not run it beside another test run.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const registryPath = join(root, "src/sim/airports.ts");
const { headings: old } = JSON.parse(
  readFileSync(join(root, "scripts/pre-fix-headings.json"), "utf8"),
);

const { AIRPORTS } = await import("../src/sim/airports.ts");
const { airportEndGeometries } = await import("../src/sim/runway-geometry.ts");

const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const spread = (airport, headingOf) => {
  const geo = airportEndGeometries(airport);
  const diffs = [];
  for (const runway of airport.runways) {
    const heading = headingOf(runway);
    const end = geo.find((e) => e.endLabel === runway.id.split("/")[0]);
    if (heading === undefined || !end) continue;
    diffs.push(wrap(heading - end.trueCourseDeg));
  }
  return diffs.length < 2 ? null : Math.max(...diffs) - Math.min(...diffs);
};

let strips = 0;
let differ = 0;
let overThree = 0;
let largest = 0;
const rows = [];
for (const [icao, airport] of Object.entries(AIRPORTS)) {
  for (const runway of airport.runways) {
    const before = old[`${icao} ${runway.id}`];
    if (before === undefined) continue;
    strips += 1;
    const delta = Math.abs(wrap(before - runway.headingDeg));
    if (delta > 0) differ += 1;
    if (delta > 3) overThree += 1;
    largest = Math.max(largest, delta);
  }
  const was = spread(airport, (r) => old[`${icao} ${r.id}`]);
  const now = spread(airport, (r) => r.headingDeg);
  if (was !== null) rows.push([icao, was, now]);
}
console.log(`${strips} strips carried a hand-entered heading before the fix`);
console.log(`${differ} differ from today's derived value, ${overThree} by more than 3 degrees, the largest by ${largest}`);
console.log("variation spread across one airport's strips, degrees (before, now):");
for (const [icao, was, now] of rows.sort((a, b) => b[1] - a[1])) {
  console.log(`  ${icao}  ${was.toFixed(1).padStart(5)}  ${now.toFixed(1).padStart(5)}`);
}

if (process.argv.includes("--run-suite")) {
  const original = readFileSync(registryPath, "utf8");
  let icao;
  const mutated = original
    .split("\n")
    .map((line) => {
      icao = line.match(/^\s+icao: "(\w+)"/)?.[1] ?? icao;
      const m = line.match(/\{ id: "([^"]+)", headingDeg: (\d+)/);
      const before = m && old[`${icao} ${m[1]}`];
      return before === undefined || before === null || !m
        ? line
        : line.replace(`headingDeg: ${m[2]}`, `headingDeg: ${before}`);
    })
    .join("\n");
  const report = join(mkdtempSync(join(tmpdir(), "heading-mutation-")), "report.json");
  try {
    writeFileSync(registryPath, mutated);
    try {
      execFileSync(
        join(root, "node_modules/.bin/vitest"),
        ["run", "--reporter=json", `--outputFile=${report}`],
        { cwd: root, stdio: "ignore" },
      );
    } catch {
      // vitest exits non-zero when a test fails, which is the expected result.
    }
  } finally {
    writeFileSync(registryPath, original);
  }
  const result = JSON.parse(readFileSync(report, "utf8"));
  console.log(`\nwith the old headings restored: ${result.numFailedTests} of ${result.numTotalTests} tests fail`);
  for (const file of result.testResults) {
    for (const t of file.assertionResults) {
      if (t.status === "failed") console.log(`  ${t.ancestorTitles.join(" > ")} > ${t.title}`);
    }
  }
}
