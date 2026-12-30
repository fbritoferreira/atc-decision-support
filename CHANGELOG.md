# Changelog

Notable changes to this project. Versions follow the tags in this repository.

## Unreleased

- Added a test of the tower screen with people at `/study`, and a page that counts the answers at `/study/results`. Ten 90-second clips cut from the seven recordings are each shown one of three ways: a plan view with no software, the lanes with warnings removed, the lanes with warnings. Each clip rotates through the three across participants. The participant presses a button at the moment they would act, then answers whether anything needed a controller to act, which aircraft, and how sure they are. In four of the ten clips the software is wrong: a critical raised from a straight-line projection during a turn, a warning on a pair with no recorded event, and two events whose other party is not in the data. Answers stay in the browser and are downloaded as a file; nothing is sent. The count keeps clips where the software was right apart from clips where it was wrong. `scripts/check-study.mjs` holds each clip's label to its recording. Nobody has taken the test, and it has had no ethics review.
- Changed the screen's colours to follow FAA-HF-STD-010A. At night the background is black and the foreground colours are from the standard's Table 5.13.1-I: White FFFFFF, Gray B3B3B3, Red FF1320, Orange FE930D, Blue 5E8DF6. A daylight mode has the grey background section 5.4.2 asks of a tower, with colours darkened to 3 to 1 or better against it. `scripts/check-contrast.mjs` computes every foreground against every background in both modes and fails under 3 to 1. Measuring lines (ticks, slopes, range rings) were 1.6 to 1 and are 4.1 to 1. The emergency label no longer flashes on and off (section 4.9). Data blocks went from 14 to 18 px and lane ticks from 12 to 16 px. The daylight colours are derived by arithmetic; nobody has measured them on a calibrated display or shown them to a person.
- Added a layout chooser to the lane screen. It opens on a first visit at 1024 px or wider and from "Layout" in the top strip: four starting layouts, a tick box per section (title and key, plan view, pair plot, replay timeline) and the room light. The line between two sections drags or moves with the arrow keys. Choices are kept in the browser's local storage. The words under the lanes, where a warning is written, are in every layout, and alert colours cannot be changed. The scope screens (live, simulation, and a replay's map view) get their own four starting layouts and tick boxes for the flight strips, the runway row under the scope and the replay timeline; the alerts panel is in every one.
- Changed the wake-spacing rule: a pair inside the 2.5 or 3 NM radar floor, where no wake minimum applies, is no longer raised in visual conditions. It had been capped at warning. Of the 142 admitted pairs `imc-pool.py` counts, 53 were below the required figure, 45 of them against the 2.5 NM floor and 33 short by under half a nautical mile, which is what legal visual-approach spacing looks like from surveillance. A pair inside a stated wake minimum still alerts in any weather, and a floor shortfall still alerts in instrument conditions. The recordings rebuild unchanged and the scenario corpus still raises 46 alerts.
- Removed two scripted fuel figures with no source. The Los Angeles 1991 and Potomac 2025 reconstructions each gave an arrival on short final 40 and 35 minutes of fuel, and each raised a fuel warning beside the accident aircraft. Both aircraft now carry the default. The 28 scenarios raise 46 alerts, down from 48, and no reconstruction raises an alert unrelated to its event. `scripts/ablation.mjs` now prints fuel-hold 11 alerts lost (13), runway-conflict 5 scenarios downgraded and 2 silenced (4 and 1), proximity-conflict 5 and 5 (4 and 4). `scripts/ack-return.mjs` prints 7 of 74 acknowledgements returning (7 of 76), with 173, 78 and 18 more returns at 60, 120 and 300 s (175, 79, 18).
- Added a tower screen that draws each runway from the side as one lane, at `/tower/<ICAO>` for a live airport and `/replay/<id>?view=runway` for a replay. Distance along the runway and its two approaches runs across and height above the field runs up. The measurements are on it whether or not a rule has anything to say: each arrival's seconds to the threshold, the gap between two aircraft on one runway and how fast it is closing, traffic on a crossing runway, the wake spacing asked of the next arrival, the wind along and across. A plan view sits beside the lanes, and a small plot shows every pair of aircraft by how far apart they are with the proximity rule's thresholds drawn as a box. Colour is used only for a warning or a critical. There is no sound on this screen and no line says what to do. Up to two warning or critical lines are written under the lanes, each with what was measured; for a proximity call that is where straight lines put the two aircraft and when, with any turn measured since the last position. The screen follows the scale in Rayo, *Directive Displays* (PhD dissertation, The Ohio State University, 2013), from its weak end. Nobody has used it: there is no measure of whether a controller reads the lane sooner than an alert.
- Added three recordings: seven minutes of ordinary traffic at Atlanta and at LaGuardia on 28 December 2026, kept because nothing is known to have happened in them, and the five minutes after the Kennedy go-around of 20 April 2026.
- Changed the proximity rule in four ways, each costed first on those two ordinary recordings, where it had raised a warning or critical on 78 pair-snapshots at Atlanta and 20 at LaGuardia. An aircraft at or under 50 ft above the field is on the surface and leaves the airborne rule. Two runways whose surveyed courses are within 5 degrees are parallel whatever their numbers. A pair that is more than 2 NM from the nearest threshold and lower than 150 ft for each mile beyond that is taken to be another field's traffic. An aircraft with no runway label that is over a runway, within 100 ft of its centreline, between its thresholds and tracking within 10 degrees of it, is read as on that runway when the rule asks whether a pair is on parallels. After the four, both recordings raise no warning or critical; two of the changes demote a pair to advisory and do not remove it, and advisory rows at Atlanta went from 149 to 162.
- Changed `replay-archive.mjs`: when the newest archive row for an aircraft has no track, its last reported track is carried for up to 10 s. A departure in its roll at LaGuardia on 6 May 2025 had been drawn with no direction for one snapshot, because the newest row had none and the row 2.4 s before it did. With the change the critical in that recording runs from 04:35:27 to 04:35:36 UTC; it was 04:35:32. Four recordings were rebuilt. The costings on six airport-days quoted in the paper were run before this change and have not been run again.
- Fixed: the closing rate over a bracket between two aircraft on a runway could be one aircraft's speed alone, when the other was pointed across the runway or had sent no heading. The rate is now withheld in both cases. Of 63 brackets in the seven recordings, 7 carry a rate and in each both aircraft point along the runway.
- Fixed: an aircraft on the runway that sent no heading was drawn pointing along it. It is now a square with no point, and nothing is worked out from a direction it did not send.
- Fixed: the key called the arrivals a lane names after "then" arrivals given that runway. No clearance is read. On live and recorded traffic the runway is fitted from position and heading; of 33 aircraft so named in the recordings, 3 changed runway while named.
- Fixed: a warning or critical line could name an aircraft that no lane draws, which was so in 20 of the 29 recorded snapshots that have such a line, all at Kennedy. The line now says which of its aircraft are on no runway's line. Any other aircraft between 50 ft and 1,500 ft up and within 3 NM that no lane draws is named in the small line under the lanes with its height and distance: 31 of 574 recorded snapshots have one, and in the Washington recording it is JIA5342 from 60 s to 20 s before the collision.
- Fixed: the badge that names the data source, and the banner over a reconstruction, were drawn in the warning colour.
- Fixed: a weather alert lists every aircraft in the picture, and two places on the tower screen read that list as the aircraft the alert is about. At Linate the visibility line ended "SAS686 on no runway's line". And while a weather warning was on screen, the small line could not name a low aircraft that no lane draws, because every aircraft counted as already named. Both now leave weather alerts out. The seven recordings are unchanged: 20 of 29 snapshots, 40 of 58 namings.
- Fixed: on the map view, the row for a runway matched an arrival's runway against the two end names only. The Potomac 2025 reconstruction gives JIA5342 the strip, "15/33", so the row for 15/33 was drawn empty with the aircraft 1.35 NM from the threshold of 33. An arrival given a strip is now placed on final to the end it has not reached. No rule reads this row.
- Fixed: a lane dropped an aircraft that had rolled past the runway end. In the last frame of the Lexington 2006 replay the aircraft is 250 ft beyond the end of runway 26 at 127 kt; the lane was empty and the line under it read "rolling on 26" and "on no runway's line" together. An aircraft on the ground within 1,500 ft of an end, on the centreline, pointed along it and at 40 kt or more now stays on the lane. The 1,500 ft is a choice. The lane's spoken text had also called any aircraft under 50 ft "on the runway" wherever it was; it now gives the distance beyond the end. In the seven recordings that was 3 marks in 574 snapshots, all at Atlanta, up to 450 ft from the end.
- A replay with no track has no by-runway view, because its heights are stepped by the simulator. Asked for one through `?view=runway`, the page showed the map view with no word about why. It now says so in one line under the controls.
- Added an always-on runway line under the scope, on the live screen and on every replay. For each runway it says who is on it and who is on final to it, and it raises nothing. Live, the time is seconds to the threshold from the short-final contacts; on a recorded replay an arrival carries only an estimate to the field, so the time is in minutes. A runway with an aircraft on it and an arrival closing is set bold, with no colour of its own. Until now the screen said nothing about that pairing until the arrival was under 40 s out. An empty runway shows nothing after its name: the feed carries transponders only, so the screen never calls a runway clear. The line replaces the row of runway names it sat beside.
- Added an alert sound, off until the "Sound" button in the alerts panel is pressed. It has two parts: a pointer for urgency (five fast rough pulses for critical, three slower plain ones for warning), then a short sound for what the alert concerns, one of four (the runway, two aircraft, one aircraft, the field). Advisory and information alerts are silent. It sounds once for an alert that is new or has risen, never for one that stays as it is, and not for acknowledged or ground-control alerts. The two-part form follows Edworthy et al., Ergonomics in Design 26(4), 2018, and Shin et al., BJA Open 14, 2025. It has not been tested on a listener.
- Added the radio to the replays. Each replay with a transcript shows the last transmissions as it runs and who is on a runway by instruction. A check that reads six hand-entered runway calls and no positions flags a landing or take-off cleared or announced onto a runway someone else still holds: 66 s before the collision at Los Angeles 1991 (the position rule turns critical at 55 s) and 39 s before at Tenerife 1977 (25 s); nothing at Linate 2001, where the aircraft was never cleared onto the runway. It is not one of the eleven alert types. No speech recognition runs. Sound is off by default. The Potomac 2025 replay plays the tower's own recording with its transcript, both from NTSB docket DCA25MA108, stopping 1.4 s before zero where the transcript's last line begins. At Los Angeles and Lexington a synthetic voice (Kokoro, generated offline by `scripts/gen-replay-voice.py`) speaks each call as the NTSB report quotes it; at Tenerife and Linate it speaks phraseology written from the report's account, and the screen says which.
- Added twenty US airports to the live registry: eleven with a contract tower (KDTO, KOUN, KMQY, KASH, KJQF, KBZN, KSWO, KFDK, KSQL, KCHD, KGEU) and nine used for flight training (KTTA, KMBT, KEZM, KMKT, KLGU, KDUA, KRCM, KAWO, KEUL). The registry goes from 25 airports to 45 and from 83 strips to 115. Runway ends, lengths, reference points and elevations are from FAA NASR cycle 2026-11-26, declination from the NOAA calculator (WMM-2025), headings derived by `gen-runway-headings.mjs`. Paved strips only: one turf strip at Bozeman and three helipads are left out. Two records are worth knowing: Logan-Cache 10/28 surveys at 112 magnetic, 12 degrees from its name, and Bozeman 11/29 is a parallel strip 25.9 degrees from its designator against a 30 degree gate. No measurement in the paper was taken at these fields.
- Added `research/feed-quality`: scripts and per-response measurements for a 24-hour study of late positions and unnamed radar tracks in two public aggregator feeds (26 to 27 December 2026).
- Fixed: the live ingest drew an airborne aircraft where it had last been heard, for up to a minute after its last position. A record whose position is older than 15 s is now dropped. Measured on 288 polls at eight airports: 123 of 7,841 admitted aircraft had a late position and 74 of 1,008 alerts involved one; with them removed the same polls raised 935 alerts and all 7 criticals stayed. Cost: an aircraft with patchy reception leaves the picture and returns. `replay-archive.mjs` passes its own limit, because it advances positions to the replay time.
- Fixed: the live ingest admitted radar tracks rebroadcast under a temporary address (hex starting "~", no callsign) as traffic. Some are copies of a named aircraft, so the proximity rule paired an aircraft with itself; others stop updating and keep their last position for up to a minute. An unnamed track is now dropped when its position is older than 15 s or when it sits inside 0.2 NM and 200 ft of a named aircraft. A fresh unnamed track that stands alone is kept. Measured at eight airports: 171 of 63,863 track samples were unnamed; on eight polls 1,337 admitted aircraft became 1,330 and no named aircraft was lost.
- An acknowledged alert now also returns after 300 s unchanged, not only when its level rises or a forecast arrives. `scripts/ack-return.mjs` prints what that costs: 18 more returns against 84 acknowledgements, none on recorded traffic (79 at 120 s, 175 at 60 s). On the live screen acknowledgements are kept in browser storage, so a reload or a second window on the same machine keeps them; two machines do not share them.
- Fixed: the Kennedy 2026 scenario sat its two aircraft 4 NM closer to the
  field than the archived broadcasts have them, at heights and speeds from no
  recorded moment. Position, height, ground speed and track now come from
  the archive at 18:33:00 UTC on 20 April 2026. The scenario raises the same
  proximity warning, at 0.6 NM and 275 ft.
- Fixed: thirteen arrivals on final across the scenarios stated a time to the
  runway up to 1.9 minutes longer than their distance over their speed. They
  now agree, and the corpus test asserts it. Further out the stated time
  stays longer than the straight-line figure, never shorter. No alert in the
  static corpus changes. Run forward, one gate conflict no longer rises to
  critical, so the acknowledge-and-return count is 7 of 84.
- Fixed: the Avianca 052 scenario carried a holding stack of three arrivals
  (AAL2, DAL10, UAL44), each raising a fuel warning. The accident report
  describes no other aircraft short of fuel, so they were removed. The
  scenario now raises one critical fuel alert and a low-visibility warning.
  The corpus total falls from 51 alerts to 48, the ablation's fuel-hold row
  from 16 to 13, and the acknowledge-and-return count is 8 of 87.
- Fixed: `seedState()` returned the module's own aircraft objects, so a
  caller that edited one edited it for every state built afterwards. It now
  returns copies.
- Fixed: the arrival in the `runway-conflict` scenario was assigned 01R but
  sat 3 NM east of the field heading 281. It is now 3 NM out on the extended
  centreline, heading 014. The scenario's alerts are unchanged.
- Fixed: an aircraft lined up on a runway other than its cleared one raised
  nothing until it passed 40 kt. Where the state carries a surveyed strip, an
  aircraft on the ground, on another strip and within 20 degrees of its
  direction, now raises a warning, which becomes the existing critical at
  40 kt. On the Lexington 2006 lead-up the warning shows from 33 seconds
  before the impact and the critical from 20. Live mode has no cleared
  runway and is unchanged. With it the acknowledge-and-return count below
  becomes 8 of 90.
- Added: an alert below the top level can be acknowledged, and returns when
  it gets worse. An acknowledged alert collapses to one quiet line; it comes
  back tagged and outlined when its level rises or when a forecast that was
  set aside becomes a present conflict. An alert that ends is forgotten. The
  logic is in `src/sim/lifecycle.ts`. `scripts/ack-return.mjs` acknowledges
  every alert in every replay the first frame it can be and counts the
  returns: 7 of 89, among them the Tenerife, Los Angeles 1991 and Linate
  lead-ups. It counts how often a return would fire, not whether it helps a
  controller. Acknowledgements are held in the panel and lost on reload.
- Added: a `Dockerfile` for running the prototype on a machine of your own.
  One Node process (`selfhost/server.mjs`, no dependencies) serves the built
  site and calls the same two feed proxy files the hosted site uses, with an
  in-memory cache that empties on restart. It needs outbound HTTPS to the
  public feeds. Checked by hand against the running container; the unit suite
  does not cover the server, and it has not been run at an airport.
- Corrected: 36 of the corpus's 48 arrivals on approach or final were placed
  on the far side of the field flying away, left from when the simulator
  moved every arrival due east. 34 are reflected to the approach side, and
  `incident-jfk-2026` had north and south exchanged. No present-tense alert
  changes. BlueSky exports regenerated. A test now fails if any arrival flies
  away from its field.
- The look-ahead takes an inbound arrival as landed once the projection
  carries it past the field (`src/sim/predict.ts`). With the arrivals the
  right way round it had carried a leader beyond the runway still airborne and
  raised an advisory in a negative control. The corpus's look-ahead alerts
  are three as before; the `gate-gridlock` forecast now appears at two
  minutes, not three. Six ordinary airport-days through the live pipeline
  hold the same 73 forecasts.
- Corrected: the Avianca 052 scenario matched no moment in NTSB/AAR-91/04. It
  placed the aircraft south-west of Kennedy flying away from runway 22L at
  3,000 ft and 200 kt with 8 minutes of fuel. It now encodes 21:18:11, three
  miles from the outer marker: 8.6 NM out on the final, 2,000 ft, 145 kt,
  5 minutes to the runway and 14 to the first flameout. The alerts are the
  same five.
- The scenario's banner now says when the fuel alert would first appear,
  from the report's times: warning at 20:44:43 when the third hold was
  extended, critical from 20:47:00. Fuel is counted back from the flameout,
  and no surveillance feed carries it. Pinned in the existing Avianca test.
- Open: three of that scenario's four fuel alerts are on other stack aircraft
  the scenario supplies; the report does not describe them as short of fuel.
- A fourth lead-up replay: Comair 5191 at Lexington, 2006, from the stop at
  the runway 26 hold line to the impact, with positions from NTSB AAR-07/05
  (`src/sim/replay-tracks.ts`). The wrong-runway critical appears 20 s before
  the impact, 11 s before the last point from which the report says the
  aircraft could have stopped. Runway 8/26 no longer exists and is rebuilt
  from the report's distances; the replay prints what is assumed.
- Corrected: the Comair 5191 scenario carried the heading on the roll as 264
  degrees. The flight recorder gives about 266, and the gap to runway 22 is
  39 degrees, not 37. The alert is unchanged.
- The one-minute look-ahead is also read at 20 and 40 seconds, for the runway
  category only, and reports the worst of the three readings
  (`src/sim/predict.ts`). At Linate the advisory no longer drops out 36 s
  before the collision: advisory from 62 s, warning from 29 s, critical from
  22 s. Opened to every detector first, the in-between readings raised an
  advisory in the Houston negative control, so they are limited to the
  runway. The corpus's look-ahead alerts are unchanged, and six ordinary
  airport-days through the live pipeline gain no forecast.
- The Linate 2001 replay runs the 2 min 40 s before the collision on
  positions taken from the ANSV final report N. A/1/04
  (`src/sim/replay-tracks.ts`). The runway alert is critical for the 22 s
  from the Cessna reaching the runway to the collision. It also shows a gap
  and says so on screen: the one-minute look-ahead gives an advisory from
  62 s to 37 s out, then withdraws it, because it tests where an aircraft
  will be in one minute and not the path to it. The Cessna's path before the
  runway edge is assumed and labelled so.
- A runway named with its higher number first (`36R/18L`) was labelled with
  its ends reversed on the replay screen. Fixed.
- Live mode raises a critical when an airborne arrival is under 40 s from a
  threshold and an aircraft on that runway is on the ground, under 3 kt,
  within 6,000 ft past it (`finalContactsOf` in `src/sim/live-adsb.ts`,
  `runwayOccupied` in `src/sim/rules.ts`). Costed first on six ordinary
  airport-days of archived traffic: no such pair at 40 s, 22 out to 3 NM, the
  nearest at 43 s, and no alert in 518,400 one-second snapshots through the
  pipeline. With the standing limit loosened to 40 kt one LaGuardia hour
  raised 8, so the rule is reached. No archived day held contains the event;
  detection is shown on a real arrival with a planted stopped aircraft.
- The runway-conflict rule reads the runway where the state says where it is
  (`runwayStrips`, set today by a replay driven by a lead-up). It reads
  whether each aircraft is within 100 ft of the centreline, whether it is at
  40 kt or more, and how many seconds an arrival is from the threshold.
  Tenerife is now a warning from 4 min 45 s out and critical from 25 s; Los
  Angeles 1991 raises nothing while the Metroliner holds short, is a warning
  from 1 min 40 s and critical from 55 s. The first version counted any
  aircraft under 40 kt as standing; on six ordinary airport-days of archived
  traffic that condition occurred 467 times, so the rule requires under 3 kt
  and within 6,000 ft of the threshold, which occurred zero times. The 40 s
  is a parameter. Scenarios and live mode are unchanged.
- The Los Angeles 1991 replay runs the 3 min 20 s before the collision on
  positions taken from NTSB/AAR-91/08 (`src/sim/replay-tracks.ts`). It shows a
  limit and says so on screen: the runway alert is raised 2 min 25 s before
  the collision, 10 s before the Metroliner was told to enter the runway, and
  stays at warning, unchanged, to the end. A lead-up keyframe can now sit off
  the centreline and carry a height.
- Three alert texts were written for one scenario and shown everywhere. The
  wake and stacking alerts advised moving traffic "to 28R" at every airport,
  and the proximity alert advised re-routing helicopter traffic for any pair,
  two airliners included. They now say another runway if one is available,
  and the helicopter sentences are gone. Detection is unchanged.
- The About page and the live airport list credit adsb.fi beside adsb.lol,
  with the link its open-data terms ask for.
- Four recent events replay from recorded public ADS-B positions
  (`src/sim/recorded-replays.ts`, frames under `public/replays/` written by
  `scripts/replay-archive.mjs --screen`): LaGuardia 2025 and 2026, Kennedy
  2026, Washington National 2025. They are not part of the scenario corpus,
  and each states what its picture lacks. An archived NEXRAD scan
  (`scripts/fetch-archived-radar.mjs`) is their rain radar layer.
- The Tenerife replay runs the seven and a half minutes before the collision
  on positions taken from the accident report (`src/sim/replay-tracks.ts`),
  each keyframe citing its page. It shows a limit: the runway alert is raised
  when the second aircraft enters the runway and does not change when the
  take-off roll begins.
- Aircraft the feed reports on a runway are drawn on the scope.
- The adsb.fi fallback never worked: it was requested at the wrong path and
  read under the wrong field. Fixed, and OpenSky is added as a fourth traffic
  source.
- Picking a documented accident in the scenario menu opens its replay.
- The display is redrawn: a black scope with neutral traffic, set in B612.
  Colour is reserved for an alert's tier, and the alert, the aircraft it names
  and the runway it is scoped to share it.
- Each reconstruction has its own replay screen at `/replay/<id>` with a
  timeline, one lane per alert and a mark at every change, computed from the
  engine and the detectors.
- Live airports draw taxiways, aprons and terminals from OpenStreetMap
  (`public/airport-maps/`, Open Database License, fetched by
  `scripts/fetch-airport-maps.mjs`) and runways at their surveyed end
  coordinates.
- An optional rain radar layer on live airports in the United States, from
  NOAA's reflectivity mosaic.
- The display scales continuously with the window.
- Continuous integration: typecheck, tests, build and the BlueSky export check
  run on every push and pull request.
- `CONTRIBUTING.md` and this changelog.
- Airport registry grows from seventeen airports (ten in the United States) to
  twenty-five (eighteen in the United States). LaGuardia is the twenty-fifth.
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
- A runway-conflict alert for an aircraft on the runway ahead of a takeoff
  roll. Ground aircraft within 100 ft of a runway centreline are now read from
  the feed as surface contacts; before this they were dropped at ingest. The
  direction of the roll is read from the track, or from the true heading when
  a ground record carries no track.
- `scripts/replay-archive.mjs` replays a CSV of archived ADS-B positions
  through the live pipeline.
- Gate conflicts are listed under a ground-control heading in the alert list.
- `scripts/fp-analysis.mjs` passes the previous snapshot's flights to the
  ingest, as the operator display does.
- Scenario notes: the Potomac final report is dated 27 January 2026; the
  Kennedy note no longer states an outcome the FAA has not published.
- Five unused dependencies removed.
- A page that fails to prerender now fails the build, and the prerender
  preview server binds to 127.0.0.1. With `failOnError` off, a build on which
  every page failed produced no HTML and exited 0.
- Accessibility: zero-count severity chips and the runway occupant label meet
  4.5:1 contrast, links on the about page are underlined, and the live page
  no longer raises a hydration error on load.
- The about page states the registry's airport count and links this
  repository.
- The suite holds 332 tests.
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
