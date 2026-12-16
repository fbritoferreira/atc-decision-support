// Fetches the ground layout of every airport in the registry from
// OpenStreetMap and writes one small file per airport under
// public/airport-maps. Run by hand when the registry gains an airport:
//
//   ./node_modules/.bin/tsx scripts/fetch-airport-maps.mjs [ICAO ...] [ICAO:lat,lon ...]
//
// Only shapes are kept (taxiway centrelines, apron and terminal outlines),
// already projected to nautical miles east and south of the airport reference
// point, the frame the scope draws traffic in. Runways are not taken from
// here: the scope draws them from the surveyed end coordinates the detectors
// use, so the picture and the logic cannot disagree.
//
// The data is (c) OpenStreetMap contributors, Open Database License 1.0, and
// each file says so. The scope shows the credit whenever a map is drawn.
import { writeFileSync } from "node:fs";
import { AIRPORTS, latLonToLocalNm } from "../src/sim/airports.ts";

const RADIUS_M = 9000;
const KINDS = ["taxiway", "apron", "terminal"];
const only = process.argv.slice(2);
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

// A field outside the registry (a replay site) is given as ICAO:lat,lon.
const extra = only
  .filter((a) => a.includes(":"))
  .map((a) => {
    const [icao, ll] = a.split(":");
    const [lat, lon] = ll.split(",").map(Number);
    return { icao, arp: { lat, lon } };
  });

for (const apt of [...Object.values(AIRPORTS), ...extra]) {
  if (only.length && !only.includes(apt.icao) && !extra.includes(apt)) continue;
  const query = `[out:json][timeout:90];way[aeroway~"^(${KINDS.join("|")})$"](around:${RADIUS_M},${apt.arp.lat},${apt.arp.lon});out geom;`;
  // The public Overpass servers shed load with 502s, 504s and, under a rate
  // limit, a 200 carrying an XML error page; try each in turn, twice.
  let elements;
  for (const host of [...ENDPOINTS, ...ENDPOINTS]) {
    const res = await fetch(host, {
      method: "POST",
      headers: { "User-Agent": "airport-map-fetch/1.0", "Content-Type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(query)}`,
    }).catch(() => undefined);
    const text = res?.ok ? await res.text() : "";
    if (text.startsWith("{")) {
      elements = JSON.parse(text).elements;
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  if (!elements) {
    console.error(`${apt.icao}: every endpoint refused, skipped`);
    continue;
  }
  const out = {
    source: "OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright",
    fetched: new Date().toISOString().slice(0, 10),
    taxiway: [],
    apron: [],
    terminal: [],
  };
  for (const el of elements) {
    const kind = el.tags?.aeroway;
    if (!out[kind] || !el.geometry) continue;
    // Flat [x, y, x, y, ...] in NM, three decimals: about six feet.
    out[kind].push(
      el.geometry.flatMap((p) => {
        const { x, y } = latLonToLocalNm(p.lat, p.lon, apt.arp);
        return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
      }),
    );
  }
  const json = JSON.stringify(out);
  writeFileSync(new URL(`../public/airport-maps/${apt.icao}.json`, import.meta.url), json);
  console.log(`${apt.icao}: ${KINDS.map((k) => `${out[k].length} ${k}`).join(", ")}, ${(json.length / 1024).toFixed(0)} KB`);
  await new Promise((r) => setTimeout(r, 3000));
}
