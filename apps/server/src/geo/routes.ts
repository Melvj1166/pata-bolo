import express from "express";
import { z } from "zod";
import { DEFAULT_RADIUS, GeoError, type GeoService } from "./service";
import { NEAREST_TAGS } from "./osm";

const num = (min: number, max: number) => z.coerce.number().finite().min(min).max(max);
const SearchQ = z.object({ q: z.string().trim().min(2).max(120) });
const LandmarksQ = z.object({ lat: num(-90, 90), lng: num(-180, 180), radius: num(100, 100000).optional() });
const NearestQ = z.object({
  kind: z.enum(Object.keys(NEAREST_TAGS) as [string, ...string[]]).default("hospital"),
  lat: num(-90, 90),
  lng: num(-180, 180),
});

/** /api/geo/* routes. Upstream failures become {error, retryable} with 503/502; never throws. */
export function geoRouter(geo: GeoService): express.Router {
  const r = express.Router();
  const fail = (res: express.Response, e: unknown) => {
    if (e instanceof GeoError) return void res.status(e.status).json({ error: e.message, retryable: e.retryable });
    console.error("geo error:", e instanceof Error ? e.message : e);
    res.status(502).json({ error: "geo lookup failed", retryable: true });
  };
  const bad = (res: express.Response, err: z.ZodError) =>
    res.status(400).json({ error: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), retryable: false });

  r.get("/status", (_req, res) => res.json(geo.status()));

  r.get("/search", async (req, res) => {
    const p = SearchQ.safeParse(req.query);
    if (!p.success) return void bad(res, p.error);
    try {
      const places = await geo.search(p.data.q);
      const src = geo.lastSearchSource?.(p.data.q);
      if (src) res.setHeader("X-Geo-Source", src);
      res.json(places);
    } catch (e) {
      fail(res, e);
    }
  });

  r.get("/landmarks", async (req, res) => {
    const p = LandmarksQ.safeParse(req.query);
    if (!p.success) return void bad(res, p.error);
    const radius = Math.min(5000, p.data.radius ?? DEFAULT_RADIUS);
    try {
      const lms = await geo.landmarks(p.data.lat, p.data.lng, radius);
      const info = geo.lastLandmarkInfo?.(p.data.lat, p.data.lng, radius);
      const src = info?.source ?? geo.lastLandmarkSource?.(p.data.lat, p.data.lng, radius);
      if (src) res.setHeader("X-Geo-Source", src);
      // Partial = a fuller set may arrive later: re-fetch after ~20 s.
      if (info ? info.partial : src === "nominatim-fallback") res.setHeader("X-Geo-Partial", "1");
      if (info) res.setHeader("X-Geo-Cache", info.cache);
      res.json(lms);
    } catch (e) {
      fail(res, e);
    }
  });

  r.get("/nearest", async (req, res) => {
    const p = NearestQ.safeParse(req.query);
    if (!p.success) return void bad(res, p.error);
    try {
      res.json(await geo.nearest(p.data.kind, p.data.lat, p.data.lng));
    } catch (e) {
      fail(res, e);
    }
  });

  return r;
}
