import express from "express";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { LANDMARK_KINDS, SCENARIOS, extractRules, getScenario } from "@pata/core";
import { geoRouter } from "./geo/routes";
import { createGeoService, type GeoService } from "./geo/service";
import { liveUnderstand } from "./live";
import { llmEnabled, understand } from "./llm";
import { listMemory, resetMemory, upsertLiveMemory, upsertMemory } from "./memoryStore";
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
const LatLngSchema = z.object({ lat: z.number().finite().min(-90).max(90), lng: z.number().finite().min(-180).max(180) });
const LiveMemoryBody = z.object({
  scenarioId: z.literal("LIVE"),
  landmarkId: z.string().regex(/^[\w:.\-]{1,120}$/),
  label: z.string().trim().min(1).max(160),
  pos: LatLngSchema,
  village: z.string().trim().min(1).max(160),
});
const LandmarkSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum(LANDMARK_KINDS as [string, ...string[]]),
  name: z.record(z.string().max(300)),
  instanceAliases: z.array(z.string().max(300)).max(60),
  featureAliases: z.array(z.string().max(300)).max(60).optional(),
  pos: LatLngSchema,
  // Live additive fields (osm.ts): synthesised name flag, road polylines.
  synthetic: z.boolean().optional(),
  line: z.array(z.array(LatLngSchema).max(400)).max(40).optional(),
});
const LiveVillageSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(160),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  aliases: z.array(z.string().max(160)).max(40).optional(),
  nameByLang: z.record(z.string().max(160)).optional(),
});
const LiveUnderstandBody = z.object({
  text: z.string().max(2000),
  lang: LangSchema,
  village: LiveVillageSchema.nullable(),
  landmarks: z.array(LandmarkSchema).max(1000).default([]),
});

export interface AppOptions {
  /** Inject a geo service (tests stub fetch through it). */
  geo?: GeoService;
}

export function createApp(webDist = path.resolve(__dirname, "../../web/dist"), opts: AppOptions = {}) {
  const geo = opts.geo ?? createGeoService();
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.use(express.json({ limit: "30mb" }));
  app.use("/api/geo", geoRouter(geo));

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

  app.post("/api/live/understand", async (req, res) => {
    const p = LiveUnderstandBody.safeParse(req.body);
    if (!p.success) return void bad(res, p.error);
    const { text, lang, village, landmarks } = p.data;
    try {
      res.json(await liveUnderstand(text, lang, village, landmarks as Parameters<typeof liveUnderstand>[3]));
    } catch (e) {
      console.error("live understand failed:", e instanceof Error ? e.message : e);
      res.status(500).json({ error: "live understand failed" });
    }
  });

  app.get("/api/memory", (_req, res) => res.json(listMemory()));
  app.post("/api/memory", (req, res) => {
    if (req.body && req.body.scenarioId === "LIVE") {
      const lp = LiveMemoryBody.safeParse(req.body);
      if (!lp.success) return void bad(res, lp.error);
      return void res.json(upsertLiveMemory(lp.data.landmarkId, lp.data.label, lp.data.pos, lp.data.village));
    }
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
