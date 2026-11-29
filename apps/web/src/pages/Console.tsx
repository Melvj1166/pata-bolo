import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { haversineKm } from "@pata/core";
import type { Scenario } from "@pata/core";
import CallMap from "../components/CallMap";
import TurnView from "../components/TurnView";
import PushToTalk from "../components/PushToTalk";
import { Panel } from "../components/Layout";
import { saveMemory, understand } from "../api";
import { useEffectiveEstimate, useStore } from "../store";
import { LANG_LABEL, capitalise, isScenarioId, mmss } from "../labels";

const TYPE_MS = 35;
const EMPTY_TOAST = "Didn't catch that. Ask the caller to repeat slowly.";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export default function Console() {
  const { scenarioId } = useParams();
  const current = useStore((s) => s.scenarioId);
  const resetCall = useStore((s) => s.resetCall);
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
  const live = useStore((s) => s.config.wisprEnabled && !s.liveDisabled);
  const { addTurn, replaceTurn, advanceDemo, setShowNative, setManualPin, setDispatched, toast, resetCall } =
    useStore.getState();
  const estimate = useEffectiveEstimate();

  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const busy = useRef(false);
  const pending = useRef(0);
  const runId = useRef(0);
  const listRef = useRef<HTMLUListElement>(null);
  const [asked, setAsked] = useState<string | null>(null);

  const started = call.startedAt > 0;
  const now = useNow(started && !dispatched);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns.length]);

  // Submissions are serialised so turns are applied in the order they were entered.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const submitText = useCallback(
    (text: string, scriptIndex: number | null): Promise<void> => {
      const run = runId.current;
      const job = async () => {
        if (run !== runId.current) return;
        if (text.trim().length < 2) {
          toast(EMPTY_TOAST);
          return;
        }
        const ex = await understand(scenario, text, scenario.lang);
        if (run !== runId.current) return; // reset while waiting
        if (addTurn(text, ex, scriptIndex) === "empty") toast(EMPTY_TOAST);
      };
      queue.current = queue.current.then(job, job);
      return queue.current;
    },
    [scenario, addTurn, toast],
  );

  const playNext = useCallback(async (): Promise<void> => {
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
  }, [scenario, advanceDemo, submitText]);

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
    setTyping(false);
    setDraft("");
    setAsked(null);
    resetCall();
  }, [resetCall]);

  const canDispatch = call.confidence >= 80 && !dispatched;
  const dispatch = useCallback(async () => {
    const s = useStore.getState();
    if (s.call.confidence < 80 || s.dispatched) return;
    const ids = [s.call.residenceId, s.call.anchorResolvedId].filter((x): x is string => x !== null);
    setDispatched(true);
    try {
      for (const id of ids) await saveMemory(scenario.id, id);
    } catch {
      toast("Could not save to Landmark Memory (server unavailable)", "warn");
    }
  }, [scenario.id, setDispatched, toast]);

  const editTurn = useCallback(
    async (id: number, text: string) => {
      const ex = await understand(scenario, text, scenario.lang);
      replaceTurn(id, text, ex);
    },
    [scenario, replaceTurn],
  );

  // Keyboard shortcuts (ignored while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === "n") void playNext();
      else if (k === "r") reset();
      else if (k === "d") void dispatch();
      else if (k === "1") navigate("/console/A");
      else if (k === "2") navigate("/console/B");
      else if (k === "3") navigate("/console/C");
      else if (k === "v") navigate(`/driver/${scenario.id}`);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playNext, reset, dispatch, navigate, scenario.id]);

  useEffect(() => () => void (runId.current += 1), []);

  return (
    <div className="grid h-full min-h-[680px] grid-rows-[minmax(0,1fr)_auto] gap-3 p-3">
      <div className="grid min-h-0 grid-cols-[1fr_2fr_1fr] gap-3">
        {/* Left: call panel */}
        <Panel className="flex min-h-0 flex-col gap-3 p-4" testId="call-panel">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold leading-tight">{scenario.title}</h2>
              <span data-testid="call-timer" className="font-mono text-lg tabular-nums text-ink">
                {started ? mmss(now - call.startedAt) : "00:00"}
              </span>
            </div>
            <p className="text-sm text-muted">Caller language: {LANG_LABEL[scenario.lang]}</p>
          </div>

          <textarea
            data-testid="caller-speech"
            value={draft}
            readOnly={typing}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submitDraft();
              }
            }}
            placeholder="Caller speech: dictate with Wispr Flow or type, then press Enter"
            rows={3}
            className={`w-full resize-none rounded-lg border border-line bg-bg p-3 text-[18px] text-ink outline-none transition-colors duration-300 placeholder:text-muted/70 focus:border-accent ${
              typing ? "border-accent" : ""
            }`}
          />

          {live && <PushToTalk scenario={scenario} onText={(t) => void submitText(t, null)} />}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="play-next"
              onClick={() => void playNext()}
              disabled={demoIndex >= scenario.turns.length && !typing}
              className="flex-1 rounded-lg bg-accent px-3 py-2 font-semibold text-white transition-opacity duration-300 hover:opacity-90 disabled:opacity-40"
            >
              Play next caller line <kbd className="ml-1 text-xs opacity-70">N</kbd>
            </button>
            <button
              type="button"
              data-testid="reset-call"
              onClick={reset}
              className="rounded-lg border border-line px-3 py-2 text-ink hover:border-muted"
            >
              Reset call <kbd className="ml-1 text-xs text-muted">R</kbd>
            </button>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              data-testid="toggle-native"
              checked={showNative}
              onChange={(e) => setShowNative(e.target.checked)}
              className="accent-accent"
            />
            Show native script
          </label>

          <ul ref={listRef} data-testid="transcript" className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {turns.length === 0 && (
              <li className="rounded-lg border border-dashed border-line p-3 text-sm text-muted">
                No caller speech yet. Type, dictate, or press N.
              </li>
            )}
            {turns.map((t) => (
              <TurnView key={t.id} turn={t} scenario={scenario} showNative={showNative} onEdit={editTurn} />
            ))}
          </ul>
        </Panel>

        {/* Centre: map */}
        <Panel className="min-h-0 overflow-hidden" testId="map-panel">
          <CallMap scenario={scenario} call={call} estimate={estimate} dispatched={dispatched} onPinDrag={setManualPin} />
        </Panel>

        {/* Right: intelligence */}
        <Panel className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4" testId="intelligence-panel">
          <Intelligence
            scenario={scenario}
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

function Intelligence(props: {
  scenario: Scenario;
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
  const c = call.confidence;
  const barColour = c >= 80 ? "bg-ok" : c >= 50 ? "bg-amber" : "bg-alert";
  const byId = new Map(scenario.landmarks.map((l) => [l.id, l]));

  const relations = Array.from(new Set(turns.filter((t) => t.kind === "ok").flatMap((t) => t.ex.relations)));
  const residence = call.residenceId ? byId.get(call.residenceId) : undefined;
  const house = residence?.featureAliases?.length
    ? capitalise(residence.featureAliases[residence.featureAliases.length - 1])
    : residence?.name.en;
  const chips: { key: string; label: string; tone: string }[] = [];
  if (call.villageFound) chips.push({ key: "village", label: `Village: ${scenario.village.display.split(",")[0]}`, tone: "ok" });
  if (call.anchorMentioned) chips.push({ key: "landmark", label: `Landmark: ${scenario.anchorKind}`, tone: "amber" });
  if (call.anchorResolvedId)
    chips.push({ key: "resolved", label: `Resolved: ${byId.get(call.anchorResolvedId)?.name.en ?? ""}`, tone: "ok" });
  for (const r of relations) chips.push({ key: `relation-${r}`, label: `Relation: ${r}`, tone: "accent" });
  if (house) chips.push({ key: "house", label: `House: ${house}`, tone: "ok" });

  const q = call.nextQuestion ? scenario.questions[call.nextQuestion] : null;

  return (
    <>
      <div>
        <div className="flex items-baseline justify-between">
          <span className="text-sm uppercase tracking-wide text-muted">Confidence</span>
          <span data-testid="radius-value" className="text-sm text-muted">
            Radius {call.radiusM} m
          </span>
        </div>
        <div data-testid="confidence-value" className="text-[40px] font-bold leading-tight tabular-nums">
          {c}%
        </div>
        <div className="h-3 w-full overflow-hidden rounded-full bg-bg">
          <div
            data-testid="confidence-bar"
            className={`h-full rounded-full transition-all duration-500 ${barColour}`}
            style={{ width: `${c}%` }}
          />
        </div>
      </div>

      <div data-testid="clue-chips" className="flex flex-wrap gap-2">
        {chips.length === 0 && <span className="text-sm text-muted">Clues appear as the caller speaks.</span>}
        {chips.map((ch) => (
          <span
            key={ch.key}
            data-testid={`clue-${ch.key}`}
            className={`turn-in rounded-full border px-3 py-1 text-sm ${
              ch.tone === "ok"
                ? "border-ok/50 bg-ok/10 text-ok"
                : ch.tone === "amber"
                  ? "border-amber/50 bg-amber/10 text-amber"
                  : "border-accent/50 bg-accent/10 text-accent"
            }`}
          >
            {ch.label}
          </span>
        ))}
        {manual && (
          <span data-testid="manual-chip" className="rounded-full border border-accent px-3 py-1 text-sm text-accent">
            Manually adjusted
          </span>
        )}
      </div>

      {call.conflict && (
        <div data-testid="conflict-banner" className="rounded-lg border border-amber bg-amber/15 p-3 text-sm font-semibold text-amber">
          Conflicting answer. Confirm which landmark the caller means.
        </div>
      )}

      {q && call.nextQuestion && (
        <div
          key={call.nextQuestion}
          data-testid="question-card"
          data-question={call.nextQuestion}
          className="turn-in rounded-xl border border-amber/60 bg-bg/60 p-4"
        >
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs uppercase tracking-wide text-amber">Suggested question</span>
            <button
              type="button"
              onClick={() => setAsked(asked === call.nextQuestion ? null : call.nextQuestion)}
              className={`rounded border px-2 py-0.5 text-xs ${
                asked === call.nextQuestion ? "border-ok text-ok" : "border-line text-muted hover:text-ink"
              }`}
            >
              Asked ✓
            </button>
          </div>
          <p data-testid="question-native" className="text-xl leading-snug">
            {q.native}
          </p>
          <p data-testid="question-roman" className="mt-1 text-sm text-muted">
            {q.roman}
          </p>
          <p data-testid="question-en" className="text-sm text-muted">
            {q.en}
          </p>
        </div>
      )}

      {c >= 80 && (
        <div data-testid="readback-card" className="turn-in rounded-xl border border-ok/60 bg-bg/60 p-4">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs uppercase tracking-wide text-ok">Read back to caller</span>
            {callerConfirmed && (
              <span data-testid="caller-confirmed" className="turn-in rounded-full bg-ok px-2.5 py-0.5 text-xs font-bold text-bg">
                Caller confirmed ✓
              </span>
            )}
          </div>
          <p className="text-lg leading-snug">{scenario.readback.native}</p>
          <p className="mt-1 text-sm text-muted">{scenario.readback.en}</p>
        </div>
      )}

      <div className="mt-auto flex flex-col gap-2">
        {dispatched ? (
          <>
            <div data-testid="dispatched-banner" className="rounded-lg bg-ok/15 p-3 text-center font-bold text-ok">
              Ambulance dispatched
            </div>
            <button
              type="button"
              data-testid="open-driver"
              onClick={onDriver}
              className="rounded-lg border border-ok px-4 py-2 font-semibold text-ok hover:bg-ok/10"
            >
              Open driver view <kbd className="ml-1 text-xs opacity-70">V</kbd>
            </button>
          </>
        ) : (
          <span title={canDispatch ? "Confirm the pin and dispatch" : "Needs 80% confidence"} className="block">
            <button
              type="button"
              data-testid="dispatch-button"
              disabled={!canDispatch}
              onClick={onDispatch}
              className="w-full rounded-lg bg-ok px-4 py-3 text-lg font-bold text-bg transition-opacity duration-300 hover:opacity-90 disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
            >
              Confirm &amp; Dispatch <kbd className="ml-1 text-xs opacity-70">D</kbd>
            </button>
          </span>
        )}
      </div>
    </>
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

  const tile = "rounded-xl border border-line bg-panel px-4 py-3";
  return (
    <div className="grid grid-cols-4 gap-3" data-testid="metrics-bar">
      <div className={tile} data-testid="metric-time-to-pin">
        <div className="text-xs uppercase tracking-wide text-muted">Time to pin</div>
        <div className="text-2xl font-bold tabular-nums">{timeToPin}</div>
      </div>
      <div className={tile} data-testid="metric-questions">
        <div className="text-xs uppercase tracking-wide text-muted">Questions asked</div>
        <div className="text-2xl font-bold tabular-nums">{call.questionsAsked}</div>
      </div>
      <div className={tile} data-testid="metric-confidence">
        <div className="text-xs uppercase tracking-wide text-muted">Confidence</div>
        <div className="text-2xl font-bold tabular-nums">{call.confidence}%</div>
      </div>
      <div className={`${tile} ${scenario.callerGps ? "border-alert/40" : ""}`} data-testid="metric-gps-error">
        <div className="text-xs uppercase tracking-wide text-muted">GPS error</div>
        <div data-testid="gps-error" className={`text-lg font-semibold leading-snug ${scenario.callerGps ? "text-alert" : "text-ink"}`}>
          {gps}
        </div>
      </div>
    </div>
  );
}
