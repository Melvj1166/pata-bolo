import http from "http";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractRules, getScenario } from "@pata/core";
import { mergeExtractions, understand } from "../src/llm";

// Stub Ollama: answers every /api/chat with whatever `reply` holds.
let reply = "{}";
let server: http.Server;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ message: { content: reply } }));
    });
  });
  server.listen(0);
  await new Promise((r) => server.once("listening", r));
  process.env.OLLAMA_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  delete process.env.ANTHROPIC_API_KEY;
});
afterAll(() => {
  delete process.env.OLLAMA_URL;
  server.close();
});

const B = getScenario("B");
// Off-script line: rules find the tank and "near" but no scripted translation, so the LLM runs.
const LINE = "வாட்டர் டேங்க் கிட்ட இருக்க கோவில்";

describe("LLM union merge", () => {
  it("a weak LLM answer cannot remove what the rules found", async () => {
    reply = JSON.stringify({ villageId: null, kindsMentioned: [], instanceIds: ["nope"], relations: [], translationEn: "The temple near the water tank." });
    const ex = await understand(LINE, B);
    const rules = extractRules(LINE, B);
    expect(rules.translationEn).toBeNull();
    expect(ex.instanceIds).toEqual(rules.instanceIds);
    expect(ex.instanceIds).toContain("B_tank");
    expect(ex.relations).toContain("near");
    expect(ex.kindsMentioned).toEqual(expect.arrayContaining(["temple", "water_tank"]));
    expect(ex.translationEn).toBe("The temple near the water tank.");
    expect(ex.source).toBe("llm");
  });

  it("the LLM can add ids; invalid or guessed ids are dropped", async () => {
    reply = JSON.stringify({
      villageId: "pudhur",
      kindsMentioned: ["temple", "bogus"],
      instanceIds: ["B_busstand", "B_mt_tank", "B_house", "X_1"],
      relations: ["behind"],
    });
    const ex = await understand(LINE, B);
    // No token resembles the village name, so the LLM's village is not taken.
    expect(ex.villageId).toBeNull();
    expect(ex.instanceIds).toEqual(expect.arrayContaining(["B_tank", "B_busstand"]));
    // Anchor instances and the residence are never taken from the LLM alone.
    expect(ex.instanceIds).not.toContain("B_mt_tank");
    expect(ex.instanceIds).not.toContain("B_house");
    expect(ex.instanceIds).not.toContain("X_1");
    expect(ex.relations).toEqual(expect.arrayContaining(["near", "behind"]));
    expect(ex.kindsMentioned).not.toContain("bogus");
  });

  it("an invented village and anchor from the LLM are ignored (Scenario A, live qwen behaviour)", async () => {
    reply = JSON.stringify({ villageId: "rampur", kindsMentioned: ["temple"], instanceIds: ["A_hanuman", "A_house", "A_school"] });
    const ex = await understand("mandir ke peeche wala ghar", getScenario("A"));
    expect(ex.villageId).toBeNull();
    expect(ex.instanceIds).toEqual(["A_school"]);
  });

  it("the LLM can add a misheard village the rules missed", async () => {
    reply = JSON.stringify({ villageId: "pudhur" });
    const t = "புதரம் அம்மன் கோவில்";
    expect(extractRules(t, B).villageId).toBeNull();
    expect((await understand(t, B)).villageId).toBe("pudhur");
  });

  it("a wrong village id from the LLM is ignored", async () => {
    reply = JSON.stringify({ villageId: "rampur" });
    const ex = await understand(LINE, B);
    expect(ex.villageId).toBeNull();
    expect(ex.source).toBe("rules");
  });

  it("unparseable LLM output falls back to rules", async () => {
    reply = "not json";
    expect(await understand(LINE, B)).toEqual(extractRules(LINE, B));
  });

  it("mergeExtractions keeps the rules village over the LLM's", () => {
    const rules = extractRules("புதர்மறை அம்மன் கோவில்", B);
    const m = mergeExtractions(rules, { ...rules, villageId: null, kindsMentioned: [], source: "llm" });
    expect(m.villageId).toBe("pudhur");
    expect(m.kindsMentioned).toContain("temple");
    expect(m.source).toBe("rules");
  });
});
