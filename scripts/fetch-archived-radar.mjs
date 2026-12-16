#!/usr/bin/env node
// Cuts the archived national radar mosaic to the square around one airport,
// for the rain-radar layer of a recorded replay.
//
// Source: Iowa State University's Iowa Environmental Mesonet, which keeps the
// NEXRAD base-reflectivity composite ("n0q") as one PNG every five minutes at
//   https://mesonet.agron.iastate.edu/archive/data/YYYY/MM/DD/GIS/uscomp/n0q_YYYYMMDDHHMM.png
// The time is in the file name, so which scan this is does not rest on a
// request parameter being honoured. The grid is 0.005 degrees a pixel from
// 126 W, 50 N (the .wld file beside each image).
//
// Usage (tsx, as for the other scripts that import the registry):
//   tsx scripts/fetch-archived-radar.mjs KLGA 202505060435 lga-2025-05-06
import { writeFileSync } from "node:fs";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { AIRPORTS } from "../src/sim/airports.ts";

// The mosaic is an 8-bit palette PNG, not interlaced. Reading that one kind
// by hand keeps an image library out of the dependencies.
const readPalettePng = (buf, lastRow) => {
  let at = 8;
  let width, height, palette;
  const idat = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString("latin1", at + 4, at + 8);
    const body = buf.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 3 || body[12] !== 0) throw new Error("not an 8-bit palette PNG without interlace");
    } else if (type === "PLTE") palette = body;
    else if (type === "IDAT") idat.push(body);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width + 1;
  // Undo the per-row filters down to the last row wanted; one byte a pixel.
  for (let y = 0; y <= Math.min(lastRow, height - 1); y++) {
    const row = y * stride;
    const filter = raw[row];
    for (let x = 1; x <= width; x++) {
      const a = x > 1 ? raw[row + x - 1] : 0;
      const b = y > 0 ? raw[row - stride + x] : 0;
      const c = x > 1 && y > 0 ? raw[row - stride + x - 1] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      raw[row + x] = (raw[row + x] + add) & 255;
    }
  }
  return { index: (x, y) => raw[y * stride + 1 + x], palette };
};

const chunk = (type, body) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, tail]);
};

const writeRgbaPng = (rgba, width, height) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

const [icao, stamp, name] = process.argv.slice(2);
const apt = AIRPORTS[icao];
if (!apt || !/^\d{12}$/.test(stamp) || !name) throw new Error("usage: fetch-archived-radar.mjs ICAO YYYYMMDDHHMM name");

// The same square the live layer asks NOAA for at its widest.
const HALF_NM = 40;
const DEG = 0.005;
const dLat = HALF_NM / 60;
const dLon = HALF_NM / (60 * Math.cos((apt.arp.lat * Math.PI) / 180));
const left = Math.round((apt.arp.lon - dLon + 126) / DEG);
const top = Math.round((50 - (apt.arp.lat + dLat)) / DEG);
const width = Math.round((2 * dLon) / DEG);
const height = Math.round((2 * dLat) / DEG);

const url = `https://mesonet.agron.iastate.edu/archive/data/${stamp.slice(0, 4)}/${stamp.slice(4, 6)}/${stamp.slice(6, 8)}/GIS/uscomp/n0q_${stamp}.png`;
const res = await fetch(url);
if (!res.ok) throw new Error(`${url}: ${res.status}`);
const png = readPalettePng(Buffer.from(await res.arrayBuffer()), top + height);
// Black is "no echo" in this palette. It becomes transparent, so the scope
// shows through wherever the radar saw nothing.
const data = Buffer.alloc(width * height * 4);
let echo = 0;
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const p = png.index(left + x, top + y) * 3;
    const [r, g, b] = [png.palette[p], png.palette[p + 1], png.palette[p + 2]];
    if (r === 0 && g === 0 && b === 0) continue;
    data.set([r, g, b, 255], (y * width + x) * 4);
    echo++;
  }
}
const out = `public/replays/${name}-radar.png`;
writeFileSync(out, writeRgbaPng(data, width, height));
console.log(`${out}: ${width}x${height}, ${((100 * echo) / (width * height)).toFixed(1)}% of cells with an echo`);
