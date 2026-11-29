import type { Scenario } from "@pata/core";

const URL_ = "https://platform-api.wisprflow.ai/api/v1/dash/api";
let logged = false;

export function wisprEnabled(): boolean {
  return !!process.env.WISPR_API_KEY?.trim();
}

export function dictionaryFor(scenario: Scenario): string[] {
  const out = new Set<string>(scenario.village.names);
  for (const lm of scenario.landmarks) {
    Object.values(lm.name).forEach((n) => out.add(n));
    lm.instanceAliases.forEach((a) => out.add(a));
    (lm.featureAliases ?? []).forEach((a) => out.add(a));
  }
  return [...out].filter((s) => s.trim() !== "");
}

function findText(v: unknown, depth = 0): string | null {
  if (depth > 6 || v === null || typeof v !== "object") return null;
  const obj = v as Record<string, unknown>;
  if (typeof obj.text === "string") return obj.text;
  for (const child of Object.values(obj)) {
    const t = findText(child, depth + 1);
    if (t !== null) return t;
  }
  return null;
}

export function parseWisprResponse(res: unknown): string | null {
  const r = res as { text?: unknown; body?: { text?: unknown } } | null;
  if (typeof r?.text === "string") return r.text;
  if (typeof r?.body?.text === "string") return r.body.text;
  return findText(res);
}

/** Throws on any failure; the caller maps it to a 502. */
export async function transcribe(audioBase64: string, scenario: Scenario, lang: string): Promise<string> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const resp = await fetch(URL_, {
      method: "POST",
      signal: ctl.signal,
      headers: {
        Authorization: `Bearer ${process.env.WISPR_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        audio: audioBase64,
        language: [lang],
        context: {
          app: { name: "Pata Bolo", type: "other" },
          dictionary_context: dictionaryFor(scenario),
        },
      }),
    });
    if (!resp.ok) throw new Error(`Wispr HTTP ${resp.status}`);
    const json = await resp.json();
    if (!logged) {
      logged = true;
      console.debug("Wispr raw response:", JSON.stringify(json).slice(0, 500));
    }
    const text = parseWisprResponse(json);
    if (text === null) throw new Error("Wispr response had no text");
    return text;
  } finally {
    clearTimeout(timer);
  }
}
