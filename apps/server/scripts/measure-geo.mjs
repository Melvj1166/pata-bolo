#!/usr/bin/env node
/**
 * Real-internet measurement of live-mode geo coverage (Nominatim + Overpass).
 * Prints a markdown table: search top hit (and whether it is in the expected
 * district/state), landmark counts by kind, cold/warm latency, which source served,
 * nearest hospital. Skips gracefully when offline.
 *
 *   npm run build -w @pata/core && npm run build -w @pata/server
 *   node apps/server/scripts/measure-geo.mjs [filter]
 *
 * Uses the production configuration (mirrors raced, seed fallback, 6 s fallback
 * deadline) with an empty temporary cache, so every first lookup is cold.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { createGeoService } = require(path.join(here, "../dist/geo/service.js"));

const PLACES = [
  // city localities
  { group: "city", query: "Indiranagar, Bengaluru", expect: "Karnataka" },
  { group: "city", query: "Mylapore Chennai", expect: "Chennai" },
  { group: "city", query: "Gomti Nagar Lucknow", expect: "Lucknow" },
  // small towns
  { group: "town", query: "Mannargudi", expect: "Tamil Nadu" },
  { group: "town", query: "Bhagwanpur Vaishali", expect: "Vaishali" },
  { group: "town", query: "Pushkar", expect: "Rajasthan" },
  // villages
  { group: "village", query: "Rampur, Vaishali, Bihar", expect: "Vaishali" },
  { group: "village", query: "Piprahwa", expect: "Uttar Pradesh" },
  { group: "village", query: "Rohet, Pali", expect: "Rajasthan" },
  { group: "village", query: "Raghurajpur, Puri", expect: "Odisha" },
  { group: "village", query: "Kanadukathan", expect: "Tamil Nadu" },
  { group: "village", query: "Kumbalangi", expect: "Kerala" },
];

async function online() {
  try {
    await fetch("https://nominatim.openstreetmap.org/status", { signal: AbortSignal.timeout(6000) });
    return true;
  } catch {
    return false;
  }
}

if (!(await online())) {
  console.log("offline: skipping the real-internet measurement");
  process.exit(0);
}

const filter = process.argv[2]?.toLowerCase();
const cacheFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pata-measure-")), "geo-cache.json");
const geo = createGeoService({ cacheFile });
const rows = [];
const short = (k) => ({ temple: "tmp", mosque: "msq", church: "chu", gurudwara: "gur", school: "sch", college: "col", hospital: "hosp", pharmacy: "phar", bank: "bank", atm: "atm", post_office: "post", police: "pol", market: "mkt", railway_station: "rail", fuel_station: "fuel", bus_stand: "bus", water_tank: "tank", pond: "pond", well: "well", bridge: "brg", river: "riv", park: "park", community_centre: "comm", townhall: "panch", cinema: "cin", ferry: "ferry", banyan: "tree", locality: "loc", road: "road" })[k] ?? k;

for (const p of PLACES) {
  if (filter && !p.query.toLowerCase().includes(filter)) continue;
  const row = { ...p };
  try {
    const t0 = Date.now();
    const res = await geo.search(p.query);
    row.searchMs = Date.now() - t0;
    const top = res[0];
    row.top = top ? `${top.display.split(",").slice(0, 3).join(",")} [${top.type}]` : "none";
    row.ok = top ? top.display.includes(p.expect) : false;
    if (top) {
      const t1 = Date.now();
      let lms = [];
      try {
        lms = await geo.landmarks(top.lat, top.lng);
        const info = geo.lastLandmarkInfo(top.lat, top.lng);
        row.src = `${info?.source}${info?.partial ? " (partial)" : ""}`;
      } catch (e) {
        row.src = `error: ${e.message.slice(0, 60)}`;
      }
      row.coldMs = Date.now() - t1;
      const t2 = Date.now();
      try {
        await geo.landmarks(top.lat, top.lng);
      } catch {
        // counted below
      }
      row.warmMs = Date.now() - t2;
      const kinds = {};
      for (const l of lms) {
        const k = short(l.kind) + (l.synthetic ? "*" : "");
        kinds[k] = (kinds[k] ?? 0) + 1;
      }
      row.count = lms.length;
      row.named = lms.filter((l) => !l.synthetic && l.kind !== "locality" && l.kind !== "road").length;
      row.kinds = Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ");
      try {
        const n = await geo.nearest("hospital", top.lat, top.lng);
        row.hospital = n.landmark ? `${n.landmark.name.en} (${n.distanceKm} km)` : "none";
      } catch (e) {
        row.hospital = `error`;
      }
    }
  } catch (e) {
    row.top = `error: ${e.message.slice(0, 60)}`;
  }
  rows.push(row);
  console.error(JSON.stringify(row));
}

console.log("| Place (query) | Search top hit | Correct? | Landmarks (named core / total) | By kind | Cold | Warm | Source | Nearest hospital |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (const r of rows) {
  const s = (ms) => (ms === undefined ? "-" : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);
  console.log(`| ${r.group}: ${r.query} | ${r.top} | ${r.ok ? "yes" : "NO"} | ${r.named ?? "-"} / ${r.count ?? "-"} | ${r.kinds ?? "-"} | ${s(r.coldMs)} | ${s(r.warmMs)} | ${r.src ?? "-"} | ${r.hospital ?? "-"} |`);
}
process.exit(0); // do not wait for background upgrades
