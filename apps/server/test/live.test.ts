import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { liveUnderstand } from "../src/live";
import { KALLIKUDI, SONBARSA } from "../../../packages/core/test/fixtures/live";

let server: Server;
let base = "";
// Stub Ollama (enabled only inside the LLM tests).
let reply = "{}";
let ollama: http.Server;
let ollamaUrl = "";

beforeAll(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pata-"));
  delete process.env.OLLAMA_URL;
  delete process.env.ANTHROPIC_API_KEY;
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ollama = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ message: { content: reply } }));
    });
  });
  ollama.listen(0);
  await new Promise((r) => ollama.once("listening", r));
  ollamaUrl = `http://127.0.0.1:${(ollama.address() as AddressInfo).port}`;
});
afterAll(() => {
  delete process.env.OLLAMA_URL;
  server.close();
  ollama.close();
});

const post = (p: string, body: unknown) =>
  fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("POST /api/live/understand (rules only, no LLM)", () => {
  it("village null: place candidates for geocoding", async () => {
    const r = await post("/api/live/understand", { text: "Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar", lang: "hi", village: null, landmarks: [] });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.placeCandidates[0]).toBe("Rampur");
    expect(body.extraction.villageId).toBeNull();
    expect(body.extraction.villageQuery).toBe("Rampur");
    expect(body.extraction.kindsMentioned).toContain("temple");
  });
  it("with village + landmarks: real names matched, native speech", async () => {
    const r = await post("/api/live/understand", { text: "सोनबरसा में हनुमान मंदिर के पीछे वाला घर", lang: "hi", village: SONBARSA.village, landmarks: SONBARSA.landmarks });
    const { extraction } = await r.json();
    expect(extraction.villageId).toBe("osm_n9001");
    expect(extraction.instanceIds.sort()).toEqual(["osm_n1", "osm_n2"]);
    expect(extraction.relations).toEqual(["behind"]);
    expect(extraction.source).toBe("rules");
  });
  it("400 on bad landmark kind / missing fields", async () => {
    expect((await post("/api/live/understand", { text: "x", lang: "hi", village: null, landmarks: [{ id: "a", kind: "spaceport", name: {}, instanceAliases: [], pos: { lat: 1, lng: 2 } }] })).status).toBe(400);
    expect((await post("/api/live/understand", { text: "x" })).status).toBe(400);
  });
});

describe("live understand with an LLM (stub Ollama): union + validation", () => {
  it("LLM may add a villageQuery and a named landmark it heard, never invented ids", async () => {
    process.env.OLLAMA_URL = ollamaUrl;
    try {
      reply = JSON.stringify({ villageQuery: "Kallikudi", kindsMentioned: ["temple", "bogus"], instanceIds: ["osm_w13", "nope", "osm_n11"], relations: ["near"], houseFeature: "red door" });
      // "maariyamman" (romanised, misspelt) - rules may miss; osm_w13 (mosque) was not said -> dropped.
      const r = await liveUnderstand("kallikudi la maariyaman kovil pakkam", "ta", null, KALLIKUDI.landmarks);
      expect(r.extraction.instanceIds).not.toContain("osm_w13");
      expect(r.extraction.instanceIds).not.toContain("nope");
      expect(r.extraction.instanceIds).toContain("osm_n11");
      expect(r.extraction.kindsMentioned).not.toContain("bogus");
      expect(r.extraction.houseFeature).toBeNull(); // "red door" not in the text
      expect(r.placeCandidates).toContain("Kallikudi");
    } finally {
      delete process.env.OLLAMA_URL;
    }
  });
  it("LLM house feature without a colour/part word is rejected", async () => {
    process.env.OLLAMA_URL = ollamaUrl;
    try {
      reply = JSON.stringify({ houseFeature: "वाला घर", kindsMentioned: ["temple"] });
      const r = await liveUnderstand("रामपुर में मंदिर के पीछे वाला घर", "hi", null, []);
      expect(r.extraction.houseFeature).toBeNull();
    } finally {
      delete process.env.OLLAMA_URL;
    }
  });
  it("invalid LLM JSON falls back to rules", async () => {
    process.env.OLLAMA_URL = ollamaUrl;
    try {
      reply = "not json at all";
      const r = await liveUnderstand("Sonbarsa mein Hanuman mandir", "hi", SONBARSA.village, SONBARSA.landmarks);
      expect(r.extraction.source).toBe("rules");
      expect(r.extraction.villageId).toBe("osm_n9001");
    } finally {
      delete process.env.OLLAMA_URL;
    }
  });
});

describe("memory: live entries", () => {
  it("POST LIVE entries (validated), GET returns village; seeded behaviour unchanged", async () => {
    const body = { scenarioId: "LIVE", landmarkId: "osm_n1", label: "Hanuman Mandir", pos: { lat: 25.951, lng: 85.3505 }, village: "Sonbarsa" };
    await post("/api/memory", body);
    const e = await (await post("/api/memory", body)).json();
    expect(e).toMatchObject({ id: "LIVE:osm_n1", scenarioId: "LIVE", confirmedCount: 2, village: "Sonbarsa" });
    expect((await post("/api/memory", { ...body, pos: { lat: 999, lng: 1 } })).status).toBe(400);
    expect((await post("/api/memory", { ...body, landmarkId: "bad id with spaces" })).status).toBe(400);
    expect((await post("/api/memory", { scenarioId: "LIVE", landmarkId: "osm_n1" })).status).toBe(400);
    expect((await post("/api/memory", { scenarioId: "A", landmarkId: "A_hanuman" })).status).toBe(200);
    const list = await (await fetch(base + "/api/memory")).json();
    expect(list.map((x: { id: string }) => x.id).sort()).toEqual(["A:A_hanuman", "LIVE:osm_n1"]);
  });
});
