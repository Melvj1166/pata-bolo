/**
 * Rough native-script -> Latin transliteration (Devanagari, Tamil, Malayalam) and a
 * phonetic "skeleton" key used to compare spoken text with OpenStreetMap names.
 *
 * Chrome's hi-IN / ta-IN / ml-IN recognisers return native script, while most OSM
 * names in India are Latin ("Hanuman Mandir"). Both sides are reduced to the same
 * skeleton (aspirates, voicing and vowel length merged) and compared fuzzily.
 * This is deliberately lossy: it is a matching key, not a readable romanisation.
 */

type Table = Record<string, string>;

// ---- Devanagari ----
const DEV_CONS: Table = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh",
  "ष": "sh", "स": "s", "ह": "h", "ळ": "l", "क़": "q", "ख़": "kh", "ग़": "g", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f",
};
const DEV_NUKTA: Table = { "ड": "r", "ढ": "rh", "ज": "z", "फ": "f", "क": "q", "ख": "kh", "ग": "g" };
const DEV_VOW: Table = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o",
};
const DEV_MATRA: Table = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॅ": "e", "ॉ": "o",
};
const DEV_MARK: Table = { "ं": "n", "ँ": "n", "ः": "h" };

// ---- Tamil ----
const TA_CONS: Table = {
  "க": "k", "ங": "n", "ச": "s", "ஞ": "n", "ட": "d", "ண": "n", "த": "th", "ந": "n", "ப": "p", "ம": "m",
  "ய": "y", "ர": "r", "ல": "l", "வ": "v", "ழ": "zh", "ள": "l", "ற": "r", "ன": "n", "ஜ": "j", "ஷ": "sh",
  "ஸ": "s", "ஹ": "h",
};
const TA_VOW: Table = {
  "அ": "a", "ஆ": "aa", "இ": "i", "ஈ": "ee", "உ": "u", "ஊ": "oo", "எ": "e", "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au",
};
const TA_MATRA: Table = {
  "ா": "aa", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo", "ெ": "e", "ே": "e", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au",
};
const TA_MARK: Table = { "ஃ": "h" };

// ---- Malayalam ----
const ML_CONS: Table = {
  "ക": "k", "ഖ": "kh", "ഗ": "g", "ഘ": "gh", "ങ": "n", "ച": "ch", "ഛ": "chh", "ജ": "j", "ഝ": "jh", "ഞ": "nj",
  "ട": "d", "ഠ": "th", "ഡ": "d", "ഢ": "dh", "ണ": "n", "ത": "th", "ഥ": "th", "ദ": "d", "ധ": "dh", "ന": "n",
  "പ": "p", "ഫ": "ph", "ബ": "b", "ഭ": "bh", "മ": "m", "യ": "y", "ര": "r", "ല": "l", "വ": "v", "ശ": "sh",
  "ഷ": "sh", "സ": "s", "ഹ": "h", "ള": "l", "ഴ": "zh", "റ": "r",
};
const ML_VOW: Table = {
  "അ": "a", "ആ": "aa", "ഇ": "i", "ഈ": "ee", "ഉ": "u", "ഊ": "oo", "ഋ": "ri", "എ": "e", "ഏ": "e", "ഐ": "ai", "ഒ": "o", "ഓ": "o", "ഔ": "au",
};
const ML_MATRA: Table = {
  "ാ": "aa", "ി": "i", "ീ": "ee", "ു": "u", "ൂ": "oo", "ൃ": "ri", "െ": "e", "േ": "e", "ൈ": "ai", "ൊ": "o", "ോ": "o", "ൌ": "au", "ൗ": "au",
};
const ML_MARK: Table = { "ം": "m", "ഃ": "h", "ൺ": "n", "ൻ": "n", "ർ": "r", "ൽ": "l", "ൾ": "l", "ൿ": "k" };

interface Script {
  cons: Table; vow: Table; matra: Table; mark: Table; virama: string; nukta?: string;
  inherent: boolean; schwaDelete: boolean; finalVirama: string;
}
const DEV: Script = { cons: DEV_CONS, vow: DEV_VOW, matra: DEV_MATRA, mark: DEV_MARK, virama: "्", nukta: "़", inherent: true, schwaDelete: true, finalVirama: "" };
const TA: Script = { cons: TA_CONS, vow: TA_VOW, matra: TA_MATRA, mark: TA_MARK, virama: "்", inherent: true, schwaDelete: false, finalVirama: "" };
const ML: Script = { cons: ML_CONS, vow: ML_VOW, matra: ML_MATRA, mark: ML_MARK, virama: "്", inherent: true, schwaDelete: false, finalVirama: "u" };

function scriptOf(ch: string): Script | null {
  const c = ch.codePointAt(0) ?? 0;
  if (c >= 0x0900 && c <= 0x097f) return DEV;
  if (c >= 0x0b80 && c <= 0x0bff) return TA;
  if (c >= 0x0d00 && c <= 0x0d7f) return ML;
  return null;
}

/** Transliterate one native-script word (no spaces). */
function wordToLatin(word: string, sc: Script): string {
  const chars = [...word];
  // Syllables: consonant (+ vowel) or standalone vowel / mark.
  type Syl = { c: string; v: string; inherent: boolean };
  const syl: Syl[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    let cons = sc.cons[ch];
    if (cons !== undefined) {
      if (sc.nukta && chars[i + 1] === sc.nukta) {
        cons = DEV_NUKTA[ch] ?? cons;
        i++;
      }
      const next = chars[i + 1];
      if (next !== undefined && sc.matra[next] !== undefined) {
        syl.push({ c: cons, v: sc.matra[next], inherent: false });
        i++;
      } else if (next === sc.virama) {
        const final = i + 2 >= chars.length;
        syl.push({ c: cons, v: final ? sc.finalVirama : "", inherent: false });
        i++;
      } else {
        syl.push({ c: cons, v: sc.inherent ? "a" : "", inherent: true });
      }
    } else if (sc.vow[ch] !== undefined) {
      syl.push({ c: "", v: sc.vow[ch], inherent: false });
    } else if (sc.mark[ch] !== undefined) {
      syl.push({ c: sc.mark[ch], v: "", inherent: false });
    } else if (ch !== sc.virama && ch !== sc.nukta) {
      syl.push({ c: ch, v: "", inherent: false });
    }
  }
  if (sc.schwaDelete && syl.length > 1) {
    // Hindi schwa deletion: final inherent a, and a medial inherent a between a
    // vowel-bearing syllable and a consonant that carries a vowel (रामपुर -> raampur).
    const last = syl[syl.length - 1];
    if (last.inherent && last.c !== "") last.v = "";
    for (let i = 1; i < syl.length - 1; i++) {
      const s = syl[i];
      const prev = syl[i - 1];
      const next = syl[i + 1];
      if (s.inherent && s.v === "a" && prev.v !== "" && next.c !== "" && next.v !== "" && !DEV_MARK_VALUES.has(next.c)) {
        s.v = "";
      }
    }
  }
  return syl.map((s) => s.c + s.v).join("");
}
const DEV_MARK_VALUES = new Set(Object.values(DEV_MARK));

/** Rough Latin rendering of native-script text (other characters pass through, lowercased). */
export function toLatin(text: string): string {
  return text
    .normalize("NFC")
    .split(/(\s+)/)
    .map((part) => {
      if (/^\s+$/.test(part) || part === "") return part;
      // Split runs by script so code-mixed tokens work.
      let out = "";
      let run = "";
      let runScript: Script | null = null;
      const flush = () => {
        if (run) out += runScript ? wordToLatin(run, runScript) : run.toLowerCase();
        run = "";
      };
      for (const ch of part) {
        const s = scriptOf(ch);
        if (s !== runScript) {
          flush();
          runScript = s;
        }
        run += ch;
      }
      flush();
      return out;
    })
    .join("");
}

/** Readable title-case Latin form (single vowels), e.g. for geocoding queries. */
export function toLatinTitle(text: string): string {
  return toLatin(text)
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/(th|dh|kh|gh|ch|ph|bh)\1/g, (m) => m[0] + m.slice(2))
    .replace(/m(?=[gk])/g, "n")
    .replace(/[^a-z\s]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/**
 * Phonetic matching key for one token. Native script is transliterated first.
 * Merges aspirates (th/t, dh/d...), voicing (g/k, d/t, b/p), c/ch/j/s/z,
 * vowel length, doubled letters and drops h; strips a final a/u.
 */
export function skeleton(token: string): string {
  let s = toLatin(token).toLowerCase().replace(/[^a-z]/g, "");
  s = s
    .replace(/ksh/g, "ks")
    .replace(/zh/g, "l")
    .replace(/chh/g, "c")
    .replace(/sh|ch|jh/g, "c")
    .replace(/th|dh/g, "t")
    .replace(/kh|gh/g, "k")
    .replace(/ph|bh/g, "p")
    .replace(/g/g, "k")
    .replace(/d/g, "t")
    .replace(/b/g, "p")
    .replace(/[jzc]/g, "s")
    .replace(/q/g, "k")
    .replace(/f/g, "p")
    .replace(/w/g, "v")
    .replace(/x/g, "ks")
    .replace(/y/g, "i")
    .replace(/h/g, "")
    .replace(/ee|ii|ie/g, "i")
    .replace(/oo|uu/g, "u")
    .replace(/aa/g, "a")
    .replace(/ai|ae|ei/g, "e")
    .replace(/au|ou/g, "o")
    .replace(/m(?=[kts])/g, "n")
    .replace(/(.)\1+/g, "$1");
  if (s.length > 3) s = s.replace(/[au]$/, "");
  return s;
}
