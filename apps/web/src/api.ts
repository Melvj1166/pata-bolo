import { extractRules, getScenario } from "@pata/core";
import type { Extraction, Lang, LatLng, Scenario } from "@pata/core";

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

/** Server understanding, falling back to client-side rules if the server is down or invalid. */
export async function understand(scenario: Scenario, text: string, lang: Lang): Promise<Extraction> {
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

export async function resetMemory(): Promise<void> {
  await request<unknown>("/api/memory", { method: "DELETE" });
}
