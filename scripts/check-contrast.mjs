#!/usr/bin/env node
// Luminance contrast of every foreground colour against every background it
// is drawn on, night and day, from the values in src/styles.css.
//
//   node scripts/check-contrast.mjs
//
// FAA-HF-STD-010A 5.5: no less than 3 to 1, and it notes several standards
// ask for 7 to 1. Exits 1 if a pair is under 3, or primary text is under 7.
//
// What this is not: the standard's own test measures a calibrated display
// under the brightest light the room will have. This is the arithmetic on
// sRGB values, which is the most a repository can check.
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const block = (open) => {
  const from = css.indexOf(open);
  if (from < 0) throw new Error(`no block ${open}`);
  return Object.fromEntries([...css.slice(from, css.indexOf("\n}", from)).matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
};
const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (hex) => [1, 3, 5].reduce((sum, i, n) => sum + [0.2126, 0.7152, 0.0722][n] * lin(parseInt(hex.slice(i, i + 2), 16) / 255), 0);
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

const BACKGROUNDS = ["bg", "panel", "panel-strong"];
// Foregrounds drawn as text, symbols or measuring lines, with the floor each must clear.
const FOREGROUNDS = { text: 7, "text-dim": 3, line: 3, critical: 3, warning: 3, advisory: 3, info: 3 };

let bad = 0;
for (const [name, open] of [["night", "@theme {"], ["day", ':root[data-ambient="day"] {']]) {
  const c = block(open);
  console.log(`\n${name}  (background ${c.bg})`);
  for (const [fg, floor] of Object.entries(FOREGROUNDS)) {
    const row = BACKGROUNDS.map((bg) => ratio(c[fg], c[bg]));
    const worst = Math.min(...row);
    if (worst < floor) bad++;
    console.log(`  ${fg.padEnd(9)} ${c[fg]}  ${row.map((r) => r.toFixed(1).padStart(5)).join(" ")}  floor ${floor}  ${worst < floor ? "FAIL" : "ok"}`);
  }
  // Inverse video: the ink written on a filled critical block.
  const inv = ratio(c["critical-ink"], c.critical);
  if (inv < 3) bad++;
  console.log(`  ink on critical fill            ${inv.toFixed(1).padStart(5)}  floor 3  ${inv < 3 ? "FAIL" : "ok"}`);
}
console.log(`\ncolumns: ${BACKGROUNDS.join(", ")}`);
if (bad) {
  console.error(`${bad} pair(s) under the floor`);
  process.exit(1);
}
