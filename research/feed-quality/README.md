# Feed quality: late positions and unnamed radar tracks

Data and scripts for a 24-hour measurement of two kinds of record in public
ADS-B aggregator feeds that are not current positions of identified aircraft:

- **late positions**: the aggregator last received a position for the record
  more than 15 seconds ago and still serves it;
- **unnamed tracks**: radar-derived TIS-B tracks under a temporary address
  (a leading `~`), about half of which are copies of an aircraft that is also
  present under its own address.

Each response was run through this repository's ingest and alerting rules
three times (as received, with copies removed, and with positions older than
15 seconds also removed) to count what each kind of record does to the alerts.

## Files

| File | What it is |
|---|---|
| `collect.mjs` | Polls adsb.fi and adsb.lol for eight airports and writes one summary line per response, plus the whole response to a gzip archive. |
| `window-2026-12-26.jsonl` | The summary lines: 16:20 UTC 26 December 2026 to 16:20 UTC 27 December 2026. |
| `paper-numbers.mjs` | Every share, interval, count and table from the summary lines. |
| `replay.mjs` | Runs the archived responses through the production variant again at age limits of 5, 10, 15, 20, 30 and 45 seconds and with no limit. |
| `figures.py` | The two figures, from the CSV files `paper-numbers.mjs` writes. |

The archive of whole responses (`window-2026-12-26-raw.jsonl.gz`, 148 MB,
22,828 responses) is not in the repository. adsb.fi offers its data for
personal, non-commercial use, and this repository does not redistribute its
responses. The archive is available from the author on request for checking
the analysis. `replay.mjs` needs it; `paper-numbers.mjs` and `figures.py` do
not.

## Reproduce

```sh
pnpm install
node research/feed-quality/paper-numbers.mjs research/feed-quality/window-2026-12-26.jsonl out
python3 research/feed-quality/figures.py out            # needs matplotlib
./node_modules/.bin/tsx research/feed-quality/replay.mjs window-2026-12-26-raw.jsonl.gz out
```

`replay.mjs` at a limit of 15 seconds gives the same number of admitted
aircraft (411,309) and alert-polls (48,330) as the production variant that was
computed live during collection.

## Known faults in the window

- adsb.fi: five gaps longer than 60 seconds, 32 minutes in all. The two
  longest (15 and 12 minutes, from 02:42 and 07:12 UTC on 27 December) each
  followed one refused request, after which the collector waited longer than
  the service required. That was a fault in the collector. It was corrected
  and the collector restarted at 07:24 UTC. The summary file has a
  `{"restart":true}` line there and the archive has two gzip members.
- adsb.lol allows a client 500 requests in 24 hours. It was sampled once per
  airport every 24 minutes from 00:00 UTC on 27 December and is used for
  record-level shares only.
- The window was collected with a different client name in the user-agent
  header from the one `collect.mjs` sends now. Nothing else in the collector
  differs.

## Predictions

Written on 26 December 2026, before the window, from two pilots of 40 and 15
minutes on 24 December:

| Measure | Predicted | Measured (adsb.fi) |
|---|---|---|
| Unnamed, of all records | 0.2 to 0.4 % | 0.484 % |
| Late, of admitted aircraft | 1 to 2.5 % | 1.72 % |
| Alerts involving a late position | 5 to 10 % | 7.22 % |
| Alerts involving an unnamed track | under 1 % | 6.55 % |
| Critical alerts | the same in all three variants | 1,269, 818 and 697 |
| Late share at night against day | higher at night (a guess) | lower: 0.89 % against 2.14 % |

The last three failed. The first is above its range.

## What this does not show

No reference surveillance was available. The data show which alerts rested on
a late position or an unnamed track. They do not show which alerts were false.
