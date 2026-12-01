import fs from "fs";
import path from "path";
import { haversineKm, normalize, similarity, skeleton, toLatinTitle, type Landmark } from "@pata/core";
import {
  elementFromNominatim,
  hospitalRank,
  landmarkFromOsm,
  landmarksFromElements,
  namedCoreCount,
  overpassCoreQuery,
  overpassNearestQuery,
  overpassRestQuery,
  placeFromNominatim,
  settlementFromAddress,
  type GeoPlace,
  type NominatimItem,
  type OsmElement,
} from "./osm";

export const USER_AGENT = "PataBolo-prototype/0.1 (hackathon demo)";
export const DEFAULT_NOMINATIM = "https://nominatim.openstreetmap.org/search";
export const DEFAULT_OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  // Second overpass-api.de backend: answered on 2026-12-01 while the main one returned 502 "at capacity".
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
/** Default landmark radius; wider passes (3 km, then 6 km) run when fewer than MIN_LANDMARKS come back. */
export const DEFAULT_RADIUS = 1500;
const MIN_LANDMARKS = 6;
const WIDEN_STEPS = [3000, 6000];
/** Synthesised (unnamed) features are only kept within this distance of the centre. */
const SYNTH_RADIUS = 3000;
/** A partial result (Nominatim fallback, core-only Overpass, seed) is fresh for 10 min; then refreshed. */
const PARTIAL_TTL_MS = 10 * 60 * 1000;
/** Degraded fallback when every Overpass mirror fails: Nominatim POI searches inside the viewbox. */
const FALLBACK_PHRASES = ["temple", "mosque", "church", "school", "hospital", "bus stop"];
/** Fresh for 7 days; served stale (instantly, refreshed in the background) up to 30 days. */
const TTL_MS = 7 * 24 * 3600 * 1000;
export const STALE_MS = 30 * 24 * 3600 * 1000;
/** A mirror that failed is skipped for this long. */
export const MIRROR_COOLDOWN_MS = 60 * 1000;
/** A seed place serves requests within this distance of its centre. */
const SEED_MATCH_M = 1500;
/** Settlements proper. */
const SETTLEMENT = new Set(["city", "town", "village", "hamlet", "municipality"]);
/** Parts of a settlement. */
const LOCALITY = new Set([
  "suburb", "neighbourhood", "quarter", "locality", "isolated_dwelling", "residential", "city_district", "borough", "croft", "farm",
]);
/** Admin areas: their centroid can be far from the town (taluk / district), so they go last. */
const ADMIN = new Set(["county", "district", "state_district", "state", "region", "subdistrict", "administrative"]);
const MAX_ENTRIES = 300;
/** Words stripped from a place query ("Rampur gaon", "Bhagwanpur mein", "Kothrud में"). */
const SUFFIX_WORDS = new Set([
  "gaon", "gaanv", "gaav", "gram", "village", "nagar", "mein", "me", "mai", "main", "town", "district", "jilla", "zila", "ka", "ke", "ki",
  "में", "मे", "गाँव", "गांव", "गाव", "ग्राम", "नगर", "ज़िला", "जिला", "का", "के", "की", "ஊர்", "கிராமம்", "ഗ്രാമം",
]);
const INDIAN_STATES = [
  "andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "goa", "gujarat", "haryana", "himachal pradesh",
  "jharkhand", "karnataka", "kerala", "madhya pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland", "odisha",
  "orissa", "punjab", "rajasthan", "sikkim", "tamil nadu", "tamilnadu", "telangana", "tripura", "uttar pradesh", "uttarakhand",
  "west bengal", "bengal", "delhi", "jammu and kashmir", "kashmir", "ladakh", "puducherry", "pondicherry", "chandigarh",
  "up", "mp", "tn", "wb",
];
const STATE_ABBR: Record<string, string> = { up: "uttar pradesh", mp: "madhya pradesh", tn: "tamil nadu", wb: "west bengal", tamilnadu: "tamil nadu", orissa: "odisha", bengal: "west bengal" };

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
  /** Bundled offline seed (apps/server/data/geo-seed.json by default; GEO_SEED_FILE overrides). null = none. */
  seedFile?: string | null;
  nominatimUrl?: string;
  overpassUrls?: string[];
  nominatimTimeoutMs?: number;
  overpassTimeoutMs?: number;
  /** Minimum gap between Nominatim requests (policy: 1/s). */
  nominatimGapMs?: number;
  /** Start the fallback path (seed, else Nominatim POIs) if Overpass has not answered after this long (default 6000). */
  fallbackAfterMs?: number;
  /** After the core query answers, wait this long for the rest before returning the core set as partial (default 2500). */
  restGraceMs?: number;
  /** A bundled seed place answers if Overpass has not answered after this long (default 2500; capped by fallbackAfterMs). */
  seedAfterMs?: number;
  /** Sparse area: how long widening (3 km, 6 km) may take before the narrow set is returned as partial (default 12000). */
  widenBudgetMs?: number;
}

export interface NearestResult {
  landmark: Landmark | null;
  distanceKm: number | null;
}

export type LandmarkSource = "overpass" | "nominatim-fallback" | "seed";
export interface LandmarkInfo {
  source: LandmarkSource;
  /** True when a fuller result may arrive later (re-fetch after ~20 s). */
  partial: boolean;
  /** "hit" = fresh cache, "stale" = expired cache served while refreshing, "miss" = fetched now. */
  cache: "hit" | "stale" | "miss";
}

export interface MirrorStatus {
  url: string;
  /** ms left in the failure cooldown (0 = available). */
  coolingDownMs: number;
}

export interface GeoStatus {
  liveEnabled: true;
  nominatimUrl: string;
  overpassUrls: string[];
  cacheEntries: number;
  mirrors?: MirrorStatus[];
  seedPlaces?: number;
}

export interface GeoService {
  search(q: string): Promise<GeoPlace[]>;
  /** radiusM default 1500 (wider passes at 3 km / 6 km run when < 6 named landmarks come back). */
  landmarks(lat: number, lng: number, radiusM?: number): Promise<Landmark[]>;
  nearest(kind: string, lat: number, lng: number): Promise<NearestResult>;
  status(): GeoStatus;
  /** Where the last landmarks() result came from (for the X-Geo-Source header). */
  lastLandmarkSource?(lat: number, lng: number, radiusM?: number): LandmarkSource | null;
  /** Source + partial + cache state of the last landmarks() result. */
  lastLandmarkInfo?(lat: number, lng: number, radiusM?: number): LandmarkInfo | null;
  /** "seed" when the last search(q) was answered from the bundled seed (Nominatim down). */
  lastSearchSource?(q: string): "nominatim" | "seed" | null;
}

type Entry = { t: number; v: unknown; ttl?: number; src?: LandmarkSource; partial?: boolean };
type LmResult = { v: Landmark[]; src: LandmarkSource; partial: boolean };

export interface SeedPlace {
  query: string;
  place: GeoPlace;
  radius: number;
  landmarks: Landmark[];
  nearestHospital?: NearestResult | null;
  fetchedAt?: string;
}

function defaultCacheFile(): string {
  return path.join(process.env.DATA_DIR || path.resolve(process.cwd(), "data"), "geo-cache.json");
}

/** apps/server/data/geo-seed.json, from src/geo (tsx/vitest) or dist/geo (node). */
export function defaultSeedFile(): string {
  return process.env.GEO_SEED_FILE?.trim() || path.resolve(__dirname, "../../data/geo-seed.json");
}

const DERIVED = /_(village|hamlet|town|suburb|neighbourhood|quarter)$/;
const isNonLatin = (s: string) => /[^\u0000-ɏ\s]/.test(s);

/** "Rampur, Vaishali, Bihar" / "Rampur Bihar" -> name + hints (district/state). */
export function parsePlaceQuery(q: string): { name: string; hints: string[] } {
  const parts = q.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) return { name: parts[0], hints: parts.slice(1) };
  const low = q.toLowerCase();
  for (const st of [...INDIAN_STATES].sort((a, b) => b.length - a.length)) {
    if (low.endsWith(` ${st}`) && low.length > st.length + 2) {
      return { name: q.slice(0, q.length - st.length).trim(), hints: [q.slice(q.length - st.length)] };
    }
  }
  return { name: q, hints: [] };
}

/** "Bhagwanpur Vaishali" -> {name: "Bhagwanpur", hint: "Vaishali"} (last word as a district/state guess). */
export function implicitHint(name: string): { name: string; hint: string } | null {
  const w = name.split(/\s+/).filter(Boolean);
  return w.length >= 2 ? { name: w.slice(0, -1).join(" "), hint: w[w.length - 1] } : null;
}

/** Query without suffix words ("Rampur gaon" -> "Rampur", "कोथरूड में" -> "कोथरूड"). */
export function stripSuffixWords(q: string): string {
  const words = q.split(/\s+/).filter(Boolean);
  const kept = words.filter((w, i) => i === 0 || !SUFFIX_WORDS.has(w.toLowerCase()));
  return kept.join(" ");
}

/**
 * Query variants, best first: as typed; Latin transliteration of native script;
 * suffix words stripped; name alone (hints are then used to filter/rank).
 */
export function searchVariants(q: string): { q: string; hints: string[]; limit: number }[] {
  const { name, hints } = parsePlaceQuery(q);
  const out: { q: string; hints: string[]; limit: number }[] = [];
  const add = (v: string, limit = 6) => {
    const t = v.trim().replace(/\s+/g, " ");
    if (t.length >= 2 && !out.some((o) => o.q.toLowerCase() === t.toLowerCase())) out.push({ q: t, hints, limit });
  };
  const hintTail = hints.length ? `, ${hints.join(", ")}` : "";
  add(q);
  if (isNonLatin(name)) add(`${toLatinTitle(stripSuffixWords(name))}${hintTail}`);
  const stripped = stripSuffixWords(name);
  if (stripped !== name) add(`${stripped}${hintTail}`);
  const latinName = isNonLatin(stripped) ? toLatinTitle(stripped) : stripped;
  // "Rampur, Vaishali, Bihar" finds nothing when OSM lacks the village under that district: try the state.
  if (hints.length > 1) add(`${latinName}, ${hints[hints.length - 1]}`);
  if (hints.length) add(latinName, 10);
  return out;
}

const normName = (s: string) => normalize(s).replace(/[^\p{L}\p{M}\p{N} ]/gu, "").trim();

/** Does the place match a district/state hint (by text, or loosely by sound)? */
function matchesHint(p: GeoPlace, hint: string): boolean {
  const h = normName(STATE_ABBR[hint.toLowerCase().trim()] ?? hint);
  if (!h) return true;
  const hay = normName(`${p.display} ${p.state ?? ""} ${p.district ?? ""}`);
  if (hay.includes(h)) return true;
  const hk = skeleton(h.replace(/\s+/g, ""));
  return hay.split(/\s+/).some((w) => w.length >= 4 && similarity(skeleton(w), hk) >= 0.8);
}

/** Does the place's name (or an alias) match the queried name? */
function matchesName(p: GeoPlace, name: string): boolean {
  const n = normName(name);
  const nk = skeleton(toLatinTitle(n).replace(/\s+/g, "") || n);
  return [p.name, ...p.aliases, ...Object.values(p.nameByLang)].some((x) => {
    const v = normName(x);
    if (!v) return false;
    if (v === n) return true;
    const vk = skeleton(toLatinTitle(v).replace(/\s+/g, "") || v);
    return vk.length >= 3 && similarity(vk, nk) >= 0.85;
  });
}

/** "Jarang Rampur" contains the word "Rampur". */
function containsWord(name: string, q: string): boolean {
  const n = ` ${normName(name)} `;
  const w = normName(q);
  return w.length >= 3 && n.includes(` ${w} `);
}

/** 0 settlement, 1 locality, 2 other feature (station, road...), 3 admin area. */
export function placeTypeRank(type: string): number {
  return SETTLEMENT.has(type) ? 0 : LOCALITY.has(type) ? 1 : ADMIN.has(type) ? 3 : 2;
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
  const restGrace = opts.restGraceMs ?? 2500;
  const widenBudget = opts.widenBudgetMs ?? 12000;
  const seedAfter = Math.min(opts.seedAfterMs ?? 2500, fallbackAfter);

  // ---- cache (memory + file), stale-while-revalidate ----
  const cacheFile = opts.cacheFile === undefined ? defaultCacheFile() : opts.cacheFile;
  let mem: Map<string, Entry> | null = null;
  const load = (): Map<string, Entry> => {
    if (mem) return mem;
    mem = new Map();
    if (cacheFile) {
      try {
        const raw = JSON.parse(fs.readFileSync(cacheFile, "utf8")) as Record<string, Entry>;
        for (const [k, e] of Object.entries(raw)) if (e && typeof e.t === "number" && now() - e.t < STALE_MS) mem.set(k, e);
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
  /** Entry within the 30-day stale window, with its freshness. */
  const getEntry = (key: string): { e: Entry; fresh: boolean } | undefined => {
    const e = load().get(key);
    if (!e) return undefined;
    const age = now() - e.t;
    if (age >= STALE_MS) {
      load().delete(key);
      return undefined;
    }
    return { e, fresh: age < (e.ttl ?? TTL_MS) };
  };
  const setCached = (key: string, v: unknown, ttlMs = TTL_MS, meta: Pick<Entry, "src" | "partial"> = {}) => {
    const m = load();
    m.delete(key);
    const e: Entry = { t: now(), v };
    if (ttlMs !== TTL_MS) e.ttl = ttlMs;
    if (meta.src) e.src = meta.src;
    if (meta.partial) e.partial = true;
    m.set(key, e);
    while (m.size > MAX_ENTRIES) m.delete(m.keys().next().value as string);
    persist();
  };
  // De-duplicate concurrent identical lookups (also background refreshes).
  const inflight = new Map<string, Promise<unknown>>();
  const dedupe = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const running = inflight.get(key);
    if (running) return running as Promise<T>;
    const p = fn().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
  const background = (p: Promise<unknown>) => void p.catch(() => undefined);
  /**
   * Fresh hit -> it; stale hit -> it now + refresh in the background; miss -> fetch.
   * `fn(bg)`: a background refresh must not replace real data with a fallback (seed), so
   * fn throws instead when bg is true and only a fallback answer is available.
   */
  const swr = <T>(key: string, fn: (bg: boolean) => Promise<{ v: T; ttl?: number }>): Promise<T> => {
    const refresh = (bg: boolean) =>
      dedupe(key, async () => {
        const { v, ttl } = await fn(bg);
        setCached(key, v, ttl);
        return v;
      });
    const hit = getEntry(key);
    if (hit) {
      if (!hit.fresh) background(refresh(true));
      return Promise.resolve(hit.e.v as T);
    }
    return refresh(false);
  };

  // ---- bundled seed (offline fallback) ----
  const seedFile = opts.seedFile === undefined ? defaultSeedFile() : opts.seedFile;
  let seed: SeedPlace[] | null = null;
  const seedPlaces = (): SeedPlace[] => {
    if (seed) return seed;
    seed = [];
    if (seedFile) {
      try {
        const raw = JSON.parse(fs.readFileSync(seedFile, "utf8")) as { places?: SeedPlace[] };
        seed = (raw.places ?? []).filter((p) => p && p.place && Array.isArray(p.landmarks));
      } catch {
        // no seed bundled
      }
    }
    return seed;
  };
  const seedNear = (lat: number, lng: number): SeedPlace | null => {
    let best: SeedPlace | null = null;
    let bd = Infinity;
    for (const s of seedPlaces()) {
      const d = haversineKm({ lat, lng }, { lat: s.place.lat, lng: s.place.lng }) * 1000;
      if (d <= SEED_MATCH_M && d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  };
  const seedLandmarks = (lat: number, lng: number, r: number): Landmark[] | null => {
    const s = seedNear(lat, lng);
    if (!s) return null;
    const c = { lat, lng };
    const lim = Math.max(r, s.radius) * 1.2;
    return s.landmarks
      .map((l) => ({ l, d: haversineKm(c, l.pos) * 1000 }))
      .filter((x) => x.d <= lim || x.l.kind === "road")
      .sort((a, b) => a.d - b.d)
      .map((x) => x.l);
  };
  const seedSearch = (q: string): GeoPlace[] => {
    const { name, hints } = parsePlaceQuery(q);
    const core = stripSuffixWords(name);
    return seedPlaces()
      .filter((s) => matchesName(s.place, core) || normName(s.query) === normName(q))
      .filter((s) => hints.every((h) => matchesHint(s.place, h)))
      .map((s) => s.place);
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

  const nominatimSearch = async (q: string, limit: number): Promise<GeoPlace[]> => {
    const url =
      `${nominatimUrl}?` +
      new URLSearchParams({
        q,
        format: "jsonv2",
        countrycodes: "in",
        addressdetails: "1",
        namedetails: "1",
        limit: String(limit),
        "accept-language": "en",
      }).toString();
    const body = await getJson(url, {}, nomTimeout);
    if (!Array.isArray(body)) throw new GeoError(502, "unexpected Nominatim response", true);
    const items = body as NominatimItem[];
    const places = items.map(placeFromNominatim).filter((p): p is GeoPlace => p !== null);
    // Villages that only exist as an address part of a POI, appended (ranked by the caller).
    const derived = items.map(settlementFromAddress).filter((p): p is GeoPlace => p !== null);
    return [...places, ...derived];
  };

  const searchSources = new Map<string, "nominatim" | "seed">();
  /**
   * Nominatim does not fuzzy-match, so several variants are tried in order (as typed,
   * Latin transliteration of native script, suffix words stripped, name alone with the
   * district/state as a filter) until one gives a settlement/locality that matches the
   * hints. Results are merged, deduped and ranked: hint match, name match, settlement >
   * locality > other > admin area, then variant order and Nominatim order. When every
   * request fails, places from the bundled seed are returned.
   */
  const search = (qRaw: string): Promise<GeoPlace[]> => {
    const q = qRaw.trim().replace(/\s+/g, " ");
    const key = q.toLowerCase();
    return swr(`search:${key}`, async (bg) => {
      const { name, hints } = parsePlaceQuery(q);
      const names = [...new Set([name, stripSuffixWords(name)])];
      const impl = hints.length ? null : implicitHint(stripSuffixWords(name));
      /** 0 = the place fits the query (name + hints, or the "name district" reading). */
      const fits = (p: GeoPlace) =>
        (names.some((n) => matchesName(p, n)) && hints.every((h) => matchesHint(p, h))) ||
        (!!impl && matchesName(p, impl.name) && matchesHint(p, impl.hint))
          ? 0
          : 1;
      /** Graded: hints missed, then name (0 same, 1 contains the name as a word, 2 other). */
      const hintMiss = (p: GeoPlace) => hints.filter((h) => !matchesHint(p, h)).length;
      const nameScore = (p: GeoPlace) =>
        names.some((n) => matchesName(p, n)) || (!!impl && matchesName(p, impl.name)) ? 0 : names.some((n) => containsWord(p.name, n)) ? 1 : 2;
      const variants = searchVariants(q);
      const found: { p: GeoPlace; vi: number; i: number }[] = [];
      const good = () => found.some(({ p }) => placeTypeRank(p.type) <= 1 && fits(p) === 0);
      let lastErr: GeoError | null = null;
      let answered = false;
      const started = now();
      for (let vi = 0; vi < variants.length; vi++) {
        // Budget: stop trying more variants after ~7 s (the UI waits 15 s for search).
        if (vi > 0 && now() - started > 7000) break;
        const attempts = vi === 0 ? 2 : 1;
        for (let a = 0; a < attempts; a++) {
          await throttle();
          try {
            const places = await nominatimSearch(variants[vi].q, variants[vi].limit);
            answered = true;
            places.forEach((p, i) => {
              if (found.some((f) => f.p.id === p.id)) return;
              // A village derived from a POI address: skip it when the real one is already listed.
              if (DERIVED.test(p.id) && found.some((f) => normName(f.p.name) === normName(p.name) && f.p.district === p.district)) return;
              found.push({ p, vi, i });
            });
            break;
          } catch (e) {
            lastErr = e instanceof GeoError ? e : new GeoError(502, "Nominatim failed", true);
            if (!lastErr.retryable) break;
          }
        }
        if (!answered && vi === 0) break; // Nominatim is down: do not hammer it.
        if (good()) break;
        // Nothing at all so far: also try the "name, district" reading ("Bhagwanpur Vaishali").
        if (vi === variants.length - 1 && found.length === 0 && impl && !variants.some((v) => v.q === impl.name)) {
          variants.push({ q: `${impl.name}, ${impl.hint}`, hints, limit: 6 }, { q: impl.name, hints, limit: 10 });
        }
      }
      if (!answered) {
        const s = bg ? [] : seedSearch(q);
        if (s.length) {
          searchSources.set(key, "seed");
          return { v: s, ttl: PARTIAL_TTL_MS };
        }
        throw lastErr ?? new GeoError(503, "Nominatim unavailable", true);
      }
      searchSources.set(key, "nominatim");
      const score = ({ p, vi, i }: { p: GeoPlace; vi: number; i: number }) => [fits(p), hintMiss(p), nameScore(p), placeTypeRank(p.type), vi, i];
      const v = found
        .map((f) => ({ f, s: score(f) }))
        .sort((a, b) => {
          for (let k = 0; k < a.s.length; k++) if (a.s[k] !== b.s[k]) return a.s[k] - b.s[k];
          return 0;
        })
        .slice(0, 8)
        .map((x) => x.f.p);
      return { v };
    });
  };

  // ---- Overpass: mirrors raced, failure cooldown, in-flight dedupe ----
  const mirrorFailedAt = new Map<string, number>();
  const cooling = (url: string) => {
    const t = mirrorFailedAt.get(url);
    return t !== undefined && now() - t < MIRROR_COOLDOWN_MS ? MIRROR_COOLDOWN_MS - (now() - t) : 0;
  };
  /** All available mirrors raced; the first valid answer wins and the others are aborted. */
  const overpass = (query: string): Promise<OsmElement[]> =>
    dedupe(`ov:${query}`, async () => {
      let ready = mirrors.filter((m) => cooling(m) === 0);
      // Every mirror failed in the last 60 s: still try the one that failed longest ago
      // (one request), so a degraded day does not turn every lookup into an instant 503.
      if (ready.length === 0) ready = [[...mirrors].sort((a, b) => (mirrorFailedAt.get(a) ?? 0) - (mirrorFailedAt.get(b) ?? 0))[0]];
      const ctrl = new AbortController();
      const one = async (url: string): Promise<OsmElement[]> => {
        try {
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
        } catch (e) {
          // Losing the race (aborted by us) is not a mirror failure.
          if (!ctrl.signal.aborted && (!(e instanceof GeoError) || e.retryable)) mirrorFailedAt.set(url, now());
          throw e;
        }
      };
      try {
        const els = await Promise.any(ready.map(one));
        ctrl.abort();
        return els;
      } catch (agg) {
        const errs = (agg instanceof AggregateError ? agg.errors : [agg]).map((e) => (e instanceof GeoError ? e : new GeoError(502, "Overpass failed", true)));
        const all502 = errs.length > 0 && errs.every((e) => e.status === 502);
        throw new GeoError(all502 ? 502 : 503, `all Overpass mirrors failed: ${errs.map((e) => e.message).join("; ").slice(0, 300)}`, true);
      }
    });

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

  /** Core + rest queries in parallel; resolves when both are done (or one, if the other fails). */
  const pass = async (lat: number, lng: number, r: number, unnamed: boolean, graceMs: number | null) => {
    const core = overpass(overpassCoreQuery(lat, lng, r, unnamed));
    const rest = overpass(overpassRestQuery(lat, lng, r));
    background(core);
    background(rest);
    let coreEls: OsmElement[] | null = null;
    try {
      coreEls = await core;
    } catch {
      // the rest alone may still help
    }
    if (coreEls === null) return { els: await rest, restPending: null as Promise<OsmElement[]> | null, coreFailed: true };
    if (graceMs === null) {
      const restEls = await rest.catch(() => [] as OsmElement[]);
      return { els: [...coreEls, ...restEls], restPending: null, coreFailed: false };
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = Symbol("late");
    const restOrLate = await Promise.race([
      rest.catch(() => [] as OsmElement[]),
      new Promise<typeof late>((res) => {
        timer = setTimeout(() => res(late), graceMs);
        (timer as { unref?: () => void }).unref?.();
      }),
    ]);
    clearTimeout(timer);
    if (restOrLate === late) return { els: coreEls, restPending: rest.then((x) => [...coreEls!, ...x]), coreFailed: false };
    return { els: [...coreEls, ...restOrLate], restPending: null, coreFailed: false };
  };

  /**
   * Adaptive Overpass lookup: core + rest at r; if fewer than 6 named landmarks
   * (not counting localities/roads), widen to 3 km, then 6 km, and also keep unnamed
   * worship places/schools/water tanks with synthesised names (within 3 km).
   * Returns partial (core-only) results with an upgrade promise when the rest query lags.
   */
  const fromOverpass = async (lat: number, lng: number, r: number): Promise<{ v: Landmark[]; partial: boolean; upgrade: Promise<Landmark[]> | null }> => {
    const c = { lat, lng };
    const first = await pass(lat, lng, r, false, restGrace);
    let lms = landmarksFromElements(first.els, c, r);
    if (first.coreFailed) {
      // Only the "rest" answered (no temples/schools/hospitals yet): partial; ask for the core again.
      const restEls = first.els;
      const up = (async () => {
        // Wait until some mirror is out of its cooldown.
        const wait = Math.min(...mirrors.map(cooling));
        if (wait > 0) await sleep(wait + 50);
        const coreEls = await overpass(overpassCoreQuery(lat, lng, r));
        return landmarksFromElements([...coreEls, ...restEls], c, r);
      })();
      return { v: lms, partial: true, upgrade: up };
    }
    if (namedCoreCount(lms) >= MIN_LANDMARKS) {
      const up = first.restPending ? first.restPending.then((els) => landmarksFromElements(els, c, r)) : null;
      return { v: lms, partial: up !== null, upgrade: up };
    }
    const firstEls = first.restPending ? [...first.els, ...(await first.restPending.catch(() => [] as OsmElement[]))] : first.els;
    const narrow = landmarksFromElements(firstEls, c, r);
    const widen = async (): Promise<Landmark[]> => {
      let best = narrow;
      for (const r2 of WIDEN_STEPS) {
        if (r2 <= r) continue;
        try {
          const wide = await pass(lat, lng, r2, true, null);
          best = landmarksFromElements(wide.els, c, r2, 400, { synthesize: true, synthRadiusM: Math.min(r2, SYNTH_RADIUS) });
        } catch {
          break; // keep what we have
        }
        if (namedCoreCount(best) >= MIN_LANDMARKS) break;
      }
      return best;
    };
    const widened = widen();
    background(widened);
    // Do not keep the caller waiting on slow wide passes: after the budget, the narrow
    // set goes out as partial and the widened set replaces it in the cache.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = Symbol("late");
    const res = await Promise.race([
      widened,
      new Promise<typeof late>((ok) => {
        timer = setTimeout(() => ok(late), widenBudget);
        (timer as { unref?: () => void }).unref?.();
      }),
    ]);
    clearTimeout(timer);
    if (res === late) return { v: narrow, partial: true, upgrade: widened };
    return { v: res, partial: false, upgrade: null };
  };

  const info = new Map<string, LandmarkInfo>();
  const lmKey = (lat: number, lng: number, r: number) => `lm:${lat.toFixed(4)},${lng.toFixed(4)},${r}`;
  const clampR = (radiusM: number) => Math.min(5000, Math.max(200, Math.round(radiusM)));

  /**
   * Cold lookup. Overpass (adaptive, mirrors raced) runs first. If it has not answered
   * after fallbackAfterMs (or fails): the bundled seed answers at once when it covers the
   * place, else viewbox-bounded Nominatim POI searches run. The first to succeed wins.
   * Anything partial is cached for 10 min and upgraded in the background.
   */
  const lookup = (lat: number, lng: number, r: number): Promise<LmResult> => {
    const key = lmKey(lat, lng, r);
    let done = false;
    const full = fromOverpass(lat, lng, r);
    background(full);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const trigger = new Promise<void>((res) => {
      timer = setTimeout(res, fallbackAfter);
      (timer as { unref?: () => void }).unref?.();
      full.catch(() => res());
    });
    // The seed (pre-fetched OSM data for demo places) answers sooner than the Nominatim path.
    let seedTimer: ReturnType<typeof setTimeout> | undefined;
    const seedTrigger = new Promise<void>((res) => {
      seedTimer = setTimeout(res, seedAfter);
      (seedTimer as { unref?: () => void }).unref?.();
      full.catch(() => res());
    });
    const fromSeed = seedTrigger.then(() => {
      const s = seedLandmarks(lat, lng, r);
      if (done || !s) throw new Error("no seed");
      return s;
    });
    const partial = trigger.then(async () => {
      if (done) throw new Error("not needed");
      // Give the seed a tick to win first.
      await Promise.resolve();
      if (done || seedNear(lat, lng)) throw new Error("not needed");
      const els = await nominatimArea(lat, lng, r, FALLBACK_PHRASES, () => done);
      const lms = landmarksFromElements(els, { lat, lng }, r);
      // An empty partial must not beat a slow-but-real Overpass answer.
      if (done || lms.length === 0) throw new Error("no fallback POIs");
      return lms;
    });
    const upgradeLater = (p: Promise<Landmark[]>) =>
      background(
        p.then((v) => {
          setCached(key, v, TTL_MS, { src: "overpass" });
          info.set(key, { source: "overpass", partial: false, cache: "miss" });
        }),
      );
    return Promise.any([
      full.then((x) => ({ v: x.v, src: "overpass" as const, partial: x.partial, upgrade: x.upgrade })),
      // Seed = possibly outdated: partial, so the client re-fetches and gets the live set.
      fromSeed.then((v) => ({ v, src: "seed" as const, partial: true, upgrade: null })),
      partial.then((v) => ({ v, src: "nominatim-fallback" as const, partial: true, upgrade: null })),
    ])
      .then(({ v, src, partial: isPartial, upgrade }) => {
        done = true;
        clearTimeout(timer);
        clearTimeout(seedTimer);
        if (src === "overpass" && !isPartial) {
          setCached(key, v, TTL_MS, { src });
          return { v, src, partial: false };
        }
        console.warn(`landmarks ${key}: serving ${v.length} from ${src}${isPartial ? " (partial)" : ""}, upgrading in background`);
        setCached(key, v, PARTIAL_TTL_MS, { src, partial: isPartial });
        if (upgrade) upgradeLater(upgrade);
        else if (src !== "overpass") upgradeLater(full.then((x) => x.upgrade ?? Promise.resolve(x.v)));
        return { v, src, partial: isPartial };
      })
      .catch(async () => {
        done = true;
        clearTimeout(timer);
        clearTimeout(seedTimer);
        // Report the Overpass error (clear and retryable).
        await full;
        throw new GeoError(503, "landmark lookup failed", true);
      });
  };

  const landmarks = (lat: number, lng: number, radiusM = DEFAULT_RADIUS): Promise<Landmark[]> => {
    const r = clampR(radiusM);
    const key = lmKey(lat, lng, r);
    const refresh = () =>
      dedupe(key, () =>
        lookup(lat, lng, r).then((x) => {
          info.set(key, { source: x.src, partial: x.partial, cache: "miss" });
          return x.v;
        }),
      );
    /** Background refresh of a stale entry: only a live Overpass answer may replace it (never seed / Nominatim POIs). */
    const revalidate = () =>
      dedupe(key, async () => {
        const x = await fromOverpass(lat, lng, r);
        if (x.partial && x.upgrade) {
          const v = await x.upgrade;
          setCached(key, v, TTL_MS, { src: "overpass" });
          return v;
        }
        setCached(key, x.v, TTL_MS, { src: "overpass" });
        return x.v;
      });
    const hit = getEntry(key);
    if (hit) {
      const src = hit.e.src ?? info.get(key)?.source ?? "overpass";
      info.set(key, { source: src, partial: !!hit.e.partial, cache: hit.fresh ? "hit" : "stale" });
      if (!hit.fresh) background(hit.e.partial || src !== "overpass" ? refresh() : revalidate());
      return Promise.resolve(hit.e.v as Landmark[]);
    }
    return refresh();
  };

  /** Nearest of the elements; hospitals prefer amenity=hospital and skip specialist ones when a proper one is in range. */
  const pickNearest = (kind: string, els: OsmElement[], lat: number, lng: number, r: number): Landmark | null => {
    let pool = els;
    if (kind === "hospital") {
      const ranked = els.filter((el) => el.tags).map((el) => ({ el, rank: hospitalRank(el.tags!) }));
      const bestRank = Math.min(...ranked.filter((x) => landmarkFromOsm(x.el)).map((x) => x.rank), 9);
      pool = ranked.filter((x) => x.rank === bestRank).map((x) => x.el);
    }
    return landmarksFromElements(pool, { lat, lng }, r, 300)[0] ?? null;
  };

  const nearest = (kind: string, lat: number, lng: number): Promise<NearestResult> =>
    swr(`near3:${kind}:${lat.toFixed(3)},${lng.toFixed(3)}`, async (bg) => {
      // Small radius first: a 25 km query is slow in cities and often times out.
      let best: Landmark | null = null;
      let ttl: number | undefined;
      try {
        for (const r of [8000, 25000]) {
          const els = await overpass(overpassNearestQuery(kind, lat, lng, r));
          best = pickNearest(kind, els, lat, lng, r / 1.2);
          if (best) break;
        }
      } catch (e) {
        // Overpass down: one viewbox-bounded Nominatim search (degraded), then the seed.
        const phrase = kind === "fuel_station" ? "fuel" : kind;
        const els = (await nominatimArea(lat, lng, 15000, [phrase])).filter((el) => landmarkFromOsm(el)?.kind === kind && (kind !== "hospital" || el.tags?.amenity === "hospital"));
        if (els.length) best = pickNearest(kind, els, lat, lng, 15000);
        else {
          const s = kind === "hospital" && !bg ? seedNear(lat, lng) : null;
          if (!s?.nearestHospital?.landmark) throw e;
          best = s.nearestHospital.landmark;
          ttl = PARTIAL_TTL_MS;
        }
      }
      return { v: { landmark: best, distanceKm: best ? Math.round(haversineKm({ lat, lng }, best.pos) * 100) / 100 : null }, ttl };
    });

  return {
    search,
    landmarks,
    nearest,
    status: () => ({
      liveEnabled: true as const,
      nominatimUrl,
      overpassUrls: mirrors,
      cacheEntries: load().size,
      mirrors: mirrors.map((url) => ({ url, coolingDownMs: cooling(url) })),
      seedPlaces: seedPlaces().length,
    }),
    lastLandmarkSource: (lat, lng, radiusM = DEFAULT_RADIUS) => info.get(lmKey(lat, lng, clampR(radiusM)))?.source ?? null,
    lastLandmarkInfo: (lat, lng, radiusM = DEFAULT_RADIUS) => info.get(lmKey(lat, lng, clampR(radiusM))) ?? null,
    lastSearchSource: (q) => searchSources.get(q.trim().replace(/\s+/g, " ").toLowerCase()) ?? null,
  };
}
