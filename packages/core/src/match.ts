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
