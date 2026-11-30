import type { Extraction, LandmarkKind, Scenario } from "./types";
import { normalize, tokenize } from "./normalize";
import { findAlias, findFuzzyNative, isNonLatin, similarity } from "./match";
import { KIND_WORDS, RELATION_WORDS } from "./seed/lexicon";
import { extractLive } from "./live/extract";

type Relation = Extraction["relations"][number];

/**
 * Deterministic rule-based extractor (primary). Pure function.
 */
export function extractRules(input: string, scenario: Scenario): Extraction {
  // Live (OpenStreetMap) scenarios use the live extractor; scripted ones are unchanged.
  if (scenario.live) return extractLive(input, scenario);
  const full = normalize(input);

  // 1-2. Village first, then strip the matched span so e.g. "kadavu" inside
  // "Puthenkadavu" is not mistaken for the ferry.
  let text = full;
  let tokens = tokenize(text);
  let villageId: string | null = null;
  for (const name of scenario.village.names) {
    const m = findAlias(text, tokens, name);
    if (!m) continue;
    villageId = scenario.village.id;
    if (m.native) {
      text = normalize(text.replace(normalize(name), " "));
      tokens = tokenize(text);
    } else {
      tokens = tokens.filter((_, i) => i < m.start || i >= m.end);
      text = tokens.join(" ");
    }
    break;
  }
  // 1b. Fuzzy fallback for native-script spellings not in the names list; the
  // matched tokens are removed the same way.
  if (villageId === null) {
    for (const name of scenario.village.names) {
      const m = findFuzzyNative(tokens, name);
      if (!m) continue;
      villageId = scenario.village.id;
      tokens = tokens.filter((_, i) => i < m.start || i >= m.end);
      text = tokens.join(" ");
      break;
    }
  }

  const consumed = new Set<number>();
  const matches = (alias: string): boolean => {
    const m = findAlias(text, tokens, alias);
    if (!m) return false;
    if (!m.native) for (let i = m.start; i < m.end; i++) consumed.add(i);
    return true;
  };
  const anyMatch = (aliases: string[]): boolean => {
    let hit = false;
    for (const a of aliases) if (matches(a)) hit = true;
    return hit;
  };

  // 4. Kinds (scenario language + English only).
  const langs = scenario.lang === "en" ? (["en"] as const) : ([scenario.lang, "en"] as const);
  const kindsMentioned: LandmarkKind[] = [];
  const kindAliases: string[] = [];
  for (const lang of langs) {
    const table = KIND_WORDS[lang];
    for (const kind of Object.keys(table) as LandmarkKind[]) {
      const words = table[kind] ?? [];
      kindAliases.push(...words);
      if (!kindsMentioned.includes(kind) && anyMatch(words)) kindsMentioned.push(kind);
    }
  }

  // 5. Instances.
  const instanceIds: string[] = [];
  const featureAliases: string[] = [];
  const instanceAliases: string[] = [];
  for (const lm of scenario.landmarks) {
    instanceAliases.push(...lm.instanceAliases);
    featureAliases.push(...(lm.featureAliases ?? []));
    const named = lm.instanceAliases.length > 0 && anyMatch(lm.instanceAliases);
    const featured = lm.kind === "residence" && !!lm.featureAliases && anyMatch(lm.featureAliases);
    const sameKind = scenario.landmarks.filter((o) => o.kind === lm.kind).length;
    const unique =
      lm.kind !== scenario.anchorKind &&
      lm.kind !== "residence" &&
      sameKind === 1 &&
      kindsMentioned.includes(lm.kind);
    if ((named || featured || unique) && !instanceIds.includes(lm.id)) instanceIds.push(lm.id);
  }

  // 6. Relations.
  const relations: Relation[] = [];
  for (const rel of Object.keys(RELATION_WORDS) as Relation[]) {
    if (anyMatch(RELATION_WORDS[rel])) relations.push(rel);
  }

  // Unclear words: single token >= 5 chars, similarity 0.70-0.79 to a single-word Latin alias, no match.
  const candidates = [...kindAliases, ...instanceAliases, ...featureAliases, ...scenario.village.names]
    .map(normalize)
    .filter((a) => a !== "" && !isNonLatin(a) && !a.includes(" "));
  const unclearWords: string[] = [];
  tokens.forEach((tok, i) => {
    if (consumed.has(i) || tok.length < 5 || isNonLatin(tok) || unclearWords.includes(tok)) return;
    const best = candidates.reduce((mx, a) => Math.max(mx, similarity(tok, a)), 0);
    if (best >= 0.7 && best < 0.8) unclearWords.push(tok);
  });

  // 7. Translation by fuzzy match to a scripted turn.
  let translationEn: string | null = null;
  if (full !== "") {
    let best = 0.6;
    for (const turn of scenario.turns) {
      for (const form of [turn.native, turn.roman]) {
        const s = similarity(full, normalize(form));
        if (s >= best) {
          best = s;
          translationEn = turn.en;
        }
      }
    }
  }

  return { villageId, kindsMentioned, instanceIds, relations, unclearWords, translationEn, source: "rules" };
}
