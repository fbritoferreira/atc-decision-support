#!/usr/bin/env tsx
/**
 * How often would an acknowledged alert have to come back?
 *
 * The screen lets a controller set an alert aside, and brings it back if its
 * level rises (src/sim/lifecycle.ts). Whether that matters depends on how
 * often an alert that starts below the top level later climbs. This counts
 * it, with no controller involved: every alert in every replay is taken to be
 * acknowledged the moment it first appears, which is the earliest anyone
 * could, and so the count is an upper bound on returns.
 *
 * Per replay set it reports:
 *
 *   alerts     distinct alerts (by what they are about) that appear
 *   could ack  acknowledgements made: each alert the first frame it is
 *              below critical, and again if it ends and starts over
 *   returned   of those, the ones the screen would bring back: the level
 *              rises above the one acknowledged, or a forecast that was set
 *              aside becomes a present conflict
 *   wait       seconds from acknowledgement to the return, min / median / max
 *
 * Prediction written before the first run, 2026-12-22: fewer than one in five
 * acknowledgeable alerts return, and most returns start at "info", a forecast
 * becoming a present conflict.
 *
 * The screen also brings back an acknowledged alert that has stood unchanged
 * for a set time. Those returns are counted apart, at the end, for three
 * candidate times, with each one acknowledged again at once. No prediction
 * was written before that count was first run, on 2026-12-22.
 *
 * The count is made with the screen's own functions, frame by frame,
 * including forgetting an acknowledgement when its alert ends, so it cannot
 * drift from what the screen does.
 *
 * It also checks those functions against a hand-built case and exits
 * non-zero if they disagree, which is the only test this feature has.
 *
 * Usage: ./node_modules/.bin/tsx scripts/ack-return.mjs [--json]
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { SCENARIOS } = await import("../src/sim/scenarios.ts");
const { tick } = await import("../src/sim/engine.ts");
const { runPredictiveRules } = await import("../src/sim/predict.ts");
const { RECORDED_REPLAYS } = await import("../src/sim/recorded-replays.ts");
const { REPLAY_TRACKS, trackedState, trackSpan } = await import("../src/sim/replay-tracks.ts");
const { ACK_RETURN_AFTER_S, acknowledge, ackKey, ackStatus, alertSubject, canAcknowledge, pruneAcknowledgements, restore } =
  await import("../src/sim/lifecycle.ts");

// Self-check.
{
  const alert = (severity) => ({ id: "x", severity, category: "wake-spacing", runwayId: "09", flightIds: ["b", "a"] });
  let acks = {};
  assert.equal(ackStatus(alert("advisory"), acks), "open");
  acks = acknowledge(acks, alert("advisory"));
  assert.equal(ackStatus(alert("advisory"), acks), "acknowledged");
  assert.equal(ackStatus(alert("info"), acks), "acknowledged", "a lower level stays quiet");
  assert.equal(ackStatus(alert("warning"), acks), "returned", "a higher level comes back");
  assert.equal(ackStatus({ ...alert("warning"), id: "y", flightIds: ["a", "b"] }, acks), "returned", "identity ignores id and order");
  assert.equal(canAcknowledge(alert("critical")), false);
  assert.equal(acknowledge(acks, alert("critical")), acks, "critical cannot be set aside");
  assert.deepEqual(pruneAcknowledgements(acks, []), {}, "an ended alert is forgotten");
  assert.equal(pruneAcknowledgements(acks, [alert("info")]), acks);
  assert.equal(ackStatus(alert("advisory"), restore(acks, alert("advisory"))), "open");
  const forecast = { ...alert("advisory"), id: "predicted-2-x", lookaheadMin: 2 };
  const set = acknowledge({}, forecast);
  assert.equal(ackStatus(forecast, set), "acknowledged");
  assert.equal(ackStatus(alert("advisory"), set), "returned", "a forecast that arrives comes back at the same level");
  const wx = (id) => ({ id, severity: "advisory", category: "weather-shift", flightIds: [] });
  const gusts = acknowledge({}, wx("wx-gusts"));
  assert.equal(ackStatus(wx("predicted-3-wx-gusts"), gusts), "acknowledged");
  assert.equal(ackStatus(wx("wx-tstm"), gusts), "open", "one weather alert set aside leaves the others");
  const timed = acknowledge({}, alert("warning"), 100);
  assert.equal(ackStatus(alert("warning"), timed, 100 + ACK_RETURN_AFTER_S - 1), "acknowledged");
  assert.equal(ackStatus(alert("warning"), timed, 100 + ACK_RETURN_AFTER_S), "returned", "unchanged for the set time, it comes back");
  assert.equal(ackStatus(alert("warning"), timed), "acknowledged", "no clock, no timer");
  assert.equal(ackStatus(alert("warning"), timed, 50), "acknowledged", "a replay scrubbed back before the acknowledgement");
  const again = acknowledge(timed, alert("warning"), 100 + ACK_RETURN_AFTER_S);
  assert.equal(ackStatus(alert("warning"), again, 101 + ACK_RETURN_AFTER_S), "acknowledged", "acknowledged again, the timer restarts");
}

// The replay screen's own constants (src/routes/replay.$id.tsx).
const STEP_S = 5;
const MAX_FRAMES = 96;

/** Alerts per frame, built the way the replay screen builds them. */
const simulated = (scenario) => {
  const track = REPLAY_TRACKS[scenario.id];
  const base = scenario.build();
  const start = track ? Math.ceil(trackSpan(track).start / STEP_S) : 0;
  const at = (i) => (track ? trackedState(track, base, (start + i) * STEP_S) : base);
  let st = { ...at(0), speed: 1, trails: {} };
  const frames = [];
  const count = track ? -start : MAX_FRAMES;
  for (let i = 0; i <= count; i++) {
    frames.push(runPredictiveRules(st));
    st = track ? { ...at(i + 1), speed: 1, trails: {} } : tick(st, STEP_S / 60);
  }
  return frames;
};

const recorded = (rec) => {
  const file = JSON.parse(
    readFileSync(new URL(`../public/replays/${rec.id.replace("recorded-", "")}.json`, import.meta.url), "utf8"),
  );
  return { frames: file.frames.map((f) => f.alerts), step: file.step };
};

/**
 * One row per acknowledgement: each alert is set aside the first frame it
 * can be, and the row records whether and when the screen would return it.
 * An alert that ends and starts again is a new row, as it is on the screen.
 */
const follow = ({ frames, step }, afterS = Infinity) => {
  const rows = [];
  let timed = 0;
  const open = new Map();
  let acks = {};
  let total = 0;
  const everSeen = new Set();
  frames.forEach((alerts, i) => {
    acks = pruneAcknowledgements(acks, alerts);
    for (const a of alerts) {
      const key = alertSubject(a);
      if (!everSeen.has(key)) (everSeen.add(key), total++);
      // Level and arrival first, with no clock, so a timed return is counted
      // apart from them. A timed return is acknowledged again at once, which
      // is the most the timer can cost.
      const status = ackStatus(a, acks);
      if (status === "acknowledged" && ackStatus(a, acks, i * step, afterS) === "returned") {
        timed++;
        acks = acknowledge(acks, a, i * step);
        const again = open.get(ackKey(a));
        if (again) again.at = i;
      }
      if (status === "open" && canAcknowledge(a) && !open.has(ackKey(a))) {
        acks = acknowledge(acks, a, i * step);
        const row = { key, first: a.lookaheadMin === undefined ? a.severity : `forecast ${a.severity}`, at: i, to: undefined, waitS: undefined };
        rows.push(row);
        open.set(ackKey(a), row);
      } else if (status === "returned") {
        const row = open.get(ackKey(a));
        if (row && row.to === undefined) {
          row.to = a.severity;
          row.waitS = (i - row.at) * step;
        }
      }
    }
    const here = new Set(alerts.map((a) => ackKey(a)));
    for (const id of [...open.keys()]) if (!here.has(id)) open.delete(id);
  });
  return { rows, total, timed };
};

const sim = (s) => follow({ frames: simulated(s), step: STEP_S });
const incidents = SCENARIOS.filter((s) => s.incident && s.id.startsWith("incident-"));
const sets = [
  { name: "accident lead-ups (report positions)", runs: incidents.filter((s) => REPLAY_TRACKS[s.id]).map((s) => [s.id, sim(s)]) },
  { name: "accident scenarios run forward", runs: incidents.filter((s) => !REPLAY_TRACKS[s.id]).map((s) => [s.id, sim(s)]) },
  { name: "other scenarios run forward", runs: SCENARIOS.filter((s) => !incidents.includes(s)).map((s) => [s.id, sim(s)]) },
  { name: "recorded ADS-B replays", runs: RECORDED_REPLAYS.map((r) => [r.id, follow(recorded(r))]) },
];

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)];
const report = sets.map(({ name, runs }) => {
  const ackable = runs.flatMap(([id, r]) => r.rows.map((row) => ({ id, ...row })));
  const returned = ackable.filter((r) => r.to !== undefined);
  const steps = {};
  for (const r of returned) steps[`${r.first} to ${r.to}`] = (steps[`${r.first} to ${r.to}`] ?? 0) + 1;
  const waits = returned.map((r) => r.waitS);
  return {
    set: name,
    replays: runs.length,
    alerts: runs.reduce((n, [, r]) => n + r.total, 0),
    couldAck: ackable.length,
    returned: returned.length,
    steps,
    waitS: waits.length ? { min: Math.min(...waits), median: median(waits), max: Math.max(...waits) } : null,
    which: returned.map((r) => `${r.id}: ${r.key} (${r.first} to ${r.to}, ${r.waitS} s)`),
  };
});

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const r of report) {
    console.log(`\n${r.set}: ${r.replays} replays`);
    console.log(`  alerts ${r.alerts}, could ack ${r.couldAck}, returned ${r.returned}`);
    for (const [k, n] of Object.entries(r.steps)) console.log(`    ${k}: ${n}`);
    if (r.waitS) console.log(`  wait s: min ${r.waitS.min}, median ${r.waitS.median}, max ${r.waitS.max}`);
    for (const w of r.which) console.log(`    ${w}`);
  }
  const all = report.reduce((t, r) => ({ a: t.a + r.couldAck, b: t.b + r.returned }), { a: 0, b: 0 });
  console.log(`\nall sets: ${all.b} of ${all.a} acknowledgeable alerts return`);
  // What a timer adds on top: an alert that stands unchanged comes back and
  // is acknowledged again, every `afterS`. Counted per candidate so the
  // shipped value is a costed choice. The replays run 2 to 8 minutes, so
  // this undercounts a long quiet shift.
  for (const afterS of [60, 120, 300]) {
    const sum = (rs) => rs.reduce((t, r) => t + r.timed, 0);
    const scripted = sum(SCENARIOS.map((s) => follow({ frames: simulated(s), step: STEP_S }, afterS)));
    const adsb = sum(RECORDED_REPLAYS.map((r) => follow(recorded(r), afterS)));
    console.log(
      `return after ${afterS} s unchanged: ${scripted + adsb} more returns, ${adsb} of them in the recorded ADS-B replays${afterS === ACK_RETURN_AFTER_S ? " (shipped)" : ""}`,
    );
  }
}
