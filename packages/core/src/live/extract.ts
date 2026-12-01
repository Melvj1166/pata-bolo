import type { Extraction, Lang, LandmarkKind, Scenario } from "../types";
import { normalize, tokenize } from "../normalize";
import { findAlias, findFuzzyNative, isNonLatin, similarity } from "../match";
import { skeleton, toLatinTitle } from "../translit";
import { KIND_WORDS, RELATION_WORDS, YES_WORDS } from "../seed/lexicon";
import { GENERIC_NAME_WORDS, HOUSE_WORDS, LIVE_KIND_WORDS, PLACE_CUES, REFERENCE_ONLY_KINDS } from "../seed/liveLexicon";
import { keyMatches, matchLandmarkNames, villageKeys } from "./names";

type Relation = Extraction["relations"][number];
type Span = { start: number; end: number };

/**
 * Find a normalized alias in tokens, skipping consumed tokens.
 * Latin: same rule as findAlias (similarity >= 0.80, or prefix for aliases >= 4 chars).
 * Native: the window of the alias's token count contains it (agglutination).
 */
const CHILLU_BASE: Record<string, string> = { "ൾ": "ള", "ൻ": "ന", "ർ": "ര", "ൽ": "ല", "ൺ": "ണ" };

/**
 * Inflection stem of a native word: Tamil/Malayalam case endings replace a final
 * pulli/virama or chillu ("கோவில்" -> "கோவிலுக்கு", "സ്കൂൾ" -> "സ്കൂളിന്റെ").
 */
export function nativeStem(alias: string): string | null {
  const last = alias[alias.length - 1];
  if (CHILLU_BASE[last]) return alias.slice(0, -1) + CHILLU_BASE[last];
  if ((last === "\u0BCD" || last === "\u0D4D") && [...alias].length >= 4) return alias.slice(0, -1);
  return null;
}

function spanOf(tokens: string[], alias: string, consumed: Set<number>): Span | null {
  if (alias === "") return null;
  const n = alias.split(" ").length;
  const native = isNonLatin(alias);
  const stem = native ? nativeStem(alias) : null;
  for (let i = 0; i + n <= tokens.length; i++) {
    let free = true;
    for (let j = i; j < i + n; j++) if (consumed.has(j)) free = false;
    if (!free) continue;
    const win = tokens.slice(i, i + n).join(" ");
    if (native ? win.includes(alias) || (stem !== null && win.includes(stem)) : !isNonLatin(win) && (similarity(win, alias) >= 0.8 || (alias.length >= 4 && win.startsWith(alias)))) {
      return { start: i, end: i + n };
    }
  }
  return null;
}

/** Map of normalized kind word -> kinds, for the caller language + English (scripted + live tables). */
function kindWordMap(lang: Lang): Map<string, LandmarkKind[]> {
  const map = new Map<string, LandmarkKind[]>();
  const langs: Lang[] = lang === "en" ? ["en"] : [lang, "en"];
  for (const table of [KIND_WORDS, LIVE_KIND_WORDS]) {
    for (const l of langs) {
      for (const [kind, words] of Object.entries(table[l]) as [LandmarkKind, string[]][]) {
        for (const w of words) {
          const a = normalize(w);
          if (!a) continue;
          const ks = map.get(a) ?? [];
          if (!ks.includes(kind)) ks.push(kind);
          map.set(a, ks);
        }
      }
    }
  }
  // A word under several kinds in one language defines a group (ml palli = church/mosque).
  // Unify kinds of the same word across tables (done above) - nothing else to do.
  return map;
}
const kindMapCache = new Map<Lang, { map: Map<string, LandmarkKind[]>; aliases: string[] }>();
function kindWords(lang: Lang) {
  let hit = kindMapCache.get(lang);
  if (!hit) {
    const map = kindWordMap(lang);
    // Longest first so "police station" / "பள்ளிவாசல்" win over "station" / "பள்ளி".
    const aliases = [...map.keys()].sort((a, b) => b.length - a.length);
    hit = { map, aliases };
    kindMapCache.set(lang, hit);
  }
  return hit;
}

/** Remove the village name (exact, native fuzzy, or phonetic skeleton match). */
function stripVillage(text: string, sc: Scenario): { found: boolean; text: string; tokens: string[] } {
  let tokens = tokenize(text);
  for (const name of sc.village.names) {
    const m = findAlias(text, tokens, name);
    if (!m) continue;
    if (m.native) text = normalize(text.replace(normalize(name), " "));
    else text = tokens.filter((_, i) => i < m.start || i >= m.end).join(" ");
    return { found: true, text, tokens: tokenize(text) };
  }
  for (const name of sc.village.names) {
    const m = findFuzzyNative(tokens, name);
    if (!m) continue;
    tokens = tokens.filter((_, i) => i < m.start || i >= m.end);
    return { found: true, text: tokens.join(" "), tokens };
  }
  // Phonetic: a Latin OSM name vs native speech ("Kothrud" ~ "कोथरूड") or the reverse.
  const uKeys = tokens.map(skeleton);
  for (const name of sc.village.names) {
    const keys = tokenize(normalize(name)).map(skeleton).filter((k) => k.length >= 2);
    if (keys.length === 0 || keys.join("").length < 4) continue;
    for (let i = 0; i + keys.length <= tokens.length; i++) {
      const ok = keys.every((k, j) => keyMatches(uKeys[i + j], k) && (k.length >= 4 || uKeys[i + j] === k));
      // also the whole name glued into one token ("puthen kadavu" spoken as one word)
      const glued = keys.length > 1 && keyMatches(uKeys[i], keys.join(""));
      if (ok || glued) {
        const len = ok ? keys.length : 1;
        tokens = tokens.filter((_, t) => t < i || t >= i + len);
        return { found: true, text: tokens.join(" "), tokens };
      }
    }
  }
  return { found: false, text, tokens };
}

const norms = (list: string[]) => list.map(normalize).filter(Boolean).sort((a, b) => b.length - a.length);

/**
 * House descriptor heard in normalized tokens, or null. Needs colour + part
 * ("neela gate"), colour + residence word ("pachai veedu"), colour + weak part
 * ("green shop") or a strong part + residence word ("gate wala ghar").
 * Returns the colour/part words in spoken order.
 */
export function detectHouseFeature(text: string): string | null {
  const tokens = tokenize(normalize(text));
  const consumed = new Set<number>();
  const find = (list: string[]): number[] => {
    const idx: number[] = [];
    for (const a of norms(list)) {
      const s = spanOf(tokens, a, consumed);
      if (!s) continue;
      for (let i = s.start; i < s.end; i++) {
        consumed.add(i);
        idx.push(i);
      }
    }
    return idx;
  };
  const colour = find(HOUSE_WORDS.colour);
  const part = find(HOUSE_WORDS.part);
  const weak = find(HOUSE_WORDS.weakPart);
  const res = find(HOUSE_WORDS.residence);
  const ok = (colour.length && (part.length || weak.length || res.length)) || (part.length && res.length);
  if (!ok) return null;
  const idx = [...new Set([...colour, ...part, ...weak])].sort((a, b) => a - b);
  return idx.map((i) => tokens[i]).join(" ");
}

/**
 * Live-mode rule extractor (used by extractRules when scenario.live is set).
 * Pure. Matches the caller's words against the area's REAL landmark names
 * (phonetic skeletons, so Devanagari/Tamil/Malayalam speech matches Latin OSM names),
 * the kind words (scripted + live lexicon, caller language + English), relations
 * and house descriptors.
 */
/** Filler that may accompany a yes-word in a pure confirmation ("हां, सही है", "yes, correct sir"). */
const CONFIRM_FILLER = new Set(
  ["hai", "है", "hain", "हैं", "ji", "जी", "sir", "madam", "haa", "ok", "okay", "bilkul", "बिल्कुल", "right", "ya", "yeah", "haanji", "हांजी", "हाँजी",
    "achha", "acha", "अच्छा", "exactly", "that", "is", "its", "it's", "yes", "correct", "aamaam", "ஆமாம்", "தான்", "than", "aanu", "ആണ്", "athe"].map(normalize),
);

/**
 * A pure confirmation turn: every token is a yes-word (or contains one, e.g. "ശരിയാണ്")
 * or confirmation filler, and at least one yes-word is present. Checked BEFORE landmark
 * matching so "हां, सही है" is never read as a landmark ("सही" ~ "Jay").
 */
export function isPureConfirmation(text: string): boolean {
  const tokens = tokenize(normalize(text));
  if (tokens.length === 0) return false;
  const yes = YES_WORDS.map(normalize);
  const isYes = (t: string) => yes.some((w) => (isNonLatin(w) ? t.includes(w) : t === w || (w.length >= 4 && t.startsWith(w))));
  return tokens.some(isYes) && tokens.every((t) => isYes(t) || CONFIRM_FILLER.has(t));
}

export function extractLive(input: string, sc: Scenario): Extraction {
  if (isPureConfirmation(input)) {
    return {
      villageId: null, kindsMentioned: [], instanceIds: [], relations: [], unclearWords: [], translationEn: null,
      source: "rules", houseFeature: null, villageQuery: null, kindGroups: [],
    };
  }
  const full = normalize(input);
  const v = stripVillage(full, sc);
  const tokens = v.tokens;

  // Kinds, grouped by word.
  const { map, aliases } = kindWords(sc.lang);
  const consumed = new Set<number>();
  const groups: { kinds: LandmarkKind[]; pos: number }[] = [];
  const kindsMentioned: LandmarkKind[] = [];
  for (const a of aliases) {
    const s = spanOf(tokens, a, consumed);
    if (!s) continue;
    for (let i = s.start; i < s.end; i++) consumed.add(i);
    // Locality words ("gaon", "nagar", "தெரு") mostly describe the caller's own village:
    // consumed, never a mentioned kind (named localities still match by name below).
    const kinds = map.get(a)!.filter((k) => k !== "locality");
    if (kinds.length === 0) continue;
    for (const k of kinds) if (!kindsMentioned.includes(k)) kindsMentioned.push(k);
    const g = groups.find((x) => x.kinds.join() === kinds.join());
    if (g) g.pos = Math.min(g.pos, s.start);
    else groups.push({ kinds: [...kinds], pos: s.start });
  }
  groups.sort((a, b) => a.pos - b.pos);

  // Instances: by name, or the only instance of a mentioned kind.
  const nameHits = matchLandmarkNames(tokens, sc.landmarks, villageKeys(sc.village.names));
  const instanceIds = nameHits.map((h) => h.id);
  for (const h of nameHits) for (const t of h.tokens) consumed.add(t);
  // "Only instance" is judged per word group: ml "palli" with 2 churches + 1 mosque is not unique.
  for (const g of groups) {
    const inst = sc.landmarks.filter((o) => o.kind !== "residence" && g.kinds.includes(o.kind));
    if (inst.length === 1 && !instanceIds.includes(inst[0].id)) instanceIds.push(inst[0].id);
  }

  // Relations.
  const relations: Relation[] = [];
  const text = tokens.join(" ");
  for (const rel of Object.keys(RELATION_WORDS) as Relation[]) {
    for (const w of RELATION_WORDS[rel]) {
      const m = findAlias(text, tokens, w);
      if (!m) continue;
      if (!m.native) for (let i = m.start; i < m.end; i++) consumed.add(i);
      if (!relations.includes(rel)) relations.push(rel);
    }
  }

  const houseFeature = detectHouseFeature(text);

  // Unclear words: Latin token >= 5 chars, similarity 0.70-0.79 to a kind word or a name word.
  const cands = new Set<string>();
  for (const a of aliases) if (!isNonLatin(a) && !a.includes(" ")) cands.add(a);
  for (const lm of sc.landmarks) {
    for (const nm of Object.values(lm.name)) for (const t of tokenize(normalize(nm))) if (t.length >= 5 && !isNonLatin(t)) cands.add(t);
  }
  const unclearWords: string[] = [];
  tokens.forEach((tok, i) => {
    if (consumed.has(i) || tok.length < 5 || isNonLatin(tok) || unclearWords.includes(tok)) return;
    let best = 0;
    for (const a of cands) best = Math.max(best, similarity(tok, a));
    if (best >= 0.7 && best < 0.8) unclearWords.push(tok);
  });

  return {
    villageId: v.found ? sc.village.id : null,
    kindsMentioned,
    instanceIds,
    relations,
    unclearWords,
    translationEn: null,
    source: "rules",
    houseFeature,
    villageQuery: v.found ? null : extractPlaceCandidates(input, sc.lang)[0] ?? null,
    kindGroups: groups,
  };
}

// ---------------------------------------------------------------- place candidates

const STOP_LATIN = new Set([
  "the", "a", "an", "is", "my", "our", "he", "she", "his", "her", "it", "i", "we", "you", "please", "help", "come", "fast",
  "hai", "hain", "ho", "ke", "ka", "ki", "ko", "se", "par", "pe", "wala", "wali", "wale", "mein", "me", "mai", "main", "aur",
  "papa", "mummy", "amma", "appa", "achan", "ente", "father", "mother", "dad", "mom", "son", "grandmother", "husband", "wife",
  "gir", "gaye", "gaya", "gayi", "fallen", "fell", "collapsed", "ambulance", "emergency", "village", "town", "city", "near",
  "house", "home", "ghar", "veedu", "here", "there", "this", "that", "from", "calling", "am", "are", "was", "in", "at", "to",
  "and", "or", "of", "not", "no", "yes", "ji", "bhai", "sir", "madam", "hello", "jaldi", "aaiye", "bachao", "ek", "do",
]);

let lexTokens: Set<string> | null = null;
function lexiconTokens(): Set<string> {
  if (lexTokens) return lexTokens;
  const all: string[] = [...GENERIC_NAME_WORDS, ...YES_WORDS, ...HOUSE_WORDS.residence, ...HOUSE_WORDS.colour, ...HOUSE_WORDS.part, ...HOUSE_WORDS.weakPart];
  // Reference-only kind words (locality/road) are left out so place candidates ("Ashok Colony", "Anna Salai") are unchanged.
  for (const t of [KIND_WORDS, LIVE_KIND_WORDS]) {
    for (const byKind of Object.values(t)) {
      for (const [k, l] of Object.entries(byKind)) if (!REFERENCE_ONLY_KINDS.includes(k as LandmarkKind)) all.push(...(l ?? []));
    }
  }
  for (const l of Object.values(RELATION_WORDS)) all.push(...l);
  lexTokens = new Set(all.flatMap((w) => tokenize(normalize(w))));
  return lexTokens;
}

function isLexical(tok: string): boolean {
  if (STOP_LATIN.has(tok) || lexiconTokens().has(tok)) return true;
  // Native token that contains a lexicon word (agglutinated: "मंदिर", "பக்கத்துல").
  if (isNonLatin(tok)) {
    for (const w of lexiconTokens()) if (isNonLatin(w) && w.length >= 3 && tok.startsWith(w)) return true;
  }
  return false;
}

/**
 * Place-name candidates heard in a caller/call-taker utterance, best first, for
 * /api/geo/search. Uses locative cues ("in X", "X mein", "X gaon", "X-la", "X-il",
 * "X में", "புதூர்ல", "പുത്തൻകടവിൽ"), place-like endings (-pur, -nagar, -puram, -kadavu),
 * capitalised Latin phrases and, for a short utterance, the whole text. Native
 * candidates are followed by a rough Latin transliteration. Pure; max 6.
 */
export function extractPlaceCandidates(text: string, lang: Lang): string[] {
  const raw = text.normalize("NFC");
  const tokens = tokenize(normalize(raw));
  const rawWords = raw.split(/[\s,.;:!?।]+/).filter(Boolean);
  const out: string[] = [];
  const push = (s: string) => {
    const t = s.trim();
    if (t.length < 3) return;
    const key = t.toLowerCase();
    if (out.some((o) => o.toLowerCase() === key)) return;
    out.push(isNonLatin(t) ? t : t.replace(/\b[a-z]/g, (c) => c.toUpperCase()));
  };
  const ok = (t: string | undefined): t is string => !!t && t.length >= 3 && !isLexical(t) && !/^\d+$/.test(t);

  // 0. Short utterance of content words only ("Kothrud Pune", "Mannargudi"): the whole phrase first.
  const content0 = tokens.filter((t) => ok(t));
  if (tokens.length <= 4 && content0.length > 0 && content0.length === tokens.length) push(content0.join(" "));

  // 1. Cue words after the name ("X mein", "X gaon", "Pudhur-la", "X में").
  const after = new Set([...PLACE_CUES.latinAfter, ...PLACE_CUES.nativeAfter.map(normalize)]);
  const before = new Set(PLACE_CUES.latinBefore);
  tokens.forEach((t, i) => {
    if (after.has(t) && i > 0 && ok(tokens[i - 1])) {
      if (i > 1 && ok(tokens[i - 2]) && !isNonLatin(tokens[i - 2]) && /^[A-Z]/.test(rawWordFor(rawWords, tokens[i - 2]))) push(`${tokens[i - 2]} ${tokens[i - 1]}`);
      push(tokens[i - 1]);
    }
    if (before.has(t) && ok(tokens[i + 1])) {
      if (ok(tokens[i + 2]) && /^[A-Z]/.test(rawWordFor(rawWords, tokens[i + 2]))) push(`${tokens[i + 1]} ${tokens[i + 2]}`);
      push(tokens[i + 1]);
    }
  });

  // 2. Native locative suffix glued on ("புதூர்ல", "மதுரையில்", "പുത്തൻകടവിൽ").
  if (lang === "ta" || lang === "ml") {
    for (const t of tokens) {
      if (!isNonLatin(t) || isLexical(t)) continue;
      for (const suf of PLACE_CUES.nativeSuffix) {
        if (t.endsWith(suf) && t.length - suf.length >= 3) {
          let stem = t.slice(0, -suf.length);
          if (lang === "ml" && (suf === "ിൽ" || suf === "യിൽ")) stem += "്";
          if (!isLexical(stem)) push(stem);
          break;
        }
      }
    }
  }

  // 3. Place-like endings.
  for (const t of tokens) {
    if (!ok(t)) continue;
    const ends = isNonLatin(t) ? PLACE_CUES.nativeEndings : PLACE_CUES.latinEndings;
    if (ends.some((e) => t.endsWith(normalize(e)) && t.length >= normalize(e).length + 2)) push(t);
  }

  // 4. Capitalised Latin phrases (not the first word of the text).
  for (let i = 1; i < rawWords.length; i++) {
    const w = rawWords[i].replace(/[^\p{L}\p{M}-]/gu, "");
    if (!/^[A-Z][a-z]/.test(w) || !ok(normalize(w))) continue;
    let phrase = w;
    while (i + 1 < rawWords.length && /^[A-Z][a-z]/.test(rawWords[i + 1]) && ok(normalize(rawWords[i + 1]))) phrase += ` ${rawWords[++i].replace(/[^\p{L}\p{M}-]/gu, "")}`;
    push(normalize(phrase));
  }

  // 5. Short utterance: the content words themselves ("Mannargudi", "Kothrud Pune").
  if (out.length === 0) {
    const content = tokens.filter((t) => ok(t));
    if (content.length > 0 && content.length <= 3) push(content.join(" "));
  }

  // Native candidates: add a rough Latin form after each.
  const final: string[] = [];
  for (const c of out) {
    final.push(c);
    if (isNonLatin(c)) {
      const lat = toLatinTitle(c);
      if (lat.length >= 3 && !final.includes(lat) && !out.includes(lat)) final.push(lat);
    }
  }
  return final.slice(0, 6);
}

function rawWordFor(rawWords: string[], tok: string): string {
  return rawWords.find((w) => normalize(w) === tok) ?? "";
}
