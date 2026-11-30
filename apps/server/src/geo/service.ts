import fs from "fs";
import path from "path";
import { haversineKm, type Landmark } from "@pata/core";
import {
  elementFromNominatim,
  landmarkFromOsm,
  landmarksFromElements,
  overpassLandmarksQuery,
  overpassNearestQuery,
  placeFromNominatim,
  type GeoPlace,
  type NominatimItem,
  type OsmElement,
} from "./osm";

export const USER_AGENT = "PataBolo-prototype/0.1 (hackathon demo)";
export const DEFAULT_NOMINATIM = "https://nominatim.openstreetmap.org/search";
export const DEFAULT_OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
/** Default landmark radius; a wider pass runs when fewer than MIN_LANDMARKS come back. */
export const DEFAULT_RADIUS = 1500;
const MIN_LANDMARKS = 6;
/** A Nominatim-fallback (partial) result is cached briefly; Overpass replaces it. */
const PARTIAL_TTL_MS = 10 * 60 * 1000;
/** Degraded fallback when every Overpass mirror fails: Nominatim POI searches inside the viewbox. */
const FALLBACK_PHRASES = ["temple", "mosque", "church", "school", "hospital", "bus stop"];
const TTL_MS = 7 * 24 * 3600 * 1000;
const SETTLEMENT = new Set([
  "city", "town", "village", "hamlet", "suburb", "neighbourhood", "quarter", "locality", "isolated_dwelling",
  "residential", "city_district", "borough", "municipality",
]);
/** Admin areas: their centroid can be far from the town (taluk / district), so they go last. */
const ADMIN = new Set(["county", "district", "state_district", "state", "region", "subdistrict", "administrative"]);
const MAX_ENTRIES = 300;

/** Error with an HTTP status and a retry hint, returned as {error, retryable}. */
export class GeoError extends Error {
  constructor(public status: number, message: string, public retryable: boolean) {
    super(message);
  }
}

export interface GeoServiceOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Cache file; default ${DATA_DIR}/geo-cache.json. null = memory only. */
  cacheFile?: string | null;
  nominatimUrl?: string;
  overpassUrls?: string[];
  nominatimTimeoutMs?: number;
  overpassTimeoutMs?: number;
  /** Minimum gap between Nominatim requests (policy: 1/s). */
  nominatimGapMs?: number;
  /** Start the Nominatim partial path if Overpass has not answered after this long (default 6000). */
  fallbackAfterMs?: number;
}

export interface NearestResult {
  landmark: Landmark | null;
  distanceKm: number | null;
}

export interface GeoService {
  search(q: string): Promise<GeoPlace[]>;
  /** radiusM default 1500 (a second 3000 m pass runs when < 6 landmarks come back). */
  landmarks(lat: number, lng: number, radiusM?: number): Promise<Landmark[]>;
  nearest(kind: string, lat: number, lng: number): Promise<NearestResult>;
  status(): { liveEnabled: true; nominatimUrl: string; overpassUrls: string[]; cacheEntries: number };
  /** Where the last landmarks() result came from (for the X-Geo-Source header). */
  lastLandmarkSource?(lat: number, lng: number, radiusM?: number): LandmarkSource | null;
}

type Entry = { t: number; v: unknown };
export type LandmarkSource = "overpass" | "nominatim-fallback";

function defaultCacheFile(): string {
  return path.join(process.env.DATA_DIR || path.resolve(process.cwd(), "data"), "geo-cache.json");
}

export function createGeoService(opts: GeoServiceOptions = {}): GeoService {
  const fetchImpl = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const nominatimUrl = opts.nominatimUrl ?? (process.env.NOMINATIM_URL?.trim() || DEFAULT_NOMINATIM);
  const envMirrors = process.env.OVERPASS_URLS?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const configured = opts.overpassUrls ?? envMirrors;
  const mirrors = configured.length ? configured : DEFAULT_OVERPASS;
  const nomTimeout = opts.nominatimTimeoutMs ?? 8000;
  const ovTimeout = opts.overpassTimeoutMs ?? 20000;
  const gap = opts.nominatimGapMs ?? 1000;
  const fallbackAfter = opts.fallbackAfterMs ?? 6000;

  // ---- cache (memory + file) ----
  const cacheFile = opts.cacheFile === undefined ? defaultCacheFile() : opts.cacheFile;
  let mem: Map<string, Entry> | null = null;
  const load = (): Map<string, Entry> => {
    if (mem) return mem;
    mem = new Map();
    if (cacheFile) {
      try {
        const raw = JSON.parse(fs.readFileSync(cacheFile, "utf8")) as Record<string, Entry>;
        for (const [k, e] of Object.entries(raw)) if (e && typeof e.t === "number" && now() - e.t < TTL_MS) mem.set(k, e);
      } catch {
        // missing or corrupt cache: start empty
      }
    }
    return mem;
  };
  const persist = () => {
    if (!cacheFile || !mem) return;
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      const tmp = `${cacheFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(mem)));
      fs.renameSync(tmp, cacheFile);
    } catch (e) {
      console.error("geo cache write failed:", e instanceof Error ? e.message : e);
    }
  };
  const getCached = <T>(key: string): T | undefined => {
    const e = load().get(key);
    if (!e) return undefined;
    if (now() - e.t >= TTL_MS) {
      load().delete(key);
      return undefined;
    }
    return e.v as T;
  };
  const setCached = (key: string, v: unknown, ttlMs = TTL_MS) => {
    const m = load();
    m.delete(key);
    // Entries store their write time; a shorter TTL is expressed as an older write time.
    m.set(key, { t: now() - (TTL_MS - ttlMs), v });
    while (m.size > MAX_ENTRIES) m.delete(m.keys().next().value as string);
    persist();
  };
  // De-duplicate concurrent identical lookups.
  const inflight = new Map<string, Promise<unknown>>();
  const cached = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const hit = getCached<T>(key);
    if (hit !== undefined) return hit;
    const running = inflight.get(key);
    if (running) return running as Promise<T>;
    const p = fn()
      .then((v) => {
        setCached(key, v);
        return v;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };

  // ---- Nominatim (1 request / second) ----
  let nextSlot = 0;
  const throttle = async () => {
    const t = now();
    const wait = Math.max(0, nextSlot - t);
    nextSlot = Math.max(t, nextSlot) + gap;
    if (wait > 0) await sleep(wait);
  };

  const getJson = async (url: string, init: RequestInit, timeoutMs: number, abort?: AbortSignal): Promise<unknown> => {
    let res: Response;
    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      res = await fetchImpl(url, {
        ...init,
        headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init.headers ?? {}) },
        signal: abort ? AbortSignal.any([timeout, abort]) : timeout,
      });
    } catch (e) {
      throw new GeoError(503, `upstream unreachable (${e instanceof Error ? e.name : "error"})`, true);
    }
    if (res.status === 429 || res.status >= 500) throw new GeoError(503, `upstream busy (${res.status})`, true);
    if (!res.ok) throw new GeoError(502, `upstream error (${res.status})`, false);
    try {
      return await res.json();
    } catch {
      throw new GeoError(502, "upstream returned invalid JSON", true);
    }
  };

  const search = (qRaw: string): Promise<GeoPlace[]> => {
    const q = qRaw.trim().replace(/\s+/g, " ");
    return cached(`search:${q.toLowerCase()}`, async () => {
      const url =
        `${nominatimUrl}?` +
        new URLSearchParams({
          q,
          format: "jsonv2",
          countrycodes: "in",
          addressdetails: "1",
          namedetails: "1",
          limit: "6",
          "accept-language": "en",
        }).toString();
      let lastErr: GeoError | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        await throttle();
        try {
          const body = await getJson(url, {}, nomTimeout);
          if (!Array.isArray(body)) throw new GeoError(502, "unexpected Nominatim response", true);
          const places = (body as NominatimItem[]).map(placeFromNominatim).filter((p): p is GeoPlace => p !== null);
          // Settlements first, admin areas last (a taluk centroid is not the town; a station named after it is close).
          const rank = (p: GeoPlace) => (SETTLEMENT.has(p.type) ? 0 : ADMIN.has(p.type) ? 2 : 1);
          return places.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map((x) => x.p);
        } catch (e) {
          lastErr = e instanceof GeoError ? e : new GeoError(502, "Nominatim failed", true);
          if (!lastErr.retryable) break;
        }
      }
      throw lastErr ?? new GeoError(503, "Nominatim unavailable", true);
    });
  };

  /** All mirrors raced in parallel; the first valid answer wins and the others are aborted. */
  const overpass = async (query: string): Promise<OsmElement[]> => {
    const ctrl = new AbortController();
    const one = async (url: string): Promise<OsmElement[]> => {
      const body = (await getJson(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ data: query }).toString(),
        },
        ovTimeout,
        ctrl.signal,
      )) as { elements?: unknown; remark?: string };
      if (!body || !Array.isArray(body.elements)) throw new GeoError(502, "unexpected Overpass response", true);
      if (body.elements.length === 0 && typeof body.remark === "string" && /error|timed out/i.test(body.remark)) {
        throw new GeoError(503, `Overpass: ${body.remark.slice(0, 120)}`, true);
      }
      return body.elements as OsmElement[];
    };
    try {
      const els = await Promise.any(mirrors.map(one));
      ctrl.abort();
      return els;
    } catch (agg) {
      const errs = (agg instanceof AggregateError ? agg.errors : [agg]).map((e) => (e instanceof GeoError ? e : new GeoError(502, "Overpass failed", true)));
      const all502 = errs.length > 0 && errs.every((e) => e.status === 502);
      throw new GeoError(all502 ? 502 : 503, `all Overpass mirrors failed: ${errs.map((e) => e.message).join("; ").slice(0, 300)}`, true);
    }
  };

  const nominatimArea = async (lat: number, lng: number, r: number, phrases = FALLBACK_PHRASES, cancelled = () => false): Promise<OsmElement[]> => {
    const dLat = r / 111320;
    const dLng = r / (111320 * Math.cos((lat * Math.PI) / 180));
    const viewbox = [lng - dLng, lat + dLat, lng + dLng, lat - dLat].map((x) => x.toFixed(5)).join(",");
    const out: OsmElement[] = [];
    for (const phrase of phrases) {
      if (cancelled()) break;
      await throttle();
      if (cancelled()) break;
      const url =
        `${nominatimUrl}?` +
        new URLSearchParams({
          q: phrase, format: "jsonv2", countrycodes: "in", viewbox, bounded: "1", limit: "40",
          namedetails: "1", extratags: "1", "accept-language": "en",
        }).toString();
      try {
        const body = await getJson(url, {}, nomTimeout);
        if (Array.isArray(body)) for (const it of body) {
          const el = elementFromNominatim(it);
          if (el) out.push(el);
        }
      } catch {
        // one phrase failing is fine
      }
    }
    return out;
  };

  const sources = new Map<string, LandmarkSource>();
  const lmKey = (lat: number, lng: number, r: number) => `lm:${lat.toFixed(4)},${lng.toFixed(4)},${r}`;
  const clampR = (radiusM: number) => Math.min(5000, Math.max(200, Math.round(radiusM)));
  const fromOverpass = async (lat: number, lng: number, r: number): Promise<Landmark[]> => {
    let lms = landmarksFromElements(await overpass(overpassLandmarksQuery(lat, lng, r)), { lat, lng }, r);
    // Sparse area: one wider pass.
    if (lms.length < MIN_LANDMARKS && r < 4000) {
      const r2 = Math.min(5000, Math.max(3000, r * 2));
      try {
        lms = landmarksFromElements(await overpass(overpassLandmarksQuery(lat, lng, r2)), { lat, lng }, r2);
      } catch {
        // keep the first pass
      }
    }
    return lms;
  };
  /**
   * Overpass (mirrors raced) with a fast partial path: if Overpass has not answered
   * after fallbackAfterMs (or fails), viewbox-bounded Nominatim POI searches run; the
   * first to succeed is returned. A partial (Nominatim) result is cached for 10 min
   * only and replaced as soon as Overpass answers in the background.
   */
  const landmarks = (lat: number, lng: number, radiusM = DEFAULT_RADIUS): Promise<Landmark[]> => {
    const r = clampR(radiusM);
    const key = lmKey(lat, lng, r);
    const hit = getCached<Landmark[]>(key);
    if (hit !== undefined) return Promise.resolve(hit);
    const running = inflight.get(key);
    if (running) return running as Promise<Landmark[]>;
    let done = false;
    const full = fromOverpass(lat, lng, r);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const trigger = new Promise<void>((res) => {
      timer = setTimeout(res, fallbackAfter);
      (timer as { unref?: () => void }).unref?.();
      full.catch(() => res());
    });
    const partial = trigger.then(async () => {
      if (done) throw new Error("not needed");
      const els = await nominatimArea(lat, lng, r, FALLBACK_PHRASES, () => done);
      if (done || els.length === 0) throw new Error("no fallback POIs");
      return landmarksFromElements(els, { lat, lng }, r);
    });
    const p = Promise.any([
      full.then((v) => ({ v, src: "overpass" as const })),
      partial.then((v) => ({ v, src: "nominatim-fallback" as const })),
    ])
      .then(({ v, src }) => {
        done = true;
        clearTimeout(timer);
        sources.set(key, src);
        if (src === "overpass") setCached(key, v);
        else {
          console.warn(`overpass slow/failed; returning ${v.length} Nominatim POIs, upgrading in background`);
          setCached(key, v, PARTIAL_TTL_MS);
          full
            .then((fv) => {
              setCached(key, fv);
              sources.set(key, "overpass");
            })
            .catch(() => undefined);
        }
        return v;
      })
      .catch(async () => {
        done = true;
        clearTimeout(timer);
        // Report the Overpass error (clear and retryable).
        await full;
        throw new GeoError(503, "landmark lookup failed", true);
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };

  const nearest = (kind: string, lat: number, lng: number): Promise<NearestResult> =>
    cached(`near2:${kind}:${lat.toFixed(3)},${lng.toFixed(3)}`, async () => {
      // Small radius first: a 25 km query is slow in cities and often times out.
      let best: Landmark | null = null;
      try {
        for (const r of [8000, 25000]) {
          const els = await overpass(overpassNearestQuery(kind, lat, lng, r));
          best = landmarksFromElements(els, { lat, lng }, r / 1.2, 300)[0] ?? null;
          if (best) break;
        }
      } catch (e) {
        // Overpass down: one viewbox-bounded Nominatim search (degraded).
        const phrase = kind === "fuel_station" ? "fuel" : kind;
        const els = (await nominatimArea(lat, lng, 15000, [phrase])).filter((el) => landmarkFromOsm(el)?.kind === kind && (kind !== "hospital" || el.tags?.amenity === "hospital"));
        if (els.length === 0) throw e;
        best = landmarksFromElements(els, { lat, lng }, 15000, 300)[0] ?? null;
      }
      return { landmark: best, distanceKm: best ? Math.round(haversineKm({ lat, lng }, best.pos) * 100) / 100 : null };
    });

  return {
    search,
    landmarks,
    nearest,
    status: () => ({ liveEnabled: true as const, nominatimUrl, overpassUrls: mirrors, cacheEntries: load().size }),
    lastLandmarkSource: (lat, lng, radiusM = DEFAULT_RADIUS) => sources.get(lmKey(lat, lng, clampR(radiusM))) ?? null,
  };
}
