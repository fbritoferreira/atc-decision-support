# Sampling windows

The measurement windows behind the live-traffic figures in the papers: 45 CSV
files from 14 windows, about 2 MB, plus the altimeter series used for one
analysis. `python3 scripts/check-window-archive.py` confirms the pooled wake
figures the papers state (286 pairs, 59 under the minimum) still come out of
these files.

## What is here

| Files | One row per | Written by |
| --- | --- | --- |
| `fp-<airport>-<window>.csv` | snapshot: traffic counts, alert counts by severity and category, weather | `scripts/fp-analysis.mjs` |
| `pairs-<window>.csv` | candidate wake pair in a snapshot: both aircraft, gap, requirement, altitudes, wake categories | `--dump-pairs` |
| `prox-<window>.csv` | proximity-envelope pair in a snapshot: both aircraft, runway assignment, heading, phase | `--dump-prox` |
| `altimeter/alti-<IATA>.csv` | archived altimeter setting, UTC | see below |

Windows: `tuned16`, sampled at Atlanta, O'Hare and Dallas Fort Worth in August
2026, and thirteen windows named `imc-<date><time>` that a watcher started when
a registry airport reported instrument conditions, from 29 August to
2 September 2026. A window's name is its UTC start. Some `prox` and `pairs`
files hold a header and no rows: the window saw no such pair.

Windows sampled after 2 September 2026 are not here. The papers do not pool
them, and section 6.7 of the paper explains why.

## Using them

The analysis scripts read `data/`, which is not tracked:

    mkdir -p data && cp windows/*.csv data/
    python3 scripts/imc-pool.py
    python3 scripts/landed-leader-split.py windows/altimeter

## One correction made to these files

From 2026-09-02 to 2026-12-11 the sampler wrote `pairs` files under a header
naming two columns, `a_ct_own_nm` and `b_ct_own_nm`, that the rows never
carried. The rows were right and the header was wrong, so a reader resolving
columns by name read shifted fields. The header is corrected in every file
here; no row was changed.

## Where the data comes from, and its licence

- Aircraft positions come from [adsb.lol](https://www.adsb.lol/), which
  publishes its data under the Open Database License 1.0. The `pairs` and
  `prox` files are derived from it and are offered under the same licence:
  <https://opendatacommons.org/licenses/odbl/1.0/>.
- Weather comes from the US National Weather Service's aviationweather.gov
  METAR service.
- The altimeter series come from the Iowa Environmental Mesonet ASOS archive,
  <https://mesonet.agron.iastate.edu/request/download.phtml>, retrieved
  2026-12-11, in inches of mercury.

These are positions and identifiers that aircraft broadcast publicly. Nothing
here identifies a person.

## What these files are not

They are the detector's view of each snapshot, not the raw feed. A snapshot
holds only the aircraft the ingest classified as an arrival or departure for
that airport, which was a quarter of nearby contacts in these files (90,137
of 360,551), and the raw contacts were not kept. Figures can be re-derived from these rows; a different
detector cannot be re-run on them.
