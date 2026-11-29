export type Lang = "hi" | "ta" | "ml" | "en";
export type LatLng = { lat: number; lng: number };

export type LandmarkKind =
  | "temple" | "church" | "school" | "rice_mill" | "pond" | "bus_stand"
  | "water_tank" | "banyan" | "ferry" | "residence";

export interface Landmark {
  id: string;                 // e.g. "A_hanuman"
  kind: LandmarkKind;
  name: Record<string, string>; // display names keyed by "en" and the scenario language
  instanceAliases: string[];  // words that identify THIS instance (e.g. "hanuman"), may be []
  featureAliases?: string[];  // residence only: "neela gate", "blue gate"...
  pos: LatLng;
}

export interface ScriptedTurn {
  native: string;             // native script
  roman: string;              // romanised (what Wispr Flow Hinglish may output)
  en: string;                 // English translation
}

export interface QuestionText { native: string; roman: string; en: string; }

export interface Scenario {
  id: "A" | "B" | "C";
  title: string;
  lang: Lang;                 // caller language
  callerStory: string;        // one line for the scenario card
  callerGps: LatLng | null;   // null = feature phone, show "No caller GPS"
  callerGpsLabel: string;     // "Hyderabad" | "Chennai" | "No caller GPS (feature phone)"
  village: { id: string; names: string[]; centre: LatLng; display: string };
  landmarks: Landmark[];
  anchorKind: LandmarkKind;   // the ambiguous landmark type (temple/church)
  targetResidenceId: string;
  ambulanceStart: LatLng;
  turns: ScriptedTurn[];      // exactly 4: three location turns + final "yes"
  questions: { ambiguousAnchor: QuestionText; houseDirection: QuestionText };
  readback: { native: string; en: string };
  driverDirections: Partial<Record<Lang, string>>; // en + hi + scenario lang
}

export interface Extraction {
  villageId: string | null;
  kindsMentioned: LandmarkKind[];
  instanceIds: string[];      // specific landmarks identified (incl. residence)
  relations: ("behind" | "near" | "past" | "opposite")[];
  unclearWords: string[];
  translationEn: string | null;
  source: "rules" | "llm";
}

export interface CallState {
  scenarioId: Scenario["id"];
  turnsText: { text: string; en: string | null; unclear: string[] }[];
  villageFound: boolean;
  anchorResolvedId: string | null;  // which temple/church instance
  anchorMentioned: boolean;
  relationBonus: boolean;
  residenceId: string | null;
  confidence: number;               // 0..95
  radiusM: 1000 | 300 | 50;
  estimate: LatLng | null;          // centre of the confidence circle / patient pin
  candidates: string[];             // landmark ids to highlight (pulse)
  greyed: string[];                 // eliminated landmark ids
  nextQuestion: "ambiguousAnchor" | "houseDirection" | null;
  conflict: boolean;                // last turn contradicted an earlier one
  questionsAsked: number;
  startedAt: number;                // ms timestamp of first turn (0 = not started)
  pinnedAt: number | null;          // ms timestamp when confidence first reached >= 80
}
