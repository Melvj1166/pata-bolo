import { distance } from "fastest-levenshtein";
import { normalize } from "./normalize";

/** Normalized Levenshtein similarity in [0, 1]. */
export function similarity(a: string, b: string): number {
  const m = Math.max(a.length, b.length);
  return m === 0 ? 1 : 1 - distance(a, b) / m;
}

/** True if the (normalized) alias contains any non-Latin script character. */
export function isNonLatin(alias: string): boolean {
  return /[^\u0000-ɏ]/.test(alias);
}

export type AliasMatch = { native: true } | { native: false; start: number; end: number } | null;

/**
 * Fuzzy fallback for a non-Latin name (village names): speech recognisers spell
 * native-script names inconsistently (doubled consonants, long/short vowels) and
 * glue case suffixes on (-ில், -ல், -ിൽ). Compares the name (spaces removed) with
 * each token, then each pair of adjacent tokens joined, also with the token's
 * prefixes of about the name's length so a suffix does not count against it.
 * Match if similarity >= 0.80 (0.75 let "புதுசா" / "പുതിയ കടവ്" through).
 * Names shorter than 6 code units are not fuzzed.
 */
export function findFuzzyNative(tokens: string[], aliasRaw: string): { start: number; end: number } | null {
  const alias = normalize(aliasRaw).replace(/ /g, "");
  if (alias.length < 6 || !isNonLatin(alias)) return null;
  const score = (win: string): number => {
    let best = similarity(win, alias);
    for (let len = alias.length - 1; len <= alias.length + 2 && len <= win.length; len++) {
      best = Math.max(best, similarity(win.slice(0, len), alias));
    }
    return best;
  };
  for (const n of [1, 2]) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const parts = tokens.slice(i, i + n);
      // Window must be native script and start like the name.
      if (!isNonLatin(parts[0]) || parts[0][0] !== alias[0]) continue;
      // A pair only counts if the first token alone is shorter than the name.
      if (n === 2 && parts[0].length >= alias.length - 1) continue;
      if (score(parts.join("")) >= 0.8) return { start: i, end: i + n };
    }
  }
  return null;
}

/**
 * Match one alias against normalized text.
 * - non-Latin alias: substring match (handles agglutination)
 * - Latin alias: token window of the same word count; match if similarity >= 0.80,
 *   or the window starts with the alias and the alias is >= 4 characters.
 */
export function findAlias(text: string, tokens: string[], aliasRaw: string): AliasMatch {
  const alias = normalize(aliasRaw);
  if (alias === "") return null;
  if (isNonLatin(alias)) return text.includes(alias) ? { native: true } : null;
  const n = alias.split(" ").length;
  for (let i = 0; i + n <= tokens.length; i++) {
    const win = tokens.slice(i, i + n).join(" ");
    if (similarity(win, alias) >= 0.8 || (alias.length >= 4 && win.startsWith(alias))) {
      return { native: false, start: i, end: i + n };
    }
  }
  return null;
}
