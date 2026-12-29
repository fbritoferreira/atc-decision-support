// Alert lifecycle: first-seen / last-seen tracking with a grace period before
// removal.
//
// The detector population is stateless by design; each tick's alerts are
// computed from scratch. On a clean scenario that is exactly right. On live
// ADS-B it produces flicker: a pair of aircraft hovering either side of a
// separation threshold makes an alert appear and vanish on consecutive polls,
// which is the single fastest way to lose an operator's trust in a display.
//
// This module adds the missing piece without giving the detectors memory. It is
// a pure function of (previous tracked alerts, this tick's alerts, tick), so
// determinism survives: replaying the same sequence of ticks yields the same
// output every time. The state lives with the caller, in the store, and not
// inside a detector.

import type { Alert, AlertSeverity, TrackedAlert } from "./types";

export type { TrackedAlert };

/**
 * How many consecutive ticks an alert may be absent from detector output before
 * it is dropped. Three at the 20-second live poll interval is a one-minute
 * grace period, long enough to ride out threshold jitter and short enough that
 * a genuinely resolved conflict clears promptly.
 */
export const ALERT_GRACE_TICKS = 3;

// TrackedAlert is declared in types.ts alongside SimState, which holds it, and
// re-exported above so callers can import it from either module.
//
//   firstSeenTick  tick at which the alert was first emitted
//   lastSeenTick   most recent tick at which a detector emitted it
//   stale          held through the grace period: detectors no longer emit it,
//                  but it has not been absent long enough to drop. An operator
//                  surface should render these as clearing rather than active.

/**
 * Reconciles the alerts a detector pass produced against those already being
 * tracked.
 *
 * An alert present this tick keeps its original `firstSeenTick`, so "how long
 * has this been true" survives across ticks and `createdAtTick` finally means
 * something. An alert absent this tick is retained and marked `stale` until it
 * has been missing for more than ALERT_GRACE_TICKS, then dropped.
 *
 * Severity is refreshed from the current pass, so an escalating conflict shows
 * its new tier immediately rather than waiting out the grace period.
 */
export const reconcileAlerts = (
  previous: readonly TrackedAlert[],
  current: readonly Alert[],
  tick: number,
): TrackedAlert[] => {
  const currentById = new Map(current.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const out: TrackedAlert[] = [];

  for (const prev of previous) {
    const now = currentById.get(prev.id);
    if (now) {
      seen.add(prev.id);
      out.push({
        ...now,
        firstSeenTick: prev.firstSeenTick,
        lastSeenTick: tick,
        stale: false,
      });
    } else if (tick - prev.lastSeenTick <= ALERT_GRACE_TICKS) {
      out.push({ ...prev, stale: true });
    }
    // Otherwise the alert has been absent beyond the grace period; drop it.
  }

  for (const a of current) {
    if (seen.has(a.id)) continue;
    out.push({ ...a, firstSeenTick: tick, lastSeenTick: tick, stale: false });
  }

  return out;
};

/**
 * The operator view: alerts a controller should act on now. Excludes those
 * clearing through the grace period and those subsumed by a higher-severity
 * alert on the same runway. Both are retained in the tracked set for audit.
 */
export const activeAlerts = (tracked: readonly TrackedAlert[]): TrackedAlert[] =>
  tracked.filter((a) => !a.stale && a.suppressedBy === undefined);

/** How long an alert has been continuously true, in ticks. */
export const alertAgeTicks = (a: TrackedAlert, tick: number): number =>
  tick - a.firstSeenTick;

// Acknowledge and return.
//
// A graded alert earns its lower levels only if setting one aside is safe. A
// controller who has the situation in hand acknowledges the alert and it goes
// quiet. If the situation then gets worse, the alert comes back at its new,
// higher level and is drawn differently, so it cannot be mistaken for the one
// that was set aside. This follows a reader's comment on the grading; see the
// measurement in scripts/ack-return.mjs.
//
// Like the reconciliation above, this is pure: the acknowledgements live with
// the caller, and the status of an alert is a function of the alert and that
// record.

/**
 * What an alert is about, as opposed to which detector run minted it. A
 * weather alert names whoever is on the field at the time, and a stacking
 * alert whoever is in the queue; each is one condition, so it keeps one
 * identity as aircraft come and go.
 */
export const alertSubject = (a: Alert): string =>
  a.category === "weather-shift"
    ? a.category
    : a.category === "cascading-delay"
      ? `${a.category}|${a.runwayId ?? ""}`
      : `${a.category}|${a.runwayId ?? ""}|${[...a.flightIds].sort().join(",")}`;

export const SEVERITY_LEVEL: Record<AlertSeverity, number> = {
  info: 0,
  advisory: 1,
  warning: 2,
  critical: 3,
};

/**
 * What an acknowledgement covers. Narrower than `alertSubject` for weather:
 * low visibility, gusts and thunderstorms share one row on a timeline, but
 * setting one aside must not quiet the others. The detector's own id tells
 * them apart once the forecast prefix is removed.
 */
export const ackKey = (a: Alert): string =>
  a.category === "weather-shift"
    ? `${a.category}|${a.id.replace(/^predicted-\d+-/, "")}`
    : alertSubject(a);

/** What was set aside: its level, whether it was still a forecast, and when. */
type Acknowledged = { severity: AlertSeverity; forecast: boolean; atS: number };

/**
 * An acknowledged alert that has not changed comes back after this long, so
 * setting one aside is a snooze and not a dismissal. The FAA-sponsored signal
 * design handbook asks for "a preset length of time" and gives no figure
 * (Ruskin, Rice and Ruskin, 2022). Five minutes is a parameter, chosen by
 * counting on the replays what each candidate costs, with every alert
 * acknowledged the first moment it can be and again each time it comes back:
 * 173 more returns at 60 seconds, 78 at 120 and 18 at 300, against 74
 * acknowledgements, as measured on 2026-12-29. scripts/ack-return.mjs prints
 * the three counts.
 */
export const ACK_RETURN_AFTER_S = 300;

/** Every acknowledged alert, by what the acknowledgement covers. */
export type Acknowledgements = Readonly<Record<string, Acknowledged>>;

export type AckStatus = "open" | "acknowledged" | "returned";

/**
 * The top level cannot be set aside: there is no higher level for it to come
 * back at, so an acknowledged critical alert would be silent for good.
 */
export const canAcknowledge = (a: Alert): boolean => a.severity !== "critical";

// An alert returns when its level rises, when a forecast that was set aside
// becomes a present conflict, or when it has stood unchanged for `afterS`
// since it was set aside. `nowS` is the caller's clock, in seconds: the wall
// clock on a live screen, the frame's time in a replay. Without it only the
// first two apply.
// ponytail: aircraft that keep closing inside one level return only on the
// timer; returning on closure rate needs the detectors to report a distance,
// which they do not today.
export const ackStatus = (
  a: Alert,
  acks: Acknowledgements,
  nowS?: number,
  afterS = ACK_RETURN_AFTER_S,
): AckStatus => {
  const at = acks[ackKey(a)];
  if (at === undefined) return "open";
  const rose = SEVERITY_LEVEL[a.severity] > SEVERITY_LEVEL[at.severity];
  const arrived = at.forecast && a.lookaheadMin === undefined;
  const timedOut = nowS !== undefined && nowS - at.atS >= afterS;
  return rose || arrived || timedOut ? "returned" : "acknowledged";
};

/** Records an acknowledgement of the alert as it stands, at the caller's time. */
export const acknowledge = (acks: Acknowledgements, a: Alert, nowS = 0): Acknowledgements =>
  canAcknowledge(a)
    ? {
        ...acks,
        [ackKey(a)]: { severity: a.severity, forecast: a.lookaheadMin !== undefined, atS: nowS },
      }
    : acks;

/** Withdraws an acknowledgement, so the alert is shown in full again. */
export const restore = (acks: Acknowledgements, a: Alert): Acknowledgements =>
  Object.fromEntries(Object.entries(acks).filter(([k]) => k !== ackKey(a)));

/**
 * Forgets acknowledgements whose alert is gone, so a condition that ends and
 * later starts again is shown as new.
 */
export const pruneAcknowledgements = (
  acks: Acknowledgements,
  present: readonly Alert[],
): Acknowledgements => {
  const keys = new Set(present.map(ackKey));
  const kept = Object.entries(acks).filter(([k]) => keys.has(k));
  return kept.length === Object.keys(acks).length ? acks : Object.fromEntries(kept);
};
