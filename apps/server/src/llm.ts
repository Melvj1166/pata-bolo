import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { extractRules, type Extraction, type Scenario } from "@pata/core";

const ollamaUrl = (): string => (process.env.OLLAMA_URL ?? "").trim().replace(/\/$/, "");

export function llmEnabled(): boolean {
  return !!ollamaUrl() || !!process.env.ANTHROPIC_API_KEY?.trim();
}

async function callOllama(system: string, text: string): Promise<string> {
  const res = await fetch(`${ollamaUrl()}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(Number(process.env.LLM_TIMEOUT_MS) || 25000),
    body: JSON.stringify({
      model: process.env.OLLAMA_MODEL || "qwen2.5:7b",
      stream: false,
      format: "json",
      options: { temperature: 0, num_predict: 600 },
      messages: [
        { role: "system", content: system },
        { role: "user", content: text },
      ],
    }),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}`);
  const body = (await res.json()) as { message?: { content?: string } };
  return body.message?.content ?? "";
}

async function callAnthropic(system: string, text: string): Promise<string> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
  const msg = await client.messages.create(
    {
      model: process.env.LLM_MODEL || "claude-haiku-5-5",
      max_tokens: 600,
      temperature: 0,
      system,
      messages: [{ role: "user", content: text }],
    },
    { timeout: 6000 },
  );
  return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

const KINDS = [
  "temple", "church", "school", "rice_mill", "pond", "bus_stand",
  "water_tank", "banyan", "ferry", "residence",
] as const;

// Small local models often emit null or stray values; coerce leniently, then filter to known values.
const lenientArray = z
  .array(z.string())
  .nullish()
  .transform((v) => v ?? []);

const RELATIONS = ["behind", "near", "past", "opposite"] as const;

const ExtractionSchema = z.object({
  villageId: z.string().nullish().transform((v) => v ?? null),
  kindsMentioned: lenientArray.transform((v) => v.filter((k): k is (typeof KINDS)[number] => (KINDS as readonly string[]).includes(k))),
  instanceIds: lenientArray,
  relations: lenientArray.transform((v) => v.filter((r): r is (typeof RELATIONS)[number] => (RELATIONS as readonly string[]).includes(r))),
  unclearWords: lenientArray,
  translationEn: z.string().nullish().transform((v) => v ?? null),
});

function systemPrompt(s: Scenario): string {
  const landmarks = s.landmarks.map((l) => ({
    id: l.id,
    kind: l.kind,
    names: l.name,
    aliases: [...l.instanceAliases, ...(l.featureAliases ?? [])],
  }));
  return [
    "You extract location clues from Indian emergency calls. Reply with JSON only, no prose.",
    `Caller language: ${s.lang}. The text may be native script, romanised, or code-mixed with English.`,
    `Village id: "${s.village.id}", names: ${JSON.stringify(s.village.names)}.`,
    `Landmarks: ${JSON.stringify(landmarks)}`,
    `Return {"villageId": string|null, "kindsMentioned": kinds from [${KINDS.join(",")}], "instanceIds": landmark ids, "relations": subset of ["behind","near","past","opposite"], "unclearWords": misheard or uncertain words, "translationEn": English translation or null}.`,
    "Use ONLY ids from the landmark list and the village id above. villageId must be null if the village is not mentioned.",
  ].join("\n");
}

export async function understand(text: string, scenario: Scenario): Promise<Extraction> {
  const rules = extractRules(text, scenario);
  // Scripted turns always use rules so the demo stays deterministic.
  if (!llmEnabled() || rules.translationEn !== null) return rules;
  try {
    const sys = systemPrompt(scenario);
    const raw = ollamaUrl() ? await callOllama(sys, text) : await callAnthropic(sys, text);
    const json = raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1);
    const parsed = ExtractionSchema.parse(JSON.parse(json));
    const ids = new Set(scenario.landmarks.map((l) => l.id));
    return {
      ...parsed,
      villageId: parsed.villageId === scenario.village.id ? parsed.villageId : null,
      instanceIds: parsed.instanceIds.filter((i) => ids.has(i)),
      source: "llm",
    };
  } catch (e) {
    if (process.env.LLM_DEBUG) console.error("llm fallback:", e);
    return rules;
  }
}
