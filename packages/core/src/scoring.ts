import type { CallState, Extraction, LatLng, Scenario, ScenarioId } from "./types";
import { haversineKm } from "./geo";
import { findAlias } from "./match";
import { normalize, tokenize } from "./normalize";
import { YES_WORDS } from "./seed/lexicon";
import { applyLiveTurn } from "./live/scoring";

export function initialCallState(scenarioId: ScenarioId): CallState {
  return {
    scenarioId,
    turnsText: [],
    villageFound: false,
    anchorResolvedId: null,
    anchorMentioned: false,
    relationBonus: false,
    residenceId: null,
    confidence: 0,
    radiusM: 1000,
    estimate: null,
    candidates: [],
    greyed: [],
    nextQuestion: null,
    conflict: false,
    questionsAsked: 0,
    startedAt: 0,
    pinnedAt: null,
  };
}

/** True if the text contains a confirmation word (yes, haan, aamaa, athe, ...). */
export function isYesText(text: string): boolean {
  const norm = normalize(text);
  const tokens = tokenize(norm);
  return YES_WORDS.some((w) => findAlias(norm, tokens, w) !== null);
}

export function isEmptyExtraction(ex: Extraction): boolean {
  return (
    ex.villageId === null &&
    ex.kindsMentioned.length === 0 &&
    ex.instanceIds.length === 0 &&
    ex.relations.length === 0 &&
    !ex.houseFeature
  );
}

/**
 * "confirm": yes-word and nothing extracted (no toast, state unchanged).
 * "empty": under 2 chars or nothing extracted (UI shows "Didn't catch that").
 * "ok": a real location turn.
 */
export function classifyTurn(text: string, ex: Extraction): "empty" | "confirm" | "ok" {
  const empty = isEmptyExtraction(ex);
  if (empty && isYesText(text)) return "confirm";
  if (text.trim().length < 2 || empty) return "empty";
  return "ok";
}

const NEAR_M = 300;
const withinM = (a: LatLng, b: LatLng, m: number): boolean => haversineKm(a, b) * 1000 <= m;

/**
 * Pure scoring step. `text` is optional (see DECISIONS.md): when given it enables the
 * yes-turn / under-2-characters rules and is stored in turnsText.
 */
export function applyTurn(
  state: CallState,
  ex: Extraction,
  scenario: Scenario,
  now: number,
  text?: string,
): CallState {
  const kind = text === undefined ? (isEmptyExtraction(ex) ? "empty" : "ok") : classifyTurn(text, ex);
  if (kind !== "ok") return state;
  if (scenario.live) return applyLiveTurn(state, ex, scenario, now, text ?? "");

  const byId = new Map(scenario.landmarks.map((l) => [l.id, l]));
  const anchors = scenario.landmarks.filter((l) => l.kind === scenario.anchorKind);
  const anchorIds = anchors.map((a) => a.id);

  const villageFound = state.villageFound || ex.villageId !== null;
  const anchorMentioned =
    state.anchorMentioned ||
    ex.kindsMentioned.includes(scenario.anchorKind) ||
    ex.instanceIds.some((id) => anchorIds.includes(id));

  // Anchor resolution.
  let resolvedNow: string | null = null;
  const named = ex.instanceIds.filter((id) => anchorIds.includes(id));
  if (named.length > 0) {
    resolvedNow = state.anchorResolvedId && named.includes(state.anchorResolvedId) ? state.anchorResolvedId : named[0];
  } else if (anchorMentioned) {
    for (const id of ex.instanceIds) {
      const lm = byId.get(id);
      if (!lm || lm.kind === scenario.anchorKind || lm.kind === "residence") continue;
      if (scenario.landmarks.filter((o) => o.kind === lm.kind).length !== 1) continue;
      const near = anchors.filter((a) => withinM(a.pos, lm.pos, NEAR_M));
      if (near.length === 1) {
        resolvedNow = near[0].id;
        break;
      }
    }
  }

  const conflict = state.anchorResolvedId !== null && resolvedNow !== null && resolvedNow !== state.anchorResolvedId;
  const anchorResolvedId = resolvedNow ?? state.anchorResolvedId;

  // Relation bonus (once per call).
  let relationBonus = state.relationBonus;
  if (!relationBonus && resolvedNow !== null && ex.relations.length > 0) {
    const anchorPos = byId.get(resolvedNow)!.pos;
    relationBonus = ex.instanceIds.some((id) => {
      const lm = byId.get(id);
      return !!lm && lm.kind !== "residence" && lm.id !== resolvedNow && withinM(lm.pos, anchorPos, NEAR_M);
    });
  }

  const residenceId =
    state.residenceId ?? (ex.instanceIds.includes(scenario.targetResidenceId) ? scenario.targetResidenceId : null);

  // Confidence.
  let c = 0;
  if (villageFound) c += 20;
  if (anchorResolvedId) c += 30;
  else if (anchorMentioned) c += 15;
  if (relationBonus) c += 15;
  if (residenceId) c += 30;
  c = Math.min(c, 95);
  if (conflict) c = Math.max(0, c - 20);

  const radiusM: CallState["radiusM"] = c >= 80 ? 50 : c >= 50 ? 300 : 1000;

  // Estimate.
  let estimate: LatLng | null = null;
  if (residenceId) estimate = byId.get(residenceId)!.pos;
  else if (anchorResolvedId) estimate = byId.get(anchorResolvedId)!.pos;
  else if (anchorMentioned) {
    estimate = {
      lat: anchors.reduce((s, a) => s + a.pos.lat, 0) / anchors.length,
      lng: anchors.reduce((s, a) => s + a.pos.lng, 0) / anchors.length,
    };
  } else if (villageFound) estimate = scenario.village.centre;

  // Map highlights.
  const candidates: string[] = [];
  if (anchorResolvedId) candidates.push(anchorResolvedId);
  else if (anchorMentioned) candidates.push(...anchorIds);
  if (residenceId) candidates.push(residenceId);
  const greyed = anchorResolvedId ? anchorIds.filter((id) => id !== anchorResolvedId) : [];

  // Next question.
  let nextQuestion: CallState["nextQuestion"] = null;
  if (c < 80) {
    if (anchorMentioned && !anchorResolvedId) nextQuestion = "ambiguousAnchor";
    else if (anchorResolvedId && !residenceId) nextQuestion = "houseDirection";
  }
  const questionsAsked =
    state.questionsAsked + (nextQuestion !== null && nextQuestion !== state.nextQuestion ? 1 : 0);

  return {
    scenarioId: state.scenarioId,
    turnsText: [...state.turnsText, { text: text ?? "", en: ex.translationEn, unclear: ex.unclearWords }],
    villageFound,
    anchorResolvedId,
    anchorMentioned,
    relationBonus,
    residenceId,
    confidence: c,
    radiusM,
    estimate,
    candidates,
    greyed,
    nextQuestion,
    conflict,
    questionsAsked,
    startedAt: state.startedAt || now,
    pinnedAt: state.pinnedAt ?? (c >= 80 ? now : null),
  };
}
