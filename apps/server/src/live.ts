import { z } from "zod";
import {
  LANDMARK_KINDS,
  detectHouseFeature,
  distinctiveKeys,
  extractPlaceCandidates,
  extractRules,
  haversineKm,
  isGenericKey,
  keyMatches,
  makeLiveScenario,
  normalize,
  similarity,
  skeleton,
  tokenize,
  type Extraction,
  type Lang,
  type Landmark,
  type LandmarkKind,
  type LiveVillageInput,
  type Scenario,
  villageKeys,
} from "@pata/core";
import { callAnthropic, callOllama, llmEnabled, ollamaUrl } from "./llm";

export interface LiveUnderstandResult {
  extraction: Extraction;
  placeCandidates: string[];
}

const RELATIONS = ["behind", "near", "past", "opposite"] as const;
const lenient = z.array(z.string()).nullish().transform((v) => v ?? []);
const LiveLlmSchema = z.object({
  villageQuery: z.string().max(80).nullish().transform((v) => v ?? null),
  villageMentioned: z.boolean().nullish().transform((v) => v ?? false),
  kindsMentioned: lenient.transform((v) => v.filter((k): k is LandmarkKind => (LANDMARK_KINDS as string[]).includes(k))),
  instanceIds: lenient,
  relations: lenient.transform((v) => v.filter((r): r is (typeof RELATIONS)[number] => (RELATIONS as readonly string[]).includes(r))),
  houseFeature: z.string().max(80).nullish().transform((v) => v ?? null),
  translationEn: z.string().max(500).nullish().transform((v) => v ?? null),
});

/** Scenario for a request; a placeholder village when none is chosen yet. */
export function liveScenarioFor(lang: Lang, village: LiveVillageInput | null, landmarks: Landmark[]): Scenario {
  return makeLiveScenario({ village: village ?? { id: "", name: "", lat: 0, lng: 0 }, landmarks, lang });
}

function systemPrompt(sc: Scenario, hasVillage: boolean): string {
  const c = sc.village.centre;
  const lms = [...sc.landmarks]
    .sort((a, b) => haversineKm(a.pos, c) - haversineKm(b.pos, c))
    .slice(0, 80)
    .map((l) => ({ id: l.id, kind: l.kind, names: [...new Set(Object.values(l.name))] }));
  return [
    "You extract location clues from Indian emergency calls (caller describing where a patient is). Reply with JSON only, no prose.",
    `Caller language: ${sc.lang}. Text may be native script, romanised, or code-mixed with English.`,
    hasVillage ? `Chosen village/town: ${JSON.stringify(sc.village.display)} (also ${JSON.stringify(sc.village.names)}).` : "No village chosen yet.",
    `Landmarks in the area (real OpenStreetMap data): ${JSON.stringify(lms)}`,
    `Return {"villageQuery": place name the caller says (town/village/locality, Latin spelling) or null, "villageMentioned": true only if the chosen village is named, "kindsMentioned": kinds from [${LANDMARK_KINDS.join(",")}], "instanceIds": ids from the landmark list that the caller NAMES, "relations": subset of ["behind","near","past","opposite"], "houseFeature": words describing the patient's house (colour of gate/door/wall) or null, "translationEn": English translation}.`,
    "Use ONLY ids from the landmark list. Do not pick an id just because its kind is mentioned.",
  ].join("\n");
}

/** Some utterance token loosely sounds like one of the landmark's distinctive name words. */
function heardLoosely(tokens: string[], lm: Landmark, ignore: Set<string>): boolean {
  const keys = distinctiveKeys(Object.values(lm.name).join(" ") + " " + lm.instanceAliases.join(" ")).filter(
    (k) => ![...ignore].some((g) => keyMatches(k, g)),
  );
  const u = tokens.map(skeleton);
  // "வீடு" -> "vit" must not count as "Vidya" ("viti"): token >= 4 letters, similarity >= 0.8.
  return keys.some((k) => k.length >= 4 && u.some((t) => t.length >= 4 && !isGenericKey(t) && (similarity(t, k) >= 0.8 || t.startsWith(k))));
}

/**
 * Rules always run; an LLM (Ollama / Anthropic, if configured) may only ADD clues,
 * validated like llm.ts: ids must come from the given landmarks and must loosely
 * sound like something the caller said; the village only if it loosely sounds like
 * the chosen village; the house feature only if its words occur in the text.
 */
export async function liveUnderstand(
  text: string,
  lang: Lang,
  village: LiveVillageInput | null,
  landmarks: Landmark[],
): Promise<LiveUnderstandResult> {
  const sc = liveScenarioFor(lang, village, landmarks);
  const rules = extractRules(text, sc);
  if (!village) rules.villageId = null;
  const placeCandidates = extractPlaceCandidates(text, lang);
  if (!llmEnabled() || text.trim().length < 2) return { extraction: rules, placeCandidates };
  try {
    const sys = systemPrompt(sc, !!village);
    const raw = ollamaUrl() ? await callOllama(sys, text) : await callAnthropic(sys, text);
    const parsed = LiveLlmSchema.parse(JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)));
    const tokens = tokenize(normalize(text));
    const byId = new Map(sc.landmarks.map((l) => [l.id, l]));
    const vk = villageKeys(sc.village.names);
    const ids = parsed.instanceIds.filter((id) => byId.has(id) && heardLoosely(tokens, byId.get(id)!, vk));
    const villageOk =
      !!village && parsed.villageMentioned && sc.village.names.some((n) => tokens.some((t) => similarity(skeleton(t), skeleton(n)) >= 0.5));
    // The LLM feature must itself be a colour/part descriptor (qwen called a bare "वाला घर" a feature).
    const featureOk =
      !rules.houseFeature && parsed.houseFeature && detectHouseFeature(`${parsed.houseFeature} house`) !== null && tokenize(normalize(parsed.houseFeature)).every((w) => tokens.some((t) => t.includes(w) || w.includes(t)));
    const union = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])];
    const kinds = union(rules.kindsMentioned, parsed.kindsMentioned);
    const merged: Extraction = {
      ...rules,
      villageId: rules.villageId ?? (villageOk ? sc.village.id : null),
      kindsMentioned: kinds,
      // LLM-only kinds are shown (kindsMentioned) but never drive scoring: scoring reads
      // kindGroups, which stay rules-only (qwen listed 5 kinds for "हाँ, नीला गेट").
      kindGroups: rules.kindGroups ?? [],
      instanceIds: union(rules.instanceIds, ids),
      relations: union(rules.relations, parsed.relations),
      houseFeature: rules.houseFeature ?? (featureOk ? parsed.houseFeature : null),
      villageQuery: rules.villageQuery ?? (rules.villageId ? null : parsed.villageQuery),
      translationEn: parsed.translationEn ?? rules.translationEn,
    };
    const added =
      merged.villageId !== rules.villageId ||
      merged.kindsMentioned.length > rules.kindsMentioned.length ||
      merged.instanceIds.length > rules.instanceIds.length ||
      merged.relations.length > rules.relations.length ||
      merged.houseFeature !== rules.houseFeature ||
      merged.villageQuery !== rules.villageQuery ||
      merged.translationEn !== rules.translationEn;
    merged.source = added ? "llm" : "rules";
    const pc = parsed.villageQuery && !placeCandidates.some((p) => p.toLowerCase() === parsed.villageQuery!.toLowerCase())
      ? [...placeCandidates, parsed.villageQuery]
      : placeCandidates;
    return { extraction: merged, placeCandidates: pc };
  } catch (e) {
    if (process.env.LLM_DEBUG) console.error("live llm fallback:", e);
    return { extraction: rules, placeCandidates };
  }
}
