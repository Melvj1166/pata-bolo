import { describe, expect, it } from "vitest";
import { applyTurn, classifyTurn, extractRules, getScenario, initialCallState, normalize, type CallState, type Scenario } from "../src";

/**
 * Lines written the way Chrome's Web Speech recogniser plausibly transcribes them
 * for hi-IN / ta-IN / ml-IN: native script, no punctuation, colloquial or
 * alternative spellings, English loanwords in native script.
 */
function runLines(sc: Scenario, lines: string[]): { states: CallState[]; kinds: string[] } {
  let state = initialCallState(sc.id);
  const states: CallState[] = [];
  const kinds: string[] = [];
  lines.forEach((text, i) => {
    const ex = extractRules(text, sc);
    kinds.push(classifyTurn(text, ex));
    state = applyTurn(state, ex, sc, 1000 + i * 1000, text);
    states.push(state);
  });
  return { states, kinds };
}

const conf = (r: { states: CallState[] }) => r.states.map((s) => s.confidence);

describe("Chrome-style transcripts of the scripted lines", () => {
  it("A (hi-IN): 35/65/95/95 + confirm", () => {
    const r = runLines(getScenario("A"), [
      "पापा गिर गए हैं रामपुर में मंदिर के पीछे वाला घर",
      "हनुमान मंदिर स्कूल के पास",
      "हां राइस मिल के आगे नीला गेट",
      "हां सही है",
    ]);
    expect(conf(r)).toEqual([35, 65, 95, 95]);
    expect(r.kinds).toEqual(["ok", "ok", "ok", "confirm"]);
  });

  it("B (ta-IN): 35/65/95/95 + confirm", () => {
    const r = runLines(getScenario("B"), [
      "அம்மா கீழே விழுந்துட்டாங்க புதூர்ல மாரியம்மன் கோவில் பக்கத்துல வீடு",
      "மாரியம்மன் கோவில் தண்ணீர் தொட்டி பக்கத்துல",
      "கோவில் பின்னாடி பச்சை கதவு வீடு",
      "ஆமா சரி",
    ]);
    expect(conf(r)).toEqual([35, 65, 95, 95]);
    expect(r.kinds).toEqual(["ok", "ok", "ok", "confirm"]);
  });

  it("C (ml-IN): 35/65/95/95 + confirm", () => {
    const r = runLines(getScenario("C"), [
      "എന്റെ ഭർത്താവ് വീണു പുത്തൻകടവ് പള്ളിയുടെ അടുത്ത വീട്",
      "വീണ ആൽമരത്തിന്റെ അടുത്തുള്ള പള്ളി",
      "പള്ളിയുടെ എതിരെ മഞ്ഞ മതിലുള്ള വീട്",
      "അതെ ശരിയാണ്",
    ]);
    expect(conf(r)).toEqual([35, 65, 95, 95]);
    expect(r.kinds).toEqual(["ok", "ok", "ok", "confirm"]);
  });
});

describe("off-script variants (CALL_SCRIPTS.md)", () => {
  it("A: alternative spellings and colloquial phrasing still reach 95", () => {
    const r = runLines(getScenario("A"), [
      "पापा गिर गए रामपुर में मन्दिर के पीछे", // मन्दिर (half-n spelling)
      "हनुमान जी का मंदिर स्कूल के बगल में", // बगल = next to
      "राईस मिल के बाद नीले रंग का गेट", // राईस, के बाद = after, नीले रंग का
      "जी हां", // हां with anusvara
    ]);
    expect(conf(r)).toEqual([35, 65, 95, 95]);
    expect(r.kinds[3]).toBe("confirm");
  });

  it("A: code-mixed Hinglish (Latin) works", () => {
    const r = runLines(getScenario("A"), [
      "papa gir gaye Rampur mein mandir ke peeche",
      "Hanuman mandir, school ke bagal mein",
      "rice mill ke baad blue gate wala ghar",
      "haan ji theek hai",
    ]);
    expect(conf(r)).toEqual([35, 65, 95, 95]);
    expect(r.kinds[3]).toBe("confirm");
  });

  it("A: 'ब्लू गेट' and 'ठीक है' are understood", () => {
    const A = getScenario("A");
    expect(extractRules("ब्लू गेट वाला घर", A).instanceIds).toContain("A_house");
    expect(classifyTurn("ठीक है", extractRules("ठीक है", A))).toBe("confirm");
  });

  it("A: conflicting answer (Shiv after Hanuman) -> conflict, 45", () => {
    const r = runLines(getScenario("A"), [
      "पापा गिर गए हैं रामपुर में मंदिर के पीछे वाला घर",
      "हनुमान मंदिर स्कूल के पास",
      "नहीं नहीं शिव मंदिर",
    ]);
    expect(conf(r)).toEqual([35, 65, 45]);
    expect(r.states[2].conflict).toBe(true);
    expect(r.states[2].anchorResolvedId).toBe("A_shiv");
  });

  it("B: colloquial Tamil spellings reach 95", () => {
    const r = runLines(getScenario("B"), [
      "புதுர்ல கோயில் பக்கத்தில வீடு", // புதுர் (short u), கோயில், பக்கத்தில
      "தண்ணி தொட்டி பக்கத்தில இருக்குற கோயில்",
      "கோயில் பின்னால பச்சைக் கதவு வீடு", // sandhi க்
      "ஆமாம்",
    ]);
    expect(conf(r)).toEqual([35, 65, 95, 95]);
    expect(r.kinds[3]).toBe("confirm");
  });

  it("B: English loanwords in Tamil script", () => {
    const B = getScenario("B");
    const ex = extractRules("வாட்டர் டேங்க் கிட்ட இருக்கிற கோவில்", B);
    expect(ex.instanceIds).toContain("B_tank");
    expect(ex.relations).toContain("near");
    expect(extractRules("பஸ் ஸ்டாண்டு பக்கத்துல", B).instanceIds).toContain("B_busstand");
    expect(extractRules("பச்ச கதவு வீடு", B).instanceIds).toContain("B_house");
  });

  it("C: spaced village name, older chillu encoding and colloquial forms reach 95", () => {
    const r = runLines(getScenario("C"), [
      "എന്റെ ഭർത്താവ് വീണു പുത്തൻ കടവ് പള്ളിയുടെ അടുത്ത്",
      "ആലിന്റെ അടുത്തുള്ള ചർച്ച്",
      "പള്ളിയുടെ എതിർവശത്ത് മഞ്ഞ നിറത്തിലുള്ള മതിൽ ഉള്ള വീട്",
      "ഉവ്വ്",
    ]);
    expect(conf(r)).toEqual([35, 65, 95, 95]);
    expect(r.kinds[3]).toBe("confirm");
  });

  it("C: 'പുത്തൻ കടവ്' (with a space) is the village, not the ferry", () => {
    const C = getScenario("C");
    for (const t of ["പുത്തൻ കടവ്", "പുത്തൻ കടവിൽ", "പുത്തന്‍കടവ്"]) {
      const ex = extractRules(t, C);
      expect(ex.villageId).toBe("puthenkadavu");
      expect(ex.kindsMentioned).not.toContain("ferry");
      expect(ex.instanceIds).not.toContain("C_ferry");
    }
  });

  it("normalize maps old-style Malayalam chillu sequences to atomic chillu", () => {
    expect(normalize("പുത്തന്‍കടവ്")).toBe("പുത്തൻകടവ്");
    expect(normalize("ആല്‍മരം")).toBe("ആൽമരം");
  });
});

describe("roman forms of the practice-script variants (typed or Wispr Flow)", () => {
  it("A roman variants", () => {
    const r = runLines(getScenario("A"), [
      "Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar.",
      "Hanuman ji ka mandir, school ke bagal mein",
      "Rice mill ke baad, neele rang ka gate",
    ]);
    expect(conf(r)).toEqual([35, 65, 95]);
  });

  it("B roman variants", () => {
    const r = runLines(getScenario("B"), [
      "Amma keezhe vizhunthutaanga, Pudhur-la, Mariamman kovil pakkathula veedu.",
      "Thanni thotti pakkathila irukkura koyil",
      "Koyil pinnaala pachaik kadhavu veedu",
    ]);
    expect(conf(r)).toEqual([35, 65, 95]);
    for (const s of r.states) expect(s.turnsText.flatMap((t) => t.unclear)).toEqual([]);
  });

  it("C roman variants", () => {
    const r = runLines(getScenario("C"), [
      "Ente bharthavu veenu, Puthenkadavu, palliyude adutha veedu.",
      "Aalinte aduthulla church",
      "Palliyude ethirvashathu manja nirathilulla mathil ulla veedu",
    ]);
    expect(conf(r)).toEqual([35, 65, 95]);
  });
});

describe("village name variants (fuzzy + spoken spellings)", () => {
  const cases: [Scenario["id"], string, string[]][] = [
    ["A", "rampur", ["रामपुर में", "रामपूर", "रामपूर में", "राम पुर", "रामपुरमें", "रांपुर", "रामापुर", "ராம்பூர்", "raampoor", "rampoor", "ramapur"]],
    [
      "B",
      "pudhur",
      [
        "புதூர்ல", "புதூரில்", "புதுர்", "புத்தூர்", "புத்தூர்ல", "புத்தூரில்", "பூதூர்", "பூதூரில", "புதூரு", "புதூருல",
        "புதூருக்கு", "புத்துர்", "புதுரில", "புதர்மறை", "புதூர்‍", "pudur", "puthur", "pudhoor", "पुदूर", "पुथूर",
      ],
    ],
    [
      "C",
      "puthenkadavu",
      [
        "പുത്തൻകടവ്", "പുത്തൻ കടവ്", "പുത്തൻകടവിൽ", "പുതെൻകടവ്", "പുതെൻകടവിൽ", "പുത്തെൻകടവ്", "പുതുൻ കടവ്",
        "പുതുന്‍ കടവില്‍", "പുത്തങ്കടവിൽ", "പുത്തൻ കടവിലെ", "puthen kadavu", "puthan kadavu", "पुथेनकडवु",
      ],
    ],
  ];
  for (const [id, village, variants] of cases) {
    it(`${id}: ${variants.length} spellings resolve the village`, () => {
      const sc = getScenario(id);
      for (const v of variants) expect(extractRules(v, sc).villageId, v).toBe(village);
    });
  }

  it("C: fuzzy village variants are stripped before landmark matching (never the ferry)", () => {
    const C = getScenario("C");
    for (const t of ["പുതെൻകടവ്", "പുതുൻ കടവ്", "പുത്തെൻകടവിൽ", "പുത്തങ്കടവ്"]) {
      const ex = extractRules(t, C);
      expect(ex.villageId, t).toBe("puthenkadavu");
      expect(ex.kindsMentioned, t).not.toContain("ferry");
      expect(ex.instanceIds, t).not.toContain("C_ferry");
    }
  });

  it("ordinary words close to the name do not trigger the village", () => {
    expect(extractRules("புதுசா கோவில்", getScenario("B")).villageId).toBeNull(); // "new"
    const ex = extractRules("പുതിയ കടവ്", getScenario("C")); // "new ferry"
    expect(ex.villageId).toBeNull();
    expect(ex.instanceIds).toContain("C_ferry");
    expect(extractRules("राम राम मंदिर", getScenario("A")).villageId).toBeNull();
  });
});

describe("real Chrome ta-IN transcripts of Scenario B (75% bug)", () => {
  const B = getScenario("B");
  const LINE1 = "அம்மா கீழ விழுந்துட்டாங்க புதர்மறை அம்மன் கோவில் பக்கத்து வீடு";
  const LINE2 = [
    "தண்ணீர் தோட்டத்தில் பக்கத்துல இருக்க கோவில்",
    "தண்ணீர் தோட்டத்தில் பக்கத்தில் இருக்க கோவில்",
    "வாட்டர் டேங்க் கிட்ட இருக்க கோவில்",
  ];
  const LINE3 = ["கோவில் பின்னாடி பச்சை கடுகு வீடு", "புயல் பின்னலா பச்சைக்கடை", "கோயில் பின்னலா பச்சைக் கடவ விட"];

  it("line 1: village found despite 'புதர்மறை', near from 'பக்கத்து'", () => {
    const ex = extractRules(LINE1, B);
    expect(ex.villageId).toBe("pudhur");
    expect(ex.kindsMentioned).toContain("temple");
    expect(ex.relations).toContain("near");
  });

  it("line 2 variants resolve the water tank with 'near'", () => {
    for (const t of LINE2) {
      const ex = extractRules(t, B);
      expect(ex.instanceIds, t).toContain("B_tank");
      expect(ex.relations, t).toContain("near");
    }
  });

  it("line 3 variants resolve the green-door house with 'behind'", () => {
    for (const t of LINE3) {
      const ex = extractRules(t, B);
      expect(ex.instanceIds, t).toContain("B_house");
      expect(ex.relations, t).toContain("behind");
    }
  });

  it("'தோட்டம்' without 'தண்ணீர்' and 'பச்சை' alone are not landmarks", () => {
    expect(extractRules("தோட்டத்தில் இருக்கேன்", B).instanceIds).toEqual([]);
    expect(extractRules("பச்சை புடவை", B).instanceIds).toEqual([]);
  });

  for (const l2 of LINE2) {
    for (const l3 of LINE3) {
      it(`3-turn call reaches 35/65/95: ${l2} | ${l3}`, () => {
        const r = runLines(B, [LINE1, l2, l3]);
        expect(conf(r)).toEqual([35, 65, 95]);
        expect(r.states[2].residenceId).toBe("B_house");
        expect(r.states[2].anchorResolvedId).toBe("B_mt_tank");
      });
    }
  }
});
