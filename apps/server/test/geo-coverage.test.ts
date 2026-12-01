import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { hospitalRank, landmarksFromElements, type OsmElement } from "../src/geo/osm";
import { createGeoService, parsePlaceQuery, searchVariants, stripSuffixWords, type GeoServiceOptions } from "../src/geo/service";

// Mocked tests for the coverage/robustness layer: adaptive widening, neighbouring
// settlements, roads, synthesised names, mirror cooldown, in-flight dedupe, split
// queries, stale-while-revalidate, the bundled seed, search variants, nearest hospital.

type Call = { url: string; body: string };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const C = { lat: 25.9, lng: 85.2 };
const off = (dLatM: number, dLngM: number) => ({ lat: C.lat + dLatM / 111320, lon: C.lng + dLngM / (111320 * Math.cos((C.lat * Math.PI) / 180)) });

type Handler = (q: { url: string; body: string; kind: "core" | "rest" | "nearest" | "nominatim"; radius: number; unnamed: boolean; params: URLSearchParams }) => Response | Promise<Response>;
function routed(handler: Handler) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const body = init.body ? new URLSearchParams(String(init.body)).get("data") ?? "" : "";
    calls.push({ url, body });
    const kind = url.includes("nom.test") ? "nominatim" : body.includes("out center tags 300") ? "nearest" : body.includes('"place"~') ? "rest" : "core";
    const radius = Number(/around:(\d+)/.exec(body)?.[1] ?? 0);
    const unnamed = kind === "core" && !/place_of_worship\|school\)\$"\]\["name"\]/.test(body);
    return handler({ url, body, kind, radius, unnamed, params: new URL(url).searchParams });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function svc(fetchImpl: typeof fetch, extra: Partial<GeoServiceOptions> = {}) {
  let t = 1_000_000;
  const service = createGeoService({
    fetchImpl,
    cacheFile: null,
    seedFile: null,
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
    overpassUrls: ["https://op1.test/api/interpreter", "https://op2.test/api/interpreter"],
    nominatimUrl: "https://nom.test/search",
    ...extra,
  });
  return { service, advance: (ms: number) => (t += ms) };
}

let nid = 100;
const node = (tags: Record<string, string>, dLatM: number, dLngM: number): OsmElement => ({ type: "node", id: nid++, ...off(dLatM, dLngM), tags });
const temple = (name: string, dLat: number, dLng: number) => node({ amenity: "place_of_worship", religion: "hindu", name }, dLat, dLng);
const school = (name: string, dLat: number, dLng: number) => node({ amenity: "school", name }, dLat, dLng);
const els = (elements: OsmElement[]) => json({ elements });
const ROAD_A: OsmElement = { type: "way", id: 9001, tags: { highway: "secondary", name: "Lalganj Road" }, geometry: [off(-200, -800), off(-200, 0)] };
const ROAD_B: OsmElement = { type: "way", id: 9002, tags: { highway: "secondary", name: "Lalganj Road" }, geometry: [off(-200, 0), off(-200, 900)] };
const NH: OsmElement = { type: "way", id: 9003, tags: { highway: "trunk", ref: "NH 22" }, geometry: [off(600, -1000), off(600, 1000)] };

// ---------------------------------------------------------------- adaptive coverage

describe("adaptive coverage", () => {
  it("sparse first pass -> 3 km pass (unnamed worship/schools/tanks requested); stops once >= 6 named", async () => {
    const { fetchImpl, calls } = routed(({ kind, radius }) => {
      if (kind === "core" && radius === 1500) return els([temple("Shiv Mandir", 100, 100), school("Primary School Rampur", -150, 50)]);
      if (kind === "core" && radius === 3000)
        return els([
          temple("Shiv Mandir", 100, 100), school("Primary School Rampur", -150, 50), temple("Kali Mandir", 2000, 0),
          temple("Durga Mandir", -2100, 300), school("Middle School Jarang", 0, 2500), node({ amenity: "hospital", name: "PHC Belsar" }, 1800, -900),
        ]);
      return els([]);
    });
    const { service } = svc(fetchImpl);
    const lms = await service.landmarks(C.lat, C.lng);
    expect(lms.filter((l) => !l.synthetic)).toHaveLength(6);
    const radii = calls.filter((c) => c.body).map((c) => Number(/around:(\d+)/.exec(c.body)![1]));
    expect(new Set(radii)).toEqual(new Set([1500, 3000]));
    const wideCore = calls.find((c) => c.body.includes("around:3000") && c.body.includes("place_of_worship"))!;
    expect(wideCore.body).not.toMatch(/place_of_worship\|school\)\$"\]\["name"\]/);
    expect(service.lastLandmarkInfo?.(C.lat, C.lng)).toMatchObject({ source: "overpass", partial: false, cache: "miss" });
  });

  it("still sparse -> 6 km pass as well; dense first pass never widens", async () => {
    const sparse = routed(({ kind, radius }) => els(kind === "core" && radius >= 3000 ? [temple("Kali Mandir", 2500, 0)] : []));
    await svc(sparse.fetchImpl).service.landmarks(C.lat, C.lng);
    expect(new Set(sparse.calls.map((c) => Number(/around:(\d+)/.exec(c.body)![1])))).toEqual(new Set([1500, 3000, 6000]));
    const dense = routed(({ kind }) =>
      els(kind === "core" ? [1, 2, 3, 4, 5, 6].map((i) => temple(`Mandir ${"ABCDEF"[i - 1]}`, i * 100, 0)) : []),
    );
    await svc(dense.fetchImpl).service.landmarks(C.lat, C.lng);
    expect(dense.calls.every((c) => c.body.includes("around:1500"))).toBe(true);
  });

  it("neighbouring settlements become 'locality' landmarks (the searched place itself is dropped); named roads merge into one with a line", () => {
    const lms = landmarksFromElements(
      [
        node({ place: "hamlet", name: "Jarang Tola", "name:hi": "जरंग टोला" }, 900, 0),
        node({ place: "village", name: "Rampur" }, 30, 20),
        node({ place: "city", name: "Patna" }, 1000, 0),
        ROAD_A, ROAD_B, NH,
        { type: "way", id: 9004, tags: { highway: "residential", name: "Gali No 2" }, geometry: [off(0, 0), off(10, 10)] },
      ],
      C,
      1500,
    );
    expect(lms.map((l) => [l.kind, l.name.en])).toEqual([
      ["road", "Lalganj Road"],
      ["road", "NH 22"],
      ["locality", "Jarang Tola"],
    ]);
    const road = lms[0];
    expect(road.line!.flat().length).toBe(4);
    // pos = the road's nearest point to the centre (200 m south), not a segment centre.
    expect(Math.abs(road.pos.lat - off(-200, 0).lat)).toBeLessThan(0.0001);
    expect(lms[2].name.hi).toBe("जरंग टोला");
  });

  it("unnamed temples/schools/tanks get a synthesised name from the nearest named neighbour (sparse passes only)", () => {
    const named = [node({ place: "hamlet", name: "Jarang Tola" }, 900, 0), temple("Shiv Mandir", -500, -500)];
    const unnamed = [
      node({ amenity: "place_of_worship", religion: "hindu" }, 1200, 0), // 300 m north of Jarang Tola
      node({ amenity: "place_of_worship", religion: "muslim" }, -510, -500), // 11 m from Shiv Mandir: kind differs -> kept
      node({ amenity: "place_of_worship", religion: "hindu" }, -505, -505), // next to the named Shiv Mandir: same feature
      node({ amenity: "school" }, -2400, 2400), // nothing named within 600 m
      node({ man_made: "water_tower" }, 905, 0),
    ];
    const plain = landmarksFromElements([...named, ...unnamed], C, 3000);
    expect(plain.some((l) => l.synthetic)).toBe(false);
    const lms = landmarksFromElements([...named, ...unnamed], C, 3000, 400, { synthesize: true });
    const syn = lms.filter((l) => l.synthetic).map((l) => [l.kind, l.name.en]);
    expect(syn).toEqual(
      expect.arrayContaining([
        ["temple", "Temple, 300 m north of Jarang Tola"],
        ["mosque", "Mosque, next to Shiv Mandir"],
        ["water_tank", "Water tank, next to Jarang Tola"],
      ]),
    );
    expect(syn).toHaveLength(3);
    expect(lms.find((l) => l.synthetic)!.instanceAliases).toEqual([]);
  });
});

// ---------------------------------------------------------------- fetch robustness

describe("fetch robustness", () => {
  it("a failing mirror is skipped for 60 s, then tried again", async () => {
    const { fetchImpl, calls } = routed(({ url }) => (url.includes("op1") ? new Response("busy", { status: 503 }) : els([])));
    const { service, advance } = svc(fetchImpl, { overpassUrls: ["https://op1.test/api/interpreter", "https://op2.test/api/interpreter"] });
    await service.landmarks(C.lat, C.lng);
    const op1 = () => calls.filter((c) => c.url.includes("op1")).length;
    expect(op1()).toBe(2); // core + rest of the first pass; the wider passes skip it
    expect(service.status().mirrors!.find((m) => m.url.includes("op1"))!.coolingDownMs).toBeGreaterThan(0);
    await service.landmarks(C.lat + 0.1, C.lng);
    expect(op1()).toBe(2);
    advance(61_000);
    await service.landmarks(C.lat + 0.2, C.lng);
    expect(op1()).toBeGreaterThan(2);
  });

  it("every mirror cooling down -> only the longest-cooling mirror is tried, then the fallback", async () => {
    const poi = [{ osm_type: "node", osm_id: 41, lat: String(C.lat + 0.001), lon: String(C.lng), name: "Hanuman Mandir", category: "amenity", type: "place_of_worship", namedetails: { name: "Hanuman Mandir" } }];
    const { fetchImpl, calls } = routed(({ kind, params }) => (kind === "nominatim" ? json(params.get("q") === "temple" ? poi : []) : new Response("x", { status: 504 })));
    const { service } = svc(fetchImpl);
    await expect(service.landmarks(C.lat, C.lng)).resolves.toHaveLength(1); // Nominatim fallback
    const before = calls.filter((c) => c.body).length;
    // The Nominatim POI is outside this second area, so nothing is left: a clean 503.
    await expect(service.landmarks(C.lat + 0.1, C.lng)).rejects.toMatchObject({ status: 503, retryable: true });
    const after = calls.filter((c) => c.body).slice(before);
    expect(after.length).toBeGreaterThan(0);
    // One mirror per query (the one that failed longest ago), never both.
    for (const q of new Set(after.map((c) => c.body))) expect(after.filter((c) => c.body === q)).toHaveLength(1);
  });

  it("concurrent identical lookups share one set of requests", async () => {
    const { fetchImpl, calls } = routed(({ kind }) =>
      new Promise((r) => setTimeout(() => r(els(kind === "core" ? [1, 2, 3, 4, 5, 6].map((i) => temple(`Mandir ${"ABCDEF"[i - 1]}`, i * 100, 0)) : [])), 20)),
    );
    const { service } = svc(fetchImpl);
    const [a, b, c] = await Promise.all([service.landmarks(C.lat, C.lng), service.landmarks(C.lat, C.lng), service.landmarks(C.lat, C.lng, 1500.2)]);
    expect(a).toHaveLength(6);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(calls).toHaveLength(4); // core + rest x 2 mirrors
  });

  it("core query first: a slow 'rest' query does not hold the answer (partial, then upgraded)", async () => {
    const core = [1, 2, 3, 4, 5, 6].map((i) => temple(`Mandir ${"ABCDEF"[i - 1]}`, i * 100, 0));
    const { fetchImpl } = routed(({ kind }) =>
      kind === "core" ? els(core) : new Promise((r) => setTimeout(() => r(els([node({ amenity: "bank", name: "SBI Rampur" }, 50, 50)])), 60)),
    );
    const { service } = svc(fetchImpl, { restGraceMs: 5 });
    const first = await service.landmarks(C.lat, C.lng);
    expect(first.map((l) => l.kind)).not.toContain("bank");
    expect(service.lastLandmarkInfo?.(C.lat, C.lng)).toMatchObject({ source: "overpass", partial: true });
    await new Promise((r) => setTimeout(r, 120));
    const full = await service.landmarks(C.lat, C.lng);
    expect(full.map((l) => l.kind)).toContain("bank");
    expect(service.lastLandmarkInfo?.(C.lat, C.lng)).toMatchObject({ source: "overpass", partial: false, cache: "hit" });
  });

  it("sparse area: slow wide passes do not hold the narrow answer (partial after the widen budget)", async () => {
    const { fetchImpl } = routed(({ kind, radius }) =>
      radius === 1500
        ? els(kind === "core" ? [temple("Shiv Mandir", 100, 100)] : [])
        : new Promise((r) => setTimeout(() => r(els(kind === "core" ? [temple("Shiv Mandir", 100, 100), temple("Kali Mandir", 2000, 0)] : [])), 60)),
    );
    const { service } = svc(fetchImpl, { widenBudgetMs: 5 });
    expect((await service.landmarks(C.lat, C.lng)).map((l) => l.name.en)).toEqual(["Shiv Mandir"]);
    expect(service.lastLandmarkInfo?.(C.lat, C.lng)?.partial).toBe(true);
    await new Promise((r) => setTimeout(r, 250));
    expect((await service.landmarks(C.lat, C.lng)).map((l) => l.name.en)).toEqual(["Shiv Mandir", "Kali Mandir"]);
  });

  it("stale-while-revalidate for search: an 8-day-old result is served at once and refreshed", async () => {
    let n = 0;
    const place = (name: string) => ({ osm_type: "node", osm_id: 1, lat: "25.9", lon: "85.2", name, addresstype: "village", type: "village", display_name: `${name}, Bihar`, address: { state: "Bihar" } });
    const { fetchImpl } = routed(() => json([place(n++ === 0 ? "Rampur" : "Rampur (new)")]));
    const { service, advance } = svc(fetchImpl);
    expect((await service.search("Rampur"))[0].name).toBe("Rampur");
    advance(8 * 24 * 3600 * 1000);
    expect((await service.search("Rampur"))[0].name).toBe("Rampur"); // stale, instantly
    await new Promise((r) => setTimeout(r, 10));
    expect((await service.search("Rampur"))[0].name).toBe("Rampur (new)");
  });
});

// ---------------------------------------------------------------- seed fallback

function seedFile(): string {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pata-seed-")), "geo-seed.json");
  const lm = (id: string, kind: string, en: string, dLat: number, dLng: number) => ({ id, kind, name: { local: en, en }, instanceAliases: [en], pos: { lat: C.lat + dLat / 111320, lng: C.lng + dLng / 100000 } });
  fs.writeFileSync(
    file,
    JSON.stringify({
      places: [
        {
          query: "Testpur Bihar",
          place: { id: "osm_n77", name: "Testpur", display: "Testpur, Vaishali, Bihar, India", lat: C.lat, lng: C.lng, type: "village", state: "Bihar", district: "Vaishali", aliases: ["टेस्टपुर"], nameByLang: { local: "Testpur", en: "Testpur" } },
          radius: 1500,
          landmarks: [lm("osm_n1", "temple", "Seed Mandir", 100, 0), lm("osm_n2", "school", "Seed School", -200, 0), lm("osm_n3", "temple", "Far Mandir", 9000, 0)],
          nearestHospital: { landmark: lm("osm_n9", "hospital", "Seed Sadar Hospital", 3000, 0), distanceKm: 3 },
        },
      ],
    }),
  );
  return file;
}

describe("bundled seed (offline fallback)", () => {
  const down = () => routed(() => Promise.reject(Object.assign(new Error("getaddrinfo ENOTFOUND"), { name: "TypeError" })));

  it("upstream down: landmarks, search and nearest come from the seed", async () => {
    const { fetchImpl } = down();
    const { service } = svc(fetchImpl, { seedFile: seedFile() });
    const lms = await service.landmarks(C.lat + 0.0005, C.lng);
    expect(lms.map((l) => l.name.en)).toEqual(["Seed Mandir", "Seed School"]); // re-filtered to the radius, nearest first
    expect(service.lastLandmarkInfo?.(C.lat + 0.0005, C.lng)).toMatchObject({ source: "seed", cache: "miss" });
    expect((await service.search("Testpur")).map((p) => p.name)).toEqual(["Testpur"]);
    expect(service.lastSearchSource?.("Testpur")).toBe("seed");
    expect((await service.search("टेस्टपुर गाँव")).map((p) => p.name)).toEqual(["Testpur"]);
    expect((await service.nearest("hospital", C.lat, C.lng)).landmark?.name.en).toBe("Seed Sadar Hospital");
    expect(service.status().seedPlaces).toBe(1);
    // Far from any seed place: still a clean 503.
    await expect(service.landmarks(20, 78)).rejects.toMatchObject({ status: 503, retryable: true });
    await expect(service.search("Elsewhere")).rejects.toMatchObject({ status: 503 });
  });

  it("slow Overpass: the seed answers at the fallback deadline, then the live result replaces it", async () => {
    const { fetchImpl } = routed(({ kind }) =>
      kind === "nominatim" ? json([]) : new Promise((r) => setTimeout(() => r(els(kind === "core" ? [1, 2, 3, 4, 5, 6].map((i) => temple(`Live ${"ABCDEF"[i - 1]}`, i * 100, 0)) : [])), 60)),
    );
    const { service } = svc(fetchImpl, { seedFile: seedFile(), fallbackAfterMs: 5 });
    expect((await service.landmarks(C.lat, C.lng)).map((l) => l.name.en)).toEqual(["Seed Mandir", "Seed School"]);
    expect(service.lastLandmarkSource?.(C.lat, C.lng)).toBe("seed");
    await new Promise((r) => setTimeout(r, 200));
    expect((await service.landmarks(C.lat, C.lng)).map((l) => l.name.en)[0]).toBe("Live A");
    expect(service.lastLandmarkSource?.(C.lat, C.lng)).toBe("overpass");
  });

  it("a stale live entry is served while upstream is down and is never replaced by the seed", async () => {
    let up = true;
    const live = [1, 2, 3, 4, 5, 6].map((i) => temple(`Live ${"ABCDEF"[i - 1]}`, i * 100, 0));
    const { fetchImpl } = routed(({ kind }) => (up ? els(kind === "core" ? live : []) : Promise.reject(new TypeError("fetch failed"))));
    const { service, advance } = svc(fetchImpl, { seedFile: seedFile() });
    expect(await service.landmarks(C.lat, C.lng)).toHaveLength(6);
    up = false;
    advance(10 * 24 * 3600 * 1000);
    expect(await service.landmarks(C.lat, C.lng)).toHaveLength(6);
    expect(service.lastLandmarkInfo?.(C.lat, C.lng)).toMatchObject({ source: "overpass", cache: "stale" });
    await new Promise((r) => setTimeout(r, 20));
    expect((await service.landmarks(C.lat, C.lng))[0].name.en).toBe("Live A");
    expect(service.lastLandmarkSource?.(C.lat, C.lng)).toBe("overpass");
  });

  it("routes: X-Geo-Source: seed, X-Geo-Cache", async () => {
    const { fetchImpl } = down();
    const { service } = svc(fetchImpl, { seedFile: seedFile() });
    const server = createApp(undefined, { geo: service }).listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const r = await fetch(`${base}/api/geo/landmarks?lat=${C.lat}&lng=${C.lng}`);
      expect(r.status).toBe(200);
      expect(r.headers.get("x-geo-source")).toBe("seed");
      expect(r.headers.get("x-geo-cache")).toBe("miss");
      expect(r.headers.get("x-geo-partial")).toBe("1"); // seed = maybe outdated: re-fetch for the live set
      const again = await fetch(`${base}/api/geo/landmarks?lat=${C.lat}&lng=${C.lng}`);
      expect(again.headers.get("x-geo-cache")).toBe("hit");
      expect(again.headers.get("x-geo-source")).toBe("seed");
      const s = await fetch(`${base}/api/geo/search?q=Testpur`);
      expect(s.headers.get("x-geo-source")).toBe("seed");
      const st = await (await fetch(`${base}/api/geo/status`)).json();
      expect(st).toMatchObject({ liveEnabled: true, seedPlaces: 1 });
      expect(Array.isArray(st.mirrors)).toBe(true);
    } finally {
      server.close();
    }
  });

  it("the committed seed file parses and covers the demo places", () => {
    const file = path.resolve(__dirname, "../data/geo-seed.json");
    if (!fs.existsSync(file)) return; // generated by scripts/prefetch-geo.mjs
    const seed = JSON.parse(fs.readFileSync(file, "utf8")) as { places: { query: string; landmarks: unknown[] }[] };
    expect(seed.places.length).toBeGreaterThanOrEqual(6);
    for (const p of seed.places) expect(p.landmarks.length).toBeGreaterThan(5);
  });
});

// ---------------------------------------------------------------- search quality

const nomPlace = (id: number, name: string, type: string, state: string, district: string, extra: Record<string, unknown> = {}) => ({
  osm_type: "node", osm_id: id, lat: "25.9", lon: "85.2", name, addresstype: type, type,
  display_name: `${name}, ${district}, ${state}, India`, address: { state, state_district: district }, namedetails: { name }, ...extra,
});

describe("search variants", () => {
  it("helpers: structured queries, suffix words, variant order", () => {
    expect(parsePlaceQuery("Rampur, Vaishali, Bihar")).toEqual({ name: "Rampur", hints: ["Vaishali", "Bihar"] });
    expect(parsePlaceQuery("Rampur Bihar")).toEqual({ name: "Rampur", hints: ["Bihar"] });
    expect(parsePlaceQuery("Sonbarsa Uttar Pradesh")).toEqual({ name: "Sonbarsa", hints: ["Uttar Pradesh"] });
    expect(parsePlaceQuery("Kothrud Pune")).toEqual({ name: "Kothrud Pune", hints: [] });
    expect(stripSuffixWords("Rampur gaon")).toBe("Rampur");
    expect(stripSuffixWords("कोथरूड में")).toBe("कोथरूड");
    expect(stripSuffixWords("Nagar")).toBe("Nagar");
    expect(searchVariants("रामपुर गाँव").map((v) => v.q)).toEqual(["रामपुर गाँव", "Rampur", "रामपुर"]);
    expect(searchVariants("Rampur, Vaishali, Bihar").map((v) => v.q)).toEqual(["Rampur, Vaishali, Bihar", "Rampur, Bihar", "Rampur"]);
  });

  it("native script with no hit -> Latin transliteration", async () => {
    const { fetchImpl, calls } = routed(({ params }) => json(params.get("q") === "Rampur" ? [nomPlace(1, "Rampur", "village", "Bihar", "Vaishali")] : []));
    const { service } = svc(fetchImpl);
    expect((await service.search("रामपुर गाँव"))[0].name).toBe("Rampur");
    expect(calls.map((c) => new URL(c.url).searchParams.get("q"))).toEqual(["रामपुर गाँव", "Rampur"]);
  });

  it("suffix words stripped ('Bhagwanpur gaon' -> 'Bhagwanpur'); stops at the first good variant", async () => {
    const { fetchImpl, calls } = routed(({ params }) => json(params.get("q") === "Bhagwanpur" ? [nomPlace(1, "Bhagwanpur", "town", "Bihar", "Vaishali")] : []));
    const { service } = svc(fetchImpl);
    expect((await service.search("Bhagwanpur gaon"))[0].name).toBe("Bhagwanpur");
    expect(calls).toHaveLength(2);
  });

  it("'Rampur, Vaishali, Bihar': results in the named district first, then the state, then elsewhere", async () => {
    const { fetchImpl } = routed(({ params }) => {
      const q = params.get("q");
      if (q === "Rampur, Bihar") return json([nomPlace(1, "Rampur", "village", "Bihar", "Kaimur")]);
      if (q === "Rampur") return json([nomPlace(2, "Rampur", "town", "Uttar Pradesh", "Rampur"), nomPlace(3, "Rampur", "village", "Bihar", "Vaishali")]);
      return json([]);
    });
    const { service } = svc(fetchImpl);
    const r = await service.search("Rampur, Vaishali, Bihar");
    expect(r.map((p) => `${p.district}/${p.state}`)).toEqual(["Vaishali/Bihar", "Kaimur/Bihar", "Rampur/Uttar Pradesh"]);
  });

  it("'Bhagwanpur Vaishali' with no direct hit -> 'Bhagwanpur, Vaishali'", async () => {
    const { fetchImpl, calls } = routed(({ params }) => json(params.get("q") === "Bhagwanpur, Vaishali" ? [nomPlace(1, "Bhagwanpur", "town", "Bihar", "Vaishali")] : []));
    const { service } = svc(fetchImpl);
    expect((await service.search("Bhagwanpur Vaishali"))[0].district).toBe("Vaishali");
    expect(calls.map((c) => new URL(c.url).searchParams.get("q"))).toEqual(["Bhagwanpur Vaishali", "Bhagwanpur, Vaishali"]);
  });

  it("ranking: settlements, then localities, then other features, then admin areas; villages from POI addresses", async () => {
    const { fetchImpl } = routed(() =>
      json([
        nomPlace(1, "Rampur", "county", "Bihar", "Vaishali"),
        nomPlace(2, "Rampur", "suburb", "Bihar", "Vaishali"),
        nomPlace(3, "Rampur", "railway", "Bihar", "Vaishali"),
        nomPlace(4, "Rampur", "village", "Bihar", "Vaishali"),
        nomPlace(5, "Middle School", "school", "Bihar", "Vaishali", { address: { village: "Jarang Rampur", state: "Bihar", state_district: "Vaishali" }, display_name: "Middle School, Jarang Rampur, Vaishali, Bihar, India" }),
      ]),
    );
    const { service } = svc(fetchImpl);
    const r = await service.search("Rampur");
    // Exact-name results first (settlement > locality > other > admin), then the rest.
    expect(r.map((p) => p.type)).toEqual(["village", "suburb", "railway", "county", "village", "school"]);
    expect(r[4]).toMatchObject({ name: "Jarang Rampur", id: "osm_n5_village", display: "Jarang Rampur, Vaishali, Bihar, India" });
  });
});

// ---------------------------------------------------------------- nearest hospital

describe("nearest hospital", () => {
  it("skips eye/dental/clinic 'hospitals' when a proper hospital is in range; prefers amenity=hospital", async () => {
    const h = (tags: Record<string, string>, dLat: number) => node(tags, dLat, 0);
    const elsA = [
      h({ amenity: "hospital", name: "Netra Jyoti Eye Hospital" }, 500),
      h({ amenity: "hospital", name: "City Dental Clinic" }, 300),
      h({ healthcare: "hospital", name: "Lifeline Care" }, 1000),
      h({ amenity: "hospital", name: "Sadar Hospital" }, 4000),
    ];
    const a = svc(routed(() => els(elsA)).fetchImpl).service;
    expect((await a.nearest("hospital", C.lat, C.lng)).landmark?.name.en).toBe("Sadar Hospital");
    const b = svc(routed(() => els([elsA[0], elsA[2]])).fetchImpl).service;
    expect((await b.nearest("hospital", C.lat, C.lng)).landmark?.name.en).toBe("Lifeline Care");
    const c = svc(routed(() => els([elsA[0]])).fetchImpl).service;
    expect((await c.nearest("hospital", C.lat, C.lng)).landmark?.name.en).toBe("Netra Jyoti Eye Hospital");
    expect(hospitalRank({ amenity: "hospital", name: "Shanti Nursing Home" })).toBe(0);
    expect(hospitalRank({ amenity: "hospital", name: "X", "healthcare:speciality": "ophthalmology" })).toBe(2);
  });
  it("the nearest query also asks for healthcare=hospital", async () => {
    const { fetchImpl, calls } = routed(() => els([]));
    await svc(fetchImpl).service.nearest("hospital", C.lat, C.lng);
    expect(calls[0].body).toContain('["healthcare"="hospital"]');
  });
});

// ---------------------------------------------------------------- live/understand accepts the additive fields

describe("/api/live/understand with reference landmarks", () => {
  it("accepts road lines and synthetic flags and uses them", async () => {
    const server = createApp(undefined, { geo: svc(routed(() => els([])).fetchImpl).service }).listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const lms = landmarksFromElements(
        [temple("Hanuman Mandir", 30, 0), temple("Hanuman Mandir", 1500, 0), ROAD_A, ROAD_B, node({ amenity: "place_of_worship" }, -2000, -2000)],
        C,
        3000,
      );
      const r = await fetch(`${base}/api/live/understand`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "main road ke paas wala Hanuman mandir", lang: "hi", village: { id: "v", name: "Rampur", lat: C.lat, lng: C.lng }, landmarks: [...lms, { ...lms[0], id: "osm_n999", synthetic: true }] }),
      });
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body.extraction.kindsMentioned).toEqual(expect.arrayContaining(["road", "temple"]));
    } finally {
      server.close();
    }
  });
});

describe("core query failure", () => {
  it("only the rest answered -> partial (no worship/school yet), core asked again and merged", async () => {
    let coreTries = 0;
    const core = [1, 2, 3, 4, 5, 6].map((i) => temple(`Mandir ${"ABCDEF"[i - 1]}`, i * 100, 0));
    const { fetchImpl } = routed(({ kind }) => {
      if (kind === "core") return coreTries++ < 2 ? new Response("busy", { status: 504 }) : els(core);
      return els([node({ amenity: "bank", name: "SBI Rampur" }, 50, 50)]);
    });
    const { service } = svc(fetchImpl);
    const first = await service.landmarks(C.lat, C.lng);
    expect(first.map((l) => l.kind)).toEqual(["bank"]);
    expect(service.lastLandmarkInfo?.(C.lat, C.lng)).toMatchObject({ source: "overpass", partial: true });
    await new Promise((r) => setTimeout(r, 30));
    const full = await service.landmarks(C.lat, C.lng);
    expect(full).toHaveLength(7);
    expect(service.lastLandmarkInfo?.(C.lat, C.lng)?.partial).toBe(false);
  });
});
