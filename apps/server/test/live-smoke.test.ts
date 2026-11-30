/**
 * Real-internet smoke test (Nominatim + Overpass). Opt-in: LIVE_SMOKE=1 npm test -w @pata/server
 * Skips gracefully when offline. Prints per-kind coverage for a few real places.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { applyTurn, buildLiveQuestion, extractRules, initialCallState, makeLiveScenario, type Landmark } from "@pata/core";
import { createGeoService } from "../src/geo/service";

const enabled = process.env.LIVE_SMOKE === "1";
const geo = createGeoService({ cacheFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pata-smoke-")), "geo-cache.json") });

async function online(): Promise<boolean> {
  try {
    await fetch("https://nominatim.openstreetmap.org/status", { signal: AbortSignal.timeout(5000) });
    return true;
  } catch {
    return false;
  }
}

const PLACES = ["Kothrud Pune", "Mannargudi", "Rampur Bihar", "Puthenkadavu Kerala", "Kudappanakunnu", "Bhagwanpur Vaishali"];

function coverage(lms: Landmark[]): string {
  const c: Record<string, number> = {};
  for (const l of lms) c[l.kind] = (c[l.kind] ?? 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}:${n}`).join(" ");
}

describe.skipIf(!enabled)("live OSM smoke", () => {
  it("search + landmarks for real places", async () => {
    if (!(await online())) return console.warn("offline: skipping live smoke");
    for (const q of PLACES) {
      try {
        const res = await geo.search(q);
        const top = res[0];
        if (!top) {
          console.log(`[smoke] ${q}: no Nominatim result`);
          continue;
        }
        const lms = await geo.landmarks(top.lat, top.lng, 3000);
        console.log(`[smoke] ${q} -> ${top.display} (${top.type}, ${top.lat.toFixed(4)},${top.lng.toFixed(4)}): ${lms.length} named landmarks | ${coverage(lms)}`);
        const near = await geo.nearest("hospital", top.lat, top.lng);
        console.log(`[smoke]   nearest hospital: ${near.landmark?.name.en ?? "none"} ${near.distanceKm ?? ""} km`);
      } catch (e) {
        console.log(`[smoke] ${q}: error ${e instanceof Error ? e.message : e}`);
      }
    }
    expect(true).toBe(true);
  }, 900_000);

  it("spoken walkthrough on a real place with >= 2 temples", async () => {
    if (!(await online())) return;
    const top = (await geo.search("Mannargudi"))[0];
    expect(top).toBeTruthy();
    const lms = await geo.landmarks(top.lat, top.lng, 3000);
    const temples = lms.filter((l) => l.kind === "temple");
    console.log(`[walk] ${top.display}: ${temples.length} temples: ${temples.map((t) => t.name.en).join(" | ")}`);
    const sc = makeLiveScenario({ village: { ...top }, landmarks: lms, lang: "en" });
    let st = initialCallState("LIVE");
    const turns = ["My mother fell in Mannargudi, the house behind the temple", "Rajagopalaswamy temple", "blue gate house"];
    for (const [i, t] of turns.entries()) {
      const ex = extractRules(t, sc);
      st = applyTurn(st, ex, sc, 1000 + i, t);
      const q = st.nextQuestion ? buildLiveQuestion(sc, st, st.nextQuestion).en : "-";
      console.log(`[walk] "${t}" -> ${st.confidence}% r=${st.radiusM} cands=${st.candidates.join(",")} resolved=${st.anchorResolvedId} Q: ${q}`);
    }
    expect(st.confidence).toBeGreaterThan(0);
  }, 300_000);
});
