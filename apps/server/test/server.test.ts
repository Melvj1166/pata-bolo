import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";

let server: Server;
let base = "";

beforeAll(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pata-"));
  delete process.env.WISPR_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const post = (p: string, body: unknown) =>
  fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("api", () => {
  it("config shows demo mode", async () => {
    expect(await (await fetch(base + "/api/config")).json()).toEqual({ wisprEnabled: false, llmEnabled: false });
  });
  it("understand returns rules extraction", async () => {
    const r = await post("/api/understand", {
      scenarioId: "A",
      text: "Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar",
      lang: "hi",
    });
    const ex = await r.json();
    expect(ex.villageId).toBe("rampur");
    expect(ex.kindsMentioned).toContain("temple");
    expect(ex.source).toBe("rules");
  });
  it("400 on invalid body, 503 transcribe without key", async () => {
    expect((await post("/api/understand", { scenarioId: "Z" })).status).toBe(400);
    expect((await post("/api/transcribe", { audioBase64: "AAAA", lang: "hi" })).status).toBe(503);
  });
  it("memory upsert increments and delete resets", async () => {
    expect(await (await fetch(base + "/api/memory")).json()).toEqual([]);
    await post("/api/memory", { scenarioId: "A", landmarkId: "A_hanuman" });
    const e = await (await post("/api/memory", { scenarioId: "A", landmarkId: "A_hanuman" })).json();
    expect(e.confirmedCount).toBe(2);
    expect((await post("/api/memory", { scenarioId: "A", landmarkId: "nope" })).status).toBe(400);
    await fetch(base + "/api/memory", { method: "DELETE" });
    expect(await (await fetch(base + "/api/memory")).json()).toEqual([]);
  });
});
