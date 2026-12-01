export type Lang = "hi" | "ta" | "ml" | "en";
export type LatLng = { lat: number; lng: number };

export type LandmarkKind =
  | "temple" | "church" | "school" | "rice_mill" | "pond" | "bus_stand"
  | "water_tank" | "banyan" | "ferry" | "residence"
  // Live mode (OpenStreetMap) kinds; additive, the seed scenarios never use them.
  | "mosque" | "gurudwara" | "college" | "hospital" | "pharmacy" | "bank" | "atm"
  | "post_office" | "police" | "market" | "railway_station" | "fuel_station"
  | "well" | "bridge" | "river" | "community_centre" | "townhall" | "cinema" | "park"
  // Reference-only live kinds (never the anchor, never a relation bonus): neighbouring
  // settlements (OSM place=village|hamlet|suburb|...) and named major roads.
  | "locality" | "road";

export interface Landmark {
  id: string;                 // e.g. "A_hanuman"
  kind: LandmarkKind;
  name: Record<string, string>; // display names keyed by "en" and the scenario language
  instanceAliases: string[];  // words that identify THIS instance (e.g. "hanuman"), may be []
  featureAliases?: string[];  // residence only: "neela gate", "blue gate"...
  pos: LatLng;
  /** Live only: the feature is unnamed in OSM; `name` was synthesised ("Temple near X"). Never matched by name. */
  synthetic?: boolean;
  /** Live only (kind "road"): simplified polylines, so "near the main road" is measured to the road, not its centre. */
  line?: LatLng[][];
}

export interface ScriptedTurn {
  native: string;             // native script
  roman: string;              // romanised (what Wispr Flow Hinglish may output)
  en: string;                 // English translation
}

export interface QuestionText { native: string; roman: string; en: string; }

/** Scripted seed scenario ids. */
export type ScriptedScenarioId = "A" | "B" | "C";
/** "LIVE" = a scenario built at runtime from OpenStreetMap data (makeLiveScenario). */
export type ScenarioId = ScriptedScenarioId | "LIVE";

/** Extra data carried only by live scenarios (makeLiveScenario). */
export interface LiveInfo {
  /** Kinds with >= 2 instances in the area (excluding residence). */
  ambiguousKinds: LandmarkKind[];
  /** All kinds present in the area. */
  presentKinds: LandmarkKind[];
  /** Village names per language for question text (from OSM name:xx tags), plus "local". */
  villageNames: Record<string, string>;
}

export interface Scenario {
  id: ScenarioId;
  title: string;
  lang: Lang;                 // caller language
  callerStory: string;        // one line for the scenario card
  callerGps: LatLng | null;   // null = feature phone, show "No caller GPS"
  callerGpsLabel: string;     // "Hyderabad" | "Chennai" | "No caller GPS (feature phone)"
  village: { id: string; names: string[]; centre: LatLng; display: string };
  landmarks: Landmark[];
  anchorKind: LandmarkKind;   // the ambiguous landmark type (temple/church); live: first ambiguous kind (informational)
  targetResidenceId: string;
  ambulanceStart: LatLng;
  turns: ScriptedTurn[];      // exactly 4: three location turns + final "yes"
  questions: { ambiguousAnchor: QuestionText; houseDirection: QuestionText };
  readback: { native: string; en: string };
  driverDirections: Partial<Record<Lang, string>>; // en + hi + scenario lang
  /** Present only on live scenarios. extractRules / applyTurn switch to the live logic when set. */
  live?: LiveInfo;
}

export interface Extraction {
  villageId: string | null;
  kindsMentioned: LandmarkKind[];
  instanceIds: string[];      // specific landmarks identified (incl. residence)
  relations: ("behind" | "near" | "past" | "opposite")[];
  unclearWords: string[];
  translationEn: string | null;
  source: "rules" | "llm";
  // ---- live mode only (absent on scripted extractions) ----
  /** House descriptor heard ("neela gate", "பச்சை கதவு"), or null. */
  houseFeature?: string | null;
  /** Place name to geocode when the village is not known / not matched, or null. */
  villageQuery?: string | null;
  /** Kind words heard, grouped by word (a word like ml "palli" maps to [church, mosque]); pos = token index. */
  kindGroups?: { kinds: LandmarkKind[]; pos: number }[];
}

export interface CallState {
  scenarioId: ScenarioId;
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
  // ---- live mode only (absent on scripted states) ----
  /** Kind group of the anchor the caller is talking about (e.g. ["temple"] or ["church","mosque"]). */
  anchorKinds?: LandmarkKind[];
  /** House descriptor heard so far (scores +30 only once an anchor is resolved). */
  houseFeature?: string | null;
}
