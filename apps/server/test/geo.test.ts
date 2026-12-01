import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { kindOf, landmarkFromOsm, landmarksFromElements, placeFromNominatim, type OsmElement } from "../src/geo/osm";
import { GeoError, USER_AGENT, createGeoService, type GeoService } from "../src/geo/service";

// ---------------------------------------------------------------- stub fetch

type Call = { url: string; init: RequestInit };
type Responder = (url: string, init: RequestInit) => Response | Promise<Response>;
function stubFetch(responders: Responder[]) {
  const calls: Call[] = [];
  let i = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const r = responders[Math.min(i++, responders.length - 1)];
    return r(url, init);
  }) as typeof fetch;
  return { fetchImpl, calls };
}
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const status = (code: number) => () => new Response("busy", { status: code });
const boom = () => () => Promise.reject(Object.assign(new Error("timeout"), { name: "TimeoutError" }));

const NOMINATIM = [
  {
    osm_type: "relation", osm_id: 123, lat: "18.5074", lon: "73.8077", name: "Kothrud", display_name: "Kothrud, Pune City, Pune, Maharashtra, 411038, India",
    type: "suburb", addresstype: "suburb", address: { suburb: "Kothrud", city: "Pune City", state_district: "Pune", state: "Maharashtra" },
    namedetails: { name: "Kothrud", "name:mr": "कोथरूड", "name:hi": "कोथरूड", "name:en": "Kothrud", alt_name: "Kothrood" },
  },
  { osm_type: "node", osm_id: 9, lat: "bad", lon: "x", name: "Broken" },
];
const ELEMENTS: OsmElement[] = [
  { type: "node", id: 1, lat: 18.508, lon: 73.808, tags: { amenity: "place_of_worship", religion: "hindu", name: "Hanuman Mandir", "name:hi": "हनुमान मंदिर" } },
  { type: "way", id: 2, center: { lat: 18.5082, lon: 73.8081 }, tags: { amenity: "place_of_worship", religion: "hindu", name: "Hanuman Mandir" } }, // dup of 1
  { type: "node", id: 3, lat: 18.51, lon: 73.81, tags: { amenity: "place_of_worship", name: "Juma Masjid" } },
  { type: "node", id: 4, lat: 18.506, lon: 73.806, tags: { amenity: "school" } }, // unnamed -> skipped
  { type: "way", id: 5, center: { lat: 18.507, lon: 73.809 }, tags: { man_made: "water_tower", name: "Kothrud Water Tank" } },
  { type: "node", id: 6, lat: 18.5076, lon: 73.8079, tags: { highway: "bus_stop", name: "Karve Putala" } },
  { type: "node", id: 7, lat: 18.9, lon: 73.9, tags: { amenity: "hospital", name: "Far Away Hospital" } }, // outside radius
  { type: "node", id: 8, lat: 18.5075, lon: 73.8078, tags: { natural: "tree", name: "Old Banyan", species: "Ficus benghalensis" } },
  { type: "node", id: 9, lat: 18.5075, lon: 73.8078, tags: { natural: "tree", name: "Mango tree" } }, // tree, not banyan -> skipped
];

function svc(fetchImpl: typeof fetch, extra: Partial<Parameters<typeof createGeoService>[0]> = {}) {
  const sleeps: number[] = [];
  let t = 1_000_000;
  const service = createGeoService({
    fetchImpl,
    cacheFile: null,
    now: () => t,
    sleep: async (ms) => {
      sleeps.push(ms);
      t += ms;
    },
    overpassUrls: ["https://op1.test/api/interpreter", "https://op2.test/api/interpreter", "https://op3.test/api/interpreter"],
    nominatimUrl: "https://nom.test/search",
    seedFile: null,
    ...extra,
  });
  return { service, sleeps, advance: (ms: number) => (t += ms) };
}

// ---------------------------------------------------------------- mapping

describe("OSM mapping", () => {
  it("kinds from tags", () => {
    expect(kindOf({ amenity: "place_of_worship", religion: "muslim" })).toBe("mosque");
    expect(kindOf({ amenity: "place_of_worship", religion: "sikh" })).toBe("gurudwara");
    expect(kindOf({ amenity: "place_of_worship", name: "St. Antony's Church" })).toBe("church");
    expect(kindOf({ amenity: "place_of_worship", name: "Kali Mandir" })).toBe("temple");
    expect(kindOf({ amenity: "clinic" })).toBe("hospital");
    expect(kindOf({ railway: "halt" })).toBe("railway_station");
    expect(kindOf({ natural: "water", water: "pond" })).toBe("pond");
    expect(kindOf({ waterway: "river" })).toBe("river");
    expect(kindOf({ shop: "bakery" })).toBeNull();
    expect(kindOf({ amenity: "place_of_worship", name: "Crematorium" })).toBeNull();
  });
  it("landmark names: local + name:xx + Latin form; native-only names get a Latin en", () => {
    const lm = landmarkFromOsm({ type: "node", id: 77, lat: 9.9, lon: 76.4, tags: { amenity: "place_of_worship", religion: "christian", name: "സെന്റ് മേരീസ് പള്ളി" } })!;
    expect(lm.id).toBe("osm_n77");
    expect(lm.kind).toBe("church");
    expect(lm.name.local).toBe("സെന്റ് മേരീസ് പള്ളി");
    expect(lm.name.en).toMatch(/^[A-Za-z ]+$/);
    expect(lm.instanceAliases).toContain("സെന്റ് മേരീസ് പള്ളി");
  });
  it("elements -> landmarks: dedupe, skip unnamed/far/non-banyan trees, sort by distance", () => {
    const lms = landmarksFromElements(ELEMENTS, { lat: 18.5074, lng: 73.8077 }, 3000);
    expect(lms.map((l) => l.id)).toEqual(["osm_n8", "osm_n6", "osm_n1", "osm_w5", "osm_n3"]);
    expect(lms.find((l) => l.id === "osm_n1")!.name.hi).toBe("हनुमान मंदिर");
    expect(lms.find((l) => l.id === "osm_n8")!.kind).toBe("banyan");
  });
  it("Nominatim item -> place (bad coordinates dropped)", () => {
    const p = placeFromNominatim(NOMINATIM[0])!;
    expect(p).toMatchObject({ id: "osm_r123", name: "Kothrud", lat: 18.5074, lng: 73.8077, type: "suburb", state: "Maharashtra", district: "Pune" });
    expect(p.nameByLang.hi).toBe("कोथरूड");
    expect(p.aliases).toEqual(expect.arrayContaining(["कोथरूड", "Kothrood"]));
    expect(placeFromNominatim(NOMINATIM[1])).toBeNull();
  });
});

// ---------------------------------------------------------------- service

describe("geo service (fetch stubbed)", () => {
  it("search: params, User-Agent, mapping, memory cache", async () => {
    const { fetchImpl, calls } = stubFetch([json(NOMINATIM)]);
    const { service } = svc(fetchImpl);
    const r = await service.search("Kothrud Pune");
    expect(r).toHaveLength(1);
    expect(await service.search("  kothrud   PUNE ")).toEqual(r);
    expect(calls).toHaveLength(1);
    const u = new URL(calls[0].url);
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ q: "Kothrud Pune", format: "jsonv2", countrycodes: "in", addressdetails: "1", limit: "6", "accept-language": "en" });
    expect((calls[0].init.headers as Record<string, string>)["User-Agent"]).toBe(USER_AGENT);
  });
  it("search ranks settlements first, admin areas (taluk/district) last", async () => {
    const mk = (id: number, type: string) => ({ ...NOMINATIM[0], osm_id: id, addresstype: type, type });
    const { fetchImpl } = stubFetch([json([mk(1, "county"), mk(2, "railway"), mk(3, "town")])]);
    const { service } = svc(fetchImpl);
    expect((await service.search("Mannargudi")).map((p) => p.type)).toEqual(["town", "railway", "county"]);
  });
  it("Nominatim throttle: back-to-back searches wait ~1 s", async () => {
    const { fetchImpl } = stubFetch([json(NOMINATIM)]);
    const { service, sleeps } = svc(fetchImpl);
    await service.search("a place");
    await service.search("another place");
    await service.search("third place");
    expect(sleeps).toEqual([1000, 1000]);
  });
  it("Nominatim retries once on 503, then succeeds", async () => {
    const { fetchImpl, calls } = stubFetch([status(503), json(NOMINATIM)]);
    const { service } = svc(fetchImpl);
    expect(await service.search("Mannargudi")).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });
  it("Nominatim down / timing out -> GeoError 503 retryable; bad body -> 502", async () => {
    const down = svc(stubFetch([boom()]).fetchImpl).service;
    await expect(down.search("x y")).rejects.toMatchObject({ status: 503, retryable: true });
    const bad = svc(stubFetch([json({ not: "an array" })]).fetchImpl).service;
    await expect(bad.search("x y")).rejects.toBeInstanceOf(GeoError);
    await expect(bad.search("x y")).rejects.toMatchObject({ status: 502 });
    const notJson = svc(stubFetch([() => new Response("<html>", { status: 200 })]).fetchImpl).service;
    await expect(notJson.search("x y")).rejects.toMatchObject({ status: 502 });
  });
  it("Overpass mirrors raced: 504 and timeout lose to the one that answers", async () => {
    const { fetchImpl, calls } = stubFetch([status(504), boom(), json({ elements: ELEMENTS })]);
    const { service } = svc(fetchImpl);
    const lms = await service.landmarks(18.5074, 73.8077, 3000);
    // 5 named + 1 synthesised (the unnamed school, sparse area: see "adaptive coverage" below).
    expect(lms.filter((l) => !l.synthetic)).toHaveLength(5);
    // Mirrors are raced in parallel (then a wider pass because < 6 landmarks came back).
    expect(calls.slice(0, 3).map((c) => new URL(c.url).host)).toEqual(["op1.test", "op2.test", "op3.test"]);
    expect(calls[0].init.method).toBe("POST");
    expect(String(calls[0].init.body)).toContain("around%3A3000");
  });
  it("Overpass: radius capped at 5000; runtime-error remark counts as failure", async () => {
    const { fetchImpl, calls } = stubFetch([json({ elements: [], remark: "runtime error: Query timed out" }), json({ elements: [] })]);
    const { service } = svc(fetchImpl);
    expect(await service.landmarks(10, 78, 99999)).toEqual([]);
    expect(String(calls[0].init.body)).toContain("around%3A5000");
    expect(String(calls[0].init.body)).toContain("timeout%3A15");
    // 1st pass: core + rest queries x 3 mirrors; empty -> one 6 km pass without op1 (cooling down after its error).
    expect(calls).toHaveLength(10);
    expect(calls.slice(6).every((c) => !c.url.includes("op1") && String(c.init.body).includes("around%3A6000"))).toBe(true);
  });
  it("Overpass: all mirrors fail -> 503 retryable", async () => {
    const { service } = svc(stubFetch([status(429)]).fetchImpl);
    await expect(service.landmarks(10, 78, 1000)).rejects.toMatchObject({ status: 503, retryable: true });
  });
  it("every Overpass mirror down -> degraded Nominatim POI fallback inside the viewbox", async () => {
    const poi = [
      { osm_type: "node", osm_id: 41, lat: "18.508", lon: "73.808", name: "Hanuman Mandir", category: "amenity", type: "place_of_worship", extratags: { religion: "hindu" }, namedetails: { name: "Hanuman Mandir", "name:hi": "हनुमान मंदिर" } },
      { osm_type: "way", osm_id: 42, lat: "18.509", lon: "73.806", name: "Abhinav School", category: "amenity", type: "school", namedetails: { name: "Abhinav School" } },
    ];
    const responder: Responder = (url) => (url.includes("op") ? status(504)() : json(url.includes("q=temple") ? poi : [])());
    const { fetchImpl, calls } = stubFetch([responder]);
    const { service } = svc(fetchImpl);
    const lms = await service.landmarks(18.5074, 73.8077, 3000);
    expect(lms.map((l) => [l.id, l.kind])).toEqual([["osm_n41", "temple"], ["osm_w42", "school"]]);
    expect(lms[0].name.hi).toBe("हनुमान मंदिर");
    expect(service.lastLandmarkSource?.(18.5074, 73.8077, 3000)).toBe("nominatim-fallback");
    const nom = calls.filter((c) => c.url.includes("nom.test")).map((c) => new URL(c.url).searchParams);
    expect(nom.length).toBe(6);
    expect(nom[0].get("bounded")).toBe("1");
    expect(nom[0].get("viewbox")!.split(",")).toHaveLength(4);
  });
  it("sparse area: a second, wider pass when fewer than 6 landmarks come back", async () => {
    const { fetchImpl, calls } = stubFetch([json({ elements: ELEMENTS.slice(0, 1) })]);
    const { service } = svc(fetchImpl);
    await service.landmarks(18.5074, 73.8077);
    const bodies = calls.map((c) => String(c.init.body));
    expect(bodies.some((b) => b.includes("around%3A1500"))).toBe(true);
    expect(bodies.some((b) => b.includes("around%3A3000"))).toBe(true);
  });
  it("slow Overpass: partial Nominatim result first, upgraded to Overpass in the background", async () => {
    const poi = [{ osm_type: "node", osm_id: 41, lat: "18.508", lon: "73.808", name: "Hanuman Mandir", category: "amenity", type: "place_of_worship", namedetails: { name: "Hanuman Mandir" } }];
    const slow: Responder = (url) =>
      url.includes("op") ? new Promise((r) => setTimeout(() => r(json({ elements: ELEMENTS })()), 80)) : json(url.includes("q=temple") ? poi : [])();
    const { fetchImpl } = stubFetch([slow]);
    const { service } = svc(fetchImpl, { fallbackAfterMs: 5 });
    const first = await service.landmarks(18.5074, 73.8077, 3000);
    expect(first.map((l) => l.id)).toEqual(["osm_n41"]);
    expect(service.lastLandmarkSource?.(18.5074, 73.8077, 3000)).toBe("nominatim-fallback");
    await new Promise((r) => setTimeout(r, 300));
    expect((await service.landmarks(18.5074, 73.8077, 3000)).filter((l) => !l.synthetic)).toHaveLength(5);
    expect(service.lastLandmarkSource?.(18.5074, 73.8077, 3000)).toBe("overpass");
  });
  it("file cache survives a restart; stale after 7 days (served + refreshed), gone after 30 days", async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pata-geo-")), "geo-cache.json");
    const a = stubFetch([json({ elements: ELEMENTS })]);
    const one = svc(a.fetchImpl, { cacheFile: file });
    await one.service.landmarks(18.5074, 73.8077, 3000);
    expect(fs.existsSync(file)).toBe(true);
    const b = stubFetch([json({ elements: [] })]);
    const two = svc(b.fetchImpl, { cacheFile: file });
    expect((await two.service.landmarks(18.5074, 73.8077, 3000)).filter((l) => !l.synthetic)).toHaveLength(5);
    expect(b.calls).toHaveLength(0);
    expect(two.service.lastLandmarkInfo?.(18.5074, 73.8077, 3000)).toMatchObject({ source: "overpass", cache: "hit" });
    // 7 days: the stale set is returned at once and refreshed in the background (stale-while-revalidate).
    two.advance(7 * 24 * 3600 * 1000 + 1);
    expect((await two.service.landmarks(18.5074, 73.8077, 3000)).length).toBeGreaterThan(0);
    expect(two.service.lastLandmarkInfo?.(18.5074, 73.8077, 3000)?.cache).toBe("stale");
    expect(b.calls.length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 20));
    expect(await two.service.landmarks(18.5074, 73.8077, 3000)).toEqual([]);
    // 30 days: too old to serve.
    const c = stubFetch([json({ elements: [] })]);
    const three = svc(c.fetchImpl, { cacheFile: file });
    three.advance(38 * 24 * 3600 * 1000); // > 30 days after the refresh written at +7 days
    expect(await three.service.landmarks(18.5074, 73.8077, 3000)).toEqual([]);
    expect(three.service.lastLandmarkInfo?.(18.5074, 73.8077, 3000)?.cache).toBe("miss");
  });
  it("nearest hospital within 25 km, or null", async () => {
    const els: OsmElement[] = [
      { type: "node", id: 1, lat: 10.1, lon: 78.1, tags: { amenity: "hospital", name: "District Hospital" } },
      { type: "node", id: 2, lat: 10.01, lon: 78.01, tags: { amenity: "hospital", name: "PHC Kallikudi" } },
    ];
    const { service } = svc(stubFetch([json({ elements: els })]).fetchImpl);
    const r = await service.nearest("hospital", 10, 78);
    expect(r.landmark?.id).toBe("osm_n2");
    expect(r.distanceKm).toBeGreaterThan(1);
    const none = svc(stubFetch([json({ elements: [] })]).fetchImpl).service;
    expect(await none.nearest("hospital", 10, 78)).toEqual({ landmark: null, distanceKm: null });
  });
});

// ---------------------------------------------------------------- routes

let server: Server;
let base = "";
let fakeGeo: GeoService & { lastRadius?: number; fail?: GeoError | null };

beforeAll(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pata-"));
  fakeGeo = {
    fail: null,
    async search(q) {
      if (fakeGeo.fail) throw fakeGeo.fail;
      return q === "nothing here" ? [] : [placeFromNominatim(NOMINATIM[0])!];
    },
    async landmarks(lat, lng, r) {
      if (fakeGeo.fail) throw fakeGeo.fail;
      fakeGeo.lastRadius = r;
      return landmarksFromElements(ELEMENTS, { lat, lng }, r);
    },
    async nearest() {
      return { landmark: null, distanceKm: null };
    },
    status: () => ({ liveEnabled: true, nominatimUrl: "x", overpassUrls: ["y"], cacheEntries: 0 }),
  };
  server = createApp(undefined, { geo: fakeGeo }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("geo routes", () => {
  it("search / validation / errors", async () => {
    const ok = await fetch(`${base}/api/geo/search?q=Kothrud%20Pune`);
    expect(ok.status).toBe(200);
    expect((await ok.json())[0].name).toBe("Kothrud");
    expect((await fetch(`${base}/api/geo/search`)).status).toBe(400);
    fakeGeo.fail = new GeoError(503, "upstream busy (429)", true);
    const r = await fetch(`${base}/api/geo/search?q=Kothrud`);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "upstream busy (429)", retryable: true });
    fakeGeo.fail = null;
  });
  it("landmarks: default radius 1500, capped at 5000; bad lat 400", async () => {
    await fetch(`${base}/api/geo/landmarks?lat=18.5074&lng=73.8077`);
    expect(fakeGeo.lastRadius).toBe(1500);
    const r = await fetch(`${base}/api/geo/landmarks?lat=18.5074&lng=73.8077&radius=9000`);
    expect(fakeGeo.lastRadius).toBe(5000);
    expect((await r.json())[0]).toMatchObject({ id: "osm_n8", kind: "banyan" });
    expect((await fetch(`${base}/api/geo/landmarks?lat=abc&lng=1`)).status).toBe(400);
  });
  it("nearest + status", async () => {
    expect(await (await fetch(`${base}/api/geo/nearest?kind=hospital&lat=10&lng=78`)).json()).toEqual({ landmark: null, distanceKm: null });
    expect((await fetch(`${base}/api/geo/nearest?kind=zoo&lat=10&lng=78`)).status).toBe(400);
    expect((await (await fetch(`${base}/api/geo/status`)).json()).liveEnabled).toBe(true);
  });
  it("config is unchanged (live mode is always available; see /api/geo/status)", async () => {
    expect(await (await fetch(`${base}/api/config`)).json()).toEqual({ wisprEnabled: false, llmEnabled: false });
  });
});
