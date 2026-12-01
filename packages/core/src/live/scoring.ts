import type { CallState, Extraction, Landmark, LandmarkKind, LatLng, Scenario } from "../types";
import { haversineKm, landmarkDistanceM } from "../geo";
import { KIND_TIER, REFERENCE_ONLY_KINDS } from "../seed/liveLexicon";

const NEAR_M = 300;
const withinM = (a: LatLng, b: LatLng, m: number): boolean => haversineKm(a, b) * 1000 <= m;
const refOnly = (k: LandmarkKind): boolean => REFERENCE_ONLY_KINDS.includes(k);
/**
 * "Near" a reference landmark: 300 m, but 1000 m from a locality node (a settlement's
 * point stands for the whole hamlet) and 150 m from a road's line.
 */
const nearRef = (p: LatLng, ref: Landmark): boolean =>
  ref.kind === "locality" ? withinM(p, ref.pos, 1000) : ref.kind === "road" ? landmarkDistanceM(p, ref) <= 150 : withinM(p, ref.pos, NEAR_M);
const tierOf = (kinds: LandmarkKind[]): number => Math.min(...kinds.map((k) => KIND_TIER[k] ?? 9));

/**
 * Live scoring step (called by applyTurn when scenario.live is set; the
 * empty/confirm checks have already run). Same confidence formula as the scripted
 * scenarios, with:
 * - anchor = the kind group the caller talks about, chosen per turn by priority tier
 *   (worship < school/college/hospital < other amenities < water/nature) and, on a
 *   tie, by word order (last-mentioned for hi/ta/ml, first for en: the head noun);
 *   kept once resolved.
 * - candidates = instances of that group, narrowed by names heard and by every other
 *   landmark (named, unique, or any instance of another mentioned kind) within 300 m.
 *   Exactly one left -> resolved (+30). A group with a single instance resolves at once.
 * - house feature (+30) replaces "residence identified": houses are not in OSM. It
 *   only scores once an anchor is resolved; the estimate is then the anchor position
 *   and the call-taker drags the pin to the house.
 */
export function applyLiveTurn(state: CallState, ex: Extraction, sc: Scenario, now: number, text: string): CallState {
  const lms = sc.landmarks.filter((l) => l.kind !== "residence");
  const byId = new Map(lms.map((l) => [l.id, l]));
  const idsOf = (kinds: LandmarkKind[]): string[] => lms.filter((l) => kinds.includes(l.kind)).map((l) => l.id);

  const named = ex.instanceIds.filter((id) => byId.has(id));
  const groups: { kinds: LandmarkKind[]; pos: number }[] = (ex.kindGroups ?? ex.kindsMentioned.map((k, i) => ({ kinds: [k], pos: i })))
    .map((g) => ({ kinds: g.kinds.filter((k): k is LandmarkKind => k !== "residence"), pos: g.pos }))
    .filter((g) => g.kinds.length > 0);
  for (const id of named) {
    const k = byId.get(id)!.kind;
    if (!groups.some((g) => g.kinds.includes(k))) groups.push({ kinds: [k], pos: 1e6 });
  }
  const headLast = sc.lang !== "en";
  // Reference-only kinds (locality, road) never become the anchor; they only narrow it.
  const top = [...groups].filter((g) => g.kinds.some((k) => !refOnly(k))).sort((a, b) => tierOf(a.kinds) - tierOf(b.kinds) || (headLast ? b.pos - a.pos : a.pos - b.pos))[0];

  // Anchor group.
  let anchorKinds: LandmarkKind[] | null = state.anchorKinds?.length ? state.anchorKinds : null;
  let switched = false;
  if (!state.anchorResolvedId && top && (!anchorKinds || tierOf(top.kinds) < tierOf(anchorKinds))) {
    anchorKinds = top.kinds;
    switched = true;
  }
  const inGroup = new Set(anchorKinds ? idsOf(anchorKinds) : []);
  const groupAll = [...inGroup];
  const anchorMentionedNow = !!anchorKinds && groups.some((g) => g.kinds.some((k) => anchorKinds!.includes(k)));
  const anchorMentioned = state.anchorMentioned || !!anchorKinds;
  const namedIn = named.filter((id) => inGroup.has(id));

  // Reference sets for this turn: single named/unique landmarks outside the group,
  // and every instance of another mentioned kind (when none of it was named).
  const singleRefs: string[][] = named.filter((id) => !inGroup.has(id)).map((id) => [id]);
  const kindRefs: string[][] = [];
  for (const g of groups) {
    if (anchorKinds && g.kinds.some((k) => anchorKinds!.includes(k))) continue;
    if (named.some((id) => g.kinds.includes(byId.get(id)!.kind))) continue;
    const ids = idsOf(g.kinds);
    if (ids.length > 0) kindRefs.push(ids);
  }
  const narrow = (cands: string[], refs: string[][]): string[] => {
    let c = cands;
    for (const rs of refs) {
      const refs = rs.map((id) => byId.get(id)!);
      const f = c.filter((id) => refs.some((r) => nearRef(byId.get(id)!.pos, r)));
      if (f.length > 0) c = f;
    }
    return c;
  };

  let resolvedNow: string | null = null;
  let candidates: string[] = [];
  if (anchorKinds && !state.anchorResolvedId) {
    let base = !switched && state.candidates.length ? state.candidates.filter((id) => inGroup.has(id)) : groupAll;
    if (base.length === 0) base = groupAll;
    if (namedIn.length) {
      const inter = base.filter((id) => namedIn.includes(id));
      base = inter.length ? inter : namedIn;
    }
    base = narrow(base, [...singleRefs, ...kindRefs]);
    if (base.length === 1) resolvedNow = base[0];
    candidates = base;
  } else if (state.anchorResolvedId && anchorKinds && (namedIn.length || (anchorMentionedNow && singleRefs.length))) {
    // Re-resolution only when the caller names an instance of the group, or names the
    // group again together with a specific landmark. Keep the current one if consistent.
    const base = narrow(namedIn.length ? namedIn : groupAll, singleRefs);
    if (base.includes(state.anchorResolvedId)) resolvedNow = state.anchorResolvedId;
    else if (base.length === 1) resolvedNow = base[0];
  }

  const conflict = state.anchorResolvedId !== null && resolvedNow !== null && resolvedNow !== state.anchorResolvedId;
  const anchorResolvedId = resolvedNow ?? state.anchorResolvedId;

  let relationBonus = state.relationBonus;
  if (!relationBonus && resolvedNow !== null && resolvedNow !== state.anchorResolvedId && ex.relations.length > 0) {
    const a = byId.get(resolvedNow)!.pos;
    // Reference-only kinds never earn the bonus (kept confidence-neutral).
    relationBonus = [...singleRefs, ...kindRefs].some((rs) => rs.some((id) => id !== resolvedNow && !refOnly(byId.get(id)!.kind) && withinM(byId.get(id)!.pos, a, NEAR_M)));
  }

  const villageFound = state.villageFound || ex.villageId !== null;
  const houseFeature = ex.houseFeature ?? state.houseFeature ?? null;
  const houseScored = !!houseFeature && !!anchorResolvedId;

  let c = 0;
  if (villageFound) c += 20;
  if (anchorResolvedId) c += 30;
  else if (anchorMentioned) c += 15;
  if (relationBonus) c += 15;
  if (houseScored) c += 30;
  c = Math.min(c, 95);
  if (conflict) c = Math.max(0, c - 20);
  const radiusM: CallState["radiusM"] = c >= 80 ? 50 : c >= 50 ? 300 : 1000;

  if (anchorResolvedId) candidates = [anchorResolvedId];
  let estimate: LatLng | null = null;
  if (anchorResolvedId) estimate = byId.get(anchorResolvedId)!.pos;
  else if (anchorMentioned && candidates.length > 0) {
    const pts = candidates.map((id) => byId.get(id)!.pos);
    estimate = { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length };
  } else if (villageFound) estimate = sc.village.centre;
  const greyed = anchorKinds ? groupAll.filter((id) => !candidates.includes(id)) : [];

  let nextQuestion: CallState["nextQuestion"] = null;
  if (c < 80) {
    if (anchorMentioned && !anchorResolvedId) nextQuestion = "ambiguousAnchor";
    else if (anchorResolvedId && !houseFeature) nextQuestion = "houseDirection";
  }
  const questionsAsked = state.questionsAsked + (nextQuestion !== null && nextQuestion !== state.nextQuestion ? 1 : 0);

  return {
    scenarioId: state.scenarioId,
    turnsText: [...state.turnsText, { text, en: ex.translationEn, unclear: ex.unclearWords }],
    villageFound,
    anchorResolvedId,
    anchorMentioned,
    relationBonus,
    residenceId: null,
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
    anchorKinds: anchorKinds ?? [],
    houseFeature,
  };
}
