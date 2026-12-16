import { proxyWithCache } from "../_cached-proxy";

// ADS-B positions move fast but the app polls every 20 s (LIVE_POLL_MS in
// live-store.ts), so the edge cache exists to collapse every viewer of an
// airport onto roughly one upstream request per poll interval.
//
// The TTL was 15 s, which is shorter than the poll interval, and that defeats
// the purpose: a copy fetched at t=0 is already expired when the next poll
// arrives at t=20, so EVERY poll went upstream and the cache collapsed
// concurrent viewers only. 25 s is longer than one poll and shorter than two,
// so alternate polls are served from cache and upstream load halves. That
// matters because adsb.lol rate-limits Cloudflare's shared egress ranges and
// the airplanes.live fallback is blocked by policy, so every avoidable
// upstream request is a chance to be refused with nothing to fall back to.
//
// The cost is a picture up to 25 s old rather than 15 s. At 150 kt that is
// about one nautical mile of extra position error, and the surface now states
// the age it is showing rather than timing from the HTTP response.
//
// Fallback: adsb.lol soft-throttles by source IP with HTTP 200 and an empty
// ac[] rather than an error. An empty bubble within 40 NM of a registry
// airport is not a plausible sky, so an ok-but-empty response falls through
// to airplanes.live, whose /v2/point API returns the same readsb record
// shape (dst included). The cache layer sits in front of both, so fallback
// traffic stays within one upstream request per freshness window.
//
// STATE OF THE FALLBACK, measured 2026-08-28: airplanes.live now refuses this
// client outright, 403 from every address and User-Agent tried, with the body
// "Please contact us at contact@airplanes.live. Your email MUST include any
// links, a description of the project, and any information you deem
// appropriate." That is an access policy, not a throttle, so the fallback
// currently converts one failure into two rather than rescuing anything. It is
// kept wired because the block lifts with an email rather than a code change,
// and because removing it would quietly drop the redundancy the design assumes.
// Until that email is sent and answered, live mode is single-homed on adsb.lol
// and the papers' data-access argument has one more concrete instance: two of
// the three public feeds this project can reach now gate on identity.
// adsb.fi serves the same readsb records as the primary under "aircraft",
// where the primary says "ac". Until 2026-12-16 this file read "ac" from it,
// found nothing every time, and so never used the third source it had wired
// in: the fallback was dead from the day it was added, and the display
// reported "no upstream returned traffic" while one upstream was returning
// it. Measured that day from an ordinary address: 89 aircraft around Kennedy
// under "aircraft", none under "ac".
const asAc = async (res: Response, source: string): Promise<Response | null> => {
  const body = (await res.clone().json().catch(() => null)) as { ac?: unknown[]; aircraft?: unknown[] } | null;
  const ac = body?.ac ?? body?.aircraft ?? [];
  if (ac.length === 0) return null;
  const out = new Response(JSON.stringify({ ac }), res);
  out.headers.set("content-type", "application/json");
  out.headers.set("x-traffic-source", source);
  return out;
};

const M_TO_FT = 3.28084;
const MS_TO_KT = 1.943844;

// OpenSky answers with positional arrays in SI units and no aircraft type or
// registration. This turns one into the record the display reads. What it
// cannot supply stays absent: a picture from this source has no types, so
// every aircraft gets the default wake class.
const openSky = async (lat: number, lon: number, distNm: number, waitUntil: (p: Promise<unknown>) => void) => {
  const dLat = distNm / 60;
  const dLon = distNm / (60 * Math.cos((lat * Math.PI) / 180));
  const res = await proxyWithCache(
    `https://opensky-network.org/api/states/all?lamin=${(lat - dLat).toFixed(4)}&lomin=${(lon - dLon).toFixed(4)}&lamax=${(lat + dLat).toFixed(4)}&lomax=${(lon + dLon).toFixed(4)}`,
    25,
    waitUntil,
  );
  if (!res.ok) return { res, out: null };
  const body = (await res.clone().json().catch(() => null)) as { time?: number; states?: unknown[][] | null } | null;
  const ac = (body?.states ?? []).flatMap((s) => {
    const [hex, callsign, , timePos, , lo, la, baroM, onGround, velMs, track, , , , squawk] = s as [
      string, string | null, unknown, number | null, unknown, number | null, number | null, number | null, boolean,
      number | null, number | null, unknown, unknown, unknown, string | null,
    ];
    if (la === null || lo === null) return [];
    const dst = Math.hypot((la - lat) * 60, (lo - lon) * 60 * Math.cos((lat * Math.PI) / 180));
    if (dst > distNm) return [];
    return [{
      hex,
      flight: callsign ?? undefined,
      lat: la,
      lon: lo,
      alt_baro: onGround ? "ground" : baroM === null ? undefined : Math.round(baroM * M_TO_FT),
      gs: velMs === null ? undefined : Math.round(velMs * MS_TO_KT * 10) / 10,
      track: track ?? undefined,
      squawk: squawk ?? undefined,
      dst,
      seen_pos: body?.time && timePos ? body.time - timePos : undefined,
    }];
  });
  if (ac.length === 0) return { res, out: null };
  const out = new Response(JSON.stringify({ ac }), res);
  out.headers.set("content-type", "application/json");
  out.headers.set("x-traffic-source", "opensky");
  return { res, out };
};

export const onRequest: PagesFunction = async (context) => {
  const { params, request, waitUntil } = context;
  const segments = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
  const url = new URL(request.url);
  const path = `/${segments.join("/")}`;

  // Alternatives, tested from an ordinary address on 2026-09-01 while the
  // deployment was getting 429 from the primary and 403 from the fallback:
  //
  //   opendata.adsb.fi  200, 19.4 kB, and it takes the same
  //                     /v2/lat/{lat}/lon/{lon}/dist/{nm} path this file already
  //                     builds, so it would drop in as a third source.
  //   opensky-network   200, 9.3 kB anonymous, but a different schema and a
  //                     documented anonymous rate limit.
  //
  // adsb.fi is now wired in as a third source, below. OpenSky is not: its
  // schema differs and adapting it is a larger change than a fallback should
  // be.
  //
  // The honest caveat. Neither was tested from the deployment, which is the
  // only measurement that decides anything and the one this project cannot
  // make without shipping: the primary answers 200 from a laptop and 429 from
  // here, so a source working from a laptop says nothing about the egress it
  // would be called from. Adding it is therefore a bet rather than a fix, and
  // it is a cheap one, because a third source cannot make the current state
  // worse: today both existing upstreams refuse and the display shows an empty
  // scope.
  // ?source=adsbfi or ?source=opensky asks one fallback alone. A source that
  // answers a laptop can refuse this deployment's address, so the only way to
  // know what each does from here is to ask it from here.
  const only = url.searchParams.get("source");
  url.searchParams.delete("source");
  const point = path.match(/\/v2\/lat\/([-\d.]+)\/lon\/([-\d.]+)\/dist\/([\d.]+)/);
  if (only && point) {
    if (only === "adsbfi") {
      const r = await proxyWithCache(`https://opendata.adsb.fi/api${path}`, 25, waitUntil);
      return (r.ok && (await asAc(r, "adsb.fi"))) || new Response(JSON.stringify({ error: `adsb.fi ${r.status}` }), { status: 502 });
    }
    if (only === "opensky") {
      const { res, out } = await openSky(Number(point[1]), Number(point[2]), Number(point[3]), waitUntil);
      return out ?? new Response(JSON.stringify({ error: `opensky ${res.status}` }), { status: 502 });
    }
  }

  const tried: string[] = [];

  const primary = await proxyWithCache(`https://api.adsb.lol${path}${url.search}`, 25, waitUntil);
  let primaryOutcome = `adsb.lol ${primary.status}`;
  if (primary.ok) {
    const body = (await primary.clone().json().catch(() => null)) as { ac?: unknown[] } | null;
    const contacts = body ? (body.ac ?? []).length : -1;
    if (contacts > 0) return primary;
    // 200 with an empty ac[] is adsb.lol's soft throttle, and it is a
    // different fault from a refusal even though both end up here. Carrying
    // the distinction into the error is the whole reason this string exists:
    // when live mode broke, the response said "upstream 403" and could not say
    // which of the two feeds, or whether the first had refused or merely
    // returned an empty sky.
    primaryOutcome = contacts === 0 ? "adsb.lol 200 empty" : "adsb.lol 200 unparseable";
  }

  const m = path.match(/\/v2\/lat\/([-\d.]+)\/lon\/([-\d.]+)\/dist\/([\d.]+)/);
  if (!m) return primary;
  const [, lat, lon, dist] = m;
  const fallback = await proxyWithCache(
    `https://api.airplanes.live/v2/point/${lat}/${lon}/${dist}`,
    25,
    waitUntil,
  );
  if (fallback.ok) return fallback;

  // Third source, same path shape as the primary, so no translation is needed.
  // The path was wrong as well as the field: adsb.fi serves under /api.
  const third = await proxyWithCache(
    `https://opendata.adsb.fi/api${path}${url.search}`,
    25,
    waitUntil,
  );
  if (third.ok) {
    // Same emptiness distinction the primary gets: a 200 with no aircraft is
    // not traffic, and returning it here would report a quiet sky as a
    // successful third-source read.
    const out = await asAc(third, "adsb.fi");
    if (out) return out;
  }

  // Fourth source. Different schema, no aircraft types, anonymous allowance.
  const fourth = await openSky(Number(lat), Number(lon), Number(dist), waitUntil);
  if (fourth.out) return fourth.out;

  // The primary answered, and the only reason we are here is that its sky was
  // empty and the fallback could not second-guess it. An empty sky is an
  // answer. Returning an error instead turned the normal state of a quiet
  // field into "feed error: ADS-B upstream 403" on the display: the client
  // throws on any non-ok status, so Poznan or Porto at three in the morning,
  // where nothing within 40 NM is entirely ordinary, reported a broken feed
  // rather than an empty one. That is a fabricated failure, which is the same
  // fault as a fabricated alert and worse for trust, because it is the state a
  // reviewer opening a quiet airport is most likely to meet.
  //
  // The soft-throttle reading is kept, but as a header rather than as an
  // error, so the distinction survives for anyone looking without the display
  // asserting a fault that may not exist.
  if (primary.ok) {
    const out = new Response(primary.body, primary);
    out.headers.set("x-fallback-tried", `airplanes.live ${fallback.status}`);
    out.headers.set("x-primary-outcome", primaryOutcome);
    return out;
  }

  return new Response(
    JSON.stringify({
      error: "no upstream returned traffic",
      tried: [
        ...tried,
        primaryOutcome,
        `airplanes.live ${fallback.status}`,
        `adsb.fi ${third.status}`,
        `opensky ${fourth.res.status}`,
      ],
    }),
    { status: fallback.status, headers: { "content-type": "application/json" } },
  );
};
