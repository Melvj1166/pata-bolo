import express from "express";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { SCENARIOS, extractRules, getScenario } from "@pata/core";
import { llmEnabled, understand } from "./llm";
import { listMemory, resetMemory, upsertMemory } from "./memoryStore";
import { transcribe, wisprEnabled } from "./wispr";

const ScenarioId = z.enum(["A", "B", "C"]);
const LangSchema = z.enum(["hi", "ta", "ml", "en"]);
const UnderstandBody = z.object({ scenarioId: ScenarioId, text: z.string().max(2000), lang: LangSchema });
const TranscribeBody = z.object({
  audioBase64: z.string().min(1).max(30_000_000),
  lang: LangSchema,
  scenarioId: ScenarioId.optional(),
});
const MemoryBody = z.object({ scenarioId: ScenarioId, landmarkId: z.string().min(1) });

export function createApp(webDist = path.resolve(__dirname, "../../web/dist")) {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.use(express.json({ limit: "30mb" }));

  const bad = (res: express.Response, err: z.ZodError) =>
    res.status(400).json({ error: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/config", (_req, res) => res.json({ wisprEnabled: wisprEnabled(), llmEnabled: llmEnabled() }));
  app.get("/api/scenarios", (_req, res) => res.json(SCENARIOS));

  app.post("/api/understand", async (req, res) => {
    const p = UnderstandBody.safeParse(req.body);
    if (!p.success) return void bad(res, p.error);
    const scenario = getScenario(p.data.scenarioId);
    try {
      res.json(await understand(p.data.text, scenario));
    } catch {
      res.json(extractRules(p.data.text, scenario));
    }
  });

  app.post("/api/transcribe", async (req, res) => {
    const p = TranscribeBody.safeParse(req.body);
    if (!p.success) return void bad(res, p.error);
    if (!wisprEnabled()) return void res.status(503).json({ error: "Transcription not configured" });
    const scenario = getScenario(p.data.scenarioId ?? SCENARIOS.find((s) => s.lang === p.data.lang)?.id ?? "A");
    try {
      res.json({ text: await transcribe(p.data.audioBase64, scenario, p.data.lang) });
    } catch (e) {
      console.error("transcribe failed:", e instanceof Error ? e.message : "unknown");
      res.status(502).json({ error: "Transcription failed" });
    }
  });

  app.get("/api/memory", (_req, res) => res.json(listMemory()));
  app.post("/api/memory", (req, res) => {
    const p = MemoryBody.safeParse(req.body);
    if (!p.success) return void bad(res, p.error);
    const entry = upsertMemory(p.data.scenarioId, p.data.landmarkId);
    if (!entry) return void res.status(400).json({ error: "Unknown landmarkId for scenario" });
    res.json(entry);
  });
  app.delete("/api/memory", (_req, res) => {
    resetMemory();
    res.json([]);
  });

  app.use("/api", (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err) return void res.status(400).json({ error: "Invalid request body" });
    next();
  });
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

  app.use(express.static(webDist));
  app.get("*", (_req, res) => {
    const index = path.join(webDist, "index.html");
    if (fs.existsSync(index)) res.sendFile(index);
    else res.status(404).send("Web build not found");
  });
  return app;
}
