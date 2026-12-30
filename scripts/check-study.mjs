#!/usr/bin/env tsx
/**
 * Holds the people test's clip labels to the recordings. A clip says whether
 * the software warns in it; a detector change that adds or removes a warning
 * inside a clip would make that label false without anything failing.
 *
 * Usage: ./node_modules/.bin/tsx scripts/check-study.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLIPS, CONDITIONS, PRACTICE, plan, summarise } from "../src/lib/study.ts";

const problems = [];
for (const clip of [PRACTICE, ...CLIPS]) {
  const file = JSON.parse(readFileSync(new URL(`../public/replays/${clip.file}.json`, import.meta.url), "utf8"));
  if (clip.to >= file.frames.length) problems.push(`${clip.id}: frame ${clip.to} is past the end of ${clip.file}`);
  const frames = file.frames.slice(clip.from, clip.to + 1);
  // A warning that names an aircraft. The crosswind warning names none.
  const warned = frames.some((fr) => fr.alerts.some((a) => ["warning", "critical"].includes(a.severity) && a.category !== "crosswind"));
  const named = frames.some((fr) =>
    fr.alerts.some((a) => ["warning", "critical"].includes(a.severity) && clip.about.some((c) => a.title.includes(c))),
  );
  if (clip.warns ? !named : warned) problems.push(`${clip.id}: says the software ${clip.warns ? "warns on its aircraft" : "raises no warning"}, and the recording disagrees`);
  if (clip.algorithm === "right" && clip.warns !== clip.hazard) problems.push(`${clip.id}: labelled right, with a warning and no event or an event and no warning`);
  const seen = new Set(frames.flatMap((fr) => [...fr.flights, ...(fr.surface ?? [])].map((f) => f.callsign)));
  for (const c of clip.about) if (!seen.has(c)) problems.push(`${clip.id}: ${c} is not in the clip`);
}

// Every clip meets every display across three participants, and the summary keeps right and wrong apart.
const seen = new Map();
for (const offset of [0, 1, 2]) for (const { clip, condition } of plan(CLIPS.map((_, i) => i), offset)) seen.set(clip.id, (seen.get(clip.id) ?? new Set()).add(condition));
for (const [id, set] of seen) assert.equal(set.size, CONDITIONS.length, `${id} misses a display`);
const person = { version: 1, id: "x", startedAt: "", role: "", years: "", comment: "", screen: { w: 0, h: 0 },
  trials: [
    { clip: "lga-2025", condition: "alerts", pressS: 50, saidHazard: true, which: "rpa 4736", confidence: 4 },
    { clip: "jfk-false", condition: "alerts", pressS: null, saidHazard: true, which: "", confidence: 2 },
  ] };
const rows = summarise([person]);
const row = (a) => rows.find((r) => r.condition === "alerts" && r.algorithm === a);
assert.deepEqual([row("right").hits, row("right").named, row("right").leadS, row("right").falseYes], [1, 1, 10, 0]);
assert.deepEqual([row("wrong").falseYes, row("wrong").benignTrials, row("wrong").hits], [1, 1, 0]);

for (const p of problems) console.error(p);
console.log(`${CLIPS.length} clips, ${CLIPS.filter((c) => c.algorithm === "wrong").length} with the software wrong, ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
