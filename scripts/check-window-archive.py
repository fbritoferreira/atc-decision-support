#!/usr/bin/env python3
"""Check that windows/ still holds the measurement windows the papers cite.

windows/ is the published copy of the sampling windows. This reads it directly
and fails if the pooled wake figures the papers state no longer come out of it,
or if any row has a different number of fields from its header, which is the
defect that went unnoticed in the pair dumps from 2026-09-02 to 2026-12-11.

  python3 scripts/check-window-archive.py

To run the other analysis scripts against the archive, copy it into the
directory they read:  mkdir -p data && cp windows/*.csv data/
"""
import csv
import glob
import os
import sys

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "windows")
EXPECTED = {"windows": 14, "pairs": 286, "violating": 59, "admitted": 142, "admitted_legal": 89}


def main():
    got = dict.fromkeys(EXPECTED, 0)
    for path in sorted(glob.glob(os.path.join(HERE, "*.csv"))):
        with open(path, newline="") as fh:
            rows = list(csv.reader(fh))
        if not rows:
            sys.exit(f"{path}: empty file, not even a header")
        width = len(rows[0])
        for n, row in enumerate(rows[1:], start=2):
            if len(row) != width:
                sys.exit(f"{path} line {n}: {len(row)} fields under a header of {width}")
        if not os.path.basename(path).startswith("pairs-"):
            continue
        got["windows"] += 1
        with open(path, newline="") as fh:
            for row in csv.DictReader(fh):
                legal = float(row["gap_nm"]) >= float(row["required_nm"])
                got["pairs"] += 1
                got["violating"] += not legal
                if row["within_band"] == "true":
                    got["admitted"] += 1
                    got["admitted_legal"] += legal
    for key, want in EXPECTED.items():
        print(f"{key:>15}: {got[key]:>4}  (papers state {want})")
    if got != EXPECTED:
        sys.exit("the archive no longer reproduces the published wake figures")
    print("ok")


if __name__ == "__main__":
    main()
