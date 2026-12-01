import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { buildLiveQuestion, buildLiveReadback, haversineKm } from "@pata/core";
import type { Scenario, ScriptedScenarioId } from "@pata/core";
import CallMap from "../components/CallMap";
import TurnView from "../components/TurnView";
import IncomingCall from "../components/IncomingCall";
import PracticeDrawer from "../components/PracticeDrawer";
import DemoTools from "../components/DemoTools";
import VoiceDock, { RECOG_OPTIONS } from "../components/VoiceDock";
import type { EngineName, RecogLang } from "../components/VoiceDock";
import VoiceTest from "../components/VoiceTest";
import { Panel } from "../components/Layout";
import { liveUnderstand, saveLiveMemory, saveMemory, understand } from "../api";
import { LiveCallControls, LiveMapOverlay } from "../components/LivePanel";
import { useLiveFlow } from "../live/useLiveFlow";
import { PLACE_QUESTION } from "../live/placeMatch";
import { useEffectiveEstimate, useStore } from "../store";
import { LANG_LABEL, LANG_NAME, SPEECH_LANG, capitalise, isScenarioId, mmss } from "../labels";
import { useBrowserSpeech } from "../voice/useBrowserSpeech";
import { useWisprPTT } from "../voice/useWisprPTT";

const TYPE_MS = 35;
const HOLD_MS = 400;
const EMPTY_TOAST = "Didn't catch that. Ask the caller to repeat slowly.";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

const isTypingTarget = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.isContentEditable);
};

const RECOG_KEY = "pata.recogLang";

function loadRecogLang(): RecogLang {
  try {
    const v = localStorage.getItem(RECOG_KEY);
    if (RECOG_OPTIONS.some((o) => o.value === v)) return v as RecogLang;
  } catch {
    // storage unavailable
  }
  return "scenario";
}

export default function Console({ live = false }: { live?: boolean }) {
  const params = useParams();
  const current = useStore((s) => s.scenarioId);
  const resetCall = useStore((s) => s.resetCall);
  const liveScenario = useStore((s) => s.liveScenario);
  if (live || params.scenarioId === "LIVE") return <LiveConsole ready={!!liveScenario && current === "LIVE"} />;
  return <ScriptedConsole scenarioId={params.scenarioId} current={current} resetCall={resetCall} />;
}

/** Live mode opens straight into an answered call with the mic ready; the place comes from the caller's words. */
function LiveConsole({ ready }: { ready: boolean }) {
  const startLive = useStore((s) => s.startLive);
  useEffect(() => {
    if (!ready) startLive();
  }, [ready, startLive]);
  if (!ready) return null;
  return <ConsoleInner key="LIVE" />;
}

function ScriptedConsole({
  scenarioId,
  current,
  resetCall,
}: {
  scenarioId: string | undefined;
  current: string;
  resetCall: (id?: ScriptedScenarioId) => void;
}) {
  const valid = isScenarioId(scenarioId);

  useEffect(() => {
    if (valid && current !== scenarioId) resetCall(scenarioId);
  }, [valid, current, scenarioId, resetCall]);

  if (!valid) return <Navigate to="/" replace />;
  if (current !== scenarioId) return null;
  return <ConsoleInner key={scenarioId} />;
}

function ConsoleInner() {
  const navigate = useNavigate();
  const scenario = useStore((s) => s.scenario());
  const call = useStore((s) => s.call);
  const turns = useStore((s) => s.turns);
  const callerConfirmed = useStore((s) => s.callerConfirmed);
  const dispatched = useStore((s) => s.dispatched);
  const manualPin = useStore((s) => s.manualPin);
  const demoIndex = useStore((s) => s.demoIndex);
  const showNative = useStore((s) => s.showNative);
  const answeredAt = useStore((s) => s.answeredAt);
  const live = useStore((s) => s.live);
  const wisprAvailable = useStore((s) => s.config.wisprEnabled && !s.liveDisabled);
  const { addTurn, replaceTurn, advanceDemo, setShowNative, setManualPin, setDispatched, toast, resetCall, answer } =
    useStore.getState();
  const estimate = useEffectiveEstimate();

  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [engineChoice, setEngineChoice] = useState<EngineName | null>(null);
  const [lastHeard, setLastHeard] = useState("");
  const [recogLang, setRecogLangState] = useState<RecogLang>(loadRecogLang);
  const [voiceTestOpen, setVoiceTestOpen] = useState(false);
  const setRecogLang = useCallback((v: RecogLang) => {
    setRecogLangState(v);
    try {
      localStorage.setItem(RECOG_KEY, v);
    } catch {
      // storage unavailable
    }
  }, []);
  const busy = useRef(false);
  const pending = useRef(0);
  const runId = useRef(0);
  const [asked, setAsked] = useState<string | null>(null);

  const answered = answeredAt !== null;
  const now = useNow(answered && !dispatched);

  // Submissions are serialised so turns are applied in the order they were entered.
  // Live re-scoring (new place / landmarks) goes through the same queue.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const enqueue = useCallback((job: () => Promise<void>): Promise<void> => {
    queue.current = queue.current.then(job, job);
    return queue.current;
  }, []);
  const liveFlow = useLiveFlow(enqueue);
  const submitText = useCallback(
    (text: string, scriptIndex: number | null): Promise<void> => {
      const run = runId.current;
      return enqueue(async () => {
        if (run !== runId.current) return;
        if (text.trim().length < 2) {
          toast(EMPTY_TOAST);
          return;
        }
        // Always the latest scenario: in live mode it changes when the place / landmarks arrive.
        const sc = useStore.getState().scenario();
        if (sc.live) {
          const und = await liveUnderstand(sc, text, sc.lang);
          if (run !== runId.current) return;
          const noPlace = !useStore.getState().live.place;
          const kind = addTurn(text, und.extraction, scriptIndex, noPlace && und.placeCandidates.length > 0);
          if (kind === "empty" && !noPlace) toast(EMPTY_TOAST);
          if (noPlace && kind !== "confirm") liveFlow.onTurnWithoutPlace(text, sc.lang, und);
          return;
        }
        const ex = await understand(sc, text, sc.lang);
        if (run !== runId.current) return; // reset while waiting
        if (addTurn(text, ex, scriptIndex) === "empty") toast(EMPTY_TOAST);
      });
    },
    [enqueue, addTurn, toast, liveFlow],
  );

  const onVoice = useCallback(
    (text: string) => {
      setLastHeard(text);
      return submitText(text, null);
    },
    [submitText],
  );
  const speechLang = recogLang === "scenario" ? SPEECH_LANG[scenario.lang] : recogLang;
  const browserVoice = useBrowserSpeech(speechLang, onVoice);
  const wisprVoice = useWisprPTT(scenario, onVoice);
  const engineName: EngineName = wisprAvailable ? (engineChoice ?? "wispr") : "browser";
  const voice = engineName === "wispr" ? wisprVoice : browserVoice;

  const playNext = useCallback(async (): Promise<void> => {
    answer();
    if (busy.current) {
      pending.current += 1;
      return;
    }
    const idx = useStore.getState().demoIndex;
    if (idx >= scenario.turns.length) {
      pending.current = 0;
      return;
    }
    busy.current = true;
    const run = runId.current;
    advanceDemo();
    const line = useStore.getState().showNative ? scenario.turns[idx].native : scenario.turns[idx].roman;
    const chars = Array.from(line);
    setTyping(true);
    for (let i = 1; i <= chars.length; i++) {
      if (run !== runId.current) break;
      setDraft(chars.slice(0, i).join(""));
      await sleep(TYPE_MS);
    }
    if (run === runId.current) {
      setDraft("");
      await submitText(line, idx);
    }
    setTyping(false);
    busy.current = false;
    if (run === runId.current && pending.current > 0) {
      pending.current -= 1;
      void playNext();
    }
  }, [scenario, advanceDemo, submitText, answer]);

  const submitDraft = useCallback(() => {
    if (typing) return;
    const text = draft;
    setDraft("");
    void submitText(text, null);
  }, [draft, typing, submitText]);

  const reset = useCallback(() => {
    runId.current += 1;
    pending.current = 0;
    busy.current = false;
    browserVoice.cancel();
    wisprVoice.cancel();
    setTyping(false);
    setDraft("");
    setAsked(null);
    setLastHeard("");
    resetCall();
    if (useStore.getState().scenario().live) {
      // Live: Reset call keeps the place and its landmarks and stays on the call.
      liveFlow.onReset();
      answer();
    }
  }, [resetCall, browserVoice, wisprVoice, liveFlow, answer]);

  /** Live: start a new live call (clears the place, landmarks and transcript). */
  const newPlace = useCallback(() => {
    reset();
    liveFlow.newPlace();
  }, [reset, liveFlow]);

  const openVoiceTest = useCallback(() => {
    browserVoice.cancel();
    wisprVoice.cancel();
    setVoiceTestOpen(true);
  }, [browserVoice, wisprVoice]);

  const canDispatch = call.confidence >= 80 && !dispatched;
  const dispatch = useCallback(async () => {
    const s = useStore.getState();
    if (s.call.confidence < 80 || s.dispatched) return;
    const ids = [s.call.residenceId, s.call.anchorResolvedId].filter((x): x is string => x !== null);
    setDispatched(true);
    if (scenario.live) {
      const pos = s.manualPin ?? s.call.estimate;
      const anchor = scenario.landmarks.find((l) => l.id === s.call.anchorResolvedId);
      const village = scenario.village.display;
      try {
        if (anchor) await saveLiveMemory(anchor.id, anchor.name.en ?? anchor.name.local ?? anchor.id, anchor.pos, village);
        if (s.manualPin && pos) {
          const id = `house_${pos.lat.toFixed(5)}_${pos.lng.toFixed(5)}`;
          await saveLiveMemory(id, `House${s.call.houseFeature ? ` (${s.call.houseFeature})` : ""}`, pos, village);
        }
      } catch {
        toast("Could not save to Landmark Memory (server unavailable)", "warn");
      }
      return;
    }
    try {
      for (const id of ids) await saveMemory(scenario.id, id);
    } catch {
      toast("Could not save to Landmark Memory (server unavailable)", "warn");
    }
  }, [scenario, setDispatched, toast]);

  const editTurn = useCallback(
    async (id: number, text: string) => {
      const sc = useStore.getState().scenario();
      const ex = await understand(sc, text, sc.lang);
      replaceTurn(id, text, ex);
    },
    [replaceTurn],
  );

  // Keyboard shortcuts (ignored while typing in a field).
  const spaceDownAt = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (voiceTestOpen) return; // the test panel owns the mic (Escape closes it)
      if (e.key === " ") {
        e.preventDefault();
        if (e.repeat) return;
        if (!useStore.getState().answeredAt) {
          answer();
          return;
        }
        spaceDownAt.current = Date.now();
        if (voice.state === "listening") voice.stop();
        else if (voice.state === "idle") voice.start();
        return;
      }
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === "n") void playNext();
      else if (k === "r") reset();
      else if (k === "d") void dispatch();
      else if (k === "p") setPracticeOpen((o) => !o);
      else if (k === "escape") setPracticeOpen(false);
      else if (k === "1") navigate("/console/A");
      else if (k === "2") navigate("/console/B");
      else if (k === "3") navigate("/console/C");
      else if (k === "v") navigate(`/driver/${scenario.id}`);
      else return;
      e.preventDefault();
    };
    // Hold Space to talk: releasing after a long press sends the turn.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== " " || isTypingTarget(e.target) || voiceTestOpen) return;
      e.preventDefault();
      if (voice.state === "listening" && spaceDownAt.current && Date.now() - spaceDownAt.current > HOLD_MS) voice.stop();
      spaceDownAt.current = 0;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [playNext, reset, dispatch, navigate, scenario.id, voice, answer, voiceTestOpen]);

  useEffect(() => () => void (runId.current += 1), []);

  if (!answered && !scenario.live) {
    return <IncomingCall scenario={scenario} onAnswer={answer} voiceSupported={browserVoice.supported || wisprAvailable} />;
  }

  return (
    <div className="console-in flex h-full min-h-[640px] flex-col gap-3 p-3">
      <CallBar
        scenario={scenario}
        elapsed={mmss(now - (answeredAt ?? now))}
        dispatched={dispatched}
        practiceOpen={practiceOpen}
        onPractice={() => setPracticeOpen((o) => !o)}
        live={scenario.live ? <LiveCallControls live={live} flow={liveFlow} onNewPlace={newPlace} /> : null}
        tools={
          <DemoTools
            canPlay={demoIndex < scenario.turns.length || typing}
            onPlayNext={() => void playNext()}
            showNative={showNative}
            onShowNative={setShowNative}
            onReset={reset}
            resetLabel={scenario.live ? "Reset call (keep place)" : undefined}
            onNewPlace={scenario.live ? newPlace : undefined}
            onVoiceTest={openVoiceTest}
          />
        }
      />

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_460px] gap-3 2xl:grid-cols-[minmax(0,1fr)_540px]">
        <div className="flex min-h-0 flex-col gap-3">
          <Panel className="relative min-h-0 flex-1 overflow-hidden" testId="map-panel">
            <CallMap scenario={scenario} call={call} estimate={estimate} dispatched={dispatched} onPinDrag={setManualPin} />
            {scenario.live && live.place && (
              <div className="pointer-events-none absolute right-3 top-3 z-[1000] rounded-lg bg-bg/90 px-3 py-1.5 text-sm text-amber shadow">
                Houses are not on the map. Drag the pin to the house.
              </div>
            )}
            {scenario.live && <LiveMapOverlay live={live} flow={liveFlow} />}
            <PracticeDrawer scenario={scenario} open={practiceOpen} turnsDone={turns.length} onClose={() => setPracticeOpen(false)} />
          </Panel>
          <VoiceDock
            engine={voice}
            engineName={engineName}
            onEngineChange={setEngineChoice}
            wisprAvailable={wisprAvailable}
            langCode={speechLang}
            langName={
              recogLang === "scenario" ? LANG_NAME[scenario.lang] : (RECOG_OPTIONS.find((o) => o.value === recogLang)?.label.split(" ")[0] ?? recogLang)
            }
            draft={draft}
            setDraft={setDraft}
            typing={typing}
            onSubmitDraft={submitDraft}
            lastHeard={lastHeard}
            recogLang={recogLang}
            scenarioLangCode={SPEECH_LANG[scenario.lang]}
            onRecogLangChange={setRecogLang}
            onVoiceTest={openVoiceTest}
          />
          {voiceTestOpen && <VoiceTest lang={speechLang} onClose={() => setVoiceTestOpen(false)} />}
        </div>

        <Panel className="flex min-h-0 flex-col" testId="intelligence-panel">
          <CallAssist
            scenario={scenario}
            showNative={showNative}
            onEdit={editTurn}
            asked={asked}
            setAsked={setAsked}
            canDispatch={canDispatch}
            onDispatch={() => void dispatch()}
            manual={manualPin !== null}
            onDriver={() => navigate(`/driver/${scenario.id}`)}
            callerConfirmed={callerConfirmed}
          />
        </Panel>
      </div>

      <MetricsBar scenario={scenario} now={now} />
    </div>
  );
}

function CallBar(props: {
  scenario: Scenario;
  elapsed: string;
  dispatched: boolean;
  practiceOpen: boolean;
  onPractice: () => void;
  tools: ReactNode;
  live?: ReactNode;
}) {
  const { scenario } = props;
  return (
    <div data-testid="call-bar" className="flex h-12 shrink-0 items-center gap-5 px-2">
      <span className="flex items-center gap-2.5">
        <span className={`h-2.5 w-2.5 rounded-full ${props.dispatched ? "bg-ok" : "live-dot bg-ok"}`} />
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-ok">{props.dispatched ? "Dispatched" : "On call"}</span>
        <span data-testid="call-timer" className="text-xl font-semibold tabular-nums tracking-wide text-ink">
          {props.elapsed}
        </span>
      </span>
      <span className="h-5 w-px bg-line" />
      {props.live ? (
        <>
          <h2 className="shrink-0 text-base font-semibold">Live call</h2>
          {props.live}
        </>
      ) : (
        <>
          <h2 className="truncate text-base font-semibold">{scenario.title}</h2>
          <span className="hidden text-sm text-muted xl:inline">{LANG_LABEL[scenario.lang]}</span>
          <span className={`hidden text-sm lg:inline ${scenario.callerGps ? "text-alert" : "text-amber"}`}>
            {scenario.callerGps ? `Caller GPS: ${scenario.callerGpsLabel}` : "No caller GPS"}
          </span>
        </>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <button
          type="button"
          data-testid="practice-toggle"
          aria-pressed={props.practiceOpen}
          onClick={props.onPractice}
          className={`btn-quiet ${props.practiceOpen ? "bg-accent/15 text-accent" : ""}`}
        >
          {scenario.live ? "Practice lines" : "Practice script"} <kbd className="kbd">P</kbd>
        </button>
        {props.tools}
      </span>
    </div>
  );
}

function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between">
      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{children}</span>
      {right}
    </div>
  );
}

function CallAssist(props: {
  scenario: Scenario;
  showNative: boolean;
  onEdit: (id: number, text: string) => void;
  asked: string | null;
  setAsked: (q: string | null) => void;
  canDispatch: boolean;
  onDispatch: () => void;
  manual: boolean;
  onDriver: () => void;
  callerConfirmed: boolean;
}) {
  const { scenario, asked, setAsked, canDispatch, onDispatch, manual, onDriver, callerConfirmed } = props;
  const call = useStore((s) => s.call);
  const turns = useStore((s) => s.turns);
  const dispatched = useStore((s) => s.dispatched);
  const manualVillage = useStore((s) => s.manualVillage);
  const setManualVillage = useStore((s) => s.setManualVillage);
  const [villageMenu, setVillageMenu] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const c = call.confidence;
  const barColour = c >= 80 ? "bg-ok" : c >= 50 ? "bg-amber" : "bg-alert";
  const numColour = c >= 80 ? "text-ok" : c >= 50 ? "text-amber" : c > 0 ? "text-alert" : "text-ink";
  const byId = new Map(scenario.landmarks.map((l) => [l.id, l]));

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns.length]);

  // Live mode before the place is known nothing is scored yet, so no clue chips either.
  const unscored = !!scenario.live && !scenario.village.id;
  const relations = unscored ? [] : Array.from(new Set(turns.filter((t) => t.kind === "ok").flatMap((t) => t.ex.relations)));
  const residence = call.residenceId ? byId.get(call.residenceId) : undefined;
  // English feature alias ("blue gate", "green door", "yellow wall") for the chip.
  const house = residence
    ? capitalise(residence.featureAliases?.find((a) => /^(blue|green|yellow) [a-z]+$/.test(a)) ?? residence.name.en)
    : undefined;
  const chips: { key: string; label: string; tone: "ok" | "amber" | "accent" }[] = [];
  const villageName = scenario.village.display.split(",")[0];
  if (call.villageFound)
    chips.push({ key: "village", label: `Village: ${villageName}${manualVillage ? " (set by you)" : ""}`, tone: "ok" });
  // Safety net: landmarks heard but the village name was not recognised.
  const villageMissing =
    !scenario.live &&
    !call.villageFound &&
    turns.some((t) => t.kind === "ok" && (t.ex.kindsMentioned.length > 0 || t.ex.instanceIds.length > 0));
  const anchorKindLabel = scenario.live ? (call.anchorKinds ?? []).join("/") || "landmark" : scenario.anchorKind;
  if (call.anchorMentioned) chips.push({ key: "landmark", label: `Landmark: ${anchorKindLabel}`, tone: "amber" });
  if (call.anchorResolvedId)
    chips.push({ key: "resolved", label: `Resolved: ${byId.get(call.anchorResolvedId)?.name.en ?? ""}`, tone: "ok" });
  if (relations.length > 0) chips.push({ key: "relation", label: `Relation: ${relations.join(" · ")}`, tone: "accent" });
  if (house) chips.push({ key: "house", label: `House: ${house}`, tone: "ok" });
  if (scenario.live && call.houseFeature) chips.push({ key: "house", label: `House: ${call.houseFeature}`, tone: "ok" });

  const livePlaceUnknown = !!scenario.live && !scenario.village.id;
  // While the landmarks load, a landmark question ("No temple in X is on our map") would be wrong.
  const lmLoading = useStore((s) => !!scenario.live && s.live.lmStatus === "loading");
  const q = lmLoading
    ? null
    : livePlaceUnknown
    ? PLACE_QUESTION[scenario.lang]
    : call.nextQuestion
    ? scenario.live
      ? buildLiveQuestion(scenario, call, call.nextQuestion as "ambiguousAnchor" | "houseDirection")
      : scenario.questions[call.nextQuestion]
    : null;
  const readback = scenario.live ? buildLiveReadback(scenario, call) : scenario.readback;
  const dot = { ok: "bg-ok", amber: "bg-amber", accent: "bg-accent" } as const;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* 1. Live transcript */}
      <div className="flex min-h-[120px] flex-1 flex-col px-5 pt-4">
        <SectionLabel right={<span className="text-xs text-muted">{turns.length} {turns.length === 1 ? "turn" : "turns"}</span>}>
          Caller transcript
        </SectionLabel>
        <ul ref={listRef} data-testid="transcript" className="-mx-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-2">
          {turns.length === 0 && (
            <li className="px-1 py-2 text-sm leading-relaxed text-muted">
              {scenario.live ? (
                <>
                  Just say where the patient is. Press <kbd className="kbd">Space</kbd> and speak the caller's words: the place (village,
                  town or locality, ideally with the district) and a nearby landmark. Pata Bolo finds the place on the map.
                </>
              ) : (
                <>
                  Press <kbd className="kbd">Space</kbd> and read the caller's line aloud. Pata Bolo transcribes it here with the English
                  meaning.
                </>
              )}
            </li>
          )}
          {turns.map((t) => (
            <TurnView key={t.id} turn={t} scenario={scenario} showNative={props.showNative} onEdit={props.onEdit} />
          ))}
        </ul>
      </div>

      <div className="flex shrink-0 flex-col gap-4 border-t border-line/70 px-5 pb-5 pt-4">
        {/* 2. Suggested question / conflict */}
        {call.conflict && (
          <div data-testid="conflict-banner" className="rounded-lg bg-amber/10 px-4 py-2.5 text-sm font-semibold text-amber">
            Conflicting answer. Confirm which landmark the caller means.
          </div>
        )}
        {q && (call.nextQuestion || livePlaceUnknown) && (
          <div
            key={livePlaceUnknown ? "place" : call.nextQuestion ?? ""}
            data-testid="question-card"
            data-question={livePlaceUnknown ? "place" : call.nextQuestion}
            className="turn-in"
          >
            <SectionLabel
              right={
                <button
                  type="button"
                  onClick={() => {
                    const key = livePlaceUnknown ? "place" : call.nextQuestion;
                    setAsked(asked === key ? null : key);
                  }}
                  className={`rounded-md px-2 py-0.5 text-xs transition-colors duration-300 ${
                    asked === (livePlaceUnknown ? "place" : call.nextQuestion) ? "bg-ok/15 text-ok" : "text-muted hover:bg-line hover:text-ink"
                  }`}
                >
                  Asked ✓
                </button>
              }
            >
              <span className="text-amber">Ask the caller</span>
            </SectionLabel>
            <div className="rounded-xl border-l-[3px] border-amber bg-amber/[0.06] px-4 py-3">
              <p data-testid="question-native" lang={scenario.lang} className="text-[22px] leading-snug text-ink">
                {q.native}
              </p>
              {q.roman && (
                <p data-testid="question-roman" className="mt-1.5 text-sm text-ink/70">
                  {q.roman}
                </p>
              )}
              <p data-testid="question-en" className="text-sm text-muted">
                {q.en}
              </p>
            </div>
          </div>
        )}

        {/* 3. Confidence + radius + clues */}
        <div>
          <div className="flex items-end gap-4">
            <div data-testid="confidence-value" className={`text-[40px] font-bold leading-none tabular-nums transition-colors duration-500 ${numColour}`}>
              {c}%
            </div>
            <div className="mb-1 flex-1">
              <div className="mb-1.5 flex justify-between text-xs text-muted">
                <span className="uppercase tracking-[0.14em]">Location confidence</span>
                <span data-testid="radius-value" className="tabular-nums">
                  Radius {call.radiusM} m
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-bg">
                <div
                  data-testid="confidence-bar"
                  className={`h-full rounded-full transition-all duration-500 ${barColour}`}
                  style={{ width: `${c}%` }}
                />
              </div>
            </div>
          </div>
          <div data-testid="clue-chips" className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
            {chips.length === 0 && !villageMissing && <span className="text-muted">Clues appear as the caller speaks.</span>}
            {chips.map((ch) => (
              <span key={ch.key} data-testid={`clue-${ch.key}`} className="turn-in flex items-center gap-1.5 text-ink/85">
                <span className={`h-1.5 w-1.5 rounded-full ${dot[ch.tone]}`} />
                {ch.label}
              </span>
            ))}
            {villageMissing && (
              <span className="relative">
                <button
                  type="button"
                  data-testid="village-fix-chip"
                  onClick={() => setVillageMenu((v) => !v)}
                  aria-expanded={villageMenu}
                  className="flex items-center gap-1.5 rounded-full border border-amber/60 bg-amber/10 px-2 py-0.5 text-amber hover:bg-amber/20"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-amber" />
                  Village not heard — tap to set
                </button>
                {villageMenu && (
                  <button
                    type="button"
                    data-testid="village-fix-option"
                    onClick={() => {
                      setVillageMenu(false);
                      setManualVillage(true);
                    }}
                    className="absolute left-0 top-full z-20 mt-1 whitespace-nowrap rounded-lg border border-line bg-panel px-3 py-1.5 text-left text-ink shadow-lg hover:bg-bg"
                  >
                    {scenario.village.display}
                  </button>
                )}
              </span>
            )}
            {manual && (
              <span data-testid="manual-chip" className="flex items-center gap-1.5 text-accent">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                Manually adjusted
              </span>
            )}
          </div>
        </div>

        {/* 4. Readback */}
        {c >= 80 && (
          <div data-testid="readback-card" className="turn-in">
            <SectionLabel
              right={
                callerConfirmed ? (
                  <span data-testid="caller-confirmed" className="turn-in rounded-full bg-ok px-2.5 py-0.5 text-xs font-bold text-bg">
                    Caller confirmed ✓
                  </span>
                ) : (
                  <span className="text-xs text-muted">Wait for "yes"</span>
                )
              }
            >
              <span className="text-ok">Read back to caller</span>
            </SectionLabel>
            <div className="rounded-xl border-l-[3px] border-ok bg-ok/[0.06] px-4 py-3">
              <p lang={scenario.lang} className="text-lg leading-snug">
                {readback.native}
              </p>
              <p className="mt-1 text-sm text-muted">{readback.en}</p>
            </div>
          </div>
        )}

        {/* 5. Dispatch */}
        {dispatched ? (
          <div className="flex gap-2">
            <div data-testid="dispatched-banner" className="flex-1 rounded-xl bg-ok/15 px-4 py-3 text-center font-bold text-ok">
              Ambulance dispatched ✓
            </div>
            <button
              type="button"
              data-testid="open-driver"
              onClick={onDriver}
              className="rounded-xl border border-ok/60 px-4 py-3 font-semibold text-ok transition-colors duration-300 hover:bg-ok/10"
            >
              Open driver view <kbd className="kbd">V</kbd>
            </button>
          </div>
        ) : (
          <span title={canDispatch ? "Confirm the pin and dispatch" : "Needs 80% confidence"} className="block">
            <button
              type="button"
              data-testid="dispatch-button"
              disabled={!canDispatch}
              onClick={onDispatch}
              className="w-full rounded-xl bg-ok px-4 py-3.5 text-lg font-bold text-bg transition-[opacity,background-color] duration-300 hover:opacity-90 disabled:cursor-not-allowed disabled:bg-line/80 disabled:text-muted"
            >
              Confirm &amp; Dispatch <kbd className="kbd ml-1">D</kbd>
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

function MetricsBar({ scenario, now }: { scenario: Scenario; now: number }) {
  const call = useStore((s) => s.call);
  const estimate = useEffectiveEstimate();
  const timeToPin =
    call.startedAt === 0
      ? "—"
      : call.pinnedAt !== null
        ? `${((call.pinnedAt - call.startedAt) / 1000).toFixed(1)} s`
        : `${Math.max(0, Math.floor((now - call.startedAt) / 1000))} s…`;
  let gps: string;
  if (!scenario.callerGps) gps = "No GPS available. Voice was the only source";
  else if (!estimate) gps = "GPS points to the caller, not the patient";
  else gps = `GPS would have sent the ambulance ${Math.round(haversineKm(scenario.callerGps, estimate)).toLocaleString("en-IN")} km away`;

  const item = "flex items-baseline gap-2.5 px-5";
  const label = "text-[11px] font-semibold uppercase tracking-[0.14em] text-muted";
  return (
    <div data-testid="metrics-bar" className="flex h-11 shrink-0 items-center divide-x divide-line rounded-xl bg-panel/70">
      <div className={item} data-testid="metric-time-to-pin">
        <span className={label}>Time to pin</span>
        <span className="text-lg font-semibold tabular-nums">{timeToPin}</span>
      </div>
      <div className={item} data-testid="metric-questions">
        <span className={label}>Questions asked</span>
        <span className="text-lg font-semibold tabular-nums">{call.questionsAsked}</span>
      </div>
      <div className={item} data-testid="metric-confidence">
        <span className={label}>Confidence</span>
        <span className="text-lg font-semibold tabular-nums">{call.confidence}%</span>
      </div>
      <div className={`${item} min-w-0 flex-1`} data-testid="metric-gps-error">
        <span className={label}>GPS error</span>
        <span data-testid="gps-error" className={`truncate text-base font-semibold ${scenario.callerGps ? "text-alert" : "text-ink"}`}>
          {gps}
        </span>
      </div>
    </div>
  );
}
