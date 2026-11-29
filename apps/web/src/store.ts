import { create } from "zustand";
import { SCENARIOS, applyTurn, classifyTurn, getScenario, initialCallState } from "@pata/core";
import type { CallState, Extraction, LatLng, Scenario } from "@pata/core";
import type { AppConfig } from "./api";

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

/** Recompute CallState from scratch by folding applyTurn over all displayed turns. */
export function replay(scenario: Scenario, turns: DisplayTurn[]): Replay {
  let state = initialCallState(scenario.id);
  let callerConfirmed = false;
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
  turns: DisplayTurn[];
  call: CallState;
  callerConfirmed: boolean;
  dispatched: boolean;
  manualPin: LatLng | null;
  demoIndex: number;
  showNative: boolean;
  toasts: Toast[];

  setConfig: (c: AppConfig) => void;
  setScenarios: (s: Scenario[]) => void;
  disableLive: () => void;
  scenario: () => Scenario;
  resetCall: (id?: ScenarioId) => void;
  /** Returns the turn classification so callers can react ("empty" shows a toast). */
  addTurn: (text: string, ex: Extraction, scriptIndex: number | null) => "empty" | "confirm" | "ok";
  replaceTurn: (id: number, text: string, ex: Extraction) => void;
  advanceDemo: () => void;
  setShowNative: (v: boolean) => void;
  setManualPin: (p: LatLng | null) => void;
  setDispatched: (v: boolean) => void;
  toast: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
}

let nextId = 1;

export const useStore = create<StoreState>((set, get) => ({
  config: { wisprEnabled: false, llmEnabled: false },
  configLoaded: false,
  liveDisabled: false,
  scenarios: SCENARIOS,
  scenarioId: "A",
  turns: [],
  call: initialCallState("A"),
  callerConfirmed: false,
  dispatched: false,
  manualPin: null,
  demoIndex: 0,
  showNative: false,
  toasts: [],

  setConfig: (config) => set({ config, configLoaded: true }),
  setScenarios: (scenarios) => set({ scenarios }),
  disableLive: () => set({ liveDisabled: true }),
  scenario: () => get().scenarios.find((s) => s.id === get().scenarioId) ?? getScenario(get().scenarioId),

  resetCall: (id) => {
    const scenarioId = id ?? get().scenarioId;
    set({
      scenarioId,
      turns: [],
      call: initialCallState(scenarioId),
      callerConfirmed: false,
      dispatched: false,
      manualPin: null,
      demoIndex: 0,
    });
  },

  addTurn: (text, ex, scriptIndex) => {
    const kind = classifyTurn(text, ex);
    if (kind === "empty") return kind;
    const turn: DisplayTurn = { id: nextId++, text, ex, at: Date.now(), kind, scriptIndex };
    const turns = [...get().turns, turn];
    const r = replay(get().scenario(), turns);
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
    const r = replay(get().scenario(), turns as DisplayTurn[]);
    set({ turns: turns as DisplayTurn[], call: r.state, callerConfirmed: r.callerConfirmed, manualPin: null });
  },

  advanceDemo: () => set({ demoIndex: get().demoIndex + 1 }),
  setShowNative: (showNative) => set({ showNative }),
  setManualPin: (manualPin) => set({ manualPin }),
  setDispatched: (dispatched) => set({ dispatched }),

  toast: (message, tone = "info") => {
    const id = nextId++;
    set({ toasts: [...get().toasts, { id, message, tone }] });
    setTimeout(() => get().dismissToast(id), 4000);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

/** The patient position after any manual drag. */
export function useEffectiveEstimate(): LatLng | null {
  const manual = useStore((s) => s.manualPin);
  const est = useStore((s) => s.call.estimate);
  return manual ?? est;
}
