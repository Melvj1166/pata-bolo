const CHILLU: Record<string, string> = {
  "ണ": "ൺ", // ണ -> ൺ
  "ന": "ൻ", // ന -> ൻ
  "ര": "ർ", // ര -> ർ
  "ല": "ൽ", // ല -> ൽ
  "ള": "ൾ", // ള -> ൾ
};

/**
 * Unicode NFC, lowercase Latin, punctuation (including the Devanagari danda)
 * replaced by spaces, whitespace collapsed and trimmed.
 */
export function normalize(text: string): string {
  return text
    .normalize("NFC")
    // Older Malayalam encoding writes chillu letters as consonant + virama + ZWJ;
    // map them to the atomic chillu (U+0D7A-0D7E) that the seed data uses.
    .replace(/([ണനരലള])്‍/g, (_, c: string) => CHILLU[c] ?? c)
    // Remaining zero-width joiners carry no meaning for matching.
    .replace(/[​-‍﻿]/g, "")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(normalized: string): string[] {
  return normalized === "" ? [] : normalized.split(" ");
}
