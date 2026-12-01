import { describe, expect, it } from "vitest";
import {
  applyTurn,
  buildLiveQuestion,
  classifyTurn,
  extractRules,
  initialCallState,
  landmarkDistanceM,
  makeLiveScenario,
  matchLandmarkNames,
  type CallState,
  type Landmark,
  type LandmarkKind,
  type Scenario,
} from "../src";

// Reference-only kinds (neighbouring settlements, major roads) and synthesised names
// for unnamed features: they help narrow the anchor but never raise confidence alone.

const lm = (id: string, kind: LandmarkKind, en: string, lat: number, lng: number, extra: Partial<Landmark> = {}): Landmark => ({
  id,
  kind,
  name: { local: en, en },
  instanceAliases: extra.synthetic ? [] : [en],
  pos: { lat, lng },
  ...extra,
});

const VILLAGE = { id: "osm_n500", name: "Rampur", lat: 25.9, lng: 85.2, nameByLang: { hi: "रामपुर", en: "Rampur" } };
const T1 = lm("osm_n1", "temple", "Hanuman Mandir", 25.9005, 85.2005);
const T2 = lm("osm_n2", "temple", "Hanuman Mandir", 25.915, 85.2);
const LOC = lm("osm_n3", "locality", "Jarang Tola", 25.916, 85.2005);
// Road line passes ~10 m from T1; its pos is the far end (1 km from T1) so only line distance can match.
const ROAD = lm("osm_w4", "road", "Lalganj Road", 25.9006, 85.21, {
  line: [[{ lat: 25.9006, lng: 85.19 }, { lat: 25.9006, lng: 85.21 }]],
});
const SYN = lm("osm_n5", "temple", "Temple, 300 m east of Jarang Tola", 25.916, 85.2035, { synthetic: true });
const LANDMARKS = [T1, T2, LOC, ROAD, SYN];

function walk(turns: string[], landmarks = LANDMARKS): { sc: Scenario; states: CallState[] } {
  const sc = makeLiveScenario({ village: VILLAGE, landmarks, lang: "hi" });
  let st = initialCallState("LIVE");
  const states: CallState[] = [];
  turns.forEach((t, i) => {
    st = applyTurn(st, extractRules(t, sc), sc, 1000 + i * 1000, t);
    states.push(st);
  });
  return { sc, states };
}

describe("reference-only kinds (locality, road)", () => {
  it("are never ambiguous kinds or the scenario anchor kind", () => {
    const sc = makeLiveScenario({ village: VILLAGE, landmarks: LANDMARKS, lang: "hi" });
    expect(sc.live?.ambiguousKinds).toEqual(["temple"]);
    const two = [LOC, { ...LOC, id: "osm_n6", name: { en: "Bhagwanpur", local: "Bhagwanpur" } }, ROAD, { ...ROAD, id: "osm_w7" }];
    const only = makeLiveScenario({ village: VILLAGE, landmarks: two, lang: "hi" });
    expect(only.live?.ambiguousKinds).toEqual([]);
    expect(only.anchorKind).toBe("temple");
  });

  it("a named neighbouring settlement narrows the temples (1 km) but earns no relation bonus", () => {
    const base = walk(["Hanuman mandir"]).states[0];
    expect(base.confidence).toBe(15);
    expect(base.candidates.sort()).toEqual(["osm_n1", "osm_n2"]);
    const { states } = walk(["Jarang Tola ke paas wala Hanuman mandir"]);
    expect(states[0].anchorResolvedId).toBe("osm_n2");
    expect(states[0].anchorKinds).toEqual(["temple"]);
    expect(states[0].relationBonus).toBe(false);
    expect(states[0].confidence).toBe(30);
  });

  it("naming only a locality never makes it the anchor", () => {
    const { sc, states } = walk(["Jarang Tola"]);
    expect(extractRules("Jarang Tola", sc).instanceIds).toEqual(["osm_n3"]);
    expect(states[0]).toMatchObject({ confidence: 0, anchorMentioned: false, anchorResolvedId: null });
  });

  it("'main road' narrows by distance to the road line, not its centre point", () => {
    const { sc, states } = walk(["main road ke paas wala Hanuman mandir"]);
    expect(extractRules("main road ke paas wala Hanuman mandir", sc).kindsMentioned).toEqual(expect.arrayContaining(["road", "temple"]));
    expect(states[0].anchorResolvedId).toBe("osm_n1");
    expect(states[0].relationBonus).toBe(false);
    expect(states[0].confidence).toBe(30);
    // Road alone: neutral.
    expect(walk(["main road ke paas"]).states[0].confidence).toBe(0);
  });

  it("locality words ('gaon', 'nagar') are not a mentioned kind", () => {
    const { sc } = walk([]);
    const ex = extractRules("mere gaon mein", sc);
    expect(ex.kindsMentioned).toEqual([]);
    expect(classifyTurn("mere gaon mein", ex)).toBe("empty");
    expect(extractRules("Rampur gaon mein mandir", sc).kindsMentioned).toEqual(["temple"]);
  });
});

describe("synthesised names (unnamed OSM features)", () => {
  it("are never matched by name", () => {
    const ids = matchLandmarkNames(["jarang", "tola"], LANDMARKS).map((h) => h.id);
    expect(ids).toEqual(["osm_n3"]);
  });
  it("still count as instances of their kind and appear in the question", () => {
    const { sc, states } = walk(["Jarang Tola ke paas wala mandir"]);
    expect(states[0].candidates.sort()).toEqual(["osm_n2", "osm_n5"]);
    expect(states[0].confidence).toBe(15);
    const q = buildLiveQuestion(sc, states[0], "ambiguousAnchor");
    expect(q.en).toContain("Hanuman Mandir");
    expect(q.en).toContain("Temple, 300 m east of Jarang Tola");
  });
});

describe("landmarkDistanceM", () => {
  it("measures to the nearest line segment when a line is present", () => {
    expect(landmarkDistanceM({ lat: 25.9005, lng: 85.2005 }, ROAD)).toBeLessThan(15);
    expect(landmarkDistanceM({ lat: 25.9005, lng: 85.2005 }, { pos: ROAD.pos })).toBeGreaterThan(900);
    expect(landmarkDistanceM(T1.pos, T1)).toBe(0);
  });
});

describe("confirmations are never landmark turns (dense real-name area)", () => {
  // Kothrud-like set: real OSM naming patterns, including the bus stop whose only
  // distinctive key used to be "se" ("Jay"), which "सही" matched.
  const KOTHRUD = {
    village: { id: "osm_r1", name: "Kothrud", lat: 18.5072, lng: 73.8056, nameByLang: { hi: "कोथरूड", mr: "कोथरूड", en: "Kothrud" } },
    landmarks: [
      lm("osm_n10", "bus_stand", "Jay Bhavani Nagar", 18.5081, 73.8062),
      lm("osm_n11", "bus_stand", "Karve Putala", 18.5069, 73.8049),
      lm("osm_n12", "temple", "Shree Mrutyunjayeshwar Mandir", 18.5063, 73.8071),
      lm("osm_n13", "temple", "Hanuman Mandir", 18.5091, 73.8039),
      lm("osm_n14", "school", "Abhinav Vidyalaya", 18.5052, 73.8061),
      lm("osm_n15", "hospital", "Sahyadri Hospital", 18.5075, 73.8095),
      lm("osm_n16", "bank", "Sari Bank", 18.5079, 73.8044),
      lm("osm_n17", "bus_stand", "Shastri Nagar", 18.5101, 73.8021),
      lm("osm_n18", "park", "Om Park", 18.5044, 73.8033),
    ],
  };
  const cases: [string, "hi" | "ta" | "ml" | "en"][] = [
    ["हां, सही है", "hi"], ["haan sahi hai", "hi"], ["सही", "hi"], ["ठीक है", "hi"], ["haan ji", "hi"],
    ["ஆமா", "ta"], ["சரி", "ta"], ["ஆமா சரி", "ta"],
    ["അതെ", "ml"], ["ശരി", "ml"], ["ശരിയാണ്", "ml"],
    ["yes", "en"], ["yes, correct", "en"], ["correct sir", "en"],
  ];
  for (const [text, lang] of cases) {
    it(`${lang}: "${text}" is a confirmation`, () => {
      const sc = makeLiveScenario({ village: KOTHRUD.village, landmarks: KOTHRUD.landmarks, lang });
      const ex = extractRules(text, sc);
      expect(ex.instanceIds).toEqual([]);
      expect(classifyTurn(text, ex)).toBe("confirm");
    });
  }
  it("a yes-word with real content is still a landmark turn", () => {
    const sc = makeLiveScenario({ village: KOTHRUD.village, landmarks: KOTHRUD.landmarks, lang: "hi" });
    const ex = extractRules("haan, Karve Putala ke paas", sc);
    expect(ex.instanceIds).toEqual(["osm_n11"]);
    expect(classifyTurn("haan, Karve Putala ke paas", ex)).toBe("ok");
  });
  it("names are never matched on a tiny or yes/no key; long words still match", () => {
    expect(matchLandmarkNames(["सही"], KOTHRUD.landmarks)).toEqual([]);
    expect(matchLandmarkNames(["jay", "bhavani", "nagar"], KOTHRUD.landmarks)).toEqual([]); // no key >= 3 letters left: kind only
    expect(matchLandmarkNames(["sari"], KOTHRUD.landmarks)).toEqual([]);
    expect(matchLandmarkNames(["om"], KOTHRUD.landmarks)).toEqual([]);
    expect(matchLandmarkNames(["shastri"], KOTHRUD.landmarks).map((h) => h.id)).toEqual(["osm_n17"]);
    expect(matchLandmarkNames(["sahyadri"], KOTHRUD.landmarks).map((h) => h.id)).toEqual(["osm_n15"]);
  });
});
