import type { Landmark } from "../types";
import { normalize, tokenize } from "../normalize";
import { similarity } from "../match";
import { skeleton } from "../translit";
import { KIND_WORDS, RELATION_WORDS, YES_WORDS } from "../seed/lexicon";
import { GENERIC_NAME_WORDS, LIVE_KIND_WORDS, REFERENCE_ONLY_KINDS } from "../seed/liveLexicon";

let genericSet: Set<string> | null = null;
let genericLong: string[] = [];

function generics(): Set<string> {
  if (genericSet) return genericSet;
  const words = [...GENERIC_NAME_WORDS, "india", "indian", "temple", "s"];
  // Locality/road words ("nagar", "sadak") are generic only as whole words: as a
  // prefix "nakar" would swallow "Nagarjuna", "Nagaraj".
  const exactOnly: string[] = [];
  for (const table of [KIND_WORDS, LIVE_KIND_WORDS]) {
    for (const byKind of Object.values(table)) {
      for (const [kind, list] of Object.entries(byKind)) {
        (REFERENCE_ONLY_KINDS.includes(kind as never) ? exactOnly : words).push(...(list ?? []));
      }
    }
  }
  const keysOf = (ws: string[]) => ws.flatMap((w) => tokenize(normalize(w))).map(skeleton).filter(Boolean);
  const prefixable = new Set(keysOf(words));
  genericSet = new Set([...prefixable, ...keysOf(exactOnly)]);
  genericLong = [...prefixable].filter((g) => g.length >= 5);
  return genericSet;
}

/** True for honorifics / institution words / kind words ("sri", "mandir", "கோவில்", "school"). */
export function isGenericKey(key: string): boolean {
  const g = generics();
  return g.has(key) || genericLong.some((x) => key.startsWith(x));
}

let fillerSet: Set<string> | null = null;
/** Relation / yes / filler words: never part of a joined-token name match. */
function isFillerKey(key: string): boolean {
  if (!fillerSet) {
    const w = [...Object.values(RELATION_WORDS).flat(), ...YES_WORDS, "wala", "wali", "wale", "vala", "hai", "hain", "ke", "ka", "ki", "ko", "se", "mein"];
    fillerSet = new Set(w.flatMap((x) => tokenize(normalize(x))).map(skeleton));
  }
  return fillerSet.has(key) || isGenericKey(key);
}

/** Skeleton keys of a village's names (to ignore inside landmark names). */
export function villageKeys(names: string[]): Set<string> {
  const out = new Set<string>();
  for (const n of names) for (const t of tokenize(normalize(n))) {
    const k = skeleton(t);
    if (k.length >= 4) out.add(k);
  }
  return out;
}

/** Distinctive skeleton keys of a name: "Sri Hanuman Mandir" -> ["anuman"]. */
export function distinctiveKeys(name: string): string[] {
  const out: string[] = [];
  for (const t of tokenize(normalize(name))) {
    const k = skeleton(t);
    if (k.length < 2 || isGenericKey(k) || out.includes(k)) continue;
    out.push(k);
  }
  return out;
}

const cache = new WeakMap<Landmark, string[][]>();

/** Key lists of every name variant of a landmark (empty variants dropped, deduped). */
export function landmarkKeySets(lm: Landmark): string[][] {
  const hit = cache.get(lm);
  if (hit) return hit;
  // A synthesised name ("Temple near Rampur") is a description, not a name anyone says.
  if (lm.synthetic) return [];
  const variants = [...Object.values(lm.name), ...lm.instanceAliases];
  const seen = new Set<string>();
  const sets: string[][] = [];
  for (const v of variants) {
    // Never match on a tiny key (< 3 letters, "se" of "Jay") or a yes/no word ("सही", "sari"):
    // "Jay Bhavani Nagar" is then not matchable by name at all, only by kind.
    const keys = distinctiveKeys(v).filter((k) => k.length >= 3 && !answerKeys().has(k));
    const sig = keys.join(" ");
    if (keys.length === 0 || seen.has(sig)) continue;
    seen.add(sig);
    sets.push(keys);
  }
  cache.set(lm, sets);
  return sets;
}

let answerSet: Set<string> | null = null;
/** Skeletons of yes/no words ("haan", "सही", "சரி", "ശരി", "nahi"...). */
function answerKeys(): Set<string> {
  if (!answerSet) {
    const no = ["nahi", "nahin", "नहीं", "नही", "na", "illa", "இல்ல", "இல்லை", "alla", "illa", "അല്ല", "ഇല്ല", "no"];
    answerSet = new Set([...YES_WORDS, ...no].flatMap((w) => tokenize(normalize(w))).map(skeleton).filter(Boolean));
  }
  return answerSet;
}

// Skeletons of short Indian-language suffixes allowed after a 3-letter name key
// (ji, ke, ka, ki, la, il, in, te, ude ...).
const SHORT_SUFFIX = new Set(["si", "k", "ke", "ka", "ki", "ko", "l", "la", "le", "il", "in", "te", "ute", "ut", "t", "n", "u", "e", "o"]);

/** Does one utterance key match one name key? */
export function keyMatches(u: string, a: string): boolean {
  if (a.length <= 2) return u === a;
  if (similarity(u, a) >= (a.length <= 5 ? 0.8 : 0.75)) return true;
  if (u.startsWith(a)) {
    const rest = u.slice(a.length);
    return a.length >= 4 ? rest.length <= 8 : SHORT_SUFFIX.has(rest);
  }
  return false;
}

export interface NameHit {
  id: string;
  /** Number of distinctive name keys heard. */
  matched: number;
  /** Utterance token indices used. */
  tokens: number[];
}

/**
 * Match utterance tokens (already normalized, village span removed) against the
 * names of the landmarks. A name variant matches when all its distinctive keys are
 * heard (2 keys: one long key of >= 7 letters is enough; 3+ keys: >= 2/3 of them). Adjacent utterance tokens are also tried
 * joined ("mari amman" ~ "Mariamman"). Within one kind only the most specific
 * matches are kept ("Shiv Parvati Mandir" beats "Shiv Mandir" when both are heard).
 */
export function matchLandmarkNames(tokens: string[], landmarks: Landmark[], ignoreKeys: Set<string> = new Set()): NameHit[] {
  const uKeys = tokens.map((t) => skeleton(t));
  const ignored = (k: string) => [...ignoreKeys].some((g) => keyMatches(k, g));
  // Adjacent tokens joined ("mari amman" ~ "Mariamman"), never with a generic/lexicon word
  // ("वाला घर" -> "valkar" must not become "Palkar").
  const joined = uKeys.map((k, i) =>
    i + 1 < uKeys.length && k.length >= 2 && !isFillerKey(k) && !isFillerKey(uKeys[i + 1]) ? k + uKeys[i + 1] : "",
  );
  const hits: (NameHit & { kind: string })[] = [];
  for (const lm of landmarks) {
    let best: NameHit | null = null;
    for (const allKeys of landmarkKeySets(lm)) {
      // Words of the village name are not distinctive inside that village ("..., Mannargudi").
      const keys = ignoreKeys.size ? allKeys.filter((k) => !ignored(k)) : allKeys;
      if (keys.length === 0) continue;
      const used: number[] = [];
      let count = 0;
      let longHit = false;
      for (const a of keys) {
        let idx = uKeys.findIndex((u, i) => !used.includes(i) && !isGenericKey(u) && keyMatches(u, a));
        if (idx < 0) {
          idx = joined.findIndex((j, i) => j !== "" && !used.includes(i) && a.length >= 5 && (j === a || similarity(j, a) >= 0.85));
          if (idx >= 0) used.push(idx + 1);
        }
        if (idx >= 0) {
          used.push(idx);
          count++;
          if (a.length >= 7) longHit = true;
        }
      }
      // 1 key: it; 2 keys: both, or one long one ("Rajagopalaswamy" of "Sri Vidya Rajagopalaswamy"); 3+: 2/3.
      const need = keys.length === 1 ? 1 : keys.length === 2 ? (longHit ? 1 : 2) : Math.ceil((keys.length * 2) / 3);
      if (count >= need && (!best || count > best.matched)) best = { id: lm.id, matched: count, tokens: used };
    }
    if (best) hits.push({ ...best, kind: lm.kind });
  }
  return hits
    .filter((h) => !hits.some((o) => o.kind === h.kind && o.matched > h.matched))
    .map(({ id, matched, tokens: t }) => ({ id, matched, tokens: t }));
}
