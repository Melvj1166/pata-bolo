import type { Lang, Scenario, ScriptedScenarioId } from "@pata/core";

/** Badge text on scenario cards (native name for non-Hindi languages, per spec). */
export const LANG_BADGE: Record<Lang, string> = { hi: "Hindi", ta: "தமிழ்", ml: "മലയാളം", en: "English" };

export const LANG_LABEL: Record<Lang, string> = {
  hi: "Hindi / Hinglish",
  ta: "Tamil · தமிழ்",
  ml: "Malayalam · മലയാളം",
  en: "English",
};

export const TTS_LANG: Record<Lang, string> = { en: "en-IN", hi: "hi-IN", ta: "ta-IN", ml: "ml-IN" };

export const SCENARIO_IDS: Scenario["id"][] = ["A", "B", "C"];

export function isScenarioId(x: string | undefined): x is ScriptedScenarioId {
  return x === "A" || x === "B" || x === "C";
}

export function mmss(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** BCP-47 codes for the browser speech recogniser (same as TTS). */
export const SPEECH_LANG: Record<Lang, string> = TTS_LANG;

/** Short spoken-language name for status lines. */
export const LANG_NAME: Record<Lang, string> = { hi: "Hindi", ta: "Tamil", ml: "Malayalam", en: "English" };

/** Fictional, masked caller numbers for the incoming-call card. */
export const CALLER_LINE: Record<Scenario["id"], string> = {
  LIVE: "Live call",
  A: "+91 98••• ••417",
  B: "+91 94••• ••082",
  C: "+91 70••• ••659",
};
