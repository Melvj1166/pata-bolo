import { describe, expect, it } from "vitest";
import {
  SCENARIOS,
  applyTurn,
  classifyTurn,
  extractRules,
  getScenario,
  haversineKm,
  initialCallState,
  type CallState,
  type Scenario,
} from "../src";

const EXPECTED = [
  { confidence: 35, radiusM: 1000, nextQuestion: "ambiguousAnchor" },
  { confidence: 65, radiusM: 300, nextQuestion: "houseDirection" },
  { confidence: 95, radiusM: 50, nextQuestion: null },
  { confidence: 95, radiusM: 50, nextQuestion: null },
] as const;

function run(sc: Scenario, form: "roman" | "native"): CallState[] {
  let state = initialCallState(sc.id);
  const states: CallState[] = [];
  sc.turns.forEach((turn, i) => {
    const text = turn[form];
    state = applyTurn(state, extractRules(text, sc), sc, 1000 + i * 1000, text);
    states.push(state);
  });
  return states;
}

describe.each(SCENARIOS.map((s) => [s.id, s] as const))("scenario %s scripted turns", (_id, sc) => {
  for (const form of ["roman", "native"] as const) {
    it(`${form}: 35/65/95/95, radius, questions`, () => {
      const states = run(sc, form);
      states.forEach((st, i) => {
        expect(st.confidence).toBe(EXPECTED[i].confidence);
        expect(st.radiusM).toBe(EXPECTED[i].radiusM);
        expect(st.nextQuestion).toBe(EXPECTED[i].nextQuestion);
      });
      const last = states[3];
      expect(last.questionsAsked).toBe(2);
      expect(last.residenceId).toBe(sc.targetResidenceId);
      expect(last.conflict).toBe(false);
      expect(states[0].startedAt).toBe(1000);
      expect(last.pinnedAt).toBe(3000);
    });

    it(`${form}: no unclear words in any scripted turn`, () => {
      for (const turn of sc.turns) {
        expect(extractRules(turn[form], sc).unclearWords).toEqual([]);
      }
    });

    it(`${form}: turn 4 (yes) is a confirmation, not an empty turn`, () => {
      const t = sc.turns[3][form];
      const ex = extractRules(t, sc);
      expect(classifyTurn(t, ex)).toBe("confirm");
    });

    it(`${form}: scripted turns 1-3 are classified ok`, () => {
      for (const turn of sc.turns.slice(0, 3)) {
        expect(classifyTurn(turn[form], extractRules(turn[form], sc))).toBe("ok");
      }
    });
  }

  it("translates scripted turns", () => {
    for (const turn of sc.turns) {
      expect(extractRules(turn.roman, sc).translationEn).toBe(turn.en);
      expect(extractRules(turn.native, sc).translationEn).toBe(turn.en);
    }
  });
});

describe("extractor details", () => {
  const A = getScenario("A");
  const B = getScenario("B");
  const C = getScenario("C");

  it("Puthenkadavu alone does not identify C_ferry", () => {
    for (const t of ["Puthenkadavu", "പുത്തൻകടവ്"]) {
      const ex = extractRules(t, C);
      expect(ex.villageId).toBe("puthenkadavu");
      expect(ex.instanceIds).not.toContain("C_ferry");
      expect(ex.kindsMentioned).not.toContain("ferry");
    }
  });

  it("palli is school in B and church in C", () => {
    expect(extractRules("palli", B).kindsMentioned).toContain("school");
    expect(extractRules("palli", B).kindsMentioned).not.toContain("church");
    expect(extractRules("palli", C).kindsMentioned).toContain("church");
    expect(extractRules("palli", C).kindsMentioned).not.toContain("school");
  });

  it("Hanumaan mandhir resolves A_hanuman", () => {
    expect(extractRules("Hanumaan mandhir", A).instanceIds).toContain("A_hanuman");
  });

  it("typed variant of scripted turns resolves the same way", () => {
    const ex = extractRules("Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar", A);
    expect(ex.villageId).toBe("rampur");
    expect(ex.kindsMentioned).toContain("temple");
    const ex2 = extractRules("Hanumaan mandhir, skool ke paas", A);
    expect(ex2.instanceIds).toEqual(expect.arrayContaining(["A_hanuman", "A_school"]));
  });

  it("romanised palliyude is church via the prefix rule (C)", () => {
    expect(extractRules("palliyude", C).kindsMentioned).toContain("church");
  });
});

describe("scoring edge cases", () => {
  const A = getScenario("A");

  it("conflict: Hanuman resolved, later Shiv mandir -> conflict and -20", () => {
    let st = initialCallState("A");
    const turns = [A.turns[0].roman, A.turns[1].roman];
    turns.forEach((t, i) => {
      st = applyTurn(st, extractRules(t, A), A, i + 1, t);
    });
    expect(st.anchorResolvedId).toBe("A_hanuman");
    expect(st.confidence).toBe(65);
    const t3 = "shiv mandir";
    const after = applyTurn(st, extractRules(t3, A), A, 3, t3);
    expect(after.conflict).toBe(true);
    expect(after.anchorResolvedId).toBe("A_shiv");
    expect(after.confidence).toBe(45);
    expect(after.nextQuestion).toBe("houseDirection");
  });

  it("empty string leaves state unchanged", () => {
    const st = initialCallState("A");
    const ex = extractRules("", A);
    expect(classifyTurn("", ex)).toBe("empty");
    expect(applyTurn(st, ex, A, 1, "")).toBe(st);
    expect(applyTurn(st, ex, A, 1)).toBe(st);
  });

  it("single character leaves state unchanged", () => {
    const st = initialCallState("A");
    expect(applyTurn(st, extractRules("a", A), A, 1, "a")).toBe(st);
  });

  it("nonsense is an empty turn", () => {
    const ex = extractRules("blah blah", A);
    expect(classifyTurn("blah blah", ex)).toBe("empty");
  });

  it("applyTurn does not mutate its input", () => {
    const st = initialCallState("A");
    const snapshot = JSON.stringify(st);
    applyTurn(st, extractRules(A.turns[0].roman, A), A, 5, A.turns[0].roman);
    expect(JSON.stringify(st)).toBe(snapshot);
  });
});

describe("geo", () => {
  it("haversineKm(Hyderabad, Rampur centre) is 900-1300", () => {
    const A = getScenario("A");
    const d = haversineKm(A.callerGps!, A.village.centre);
    expect(d).toBeGreaterThan(900);
    expect(d).toBeLessThan(1300);
  });
});
