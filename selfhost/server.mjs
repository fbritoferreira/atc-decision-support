// Serves the built site and the two data proxies from one Node process, for
// running the software on a machine of your own instead of Cloudflare Pages.
//
// The proxies are not rewritten here. The Dockerfile bundles the same two
// files the hosted site runs (functions/api/adsb and functions/api/wx) and
// this file gives them the three things they expect from the platform: a
// request, a list of path segments, and a cache.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { onRequest as adsb } from "./adsb.mjs";
import { onRequest as wx } from "./wx.mjs";

const PUBLIC = resolve(import.meta.dirname, "public");
const PORT = Number(process.env.PORT ?? 8080);

// ponytail: an in-memory map with no eviction. Keys are upstream URLs, one per
// airport and feed, so it stays at a few dozen entries. Evict by age if this
// ever serves arbitrary coordinates to the public.
const store = new Map();
globalThis.caches = {
  default: {
    match: async (req) => store.get(req.url)?.clone(),
    put: async (req, res) => void store.set(req.url, res),
  },
};

const API = { "/api/adsb/": adsb, "/api/wx/": wx };

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".csv": "text/csv; charset=utf-8",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const file = async (path) => {
  // Resolve inside PUBLIC or not at all: "/../server.mjs" must not be served.
  const full = resolve(join(PUBLIC, path));
  if (full !== PUBLIC && !full.startsWith(PUBLIC + sep)) return null;
  try {
    return { body: await readFile(full), type: TYPES[extname(full)] ?? "application/octet-stream" };
  } catch {
    return null;
  }
};

const staticFile = async (pathname) => {
  const path = decodeURIComponent(pathname);
  if (extname(path)) return file(path);
  return (await file(join(path, "index.html"))) ?? (await file(`${path}.html`));
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname === "/healthz") return res.writeHead(200).end("ok");

    const prefix = Object.keys(API).find((p) => url.pathname.startsWith(p));
    if (prefix) {
      if (req.method !== "GET") return res.writeHead(405).end();
      const out = await API[prefix]({
        request: new Request(url),
        params: { path: url.pathname.slice(prefix.length).split("/").filter(Boolean) },
        waitUntil: (p) => void p.catch(() => {}),
        env: {},
      });
      res.writeHead(out.status, Object.fromEntries(out.headers));
      return res.end(Buffer.from(await out.arrayBuffer()));
    }

    const found = await staticFile(url.pathname);
    if (found) return res.writeHead(200, { "content-type": found.type }).end(found.body);
    const notFound = await file("/404.html");
    res.writeHead(404, { "content-type": TYPES[".html"] }).end(notFound?.body ?? "not found");
  } catch (err) {
    console.error(err);
    res.writeHead(500).end("error");
  }
}).listen(PORT, () => console.log(`atc-decision-support listening on :${PORT}`));
