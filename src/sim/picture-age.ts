import type { SimState } from "./types";

/**
 * Past this age a live picture is drawn as old. A poll comes every 20 seconds
 * and the proxy's copy adds a few, so a healthy picture is under 30 seconds
 * old; past 45 at least one poll has been missed.
 */
export const OLD_AFTER_S = 45;

/** "2 min 40 s", or "50 s" under a minute. */
const ageWords = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);

/**
 * How old a live picture is and whether to draw it as old, with the sentence
 * that says so.
 *
 * An old picture read as a present one is the worst thing a traffic screen
 * can do. The proxy serves a copy up to ten minutes old while the feed refuses
 * it, and a failed poll leaves the last picture standing. One failed poll is
 * not yet an old picture: where the age is known it decides, and the failure
 * alone decides only where it is not. With no aircraft drawn there is nothing
 * to misread.
 */
export const pictureAge = (
  state: Pick<SimState, "flights" | "surface" | "liveUpdatedAt" | "liveStale" | "liveError">,
  nowMs: number,
): { ageS: number | undefined; old: boolean; words: string } => {
  const ageS = state.liveUpdatedAt ? Math.max(0, Math.floor((nowMs - state.liveUpdatedAt) / 1000)) : undefined;
  const drawn = state.flights.length + (state.surface?.length ?? 0) > 0;
  const old = drawn && (state.liveStale === true || (ageS === undefined ? state.liveError !== undefined : ageS > OLD_AFTER_S));
  const words = `${ageS === undefined ? "This picture is old" : `This picture is ${ageWords(ageS)} old`}${
    state.liveError ? ": the last request for a new one failed" : ""
  }. Aircraft are drawn where they were then.`;
  return { ageS, old, words };
};
