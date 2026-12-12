#!/usr/bin/env python3
"""Split recorded wake pairs by how high the leader was above the field.

Live ingest assigns the `final` phase from barometric altitude and distance and
has no field elevation, so an arrival stays `final` through touchdown and
rollout. The wake detector then pairs a follower on short final with a leader
that is on the runway, where the in-trail minima no longer govern (JO 7110.65
3-10-3 does). This tool measures how much of the recorded violation count that
accounts for.

The reported altitude is barometric and referenced to standard pressure, so
each is re-read against the altimeter setting of the nearest archived
observation, through the ISA relation an altimeter implements, before it is
compared with field elevation.

Usage:
  python3 scripts/landed-leader-split.py <altimeter-dir> [tag ...]

<altimeter-dir> holds one alti-<IATA>.csv per airport from the Iowa
Environmental Mesonet ASOS archive (columns station,valid,alti; UTC):
  https://mesonet.agron.iastate.edu/request/download.phtml
With no tags, every pairs dump in data/ is read.
"""
import bisect
import csv
import datetime
import glob
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from window_files import pair_rows  # noqa: E402

# Field elevation in feet, from the OurAirports airports.csv as retrieved on
# 2026-12-11. The registry carries none; when it does, read it from there.
ELEVATION_FT = {
    "KATL": 1026, "KBOS": 20, "KDEN": 5431, "KDFW": 607, "KJFK": 13,
    "KMIA": 8, "KORD": 680, "KSEA": 433, "KSFO": 13,
}
HPA_PER_INHG = 33.8639
STANDARD_HPA = 1013.25
ISA_SCALE_FT = 145366.45
ISA_EXPONENT = 0.190284


def height_above_field(icao, reported_ft, altimeter_inhg):
    """Same relation as src/sim/height-above-field.ts, which the detector uses."""
    static_hpa = STANDARD_HPA * (1 - reported_ft / ISA_SCALE_FT) ** (1 / ISA_EXPONENT)
    setting_hpa = altimeter_inhg * HPA_PER_INHG
    indicated_ft = ISA_SCALE_FT * (1 - (static_hpa / setting_hpa) ** ISA_EXPONENT)
    return indicated_ft - ELEVATION_FT[icao]


def load_altimeter(directory):
    series = {}
    for path in glob.glob(os.path.join(directory, "alti-*.csv")):
        icao = "K" + os.path.basename(path)[5:-4]
        rows = []
        with open(path) as fh:
            for row in csv.DictReader(fh):
                try:
                    when = datetime.datetime.strptime(row["valid"], "%Y-%m-%d %H:%M")
                    rows.append((when, float(row["alti"])))
                except (KeyError, ValueError):
                    continue
        series[icao] = sorted(rows)
    return series


def nearest(series, when):
    i = bisect.bisect(series, (when, 99.0))
    near = [series[j] for j in (i - 1, i) if 0 <= j < len(series)]
    return min(near, key=lambda r: abs((r[0] - when).total_seconds()))


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    altimeter = load_altimeter(sys.argv[1])
    tags = sys.argv[2:]
    paths = (
        [f"data/pairs-{t}.csv" for t in tags] if tags else sorted(glob.glob("data/pairs-*.csv"))
    )
    rows = []
    worst_gap_min = 0.0
    for path in paths:
        with open(path) as fh:
            for row in pair_rows(fh, path):
                icao = row["icao"]
                if icao not in altimeter or icao not in ELEVATION_FT:
                    sys.exit(f"no altimeter series or elevation for {icao}")
                when = datetime.datetime.strptime(row["timestamp_utc"][:16], "%Y-%m-%dT%H:%M")
                seen, setting = nearest(altimeter[icao], when)
                worst_gap_min = max(worst_gap_min, abs((seen - when).total_seconds()) / 60)
                rows.append(
                    (
                        float(row["gap_nm"]) < float(row["required_nm"]),
                        height_above_field(icao, float(row["lead_alt_ft"]), setting),
                        icao,
                    )
                )
    violating = [r for r in rows if r[0]]
    compliant = [r for r in rows if not r[0]]
    print(f"{len(rows)} recorded pairs, {len(violating)} violating, from {len(paths)} dump(s)")
    print(f"nearest altimeter observation at most {worst_gap_min:.0f} min from its snapshot")
    for limit in (50, 100, 200):
        v = sum(r[1] <= limit for r in violating)
        c = sum(r[1] <= limit for r in compliant)
        print(f"leader within {limit:>3} ft of field level: {v} violating, {c} compliant")
    if violating and compliant:
        print(
            f"median leader height above field: {statistics.median(r[1] for r in violating):.0f} ft "
            f"violating, {statistics.median(r[1] for r in compliant):.0f} ft compliant"
        )
    by_field = {}
    for is_violation, height, icao in violating:
        low, total = by_field.get(icao, (0, 0))
        by_field[icao] = (low + (height <= 100), total + 1)
    for icao in sorted(by_field):
        low, total = by_field[icao]
        print(f"  {icao}: {low} of {total} violations have a leader within 100 ft")


if __name__ == "__main__":
    # A leader reporting 500 ft at O'Hare on a 29.42 day is 320 ft BELOW the
    # field once corrected, which is the case that prompted this tool.
    assert -655 < height_above_field("KORD", 500, 29.42) < -635
    assert abs(height_above_field("KMIA", 108, 29.9213) - 100) < 1
    main()
