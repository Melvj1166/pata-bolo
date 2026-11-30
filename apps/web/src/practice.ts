import type { Scenario, ScriptedTurn } from "@pata/core";

export interface Variant extends ScriptedTurn {
  /** Which scripted turn (1-based) this line can replace. */
  replaces: number;
  note: string;
}

/**
 * Off-script lines for the Practice script drawer. Kept in sync with CALL_SCRIPTS.md
 * and covered by packages/core/test/voice-variants.test.ts.
 */
export const OFF_SCRIPT: Record<Scenario["id"], Variant[]> = {
  LIVE: [],
  A: [
    {
      replaces: 2,
      native: "हनुमान जी का मंदिर, स्कूल के बगल में।",
      roman: "Hanuman ji ka mandir, school ke bagal mein.",
      en: "Hanuman ji's temple, next to the school.",
      note: "Different phrasing (बगल = next to)",
    },
    {
      replaces: 3,
      native: "राईस मिल के बाद, नीले रंग का गेट।",
      roman: "Rice mill ke baad, neele rang ka gate.",
      en: "After the rice mill, the blue-coloured gate.",
      note: "Alternative spelling (राईस) and phrasing",
    },
  ],
  B: [
    {
      replaces: 2,
      native: "தண்ணி தொட்டி பக்கத்தில இருக்குற கோயில்.",
      roman: "Thanni thotti pakkathila irukkura koyil.",
      en: "The temple near the water tank.",
      note: "Colloquial spellings (தண்ணி, கோயில்)",
    },
    {
      replaces: 3,
      native: "கோயில் பின்னால, பச்சைக் கதவு வீடு.",
      roman: "Koyil pinnaala, pachaik kadhavu veedu.",
      en: "Behind the temple, the green-door house.",
      note: "Sandhi form (பச்சைக்)",
    },
  ],
  C: [
    {
      replaces: 2,
      native: "ആലിന്റെ അടുത്തുള്ള ചർച്ച്.",
      roman: "Aalinte aduthulla church.",
      en: "The church near the banyan.",
      note: "Code-mixed (ചർച്ച് = church)",
    },
    {
      replaces: 3,
      native: "പള്ളിയുടെ എതിർവശത്ത്, മഞ്ഞ നിറത്തിലുള്ള മതിൽ ഉള്ള വീട്.",
      roman: "Palliyude ethirvashathu, manja nirathilulla mathil ulla veedu.",
      en: "Opposite the church, the house with a yellow-coloured wall.",
      note: "Longer, descriptive phrasing",
    },
  ],
};
