import { SEVERITY_LEVEL } from "#/sim/lifecycle";
import type { Alert } from "#/sim/types";

/**
 * The sound an alert makes. Two parts, after the hospital-alarm work the
 * design follows (Edworthy et al., Ergonomics in Design 26(4), 2018; Shin et
 * al., BJA Open 14, 2025): a pointer that carries urgency, then a short motif
 * that carries what kind of thing it is.
 *
 * Urgency is pulse count, pace and roughness: five fast rough pulses for
 * critical, three slower plain ones for warning. Advisory and information
 * alerts make no sound.
 *
 * Kind is one of four families and not one sound per category. Eleven
 * abstract sounds would have to be learned, and abstract alarms are the ones
 * that work reports as hard to learn; four that differ in rhythm and timbre,
 * named for where the controller has to look, is the set small enough to try.
 *
 * Nothing here has been tested on a listener. It is a first design to put in
 * front of one.
 */
export type Urgency = "warning" | "critical";
export type SoundFamily = "runway" | "pair" | "aircraft" | "field";

export const SOUND_FAMILY: Record<Alert["category"], SoundFamily> = {
  "runway-conflict": "runway",
  "runway-surface": "runway",
  "runway-identity": "runway",
  "proximity-conflict": "pair",
  "wake-spacing": "pair",
  "squawk-emergency": "aircraft",
  "fuel-hold": "aircraft",
  crosswind: "field",
  "weather-shift": "field",
  "cascading-delay": "field",
  "gate-conflict": "field",
};

/**
 * Which sound, if any, a change in the alert list calls for: the most urgent
 * alert that is new or has risen since the last list. One sound per change,
 * so three alerts arriving together do not play over each other, and an alert
 * that stays as it is never repeats.
 */
export const soundFor = (
  before: ReadonlyMap<string, Alert["severity"]>,
  alerts: readonly Alert[],
): { urgency: Urgency; family: SoundFamily } | undefined => {
  const sounds = (v: Alert["severity"]) => v === "warning" || v === "critical";
  const risen = alerts
    // A forecast is the software's projection and not a thing observed; it is shown and does not sound.
    .filter((a) => a.lookaheadMin === undefined && sounds(a.severity) && SEVERITY_LEVEL[a.severity] > SEVERITY_LEVEL[before.get(a.id) ?? "info"])
    .sort((a, b) => SEVERITY_LEVEL[b.severity] - SEVERITY_LEVEL[a.severity])[0];
  return risen && { urgency: risen.severity as Urgency, family: SOUND_FAMILY[risen.category] };
};

type Note = { at: number; hz: number; toHz?: number; len: number; type: OscillatorType; gain?: number };

const POINTER: Record<Urgency, Note[]> = {
  // Sawtooth carries the odd and even harmonics that read as rough.
  critical: [0, 1, 2, 3, 4].map((i) => ({ at: i * 0.11, hz: 880, len: 0.07, type: "sawtooth" as const })),
  warning: [0, 1, 2].map((i) => ({ at: i * 0.24, hz: 660, len: 0.14, type: "sine" as const })),
};

const MOTIF: Record<SoundFamily, Note[]> = {
  // Two low knocks: something on the ground.
  runway: [0, 0.16].map((at) => ({ at, hz: 150, toHz: 90, len: 0.09, type: "square" as const })),
  // Two tones gliding together: two aircraft closing.
  pair: [
    { at: 0, hz: 440, toHz: 620, len: 0.32, type: "triangle" },
    { at: 0, hz: 880, toHz: 620, len: 0.32, type: "triangle" },
  ],
  // Three quick high pips: one aircraft asking for attention.
  aircraft: [0, 0.09, 0.18].map((at) => ({ at, hz: 1320, len: 0.05, type: "sine" as const })),
  // One long soft low tone: the field as a whole.
  field: [{ at: 0, hz: 330, len: 0.4, type: "sine", gain: 0.5 }],
};

let ctx: AudioContext | undefined;

/** Plays pointer then motif. Call only after a user gesture; browsers refuse sound before one. */
export const playAlertSound = (urgency: Urgency, family: SoundFamily, volume = 0.2): void => {
  ctx ??= new AudioContext();
  void ctx.resume();
  const audio = ctx;
  const pointer = POINTER[urgency];
  const gap = Math.max(...pointer.map((n) => n.at + n.len)) + 0.12;
  const start = audio.currentTime + 0.02;
  for (const n of [...pointer, ...MOTIF[family].map((m) => ({ ...m, at: m.at + gap }))]) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const t = start + n.at;
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.hz, t);
    if (n.toHz) osc.frequency.linearRampToValueAtTime(n.toHz, t + n.len);
    // A short ramp at each end: a pulse cut square clicks.
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume * (n.gain ?? 1), t + 0.01);
    gain.gain.setValueAtTime(volume * (n.gain ?? 1), t + n.len - 0.01);
    gain.gain.linearRampToValueAtTime(0, t + n.len);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + n.len + 0.01);
  }
};
