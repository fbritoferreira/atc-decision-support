# Changelog

Notable changes to this project. Versions follow the tags in this repository.

## Unreleased

- Continuous integration: typecheck, tests, build and the BlueSky export check
  run on every push and pull request.
- `CONTRIBUTING.md` and this changelog.
- Airport registry grows from seventeen airports (ten in the United States) to
  twenty-four (seventeen in the United States).
- Runway magnetic headings are derived from surveyed threshold coordinates and
  magnetic declination by `scripts/gen-runway-headings.mjs`.
- Scenario corrections, including the January 2025 Potomac reconstruction; the
  BlueSky exports are regenerated to match.
- The fourteen sampling windows behind the pooled figures are published in
  `windows/` under the Open Database License, with provenance in
  `windows/README.md`. `scripts/check-window-archive.py` confirms the folder
  reproduces 286 wake pairs, 59 of them violating.
- The wake detector no longer pairs an arrival with a leader that has landed.
  Height above the field is computed from pressure altitude, field elevation
  and the reported altimeter setting; the gate is 50 ft.
  `scripts/landed-leader-split.py` measures the effect on recorded pairs.
- Every airport carries its field elevation.
- The pair-dump header named two columns its rows never carried; corrected.
- The suite holds 327 tests.
- `scripts/verify-paper-claims.mjs` and `scripts/verify-like-ci.sh` are no
  longer distributed here. Both check documents kept outside this repository.
- README: the paper has not been peer reviewed and is not under review.

## 0.6.0, 2026-09-02

First public release, archived at <https://doi.org/10.5281/zenodo.22245225>.

- Eleven deterministic detectors behind one orchestrator, with projection at
  one, two and three minutes ahead.
- A monolithic implementation of the same rules at `src/sim/rules-baseline.ts`
  for architectural comparison.
- Twenty-eight scenarios: nine reconstructed incidents, eleven negative
  controls and eight operational demonstrations.
- Live ingest of ADS-B traffic and METAR weather.
- Export of every scenario to BlueSky `.scn` files.
- Analysis scripts for false-positive sampling under `scripts/`.
