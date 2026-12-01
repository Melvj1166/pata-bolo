import { extractPlaceCandidates, extractRules, getScenario } from "@pata/core";
import type { Extraction, Landmark, Lang, LatLng, Scenario } from "@pata/core";

export interface AppConfig {
  wisprEnabled: boolean;
  llmEnabled: boolean;
}

export interface MemoryEntry {
  id: string;
  scenarioId: Scenario["id"];
  landmarkId: string;
  label: string;
  pos: LatLng;
  confirmedCount: number;
  village?: string;
  lastConfirmedAt: number | string;
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      ...init,
      signal: ctrl.signal,
      headers: init.body ? { "Content-Type": "application/json" } : undefined,
    });
    if (!res.ok) throw new Error(`${path} failed with ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchConfig(): Promise<AppConfig> {
  try {
    const c = await request<Partial<AppConfig>>("/api/config", {}, 4000);
    return { wisprEnabled: c.wisprEnabled === true, llmEnabled: c.llmEnabled === true };
  } catch {
    return { wisprEnabled: false, llmEnabled: false };
  }
}

export async function fetchScenarios(): Promise<Scenario[] | null> {
  try {
    const list = await request<Scenario[]>("/api/scenarios", {}, 4000);
    return Array.isArray(list) && list.length === 3 ? list : null;
  } catch {
    return null;
  }
}

function isExtraction(x: unknown): x is Extraction {
  const e = x as Extraction;
  return (
    !!e &&
    Array.isArray(e.kindsMentioned) &&
    Array.isArray(e.instanceIds) &&
    Array.isArray(e.relations) &&
    Array.isArray(e.unclearWords)
  );
}

export interface LiveUnderstanding {
  extraction: Extraction;
  placeCandidates: string[];
}

/**
 * Live understanding: /api/live/understand (village null while no place is set yet),
 * falling back to the same client-side rules (extractRules + extractPlaceCandidates).
 */
export async function liveUnderstand(scenario: Scenario, text: string, lang: Lang): Promise<LiveUnderstanding> {
  const v = scenario.village;
  const village = v.id ? { id: v.id, name: v.display.split(",")[0], lat: v.centre.lat, lng: v.centre.lng, aliases: v.names } : null;
  try {
    const res = await request<{ extraction?: unknown; placeCandidates?: unknown }>(
      "/api/live/understand",
      { method: "POST", body: JSON.stringify({ text, lang, village, landmarks: scenario.landmarks }) },
      15000,
    );
    if (isExtraction(res.extraction)) {
      const pc = Array.isArray(res.placeCandidates) ? res.placeCandidates.filter((x): x is string => typeof x === "string") : [];
      const extraction = village ? res.extraction : { ...res.extraction, villageId: null };
      return { extraction, placeCandidates: pc };
    }
  } catch {
    // fall through to rules
  }
  const extraction = extractRules(text, scenario);
  if (!village) extraction.villageId = null;
  return { extraction, placeCandidates: extractPlaceCandidates(text, lang) };
}

/** Server understanding, falling back to client-side rules if the server is down or invalid. */
export async function understand(scenario: Scenario, text: string, lang: Lang): Promise<Extraction> {
  if (scenario.live) return (await liveUnderstand(scenario, text, lang)).extraction;
  try {
    const ex = await request<unknown>("/api/understand", {
      method: "POST",
      body: JSON.stringify({ scenarioId: scenario.id, text, lang }),
    });
    if (isExtraction(ex)) return ex;
  } catch {
    // fall through to rules
  }
  return extractRules(text, getScenario(scenario.id));
}

export async function transcribe(audioBase64: string, lang: Lang, scenarioId: Scenario["id"]): Promise<string> {
  const res = await request<{ text?: unknown }>(
    "/api/transcribe",
    { method: "POST", body: JSON.stringify({ audioBase64, lang, scenarioId }) },
    20000,
  );
  if (typeof res.text !== "string") throw new Error("No transcript");
  return res.text;
}

export async function fetchMemory(): Promise<MemoryEntry[]> {
  const list = await request<MemoryEntry[] | { entries: MemoryEntry[] }>("/api/memory");
  return Array.isArray(list) ? list : (list.entries ?? []);
}

export async function saveMemory(scenarioId: Scenario["id"], landmarkId: string): Promise<void> {
  await request<unknown>("/api/memory", { method: "POST", body: JSON.stringify({ scenarioId, landmarkId }) });
}

export async function saveLiveMemory(landmarkId: string, label: string, pos: LatLng, village: string): Promise<void> {
  await request<unknown>("/api/memory", {
    method: "POST",
    body: JSON.stringify({ scenarioId: "LIVE", landmarkId, label, pos, village }),
  });
}

export interface GeoPlace {
  id: string;
  name: string;
  display: string;
  lat: number;
  lng: number;
  type?: string;
  state?: string | null;
  district?: string | null;
  aliases?: string[];
  nameByLang?: Record<string, string>;
}

export class GeoError extends Error {
  constructor(
    message: string,
    public retryable: boolean,
  ) {
    super(message);
  }
}

async function geoGet<T>(path: string, timeoutMs: number): Promise<T> {
  return (await geoGetWithHeaders<T>(path, timeoutMs)).body;
}

async function geoGetWithHeaders<T>(path: string, timeoutMs: number): Promise<{ body: T; headers: Headers }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(path, { signal: ctrl.signal });
    const body = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const b = body as { error?: string; retryable?: boolean } | null;
      throw new GeoError(b?.error ?? `Request failed (${res.status})`, b?.retryable ?? true);
    }
    if (body === null) throw new GeoError("Bad response from the map service", true);
    return { body: body as T, headers: res.headers };
  } catch (e) {
    if (e instanceof GeoError) throw e;
    throw new GeoError(ctrl.signal.aborted ? "Timed out" : "Network error", true);
  } finally {
    clearTimeout(timer);
  }
}

export const geoSearch = (q: string) => geoGet<GeoPlace[]>(`/api/geo/search?q=${encodeURIComponent(q)}`, 15000);
export const geoLandmarks = (lat: number, lng: number) => geoGet<Landmark[]>(`/api/geo/landmarks?lat=${lat}&lng=${lng}`, 35000);
/** Landmarks plus the partial flag (header X-Geo-Partial: 1 = fast Nominatim fallback; re-fetch later for the full set). */
export async function geoLandmarksMeta(lat: number, lng: number): Promise<{ landmarks: Landmark[]; partial: boolean }> {
  const { body, headers } = await geoGetWithHeaders<Landmark[]>(`/api/geo/landmarks?lat=${lat}&lng=${lng}`, 35000);
  return { landmarks: Array.isArray(body) ? body : [], partial: headers.get("X-Geo-Partial") === "1" };
}
export const geoNearestHospital = (lat: number, lng: number) =>
  geoGet<{ landmark: Landmark | null }>(`/api/geo/nearest?kind=hospital&lat=${lat}&lng=${lng}`, 15000);

export async function resetMemory(): Promise<void> {
  await request<unknown>("/api/memory", { method: "DELETE" });
}
