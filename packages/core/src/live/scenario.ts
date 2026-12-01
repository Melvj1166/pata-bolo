import type { CallState, Extraction, Lang, Landmark, LandmarkKind, LatLng, QuestionText, Scenario } from "../types";
import { haversineKm, landmarkDistanceM } from "../geo";
import { toLatinTitle } from "../translit";
import { KIND_LABELS, KIND_TIER, REFERENCE_ONLY_KINDS } from "../seed/liveLexicon";
import { distinctiveKeys } from "./names";

export interface LiveVillageInput {
  id: string;
  /** Main (usually Latin) name, e.g. "Kothrud". */
  name: string;
  lat: number;
  lng: number;
  /** Other spellings / native-script names (from Nominatim namedetails). */
  aliases?: string[];
  /** Names by language code ("en", "hi", "ta", "ml", "local"...). */
  nameByLang?: Record<string, string>;
}

export interface LiveScenarioInput {
  village: LiveVillageInput;
  landmarks: Landmark[];
  lang: Lang;
  callerGps?: LatLng | null;
  callerGpsLabel?: string;
  /** Simulated ambulance start (e.g. nearest hospital from /api/geo/nearest). Default: ~2.5 km SW of the village. */
  ambulanceStart?: LatLng | null;
}

const SCRIPT_RE: Record<Lang, RegExp> = {
  hi: /[ऀ-ॿ]/,
  ta: /[஀-௿]/,
  ml: /[ഀ-ൿ]/,
  en: /^[\u0000-ɏ\s]*$/,
};

/** True if `s` is written in the script of `lang` (Latin for en). */
export function inScript(s: string | undefined, lang: Lang): boolean {
  return !!s && SCRIPT_RE[lang].test(s);
}

/** Kinds with >= 2 instances among the landmarks (residence and reference-only kinds excluded). */
export function ambiguousKinds(landmarks: Landmark[]): LandmarkKind[] {
  const counts = new Map<LandmarkKind, number>();
  for (const l of landmarks) if (l.kind !== "residence" && !REFERENCE_ONLY_KINDS.includes(l.kind)) counts.set(l.kind, (counts.get(l.kind) ?? 0) + 1);
  return [...counts].filter(([, n]) => n >= 2).map(([k]) => k).sort((a, b) => KIND_TIER[a] - KIND_TIER[b]);
}

/**
 * Build a Scenario for any real place from OSM landmarks. No scripted turns: the
 * question/readback fields hold neutral defaults; use buildLiveQuestion /
 * buildLiveReadback / buildLiveDirections with the current CallState instead.
 * extractRules and applyTurn switch to the live logic because `live` is set.
 */
export function makeLiveScenario(input: LiveScenarioInput): Scenario {
  const { village, lang } = input;
  const landmarks = input.landmarks.filter((l) => l.kind !== "residence");
  const nameByLang: Record<string, string> = { ...(village.nameByLang ?? {}) };
  if (!nameByLang.en && inScript(village.name, "en")) nameByLang.en = village.name;
  if (!nameByLang.local) nameByLang.local = village.name;
  const raw = [village.name, ...(village.aliases ?? []), ...Object.values(nameByLang)];
  const names: string[] = [];
  for (const n of raw) {
    for (const v of [n, inScript(n, "en") ? "" : toLatinTitle(n)]) {
      const t = v.trim().toLowerCase();
      if (t.length >= 3 && !names.includes(t)) names.push(t);
    }
  }
  const amb = ambiguousKinds(landmarks);
  const present = [...new Set(landmarks.map((l) => l.kind))];
  const centre = { lat: village.lat, lng: village.lng };
  const display = village.name;
  const scenario: Scenario = {
    id: "LIVE",
    title: `Live: ${display}`,
    lang,
    callerStory: `Live call about ${display} (OpenStreetMap data).`,
    callerGps: input.callerGps ?? null,
    callerGpsLabel: input.callerGpsLabel ?? (input.callerGps ? "Caller GPS" : "No caller GPS"),
    village: { id: village.id, names, centre, display },
    landmarks,
    anchorKind: amb[0] ?? present.filter((k) => !REFERENCE_ONLY_KINDS.includes(k)).sort((a, b) => KIND_TIER[a] - KIND_TIER[b])[0] ?? "temple",
    targetResidenceId: "",
    ambulanceStart: input.ambulanceStart ?? { lat: centre.lat - 0.016, lng: centre.lng - 0.016 },
    turns: [],
    questions: { ambiguousAnchor: { native: "", roman: "", en: "" }, houseDirection: { native: "", roman: "", en: "" } },
    readback: { native: "", en: "" },
    driverDirections: {},
    live: { ambiguousKinds: amb, presentKinds: present, villageNames: nameByLang },
  };
  const empty = { ...liveInitialState(), anchorKinds: [] as LandmarkKind[] };
  scenario.questions = {
    ambiguousAnchor: buildLiveQuestion(scenario, { ...empty, anchorMentioned: true, anchorKinds: [scenario.anchorKind] }, "ambiguousAnchor"),
    houseDirection: buildLiveQuestion(scenario, empty, "houseDirection"),
  };
  scenario.readback = buildLiveReadback(scenario, empty);
  scenario.driverDirections = buildLiveDirections(scenario, empty);
  return scenario;
}

function liveInitialState(): CallState {
  return {
    scenarioId: "LIVE", turnsText: [], villageFound: false, anchorResolvedId: null, anchorMentioned: false,
    relationBonus: false, residenceId: null, confidence: 0, radiusM: 1000, estimate: null, candidates: [],
    greyed: [], nextQuestion: null, conflict: false, questionsAsked: 0, startedAt: 0, pinnedAt: null,
    anchorKinds: [], houseFeature: null,
  };
}

/**
 * Extraction that only says "village found". Fold it through applyTurn when the
 * call-taker picked the village from search (the caller may never say its name),
 * the same way the scripted "village not heard - tap to set" chip works.
 */
export function liveVillageExtraction(scenario: Scenario): Extraction {
  return {
    villageId: scenario.village.id, kindsMentioned: [], instanceIds: [], relations: [], unclearWords: [],
    translationEn: null, source: "rules", houseFeature: null, villageQuery: null, kindGroups: [],
  };
}

// ---------------------------------------------------------------- labels

export interface Label { native: string; roman: string; en: string }

/** Display label of a landmark in the caller language (native from OSM name:xx tags, else Latin). */
export function landmarkLabel(lm: Landmark, lang: Lang): Label {
  const local = lm.name.local;
  const en = lm.name.en ?? (inScript(local, "en") ? local : undefined) ?? toLatinTitle(local ?? Object.values(lm.name)[0] ?? lm.id);
  if (lang === "en") return { native: en, roman: en, en };
  const native = lm.name[lang] ?? (inScript(local, lang) ? local : undefined) ?? en;
  return { native, roman: inScript(native, "en") ? native : en, en };
}

function villageLabel(sc: Scenario, lang: Lang): Label {
  const vn = sc.live?.villageNames ?? {};
  const en = vn.en ?? sc.village.display;
  if (lang === "en") return { native: en, roman: en, en };
  const native = vn[lang] ?? (inScript(vn.local, lang) ? vn.local : undefined) ?? en;
  return { native, roman: en, en };
}

function kindLabel(kinds: LandmarkKind[], lang: Lang, plural = false): Label {
  const ks = kinds.length ? kinds : (["temple"] as LandmarkKind[]);
  const enOne = (k: LandmarkKind) => {
    const s = KIND_LABELS[k].en;
    return plural ? (/(ch|sh|s|x)$/.test(s) ? `${s}es` : `${s}s`) : s;
  };
  const en = [...new Set(ks.map(enOne))].join(" / ");
  if (lang === "en") return { native: en, roman: en, en };
  const pair = (k: LandmarkKind) => KIND_LABELS[k][lang];
  return {
    native: [...new Set(ks.map((k) => pair(k)[0]))].join(" / "),
    roman: [...new Set(ks.map((k) => pair(k)[1]))].join(" / "),
    en,
  };
}

const NUM: Record<Exclude<Lang, "en">, Record<number, [string, string]>> = {
  hi: { 2: ["दो", "do"], 3: ["तीन", "teen"] },
  ta: { 2: ["ரெண்டு", "rendu"], 3: ["மூணு", "moonu"] },
  ml: { 2: ["രണ്ട്", "randu"], 3: ["മൂന്ന്", "moonnu"] },
};
const num = (lang: Lang, n: number): [string, string] => (lang === "en" ? [String(n), String(n)] : NUM[lang][n] ?? [String(n), String(n)]);

/** Metres between two landmarks; to the line when one of them is a road. */
const dist = (a: Landmark, b: Landmark): number => (a.line?.length ? landmarkDistanceM(b.pos, a) : landmarkDistanceM(a.pos, b));

/** Label for a reference landmark: its name, or "the <kind>" when the name is generic (or synthesised) and the kind unique. */
function refLabel(sc: Scenario, lm: Landmark, lang: Lang): Label | null {
  if (!lm.synthetic && distinctiveKeys(Object.values(lm.name).join(" ")).length > 0) return landmarkLabel(lm, lang);
  const unique = sc.landmarks.filter((l) => l.kind === lm.kind).length === 1;
  return unique ? kindLabel([lm.kind], lang) : null;
}

/**
 * For each candidate, the nearest other landmark (different kind group, within
 * 600 m) that is clearly closer to it than to any other candidate. null if none.
 */
export function distinguishingLandmarks(sc: Scenario, candidateIds: string[], groupKinds: LandmarkKind[]): (Landmark | null)[] {
  const byId = new Map(sc.landmarks.map((l) => [l.id, l]));
  const cands = candidateIds.map((id) => byId.get(id)).filter((l): l is Landmark => !!l);
  const others = sc.landmarks.filter((l) => !groupKinds.includes(l.kind) && l.kind !== "residence" && !candidateIds.includes(l.id));
  const used = new Set<string>();
  return cands.map((c) => {
    const sorted = others
      .map((o) => ({ o, d: dist(o, c) }))
      .filter(({ d }) => d <= 600)
      .sort((a, b) => a.d - b.d);
    for (const { o, d } of sorted) {
      if (used.has(o.id) || !refLabel(sc, o, "en")) continue;
      const clear = cands.every((c2) => c2 === c || d < dist(o, c2) * 0.8);
      if (!clear) continue;
      used.add(o.id);
      return o;
    }
    return null;
  });
}

const sameNames = (sc: Scenario, ids: string[]): boolean => {
  const byId = new Map(sc.landmarks.map((l) => [l.id, l]));
  const sigs = ids.map((id) => distinctiveKeys(byId.get(id)?.name.en ?? Object.values(byId.get(id)?.name ?? {}).join(" ")).join(" "));
  return sigs.some((s) => s === "") || new Set(sigs).size < sigs.length;
};

function joinOr(items: string[], lang: Lang, roman = false): string {
  const or = lang === "hi" ? (roman ? " ya " : " या ") : lang === "ta" ? (roman ? " illa " : " இல்ல ") : lang === "ml" ? (roman ? " allenkil " : " അല്ലെങ്കിൽ ") : " or ";
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + or + items[items.length - 1];
}

/**
 * Suggested question for a live call, generated from the area's real landmarks.
 * - ambiguousAnchor, 2-3 candidates with different names: "Hanuman Mandir or Shiv Mandir?"
 * - ambiguousAnchor, same/generic names: "The one near <A> or near <B>?" (nearest
 *   distinguishing landmark of each candidate)
 * - ambiguousAnchor, > 3 candidates: "There are N temples here. Is it A, B or C? Or what is next to it?"
 * - ambiguousAnchor, none mapped: asks for its name / what is next to it.
 * - houseDirection: "Which side of <anchor> is the house? Towards <X>? Gate/wall colour?"
 * Native strings are template-generated and should be proofread by native speakers.
 */
export function buildLiveQuestion(sc: Scenario, state: CallState, which: "ambiguousAnchor" | "houseDirection"): QuestionText {
  const lang = sc.lang;
  const byId = new Map(sc.landmarks.map((l) => [l.id, l]));
  const vil = villageLabel(sc, lang);
  if (which === "houseDirection") {
    const anchor = state.anchorResolvedId ? byId.get(state.anchorResolvedId) : undefined;
    const kinds = state.anchorKinds?.length ? state.anchorKinds : anchor ? [anchor.kind] : [];
    const A = anchor ? landmarkLabel(anchor, lang) : kindLabel(kinds, lang);
    const near = anchor
      ? sc.landmarks
          .filter((l) => l.id !== anchor.id && l.kind !== anchor.kind && dist(l, anchor) <= 400 && refLabel(sc, l, "en"))
          .sort((a, b) => dist(a, anchor) - dist(b, anchor))[0]
      : undefined;
    const X = near ? refLabel(sc, near, lang) : null;
    return houseTemplate(lang, A, X);
  }
  const kinds = state.anchorKinds?.length ? state.anchorKinds : [sc.anchorKind];
  const groupAll = sc.landmarks.filter((l) => kinds.includes(l.kind));
  let cands = state.candidates.filter((id) => byId.has(id) && kinds.includes(byId.get(id)!.kind));
  if (cands.length === 0) cands = groupAll.map((l) => l.id);
  const k1 = kindLabel(kinds, lang);
  const kN = kindLabel(kinds, lang, true);
  const n = cands.length;
  if (n === 0) return noneTemplate(lang, k1, vil);
  // Order candidates by distance from the village centre (stable, nearest first).
  const centre = sc.village.centre;
  cands = [...cands].sort((a, b) => haversineKm(byId.get(a)!.pos, centre) - haversineKm(byId.get(b)!.pos, centre));
  if (n > 3) {
    const ex = cands.slice(0, 3).map((id) => landmarkLabel(byId.get(id)!, lang));
    return manyTemplate(lang, n, kN, vil, ex);
  }
  if (n === 1) return manyTemplate(lang, 1, k1, vil, [landmarkLabel(byId.get(cands[0])!, lang)]);
  if (!sameNames(sc, cands)) {
    const labels = cands.map((id) => landmarkLabel(byId.get(id)!, lang));
    // A narrowed subset ("2 of 33 temples"): ask "Which temple: A or B?" instead of "There are 2 temples".
    return n < groupAll.length ? whichTemplate(lang, k1, labels) : namesTemplate(lang, n, kN, vil, labels);
  }
  const refs = distinguishingLandmarks(sc, cands, kinds);
  if (refs.every((r) => r !== null)) {
    const labels = refs.map((r) => refLabel(sc, r!, lang)!);
    const keys = cands.map((id) => distinctiveKeys(byId.get(id)!.name.en ?? Object.values(byId.get(id)!.name).join(" ")).join(" "));
    const identical = keys[0] !== "" && keys.every((k) => k === keys[0]);
    return nearTemplate(lang, n, kN, vil, identical ? landmarkLabel(byId.get(cands[0])!, lang) : null, labels);
  }
  return manyTemplate(lang, n, kN, vil, cands.map((id) => landmarkLabel(byId.get(id)!, lang)));
}

const ML_CHILLU_BASE: Record<string, string> = { "ൾ": "ള", "ൻ": "ന", "ർ": "ര", "ൽ": "ല", "ൺ": "ണ" };
/** Malayalam locative "in X": തെക്കുംകര -> തെക്കുംകരയിൽ, കടവ് -> കടവിൽ, Latin -> "X-il". */
function mlIn(v: Label): string {
  const s = v.native;
  if (!inScript(s, "ml")) return `${s}-ിൽ`;
  const last = s[s.length - 1];
  if (last === "്") return `${s.slice(0, -1)}ിൽ`;
  if (ML_CHILLU_BASE[last]) return `${s.slice(0, -1)}${ML_CHILLU_BASE[last]}ിൽ`;
  if (last === "ം") return `${s.slice(0, -1)}ത്തിൽ`;
  return `${s}യിൽ`;
}

function namesTemplate(lang: Lang, n: number, kN: Label, v: Label, names: Label[]): QuestionText {
  const [nn, nr] = num(lang, n);
  const en = `There are ${n} ${kN.en} in ${v.en}. ${joinOr(names.map((x) => x.en), "en")}?`;
  if (lang === "hi")
    return { native: `${v.native} में ${nn} ${kN.native} हैं। ${joinOr(names.map((x) => x.native), lang)}?`, roman: `${v.roman} mein ${nr} ${kN.roman} hain. ${joinOr(names.map((x) => x.roman), lang, true)}?`, en };
  if (lang === "ta")
    return { native: `${v.native}ல ${nn} ${kN.native} இருக்கு. ${names.map((x) => `${x.native}-ஆ`).join(", ")}?`, roman: `${v.roman}-la ${nr} ${kN.roman} irukku. ${names.map((x) => `${x.roman}-aa`).join(", ")}?`, en };
  if (lang === "ml")
    return { native: `${mlIn(v)} ${nn} ${kN.native} ഉണ്ട്. ${names.map((x) => `${x.native} ആണോ`).join(", ")}?`, roman: `${v.roman}-il ${nr} ${kN.roman} undu. ${names.map((x) => `${x.roman} aano`).join(", ")}?`, en };
  return { native: en, roman: en, en };
}

function whichTemplate(lang: Lang, k: Label, names: Label[]): QuestionText {
  const en = `Which ${k.en}: ${joinOr(names.map((x) => x.en), "en")}?`;
  if (lang === "hi") return { native: `कौन सा ${k.native}: ${joinOr(names.map((x) => x.native), lang)}?`, roman: `Kaun sa ${k.roman}: ${joinOr(names.map((x) => x.roman), lang, true)}?`, en };
  if (lang === "ta") return { native: `எந்த ${k.native}: ${names.map((x) => `${x.native}-ஆ`).join(", ")}?`, roman: `Endha ${k.roman}: ${names.map((x) => `${x.roman}-aa`).join(", ")}?`, en };
  if (lang === "ml") return { native: `ഏത് ${k.native}: ${names.map((x) => `${x.native} ആണോ`).join(", ")}?`, roman: `Ethu ${k.roman}: ${names.map((x) => `${x.roman} aano`).join(", ")}?`, en };
  return { native: en, roman: en, en };
}

function nearTemplate(lang: Lang, n: number, kN: Label, v: Label, sameName: Label | null, refs: Label[]): QuestionText {
  const [nn, nr] = num(lang, n);
  const same = sameName ?? kN;
  const en = `There are ${n} ${kN.en}${sameName ? ` called ${sameName.en}` : ""} in ${v.en}. The one ${joinOr(refs.map((r) => `near ${r.en}`), "en")}?`;
  if (lang === "hi")
    return {
      native: `${v.native} में ${nn} ${same.native} हैं। ${refs.map((r) => `${r.native} के पास वाला`).join(" या ")}?`,
      roman: `${v.roman} mein ${nr} ${same.roman} hain. ${refs.map((r) => `${r.roman} ke paas wala`).join(" ya ")}?`,
      en,
    };
  if (lang === "ta")
    return {
      native: `${v.native}ல ${nn} ${same.native} இருக்கு. ${refs.map((r) => `${r.native} பக்கத்துலயா`).join(", ")}?`,
      roman: `${v.roman}-la ${nr} ${same.roman} irukku. ${refs.map((r) => `${r.roman} pakkathulaya`).join(", ")}?`,
      en,
    };
  if (lang === "ml")
    return {
      native: `${mlIn(v)} ${nn} ${same.native} ഉണ്ട്. ${refs.map((r) => `${r.native} അടുത്തുള്ളതോ`).join(", ")}?`,
      roman: `${v.roman}-il ${nr} ${same.roman} undu. ${refs.map((r) => `${r.roman} aduthullatho`).join(", ")}?`,
      en,
    };
  return { native: en, roman: en, en };
}

function manyTemplate(lang: Lang, n: number, kN: Label, v: Label, ex: Label[]): QuestionText {
  const en = n === 1
    ? `Is it ${ex[0].en}? Or what is right next to it?`
    : `There are ${n} ${kN.en} in ${v.en}. Is it ${joinOr(ex.map((x) => x.en), "en")}? Or what is right next to it?`;
  if (lang === "hi")
    return {
      native: `${n === 1 ? "" : `${v.native} में ${n} ${kN.native} हैं। `}${joinOr(ex.map((x) => x.native), lang)}? या उसके बगल में क्या है?`,
      roman: `${n === 1 ? "" : `${v.roman} mein ${n} ${kN.roman} hain. `}${joinOr(ex.map((x) => x.roman), lang, true)}? Ya uske bagal mein kya hai?`,
      en,
    };
  if (lang === "ta")
    return {
      native: `${n === 1 ? "" : `${v.native}ல ${n} ${kN.native} இருக்கு. `}${joinOr(ex.map((x) => x.native), lang)}? இல்ல பக்கத்துல என்ன இருக்கு?`,
      roman: `${n === 1 ? "" : `${v.roman}-la ${n} ${kN.roman} irukku. `}${joinOr(ex.map((x) => x.roman), lang, true)}? Illa pakkathula enna irukku?`,
      en,
    };
  if (lang === "ml")
    return {
      native: `${n === 1 ? "" : `${mlIn(v)} ${n} ${kN.native} ഉണ്ട്. `}${joinOr(ex.map((x) => x.native), lang)}? അല്ലെങ്കിൽ അതിന്റെ അടുത്ത് എന്താണ് ഉള്ളത്?`,
      roman: `${n === 1 ? "" : `${v.roman}-il ${n} ${kN.roman} undu. `}${joinOr(ex.map((x) => x.roman), lang, true)}? Allenkil athinte aduthu enthaanu ullathu?`,
      en,
    };
  return { native: en, roman: en, en };
}

function noneTemplate(lang: Lang, k: Label, v: Label): QuestionText {
  const en = `No ${k.en} in ${v.en} is on our map. What is its name, or what is right next to it?`;
  if (lang === "hi")
    return { native: `${k.native} का नाम क्या है? उसके बगल में क्या है?`, roman: `${k.roman} ka naam kya hai? Uske bagal mein kya hai?`, en };
  if (lang === "ta")
    return { native: `${k.native} பேர் என்ன? பக்கத்துல என்ன இருக்கு?`, roman: `${k.roman} per enna? Pakkathula enna irukku?`, en };
  if (lang === "ml")
    return { native: `${k.native} പേര് എന്താണ്? അതിന്റെ അടുത്ത് എന്താണ് ഉള്ളത്?`, roman: `${k.roman} peru enthaanu? Athinte aduthu enthaanu ullathu?`, en };
  return { native: en, roman: en, en };
}

function houseTemplate(lang: Lang, A: Label, X: Label | null): QuestionText {
  const en = `Which side of ${A.en} is the house?${X ? ` Towards ${X.en}?` : ""} What colour is the gate or wall?`;
  if (lang === "hi")
    return {
      native: `${A.native} से घर किस तरफ़ है?${X ? ` ${X.native} की तरफ़?` : ""} गेट या दीवार किस रंग की है?`,
      roman: `${A.roman} se ghar kis taraf hai?${X ? ` ${X.roman} ki taraf?` : ""} Gate ya deewar kis rang ki hai?`,
      en,
    };
  if (lang === "ta")
    return {
      native: `${A.native} கிட்ட இருந்து வீடு எந்தப் பக்கம்?${X ? ` ${X.native} பக்கமா?` : ""} கதவு என்ன கலர்?`,
      roman: `${A.roman} kitta irundhu veedu endha pakkam?${X ? ` ${X.roman} pakkamaa?` : ""} Kadhavu enna colour?`,
      en,
    };
  if (lang === "ml")
    return {
      native: `${A.native} നിന്ന് വീട് ഏത് ഭാഗത്താണ്?${X ? ` ${X.native} ഭാഗത്താണോ?` : ""} മതിലിന്റെ നിറം എന്താണ്?`,
      roman: `${A.roman} ninnu veedu ethu bhaagathaanu?${X ? ` ${X.roman} bhaagathaano?` : ""} Mathilinte niram enthaanu?`,
      en,
    };
  return { native: en, roman: en, en };
}

/** Readback card text for a live call (at >= 80%). */
export function buildLiveReadback(sc: Scenario, state: CallState): { native: string; en: string } {
  const lang = sc.lang;
  const byId = new Map(sc.landmarks.map((l) => [l.id, l]));
  const anchor = state.anchorResolvedId ? byId.get(state.anchorResolvedId) : undefined;
  const A = anchor ? landmarkLabel(anchor, lang) : kindLabel(state.anchorKinds ?? [sc.anchorKind], lang);
  const v = villageLabel(sc, lang);
  const f = state.houseFeature ?? "";
  const en = `House${f ? ` with "${f}"` : ""} near ${A.en}, ${v.en}. Correct?`;
  if (lang === "hi") return { native: `${f ? `${f} वाला ` : ""}घर, ${A.native} के पास, ${v.native}। सही है?`, en };
  if (lang === "ta") return { native: `${f ? `${f} ` : ""}வீடு, ${A.native} பக்கத்துல, ${v.native}. சரியா?`, en };
  if (lang === "ml") return { native: `${f ? (f.endsWith("ള്ള") ? `${f} ` : `${f} ഉള്ള `) : ""}വീട്, ${A.native} അടുത്ത്, ${v.native}. ശരിയാണോ?`, en };
  return { native: en, en };
}

/** Driver directions (en + hi + caller language) for a live call. */
export function buildLiveDirections(sc: Scenario, state: CallState): Partial<Record<Lang, string>> {
  const byId = new Map(sc.landmarks.map((l) => [l.id, l]));
  const anchor = state.anchorResolvedId ? byId.get(state.anchorResolvedId) : undefined;
  const f = state.houseFeature ?? "";
  const out: Partial<Record<Lang, string>> = {};
  for (const lang of [...new Set<Lang>(["en", "hi", sc.lang])]) {
    const A = anchor ? landmarkLabel(anchor, lang) : kindLabel(state.anchorKinds ?? [sc.anchorKind], lang);
    const v = villageLabel(sc, lang);
    if (lang === "en") out.en = `Go to ${A.en} in ${v.en}. The patient's house${f ? ` ("${f}")` : ""} is close to it. Pin was placed by the call-taker; call back the caller when you reach ${A.en}.`;
    if (lang === "hi") out.hi = `${v.native} में ${A.native} जाइए। मरीज़ का घर${f ? ` (${f})` : ""} उसके पास है। वहाँ पहुँचकर कॉल करने वाले को फ़ोन कीजिए।`;
    if (lang === "ta") out.ta = `${v.native}ல ${A.native} போங்க. நோயாளி வீடு${f ? ` (${f})` : ""} அதன் பக்கத்துல இருக்கு. அங்கே போனதும் அழைத்தவருக்கு போன் பண்ணுங்க.`;
    if (lang === "ml") out.ml = `${mlIn(v)} ${A.native} പോകുക. രോഗിയുടെ വീട്${f ? ` (${f})` : ""} അതിന്റെ അടുത്താണ്. അവിടെ എത്തിയാൽ വിളിച്ചയാളെ ഫോൺ ചെയ്യുക.`;
  }
  return out;
}
