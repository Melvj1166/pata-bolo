import { extractPlaceCandidates, haversineKm, normalize, similarity, skeleton, tokenize, toLatinTitle } from "@pata/core";
import type { Lang, QuestionText } from "@pata/core";
import type { GeoPlace } from "../api";

/**
 * Pure helpers for voice-first live mode: which place names to search for, how
 * to rank the geocoder results, and whether to auto-select, ask, or give up.
 */

/** Nominatim address types that are a real town / village / locality (matches the server's list). */
export const SETTLEMENT_TYPES = new Set([
  "city", "town", "village", "hamlet", "suburb", "neighbourhood", "quarter", "locality", "isolated_dwelling",
  "residential", "city_district", "borough", "municipality",
]);
/** Roads are never offered as the place. */
const ROAD_TYPES = new Set([
  "road", "highway", "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "service", "street",
  "footway", "path", "track", "living_street", "pedestrian",
]);
/** Larger settlements sort first among equally good matches. */
const TYPE_BONUS: Record<string, number> = { city: 0.06, town: 0.05, municipality: 0.05, suburb: 0.04, village: 0.04 };

/** Name similarity at or above this is "the caller said this name". */
export const STRONG_SIM = 0.8;
/** Below this a result is not offered in the chooser. */
export const PLAUSIBLE_SIM = 0.65;
/** Strong matches closer than this are the same place (Nominatim returns suburb + residential + admin). */
export const SAME_PLACE_KM = 4;
export const MAX_OPTIONS = 5;

const isNative = (s: string): boolean => /[^\u0000-ɏ]/.test(s);

/** A search query and the candidate the caller actually said (native form for Latin fallbacks). */
export interface PlaceQuery {
  q: string;
  heard: string;
}

/**
 * Queries to send to /api/geo/search for one utterance, best first: the core
 * candidates, then the server's (incl. an LLM villageQuery), each native-script
 * candidate followed by its Latin form. Case-insensitive de-duplication.
 */
export function placeQueries(
  text: string,
  lang: Lang,
  serverCandidates: string[] = [],
  villageQuery: string | null = null,
  max = 6,
): PlaceQuery[] {
  const out: PlaceQuery[] = [];
  const seen = new Set<string>();
  const add = (q: string, heard: string) => {
    const t = q.trim();
    const key = t.toLowerCase();
    if (t.length < 2 || seen.has(key)) return;
    seen.add(key);
    out.push({ q: t, heard });
  };
  const raw = [...extractPlaceCandidates(text, lang), ...serverCandidates, ...(villageQuery ? [villageQuery] : [])];
  let lastNative: string | null = null;
  for (const c of raw) {
    const t = c.trim();
    if (!t) continue;
    if (isNative(t)) {
      lastNative = t;
      add(t, t);
      const lat = toLatinTitle(t);
      if (lat.length >= 3) add(lat, t);
    } else {
      // extractPlaceCandidates puts a native candidate's Latin form right after it.
      const heard = lastNative && skeleton(toLatinTitle(lastNative)) === skeleton(t) ? lastNative : t;
      add(t, heard);
    }
  }
  return out.slice(0, max);
}

function phraseKey(s: string): string {
  return skeleton(tokenize(normalize(s)).join(""));
}

/** Contiguous word windows of a short phrase ("Kothrud Pune" -> "Kothrud Pune", "Kothrud", "Pune"). */
function windows(s: string): string[] {
  const toks = tokenize(normalize(s));
  if (toks.length <= 1 || toks.length > 3) return [toks.join(" ")];
  const out: string[] = [];
  for (let n = toks.length; n >= 1; n--) for (let i = 0; i + n <= toks.length; i++) out.push(toks.slice(i, i + n).join(" "));
  return out;
}

/** All spellings of a place: name, aliases (native names), names by language. */
function placeNames(p: GeoPlace): string[] {
  return [...new Set([p.name, ...(p.aliases ?? []), ...Object.values(p.nameByLang ?? {})].filter((n) => !!n && n.trim()))];
}

/** 0..1: how well the heard candidate matches the place's name (same script directly, else phonetic skeletons). */
export function nameSimilarity(heard: string, place: GeoPlace): number {
  let best = 0;
  for (const w of windows(heard)) {
    const wNorm = w.replace(/\s/g, "");
    const wKey = phraseKey(w);
    for (const n of placeNames(place)) {
      const nNorm = normalize(n).replace(/\s/g, "");
      if (isNative(wNorm) && isNative(nNorm)) best = Math.max(best, similarity(wNorm, nNorm));
      const nKey = phraseKey(n);
      if (wKey.length >= 2 && nKey.length >= 2) best = Math.max(best, similarity(wKey, nKey));
      if (best === 1) return 1;
    }
  }
  return best;
}

const GENERIC_CONTEXT = new Set([
  "india", "district", "subdistrict", "city", "taluk", "taluka", "tehsil", "mandal", "block", "nagar", "road", "colony",
  "ward", "zone", "corporation", "municipal", "west", "east", "north", "south",
]);

/** Phonetic keys of the place's surroundings (display parts after its own name, district, state). */
function contextKeys(p: GeoPlace): string[] {
  const own = new Set(placeNames(p).map(phraseKey));
  const parts = [...p.display.split(",").slice(1), p.district ?? "", p.state ?? ""];
  const keys = new Set<string>();
  for (const part of parts) {
    const words = tokenize(normalize(part)).filter((w) => !/^\d+$/.test(w) && !GENERIC_CONTEXT.has(w));
    if (words.length === 0) continue;
    for (const w of [words.join(""), ...words]) {
      const k = skeleton(w);
      if (k.length >= 3 && !own.has(k)) keys.add(k);
    }
  }
  return [...keys];
}

/**
 * The caller also named something around the place (its district, state or
 * parent city), e.g. "मन्नारगुडी, तिरुवारूर ज़िला" or "Kothrud, Pune".
 * Words of the heard candidate itself do not count.
 */
export function contextMatch(place: GeoPlace, transcript: string, heard: string): boolean {
  const heardKeys = new Set(tokenize(normalize(heard)).map(skeleton));
  const keys = contextKeys(place);
  if (keys.length === 0) return false;
  for (const tok of tokenize(normalize(transcript))) {
    if (GENERIC_CONTEXT.has(tok)) continue;
    const k = skeleton(tok);
    if (k.length < 3 || heardKeys.has(k)) continue;
    if (keys.some((c) => c === k || (k.length >= 5 && c.length >= 5 && similarity(c, k) >= 0.85))) return true;
  }
  return false;
}

export interface PlaceHit {
  place: GeoPlace;
  /** The query that found it. */
  query: string;
  /** What the caller said (shown as 'heard "Y"'). */
  heard: string;
  nameSim: number;
  settlement: boolean;
  context: boolean;
  score: number;
}

export interface SearchResult {
  query: PlaceQuery;
  places: GeoPlace[];
}

export type PlaceDecision =
  | { kind: "auto"; hit: PlaceHit }
  | { kind: "choose"; options: PlaceHit[] }
  | { kind: "none" };

export const isStrong = (h: PlaceHit): boolean => h.settlement && h.nameSim >= STRONG_SIM;
export const isPlausible = (h: PlaceHit): boolean => h.nameSim >= PLAUSIBLE_SIM && !ROAD_TYPES.has(h.place.type ?? "");

/** Score every result of every query; one hit per place id (the best). */
export function scoreHits(results: SearchResult[], transcript: string): PlaceHit[] {
  const byId = new Map<string, PlaceHit>();
  for (const r of results) {
    for (const place of r.places) {
      const nameSim = nameSimilarity(r.query.heard, place);
      const simQ = r.query.q === r.query.heard ? nameSim : Math.max(nameSim, nameSimilarity(r.query.q, place));
      const settlement = SETTLEMENT_TYPES.has(place.type ?? "");
      const context = contextMatch(place, transcript, r.query.heard);
      const score = simQ + (settlement ? 0.3 : 0) + (context ? 0.2 : 0) + (TYPE_BONUS[place.type ?? ""] ?? 0);
      const hit: PlaceHit = { place, query: r.query.q, heard: r.query.heard, nameSim: simQ, settlement, context, score };
      const prev = byId.get(place.id);
      if (!prev || hit.score > prev.score) byId.set(place.id, hit);
    }
  }
  return [...byId.values()].sort((a, b) => b.score - a.score);
}

/** Greedy clusters of hits within SAME_PLACE_KM of the cluster's best hit. */
function cluster(hits: PlaceHit[]): PlaceHit[][] {
  const groups: PlaceHit[][] = [];
  for (const h of hits) {
    const g = groups.find((x) => haversineKm(x[0].place, h.place) <= SAME_PLACE_KM);
    if (g) g.push(h);
    else groups.push([h]);
  }
  return groups;
}

/** True if `outer`'s name appears in `inner`'s address (outer is the city/district around inner). */
function contains(inner: PlaceHit, outer: PlaceHit): boolean {
  const own = phraseKey(inner.place.name);
  const outerKey = phraseKey(outer.place.name);
  if (outerKey === own || outerKey.length < 3) return false;
  return inner.place.display
    .split(",")
    .slice(1)
    .some((part) => phraseKey(part) === outerKey);
}

/**
 * Decide from the accumulated search results:
 * - one strong match (settlement type + name similarity >= 0.8; strong matches within
 *   4 km are one place) -> auto-select it;
 * - several far-apart strong matches -> auto only if exactly one of them has
 *   context (district / state / parent city also heard), else the chooser;
 * - no strong match but plausible ones (name similarity >= 0.65, not a road) -> chooser;
 * - otherwise none.
 * A strong match whose name is just the address of another strong match ("Pune"
 * for "Kothrud, Pune") is context, not the place, and is dropped.
 */
export function decidePlace(results: SearchResult[], transcript: string): PlaceDecision {
  const hits = scoreHits(results, transcript);
  let strong = hits.filter(isStrong);
  strong = strong.filter((s) => !strong.some((t) => t !== s && contains(t, s)));
  if (strong.length > 0) {
    const groups = cluster(strong);
    if (groups.length === 1) return { kind: "auto", hit: groups[0][0] };
    const withContext = groups.filter((g) => g.some((h) => h.context));
    if (withContext.length === 1) return { kind: "auto", hit: withContext[0].find((h) => h.context) ?? withContext[0][0] };
    const ordered = [...withContext, ...groups.filter((g) => !withContext.includes(g))];
    return { kind: "choose", options: ordered.map((g) => g[0]).slice(0, MAX_OPTIONS) };
  }
  const plausible = hits.filter(isPlausible);
  if (plausible.length > 0) return { kind: "choose", options: cluster(plausible).map((g) => g[0]).slice(0, MAX_OPTIONS) };
  return { kind: "none" };
}

/**
 * Follow-up queries when nothing strong was found: the Latin names of close
 * non-settlement matches. A native query often finds only a station or depot
 * tagged name:hi ("कोथरूड" -> "Kothrud" metro station); its Latin name then finds
 * the locality itself.
 */
export function refineQueries(results: SearchResult[], transcript: string, max = 2): PlaceQuery[] {
  const tried = new Set(results.map((r) => r.query.q.toLowerCase()));
  const out: PlaceQuery[] = [];
  for (const h of scoreHits(results, transcript)) {
    if (out.length >= max) break;
    if (isStrong(h) || h.nameSim < 0.75 || isNative(h.place.name)) continue;
    const key = h.place.name.toLowerCase();
    if (tried.has(key) || out.some((o) => o.q.toLowerCase() === key)) continue;
    out.push({ q: h.place.name, heard: h.heard });
  }
  return out;
}

/** "Pune District, Maharashtra" (district without a trailing "District" duplicate). */
export function placeArea(p: GeoPlace): string {
  const parts = [p.district, p.state].filter((x): x is string => !!x);
  if (parts.length === 0) return p.display.split(",").slice(1, 3).join(",").trim();
  return parts.join(", ");
}

/** The first question when no place is set yet, in the caller's language. */
export const PLACE_QUESTION: Record<Lang, QuestionText> = {
  hi: {
    native: "मरीज़ कहाँ है? कौन सा गाँव या मोहल्ला, और कौन सा ज़िला?",
    roman: "Mareez kahaan hai? Kaun sa gaon ya mohalla, aur kaun sa zila?",
    en: "Where is the patient? Which village or locality, and which district?",
  },
  ta: {
    native: "நோயாளி எங்கே இருக்காங்க? எந்த ஊர், எந்த மாவட்டம்?",
    roman: "Noyaali enge irukkaanga? Endha oor, endha maavattam?",
    en: "Where is the patient? Which village or town, which district?",
  },
  ml: {
    native: "രോഗി എവിടെയാണ്? ഏത് സ്ഥലം, ഏത് ജില്ല?",
    roman: "Rogi evideyaanu? Ethu sthalam, ethu jilla?",
    en: "Where is the patient? Which place, which district?",
  },
  en: {
    native: "Where is the patient? Which village, town or locality, and which district?",
    roman: "",
    en: "Ask for the place first; a nearby landmark comes next.",
  },
};

/** Fewer named landmarks than this: tell the call-taker to ask for a bigger landmark. */
export const SPARSE_LANDMARKS = 6;
