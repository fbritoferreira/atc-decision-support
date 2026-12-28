/**
 * Magnetic declination at each registry airport's reference point, degrees,
 * east positive.
 *
 * Source: NOAA NCEI geomagnetic calculator, WMM, queried 2026-09-02 for epoch
 * 2026-09-02 at each airport's ARP. The service reports a declination
 * uncertainty of about 0.35 degrees, which is an order of magnitude below the
 * errors this file exists to correct.
 *
 * KLGA was added on 2026-12-16 from the same calculator, WMM-2025, for the
 * same epoch, so every row shares one date.
 *
 * The twenty fields added on 2026-12-28 were queried the same way, WMM-2025,
 * for the same epoch.
 *
 * Why this file exists. `runway-ends-data.ts` carries surveyed threshold
 * coordinates, so the TRUE course of every strip is computable. The registry's
 * `headingDeg` is MAGNETIC, and magnetic is true minus declination. Until
 * 2026-09-02 those magnetic headings were hand-entered, and 29 of the 62 strips
 * were wrong by more than three degrees against the derived value, the worst by
 * 13.9. The errors had two distinct causes, both visible in the data:
 *
 * - the true course stored without applying declination, as at KATL, where four
 *   strips read 92 against a true course of 90.0 and a derived magnetic 96;
 * - the runway designator read as a bearing, as at KBOS, where 04L/22R read 44
 *   against a derived 34.
 *
 * The second cause is why a designator cannot be used to check a heading. At
 * fields with more parallel strips than L, C and R can label, the FAA shifts
 * the designators off the magnetic bearing to keep the names unique: KATL's
 * 08L, 09L and 10 are five mutually parallel strips all on a true course of
 * 90.0, and KORD's 09 and 10 series likewise. A check that compares heading to
 * designator is therefore sound for the scenario corpus, whose runways are
 * ordinary, and unsound here.
 *
 * The derivation behind this file was validated before it was used. The true
 * course computed from the surveyed thresholds was compared against
 * OurAirports' independently published `le_heading_degT` for all 62 strips on
 * 2026-09-02: 61 agree within two degrees, and the single outlier is LPPR 17/35
 * at 3.9. So the coordinate arithmetic is corroborated by a source that did not
 * come from the same coordinates.
 *
 * One thing that reading confirms, and which explains why the stored values
 * looked defensible: runway designators lag magnetic drift. Airports do not
 * renumber strips whenever declination moves, so KBOS 04L/22R is named 04 while
 * its magnetic heading is 034 today. A designator is a name that was once a
 * bearing.
 *
 * Declination drifts. The service also returns a secular variation per year,
 * around 0.06 degrees at these locations, so this file is good for years rather
 * than months. Regenerate with `scripts/gen-runway-headings.mjs` when the
 * runway geometry is regenerated.
 */

export const MAGNETIC_DECLINATION_DEG: Record<string, number> = {
  KJFK: -12.56,
  KLAX: 11.36,
  KSFO: 12.8,
  KORD: -3.99,
  KATL: -5.58,
  KDEN: 7.35,
  KDFW: 2.69,
  KSEA: 14.85,
  KBOS: -13.95,
  KMIA: -7.33,
  KDCA: -10.69,
  KEWR: -12.39,
  KMEM: -1.96,
  KSDF: -5.15,
  KPDX: 14.5,
  KSAN: 10.88,
  KCLE: -8.2,
  KLGA: -12.54,
  KDTO: 2.79,
  KOUN: 2.97,
  KMQY: -4.4,
  KASH: -13.85,
  KJQF: -8.13,
  KBZN: 11.19,
  KSWO: 2.74,
  KFDK: -10.59,
  KSQL: 12.76,
  KCHD: 9.53,
  KGEU: 9.72,
  KTTA: -9.11,
  KMBT: -4.49,
  KEZM: -6.28,
  KMKT: 0.4,
  KLGU: 10.85,
  KDUA: 2.3,
  KRCM: 0.53,
  KAWO: 14.97,
  KEUL: 12.76,
  OMDB: 2.24,
  EGLL: 1.08,
  LPPR: -0.84,
  LPPT: -0.91,
  EPWA: 7.0,
  EPKK: 6.34,
  EPPO: 6.04,
};
