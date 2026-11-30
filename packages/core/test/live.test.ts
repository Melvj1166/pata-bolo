import { describe, expect, it } from "vitest";
import {
  SCENARIOS,
  applyTurn,
  buildLiveDirections,
  buildLiveQuestion,
  buildLiveReadback,
  classifyTurn,
  detectHouseFeature,
  extractPlaceCandidates,
  extractRules,
  initialCallState,
  liveVillageExtraction,
  makeLiveScenario,
  matchLandmarkNames,
  skeleton,
  toLatin,
  type CallState,
  type Lang,
  type Scenario,
} from "../src";
import { EKMANDIR, KALLIKUDI, SONBARSA, THEKKUMKARA } from "./fixtures/live";
import type { Landmark, LiveVillageInput } from "../src";

type Fixture = { village: LiveVillageInput; landmarks: Landmark[] };

function walk(fx: Fixture, lang: Lang, turns: string[]): { sc: Scenario; states: CallState[] } {
  const sc = makeLiveScenario({ village: fx.village, landmarks: fx.landmarks, lang });
  let st = initialCallState("LIVE");
  const states: CallState[] = [];
  turns.forEach((t, i) => {
    st = applyTurn(st, extractRules(t, sc), sc, 1000 + i * 1000, t);
    states.push(st);
  });
  return { sc, states };
}
const nums = (states: CallState[]) => states.map((s) => [s.confidence, s.radiusM, s.nextQuestion]);

describe("translit / skeleton", () => {
  it("native and Latin spellings share a skeleton", () => {
    expect(skeleton("हनुमान")).toBe(skeleton("Hanuman"));
    expect(skeleton("மாரியம்மன்")).toBe(skeleton("Mariamman"));
    expect(skeleton("मंदिर")).toBe(skeleton("mandir"));
    expect(skeleton("कोथरूड")).toBe(skeleton("Kothrud"));
    expect(skeleton("மண்ணார்குடி")).toBe(skeleton("Mannargudi"));
    expect(skeleton("കോതമംഗലം")).toBe(skeleton("Kothamangalam"));
  });
  it("Hindi schwa deletion", () => {
    expect(toLatin("रामपुर")).toBe("raampur");
    expect(toLatin("कमल")).toBe("kamal");
  });
});

describe("makeLiveScenario", () => {
  it("marks kinds with >= 2 instances as ambiguous and keeps scripted fields neutral", () => {
    const sc = makeLiveScenario({ village: SONBARSA.village, landmarks: SONBARSA.landmarks, lang: "hi" });
    expect(sc.id).toBe("LIVE");
    expect(sc.live?.ambiguousKinds).toEqual(["temple"]);
    expect(sc.anchorKind).toBe("temple");
    expect(sc.turns).toEqual([]);
    expect(sc.village.names).toEqual(expect.arrayContaining(["sonbarsa", "सोनबरसा"]));
    expect(sc.questions.ambiguousAnchor.en).toMatch(/temples/);
  });
  it("scripted scenarios are untouched (no live field)", () => {
    for (const s of SCENARIOS) expect(s.live).toBeUndefined();
  });
});

describe("name matching against real names", () => {
  it("ignores generic words; native speech matches Latin OSM names", () => {
    const sc = makeLiveScenario({ village: SONBARSA.village, landmarks: SONBARSA.landmarks, lang: "hi" });
    const ids = (t: string) => matchLandmarkNames(t.split(" "), sc.landmarks).map((h) => h.id).sort();
    expect(ids("hanuman mandir")).toEqual(["osm_n1", "osm_n2"]);
    expect(ids("हनुमानजी")).toEqual(["osm_n1", "osm_n2"]);
    expect(ids("shiv")).toEqual(["osm_w3"]);
    expect(ids("mandir")).toEqual([]); // generic only
    expect(ids("bada pokhar")).toEqual(["osm_w6"]);
  });
});

describe("live walkthrough: two 'Hanuman Mandir' temples (hi)", () => {
  const native = ["पापा गिर गए हैं, सोनबरसा में, हनुमान मंदिर के पीछे वाला घर।", "स्कूल के पास वाला।", "हाँ, नीला गेट।", "हाँ, सही है।"];
  const roman = ["Papa gir gaye hain, Sonbarsa mein, Hanuman mandir ke peeche wala ghar", "School ke paas wala", "Haan, neela gate", "Haan, sahi hai"];
  for (const [form, turns] of [["native", native], ["roman", roman]] as const) {
    it(`${form}: 35/65/95/95 and a near-landmark question`, () => {
      const { sc, states } = walk(SONBARSA, "hi", turns);
      expect(nums(states)).toEqual([[35, 1000, "ambiguousAnchor"], [65, 300, "houseDirection"], [95, 50, null], [95, 50, null]]);
      expect(states[0].candidates.sort()).toEqual(["osm_n1", "osm_n2"]);
      const q = buildLiveQuestion(sc, states[0], "ambiguousAnchor");
      expect(q.native).toBe("सोनबरसा में दो हनुमान मंदिर हैं। राजकीय मध्य विद्यालय के पास वाला या बैंक के पास वाला?");
      expect(q.en).toBe("There are 2 temples called Hanuman Mandir in Sonbarsa. The one near Rajkiya Madhya Vidyalaya Sonbarsa or near bank?");
      expect(states[1].anchorResolvedId).toBe("osm_n1");
      expect(states[1].greyed).toEqual(expect.arrayContaining(["osm_n2", "osm_w3"]));
      expect(states[2].estimate).toEqual(sc.landmarks.find((l) => l.id === "osm_n1")!.pos);
      expect(states[3].questionsAsked).toBe(2);
      expect(classifyTurn(turns[3], extractRules(turns[3], sc))).toBe("confirm");
    });
  }
  it("the other temple via the bank, and the readback", () => {
    const { sc, states } = walk(SONBARSA, "hi", [roman[0], "bank ke paas wala", "neele rang ka gate"]);
    expect(states.map((s) => s.confidence)).toEqual([35, 65, 95]);
    expect(states[1].anchorResolvedId).toBe("osm_n2");
    expect(buildLiveReadback(sc, states[2]).native).toBe("neele gate वाला घर, Hanuman Mandir के पास, सोनबरसा। सही है?");
  });
  it("conflict: resolved n1, then 'shiv mandir' -> conflict, -20", () => {
    const { states } = walk(SONBARSA, "hi", [roman[0], roman[1], "nahin nahin, shiv mandir"]);
    expect(states[2].conflict).toBe(true);
    expect(states[2].anchorResolvedId).toBe("osm_w3");
    expect(states[2].confidence).toBe(45);
  });
  it("house descriptor before resolution only scores once the anchor is resolved", () => {
    const { states } = walk(SONBARSA, "hi", ["Sonbarsa mein Hanuman mandir, neela gate wala ghar", "school ke paas"]);
    expect(states.map((s) => s.confidence)).toEqual([35, 95]);
  });
  it("call-taker picked the village: liveVillageExtraction counts +20", () => {
    const sc = makeLiveScenario({ village: SONBARSA.village, landmarks: SONBARSA.landmarks, lang: "hi" });
    const st = applyTurn(initialCallState("LIVE"), liveVillageExtraction(sc), sc, 1);
    expect(st.villageFound).toBe(true);
    expect(st.confidence).toBe(20);
    expect(st.estimate).toEqual(sc.village.centre);
  });
});

describe("live walkthrough: Tamil town with two Mariamman temples and a mosque", () => {
  const turns = [
    "அம்மா கீழே விழுந்துட்டாங்க, கள்ளிக்குடில, மாரியம்மன் கோவில் பக்கத்துல வீடு.",
    "தண்ணீர் தொட்டி பக்கத்துல இருக்க கோவில்.",
    "கோவில் பின்னாடி, பச்சை கதவு வீடு.",
    "ஆமா, சரி.",
  ];
  it("35/65/95/95, question names the bus stand and the water tank", () => {
    const { sc, states } = walk(KALLIKUDI, "ta", turns);
    expect(nums(states)).toEqual([[35, 1000, "ambiguousAnchor"], [65, 300, "houseDirection"], [95, 50, null], [95, 50, null]]);
    const q = buildLiveQuestion(sc, states[0], "ambiguousAnchor");
    expect(q.native).toBe("கள்ளிக்குடில ரெண்டு அருள்மிகு மாரியம்மன் கோவில் இருக்கு. கள்ளிக்குடி பேருந்து நிலையம் பக்கத்துலயா, Overhead Water Tank பக்கத்துலயா?");
    expect(q.roman).toContain("Kallikudi Bus Stand pakkathulaya");
    expect(states[1].anchorResolvedId).toBe("osm_w12");
    expect(states[2].houseFeature).toBe("பச்சை கதவு");
    expect(buildLiveQuestion(sc, states[1], "houseDirection").native).toBe(
      "Mariamman Temple கிட்ட இருந்து வீடு எந்தப் பக்கம்? Overhead Water Tank பக்கமா? கதவு என்ன கலர்?",
    );
  });
  it("Chrome-like spellings (கோயில், கள்ளிக்குடியில, பக்கத்தில)", () => {
    const { states } = walk(KALLIKUDI, "ta", ["கள்ளிக்குடியில மாரியம்மன் கோயில் பக்கத்தில வீடு", "வாட்டர் டேங்க் கிட்ட இருக்கிற கோயில்"]);
    expect(states.map((s) => s.confidence)).toEqual([35, 65]);
  });
  it("single mosque resolves immediately; 'palli' is a school in Tamil", () => {
    const { states } = walk(KALLIKUDI, "ta", ["கள்ளிக்குடியில பள்ளிவாசல் பக்கத்துல வீடு"]);
    expect(states[0].anchorResolvedId).toBe("osm_w13");
    expect(states[0].confidence).toBe(50);
    const sc = makeLiveScenario({ village: KALLIKUDI.village, landmarks: KALLIKUDI.landmarks, lang: "ta" });
    expect(extractRules("palli pakkathula", sc).kindsMentioned).toContain("school");
    expect(extractRules("palli pakkathula", sc).kindsMentioned).not.toContain("mosque");
  });
});

describe("live walkthrough: Kerala village, palli = church or mosque", () => {
  const turns = ["എന്റെ ഭർത്താവ് വീണു, തെക്കുംകര, പള്ളിയുടെ അടുത്ത വീട്.", "സ്കൂളിന്റെ അടുത്തുള്ള പള്ളി.", "പള്ളിയുടെ എതിരെ, മഞ്ഞ മതിലുള്ള വീട്.", "അതെ, ശരിയാണ്."];
  it("35/65/95/95 with three candidates and a three-way question", () => {
    const { sc, states } = walk(THEKKUMKARA, "ml", turns);
    expect(nums(states)).toEqual([[35, 1000, "ambiguousAnchor"], [65, 300, "houseDirection"], [95, 50, null], [95, 50, null]]);
    expect(states[0].candidates.sort()).toEqual(["osm_w22", "osm_w23", "osm_w24"]);
    expect(states[0].anchorKinds).toEqual(["church", "mosque"]);
    const q = buildLiveQuestion(sc, states[0], "ambiguousAnchor");
    expect(q.native).toBe("തെക്കുംകരയിൽ മൂന്ന് പള്ളി ഉണ്ട്. സ്കൂൾ അടുത്തുള്ളതോ, തെക്കുംകര കടവ് അടുത്തുള്ളതോ, Thekkumkara Market അടുത്തുള്ളതോ?");
    expect(states[1].anchorResolvedId).toBe("osm_w23");
    expect(buildLiveReadback(sc, states[3]).native).toBe("മഞ്ഞ മതിലുള്ള വീട്, സെന്റ് മേരീസ് പള്ളി അടുത്ത്, തെക്കുംകര. ശരിയാണോ?");
    expect(buildLiveDirections(sc, states[3]).ml).toContain("സെന്റ് മേരീസ് പള്ളി");
  });
  it("the village name is stripped: 'Thekkumkara' never identifies the ferry", () => {
    const sc = makeLiveScenario({ village: THEKKUMKARA.village, landmarks: THEKKUMKARA.landmarks, lang: "ml" });
    const ex = extractRules("തെക്കുംകര", sc);
    expect(ex.villageId).toBe("osm_n9003");
    expect(ex.instanceIds).toEqual([]);
    expect(ex.kindsMentioned).toEqual([]);
  });
  it("single temple resolves at once (50%), then a house feature -> 80%", () => {
    const { states } = walk(THEKKUMKARA, "ml", ["തെക്കുംകരയിൽ അമ്പലത്തിന്റെ അടുത്ത് വീട്", "പച്ച ഗേറ്റ്"]);
    expect(nums(states)).toEqual([[50, 300, "houseDirection"], [80, 50, null]]);
  });
  it("English: names distinct -> name question; ferry resolves St. George's", () => {
    const { sc, states } = walk(THEKKUMKARA, "en", ["My father fell in Thekkumkara, house near the church", "the church near the ferry", "opposite the church, yellow wall"]);
    expect(nums(states)).toEqual([[35, 1000, "ambiguousAnchor"], [65, 300, "houseDirection"], [95, 50, null]]);
    expect(buildLiveQuestion(sc, states[0], "ambiguousAnchor").en).toBe(
      "There are 2 churches in Thekkumkara. St. Mary's Church or St. George's Church?",
    );
    expect(states[1].anchorResolvedId).toBe("osm_w22");
  });
});

describe("live walkthrough: village with one temple (hi)", () => {
  it("resolves at once; feature gives 80", () => {
    const { sc, states } = walk(EKMANDIR, "hi", ["भगवानपुर में मंदिर के पीछे वाला घर", "हरे रंग का दरवाज़ा"]);
    expect(nums(states)).toEqual([[50, 300, "houseDirection"], [80, 50, null]]);
    expect(buildLiveQuestion(sc, states[0], "houseDirection").native).toBe(
      "दुर्गा मंदिर से घर किस तरफ़ है? Purana Kuan की तरफ़? गेट या दीवार किस रंग की है?",
    );
  });
  it("a temple with no instance mapped asks for its name", () => {
    const sc = makeLiveScenario({ village: EKMANDIR.village, landmarks: EKMANDIR.landmarks, lang: "hi" });
    const st = applyTurn(initialCallState("LIVE"), extractRules("bhagwanpur mein masjid ke paas", sc), sc, 1, "bhagwanpur mein masjid ke paas");
    expect(st.confidence).toBe(35);
    expect(st.nextQuestion).toBe("ambiguousAnchor");
    expect(buildLiveQuestion(sc, st, "ambiguousAnchor").native).toBe("मस्जिद का नाम क्या है? उसके बगल में क्या है?");
  });
});

describe("regressions from real OSM data", () => {
  it("'वाला घर' never matches a name like 'GR Palkar Primary School' via joined tokens", () => {
    const lms = [
      { id: "osm_w1", kind: "school" as const, name: { local: "GR Palkar Primary School", en: "GR Palkar Primary School" }, instanceAliases: ["G R Palkar Primary School"], pos: { lat: 18.49, lng: 73.82 } },
    ];
    const sc = makeLiveScenario({ village: { id: "v", name: "Kothrud", lat: 18.5, lng: 73.81 }, landmarks: lms, lang: "hi" });
    expect(extractRules("पापा गिर गए हैं, कोथरूड में, मंदिर के पीछे वाला घर", sc).instanceIds).toEqual([]);
    expect(extractRules("palkar school ke paas", sc).instanceIds).toEqual(["osm_w1"]);
  });
  it("the village name inside a landmark name is not distinctive ('Temple, Mannargudi')", () => {
    const lms = [
      { id: "osm_w1", kind: "temple" as const, name: { local: "Arulmigu Sri Vidya Rajagopalaswamy Temple, Mannargudi", en: "Arulmigu Sri Vidya Rajagopalaswamy Temple, Mannargudi" }, instanceAliases: [], pos: { lat: 10.66, lng: 79.45 } },
      { id: "osm_w2", kind: "temple" as const, name: { local: "Shri Jayamkonda Nathar Temple", en: "Shri Jayamkonda Nathar Temple" }, instanceAliases: [], pos: { lat: 10.67, lng: 79.46 } },
    ];
    const sc = makeLiveScenario({ village: { id: "v", name: "Mannargudi", lat: 10.66, lng: 79.45, nameByLang: { ta: "மன்னார்குடி" } }, landmarks: lms, lang: "ta" });
    expect(extractRules("மன்னார்குடில கோவில் பின்னாடி வீடு", sc).instanceIds).toEqual([]);
    expect(extractRules("ராஜகோபாலசுவாமி கோவில்", sc).instanceIds).toEqual(["osm_w1"]);
  });
  it("narrowed subset question: 'Which temple: A or B?'", () => {
    const { sc, states } = walk(SONBARSA, "hi", ["Sonbarsa mein mandir", "hanuman ya shiv mandir"]);
    expect(states[1].candidates.length).toBe(3);
    const st = { ...states[1], candidates: ["osm_n1", "osm_w3"] };
    expect(buildLiveQuestion(sc, st, "ambiguousAnchor").en).toBe("Which temple: Hanuman Mandir or Shiv Mandir?");
    expect(buildLiveQuestion(sc, st, "ambiguousAnchor").native).toBe("कौन सा मंदिर: हनुमान मंदिर या शिव मंदिर?");
  });
});

describe("house features", () => {
  it.each([
    ["neela gate", "neela gate"],
    ["नीले रंग का गेट", "नीले गेट"],
    ["பச்சைக் கதவு வீடு", "பச்சைக் கதவு"],
    ["മഞ്ഞ മതിലുള്ള വീട്", "മഞ്ഞ മതിലുള്ള"],
    ["gate wala ghar", "gate"],
    ["the house with the yellow wall", "yellow wall"],
  ])("%s -> %s", (t, f) => expect(detectHouseFeature(t)).toBe(f));
  it.each(["mandir ke peeche wala ghar", "the house near the water tank", "கோவில் பக்கத்துல வீடு"])("no feature: %s", (t) =>
    expect(detectHouseFeature(t)).toBeNull(),
  );
});

describe("extractPlaceCandidates", () => {
  it.each([
    ["Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar", "hi", ["Rampur"]],
    ["पापा गिर गए हैं, रामपुर में, मंदिर के पीछे", "hi", ["रामपुर", "Rampur"]],
    ["அம்மா கீழே விழுந்துட்டாங்க, புதூர்ல, மாரியம்மன் கோவில்", "ta", ["புதூர்", "Puthur"]],
    ["എന്റെ ഭർത്താവ് വീണു, പുത്തൻകടവിൽ, പള്ളിയുടെ അടുത്ത വീട്", "ml", ["പുത്തൻകടവ്", "Putthankadavu"]],
    ["I am calling from Mannargudi, my mother fell", "en", ["Mannargudi"]],
    ["Kothrud Pune", "en", ["Kothrud Pune", "Pune"]],
    ["near the temple in Kothrud, Pune", "en", ["Kothrud Pune", "Kothrud"]],
  ] as const)("%s", (t, lang, expected) => {
    expect(extractPlaceCandidates(t, lang as Lang).slice(0, expected.length)).toEqual(expected);
  });
  it("live extraction suggests a villageQuery when the village is not matched", () => {
    const sc = makeLiveScenario({ village: SONBARSA.village, landmarks: SONBARSA.landmarks, lang: "hi" });
    expect(extractRules("Rampur mein mandir ke peeche", sc).villageQuery).toBe("Rampur");
    expect(extractRules("Sonbarsa mein mandir ke peeche", sc).villageQuery).toBeNull();
  });
});
