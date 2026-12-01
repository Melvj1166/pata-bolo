import type { Lang, Scenario, ScriptedTurn } from "@pata/core";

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

/** A real place with good OpenStreetMap coverage and lines that resolve there (checked against the live API). */
export interface LivePractice {
  lang: Lang;
  place: string;
  /** What the console should show after each line. */
  expect: string[];
  lines: ScriptedTurn[];
}

/**
 * Live practice lines (CALL_SCRIPTS.md, "Live mode"). Read line 1 with no place set:
 * the place is found from the speech, its landmarks load and the turn is re-scored.
 */
export const LIVE_PRACTICE: LivePractice[] = [
  {
    lang: "hi",
    place: "Kothrud, Pune (Maharashtra)",
    expect: ["Place auto-selected, then 50% (Maruti Mandir resolved)", "80%, readback", "Caller confirmed"],
    lines: [
      {
        native: "मेरे पापा गिर गए हैं, कोथरूड में, मारुति मंदिर के पास वाला घर।",
        roman: "Mere papa gir gaye hain, Kothrud mein, Maruti mandir ke paas wala ghar.",
        en: "My father has fallen, in Kothrud, the house near Maruti Mandir.",
      },
      { native: "मंदिर के पीछे, नीला गेट वाला घर।", roman: "Mandir ke peeche, neela gate wala ghar.", en: "Behind the temple, the house with the blue gate." },
      { native: "हां, सही है।", roman: "Haan, sahi hai.", en: "Yes, that's right." },
    ],
  },
  {
    lang: "ta",
    place: "Mannargudi, Thiruvarur (Tamil Nadu)",
    expect: ["Place auto-selected (the district picks the town), then 50% (bus stand resolved)", "80%, readback", "Caller confirmed"],
    lines: [
      {
        native: "அம்மா விழுந்துட்டாங்க, மன்னார்குடி, திருவாரூர் மாவட்டம், பஸ் ஸ்டாண்ட் பக்கத்துல வீடு.",
        roman: "Amma vizhunthuttaanga, Mannargudi, Thiruvarur maavattam, bus stand pakkathula veedu.",
        en: "Mother has fallen, Mannargudi, Thiruvarur district, the house near the bus stand.",
      },
      { native: "பஸ் ஸ்டாண்ட் பின்னால, பச்சை கதவு வீடு.", roman: "Bus stand pinnaala, pachai kadhavu veedu.", en: "Behind the bus stand, the green-door house." },
      { native: "ஆமா, சரி.", roman: "Aamaa, sari.", en: "Yes, right." },
    ],
  },
  {
    lang: "ml",
    place: "Kudappanakunnu, Thiruvananthapuram (Kerala)",
    expect: ["Place auto-selected, then 50% (Kudappanakunnu Devi Temple resolved)", "80%, readback", "Caller confirmed"],
    lines: [
      {
        native: "എന്റെ അമ്മ വീണു, കുടപ്പനക്കുന്നിൽ, ദേവി ക്ഷേത്രത്തിന്റെ അടുത്തുള്ള വീട്.",
        roman: "Ente amma veenu, Kudappanakunnil, Devi kshethrathinte aduthulla veedu.",
        en: "My mother fell, in Kudappanakunnu, the house near the Devi temple.",
      },
      { native: "ക്ഷേത്രത്തിന്റെ എതിരെ, മഞ്ഞ മതിലുള്ള വീട്.", roman: "Kshethrathinte ethire, manja mathilulla veedu.", en: "Opposite the temple, the house with the yellow wall." },
      { native: "അതെ, ശരിയാണ്.", roman: "Athe, sheriyaanu.", en: "Yes, that's right." },
    ],
  },
  {
    lang: "en",
    place: "Kothrud, Pune (Maharashtra)",
    expect: ["Place auto-selected, then 50% (Maruti Mandir resolved)", "80%, readback", "Caller confirmed"],
    lines: [
      { native: "My father collapsed in Kothrud, Pune, behind Maruti Mandir.", roman: "", en: "" },
      { native: "The house with the blue gate.", roman: "", en: "" },
      { native: "Yes, correct.", roman: "", en: "" },
    ],
  },
];
