/**
 * Unicode NFC, lowercase Latin, punctuation (including the Devanagari danda)
 * replaced by spaces, whitespace collapsed and trimmed.
 */
export function normalize(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(normalized: string): string[] {
  return normalized === "" ? [] : normalized.split(" ");
}
