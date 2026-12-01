import { create } from "zustand";
import { SCENARIOS, applyTurn, classifyTurn, getScenario, initialCallState, liveVillageExtraction } from "@pata/core";
import type { CallState, Extraction, LatLng, Scenario } from "@pata/core";
import type { AppConfig } from "./api";
import { buildLiveScenario, freshLiveCtx } from "./live/liveScenario";
import type { LiveCtx } from "./live/liveScenario";

export type ScenarioId = Scenario["id"];

/** A turn as displayed in the transcript (includes yes-turns, which do not change scoring). */
export interface DisplayTurn {
  id: number;
  text: string;
  ex: Extraction;
  at: number;
  kind: "ok" | "confirm";
  /** Index into scenario.turns when this turn is an unedited scripted line. */
  scriptIndex: number | null;
}

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "warn" | "error";
}

interface Replay {
  state: CallState;
  callerConfirmed: boolean;
}

/**
 * Recompute CallState from scratch by folding applyTurn over all displayed turns.
 * `manualVillage` (call-taker set the village by hand) is folded in first as a
 * synthetic village-only extraction; it is not a transcript turn.
 */
export function replay(scenario: Scenario, turns: DisplayTurn[], manualVillage = false): Replay {
  let state = initialCallState(scenario.id);
  const firstOk = turns.find((t) => t.kind === "ok");
  // Live mode: the place was chosen (spoken + auto-selected, or picked from search), so it counts (+20).
  // The placeholder scenario before a place is known has no village id and does not count.
  if (scenario.live && scenario.village.id) {
    state = { ...applyTurn(state, liveVillageExtraction(scenario), scenario, turns[0]?.at ?? Date.now()), turnsText: [] };
  }
  if (manualVillage && firstOk && !scenario.live) {
    const ex: Extraction = {
      villageId: scenario.village.id,
      kindsMentioned: [],
      instanceIds: [],
      relations: [],
      unclearWords: [],
      translationEn: null,
      source: "rules",
    };
    state = { ...applyTurn(state, ex, scenario, firstOk.at), turnsText: [] };
  }
  let callerConfirmed = false;
  // Live mode before the place is known: turns are shown but not scored (no village, no landmarks);
  // they are re-understood and replayed once the place is set.
  if (scenario.live && !scenario.village.id) return { state, callerConfirmed };
  for (const t of turns) {
    if (t.kind === "confirm") {
      if (state.confidence >= 80) callerConfirmed = true;
      continue;
    }
    const before = state.anchorResolvedId;
    state = applyTurn(state, t.ex, scenario, t.at, t.text);
    // A later location turn that changes the resolved anchor invalidates an earlier confirmation.
    if (state.anchorResolvedId !== before) callerConfirmed = false;
  }
  return { state, callerConfirmed };
}

interface StoreState {
  config: AppConfig;
  configLoaded: boolean;
  liveDisabled: boolean;
  scenarios: Scenario[];
  scenarioId: ScenarioId;
  /** The dynamic scenario built in live mode (OSM place + landmarks); a placeholder before the place is known. */
  liveScenario: Scenario | null;
  /** What the live scenario is built from (place, landmarks, language, loading status). */
  live: LiveCtx;
  turns: DisplayTurn[];
  call: CallState;
  callerConfirmed: boolean;
  dispatched: boolean;
  manualPin: LatLng | null;
  /** Call-taker set the village by hand ("Village not heard" chip). */
  manualVillage: boolean;
  demoIndex: number;
  showNative: boolean;
  /** ms timestamp when the call-taker answered the incoming call; null while ringing. */
  answeredAt: number | null;
  toasts: Toast[];

  setConfig: (c: AppConfig) => void;
  setScenarios: (s: Scenario[]) => void;
  disableLive: () => void;
  setLiveScenario: (s: Scenario | null) => void;
  /** Start a fresh live call: no place, empty transcript, answered (the mic is ready). */
  startLive: (lang?: LiveCtx["lang"]) => void;
  /** Update the live context, rebuild the live scenario and replay the turns against it. */
  setLive: (patch: Partial<LiveCtx>) => void;
  /** Replace turn extractions (re-understood against a new scenario) and replay. */
  reextractTurns: (updates: { id: number; ex: Extraction }[]) => void;
  scenario: () => Scenario;
  resetCall: (id?: ScenarioId) => void;
  /** Returns the turn classification so callers can react ("empty" shows a toast). */
  addTurn: (text: string, ex: Extraction, scriptIndex: number | null, keepEmpty?: boolean) => "empty" | "confirm" | "ok";
  replaceTurn: (id: number, text: string, ex: Extraction) => void;
  advanceDemo: () => void;
  answer: () => void;
  setShowNative: (v: boolean) => void;
  setManualPin: (p: LatLng | null) => void;
  setManualVillage: (v: boolean) => void;
  setDispatched: (v: boolean) => void;
  toast: (message: string, tone?: Toast["tone"], ms?: number) => void;
  dismissToast: (id: number) => void;
}

let nextId = 1;

export const useStore = create<StoreState>((set, get) => ({
  config: { wisprEnabled: false, llmEnabled: false },
  configLoaded: false,
  liveDisabled: false,
  scenarios: SCENARIOS,
  scenarioId: "A",
  liveScenario: null,
  live: freshLiveCtx(),
  turns: [],
  call: initialCallState("A"),
  callerConfirmed: false,
  dispatched: false,
  manualPin: null,
  manualVillage: false,
  demoIndex: 0,
  showNative: false,
  answeredAt: null,
  toasts: [],

  setConfig: (config) => set({ config, configLoaded: true }),
  setScenarios: (scenarios) => set({ scenarios }),
  disableLive: () => set({ liveDisabled: true }),
  setLiveScenario: (liveScenario) => set({ liveScenario }),
  startLive: (lang) => {
    const live = freshLiveCtx(lang ?? get().live.lang);
    const sc = buildLiveScenario(live);
    set({
      live,
      liveScenario: sc,
      scenarioId: "LIVE",
      turns: [],
      call: replay(sc, []).state,
      callerConfirmed: false,
      dispatched: false,
      manualPin: null,
      manualVillage: false,
      demoIndex: 0,
      answeredAt: Date.now(),
    });
  },
  setLive: (patch) => {
    const prev = get().live;
    const live = { ...prev, ...patch };
    const sc = buildLiveScenario(live);
    const placeChanged = (prev.place?.id ?? null) !== (live.place?.id ?? null);
    const r = replay(sc, get().turns);
    set({
      live,
      liveScenario: sc,
      call: r.state,
      callerConfirmed: r.callerConfirmed,
      manualPin: placeChanged ? null : get().manualPin,
    });
  },
  reextractTurns: (updates) => {
    const byId = new Map(updates.map((u) => [u.id, u.ex]));
    const turns = get().turns.map((t) => {
      const ex = byId.get(t.id);
      if (!ex) return t;
      return { ...t, ex, kind: classifyTurn(t.text, ex) === "confirm" ? ("confirm" as const) : ("ok" as const) };
    });
    const r = replay(get().scenario(), turns, get().manualVillage);
    set({ turns, call: r.state, callerConfirmed: r.callerConfirmed });
  },
  scenario: () => {
    const live = get().liveScenario;
    if (get().scenarioId === "LIVE" && live) return live;
    return get().scenarios.find((s) => s.id === get().scenarioId) ?? getScenario(get().scenarioId);
  },

  resetCall: (id) => {
    const scenarioId = id ?? get().scenarioId;
    set({
      scenarioId,
      turns: [],
      call:
        scenarioId === "LIVE" && get().liveScenario ? replay(get().liveScenario!, []).state : initialCallState(scenarioId),
      callerConfirmed: false,
      dispatched: false,
      manualPin: null,
      manualVillage: false,
      demoIndex: 0,
      answeredAt: null,
    });
  },

  addTurn: (text, ex, scriptIndex, keepEmpty = false) => {
    let kind = classifyTurn(text, ex);
    // Live mode before the place is known: a place-only turn ("Kothrud, Pune") is kept and re-scored later.
    if (kind === "empty" && keepEmpty && text.trim().length >= 2) kind = "ok";
    if (kind === "empty") return kind;
    const turn: DisplayTurn = { id: nextId++, text, ex, at: Date.now(), kind, scriptIndex };
    const turns = [...get().turns, turn];
    const r = replay(get().scenario(), turns, get().manualVillage);
    set({
      turns,
      call: r.state,
      callerConfirmed: r.callerConfirmed,
      manualPin: kind === "ok" ? null : get().manualPin,
    });
    return kind;
  },

  replaceTurn: (id, text, ex) => {
    const kind = classifyTurn(text, ex);
    const turns = get()
      .turns.map((t) => (t.id === id ? { ...t, text, ex, scriptIndex: null, kind: kind === "confirm" ? kind : "ok" } : t))
      // An edit that leaves nothing usable removes the turn.
      .filter((t) => !(t.id === id && kind === "empty"));
    const r = replay(get().scenario(), turns as DisplayTurn[], get().manualVillage);
    set({ turns: turns as DisplayTurn[], call: r.state, callerConfirmed: r.callerConfirmed, manualPin: null });
  },

  advanceDemo: () => set({ demoIndex: get().demoIndex + 1 }),
  answer: () => {
    if (get().answeredAt === null) set({ answeredAt: Date.now() });
  },
  setShowNative: (showNative) => set({ showNative }),
  setManualPin: (manualPin) => set({ manualPin }),
  setManualVillage: (manualVillage) => {
    const r = replay(get().scenario(), get().turns, manualVillage);
    set({ manualVillage, call: r.state, callerConfirmed: r.callerConfirmed });
  },
  setDispatched: (dispatched) => set({ dispatched }),

  toast: (message, tone = "info", ms = 4000) => {
    const id = nextId++;
    set({ toasts: [...get().toasts, { id, message, tone }] });
    setTimeout(() => get().dismissToast(id), ms);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

/** The patient position after any manual drag. */
export function useEffectiveEstimate(): LatLng | null {
  const manual = useStore((s) => s.manualPin);
  const est = useStore((s) => s.call.estimate);
  return manual ?? est;
}
