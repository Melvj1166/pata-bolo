import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";
import type { VoiceDiag, VoiceEngine } from "../voice/types";

export type EngineName = "browser" | "wispr";

/** Recognition language override: "scenario" follows the scenario's language. */
export type RecogLang = "scenario" | "en-IN" | "hi-IN" | "ta-IN" | "ml-IN";

export const RECOG_OPTIONS: { value: RecogLang; label: string }[] = [
  { value: "scenario", label: "Scenario language" },
  { value: "en-IN", label: "English (India) en-IN" },
  { value: "hi-IN", label: "Hindi hi-IN" },
  { value: "ta-IN", label: "Tamil ta-IN" },
  { value: "ml-IN", label: "Malayalam ml-IN" },
];

/** Live mic level bar; animates from a ref so the console does not re-render every frame. */
function LevelMeter({ level, active, error }: { level?: MutableRefObject<number>; active: boolean; error?: string | null }) {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!active || !level) {
      if (bar.current) bar.current.style.transform = "scaleX(0)";
      return;
    }
    let raf = 0;
    let shown = 0;
    const loop = () => {
      // Fast attack, slow release so short syllables stay visible.
      shown = Math.max(level.current, shown * 0.9);
      if (bar.current) bar.current.style.transform = `scaleX(${shown.toFixed(3)})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, level]);
  return (
    <span
      data-testid="voice-level"
      data-error={error ? "true" : "false"}
      title={error ?? "Mic input level"}
      aria-label={error ?? "Mic input level"}
      className={`relative h-1.5 w-20 shrink-0 overflow-hidden rounded-full ${error ? "bg-amber/25" : "bg-line"}`}
    >
      <span ref={bar} className="absolute inset-0 origin-left rounded-full bg-ok" style={{ transform: "scaleX(0)" }} />
    </span>
  );
}

const DIAG_STEPS: { key: keyof VoiceDiag; id: string; label: string }[] = [
  { key: "mic", id: "diag-mic", label: "Mic open" },
  { key: "sound", id: "diag-sound", label: "Sound heard" },
  { key: "speech", id: "diag-speech", label: "Speech detected" },
  { key: "words", id: "diag-words", label: "Words received" },
];

const HOLD_MS = 400;

function MicGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
    </svg>
  );
}

function StopGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <rect x="7" y="7" width="10" height="10" rx="2" />
    </svg>
  );
}

/** Big round mic. Click to start / click to stop; or hold and release (push-to-talk). */
export function MicButton({ engine, disabled }: { engine: VoiceEngine; disabled?: boolean }) {
  const downAt = useRef(0);
  const { state } = engine;
  const off = disabled || !engine.supported;
  const label =
    state === "listening" ? "Stop listening and send" : state === "processing" ? "Understanding" : "Start listening to the caller";
  return (
    <button
      type="button"
      data-testid="mic-button"
      data-state={state}
      aria-label={label}
      aria-pressed={state === "listening"}
      disabled={off || state === "processing"}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        downAt.current = Date.now();
        if (state === "listening") engine.stop();
        else if (state === "idle") engine.start();
      }}
      onPointerUp={() => {
        if (state === "listening" && Date.now() - downAt.current > HOLD_MS) engine.stop();
      }}
      onKeyDown={(e) => {
        // Space is handled globally; Enter activates the button for keyboard users.
        if (e.key === " ") e.preventDefault();
        if (e.key === "Enter") {
          e.preventDefault();
          if (state === "listening") engine.stop();
          else if (state === "idle") engine.start();
        }
      }}
      className={`mic relative grid h-[84px] w-[84px] shrink-0 place-items-center rounded-full text-white outline-none transition-[background-color,transform,box-shadow] duration-300 focus-visible:ring-4 focus-visible:ring-accent/40 ${
        off
          ? "cursor-not-allowed bg-line text-muted"
          : state === "listening"
            ? "mic-live bg-alert shadow-[0_0_0_6px_rgba(239,68,68,0.18)]"
            : state === "processing"
              ? "bg-accent/70"
              : "bg-accent shadow-[0_8px_28px_-8px_rgba(59,130,246,0.7)] hover:scale-[1.04]"
      }`}
    >
      {state === "processing" ? (
        <span className="mic-spin h-8 w-8 rounded-full border-[3px] border-white/30 border-t-white" />
      ) : state === "listening" ? (
        <StopGlyph className="h-8 w-8" />
      ) : (
        <MicGlyph className="h-9 w-9" />
      )}
    </button>
  );
}

interface DockProps {
  engine: VoiceEngine;
  engineName: EngineName;
  onEngineChange: (e: EngineName) => void;
  wisprAvailable: boolean;
  langCode: string;
  langName: string;
  draft: string;
  setDraft: (v: string) => void;
  typing: boolean;
  onSubmitDraft: () => void;
  lastHeard: string;
  recogLang: RecogLang;
  scenarioLangCode: string;
  onRecogLangChange: (v: RecogLang) => void;
  onVoiceTest: () => void;
}

/** Voice-first input: mic, live "Hearing…" captions, and a secondary type/dictate box. */
export default function VoiceDock(p: DockProps) {
  const { engine } = p;
  const listening = engine.state === "listening";
  const processing = engine.state === "processing";
  const wispr = p.engineName === "wispr";

  let status: string;
  if (!engine.supported) status = "Voice unavailable in this browser";
  else if (listening) status = wispr ? "Recording · release or tap to send" : `Listening · ${p.langName} (${p.langCode})`;
  else if (processing) status = "Understanding…";
  else status = "Ready · press Space or tap the mic, then read the caller's line";

  return (
    <section data-testid="voice-dock" className="flex items-center gap-6 rounded-xl border border-line/70 bg-panel px-6 py-4">
      <MicButton engine={engine} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-4">
          <span
            data-testid="voice-status"
            className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] ${listening ? "text-alert" : "text-muted"}`}
          >
            {listening && <span className="rec-dot h-2 w-2 rounded-full bg-alert" />}
            {status}
          </span>
          <div className="flex items-center gap-2">
          {!wispr && engine.supported && (
            <label className="flex items-center gap-1.5 text-xs text-muted" title="English (India) transcribes Hinglish / romanised speech in Latin letters, which the lexicon handles well.">
              Recognition
              <select
                data-testid="recog-lang"
                value={p.recogLang}
                disabled={listening || processing}
                onChange={(e) => {
                  p.onRecogLangChange(e.target.value as RecogLang);
                  e.currentTarget.blur(); // keep Space as the mic shortcut
                }}
                className="rounded-md border border-line bg-bg px-1.5 py-1 text-xs text-ink outline-none focus:border-accent/70"
              >
                {RECOG_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.value === "scenario" ? `${o.label} (${p.scenarioLangCode})` : o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {p.wisprAvailable && (
            <div role="radiogroup" aria-label="Voice engine" className="flex rounded-lg bg-bg p-0.5 text-xs">
              {(["browser", "wispr"] as const).map((e) => (
                <button
                  key={e}
                  type="button"
                  role="radio"
                  aria-checked={p.engineName === e}
                  data-testid={`engine-${e}`}
                  disabled={listening || processing}
                  onClick={() => p.onEngineChange(e)}
                  className={`rounded-md px-2.5 py-1 transition-colors duration-300 ${
                    p.engineName === e ? "bg-line text-ink" : "text-muted hover:text-ink"
                  }`}
                >
                  {e === "browser" ? "Browser" : "Wispr Flow"}
                </button>
              ))}
            </div>
          )}
          </div>
        </div>

        <p data-testid="voice-interim" aria-live="polite" className="mt-1.5 min-h-[34px] truncate text-[22px] leading-snug">
          {!engine.supported ? (
            <span data-testid="voice-unsupported" className="text-amber">
              Voice needs Chrome/Edge; use typing
            </span>
          ) : listening || processing ? (
            <>
              <span className="text-muted">Hearing… </span>
              <span className="text-ink">{engine.interim || (wispr && listening ? "recording" : "")}</span>
              {listening && <span className="caret text-muted" />}
            </>
          ) : p.lastHeard ? (
            <span className="text-muted/80">
              Last heard: <span className="text-ink/80">{p.lastHeard}</span>
            </span>
          ) : (
            <span className="text-muted/60">Caller speech appears here as you speak</span>
          )}
        </p>

        {!wispr && engine.supported && (
          <div className="mt-1 flex items-center gap-3 text-[11px] text-muted">
            <LevelMeter level={engine.level} active={listening} error={listening ? engine.levelError : null} />
            <div data-testid="voice-diag" className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              {DIAG_STEPS.map((d) => {
                const on = !!engine.diag?.[d.key];
                return (
                  <span
                    key={d.key}
                    data-testid={d.id}
                    data-on={on ? "true" : "false"}
                    className={`flex items-center gap-1 transition-colors duration-300 ${on ? "text-ok" : listening ? "text-muted" : "text-muted/50"}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`grid h-3 w-3 place-items-center rounded-full border text-[8px] leading-none ${
                        on ? "border-ok bg-ok text-bg" : "border-current"
                      }`}
                    >
                      {on ? "✓" : ""}
                    </span>
                    {d.label}
                  </span>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="voice-test-link"
              onClick={p.onVoiceTest}
              disabled={listening || processing}
              className="shrink-0 text-accent/90 underline-offset-2 hover:text-accent hover:underline disabled:opacity-40"
            >
              Test mic &amp; recognition
            </button>
          </div>
        )}
        {!wispr && engine.hint && (
          <p data-testid="voice-hint" role="status" className="mt-1.5 rounded-md border border-amber/40 bg-amber/10 px-2.5 py-1.5 text-xs leading-snug text-amber">
            {engine.hint}
          </p>
        )}
        {!wispr && engine.supported && !engine.hint && !listening && !processing && (
          <p data-testid="recog-help" className="mt-1 text-[11px] text-muted/70">
            Tip: Recognition “English (India)” transcribes Hinglish / romanised speech in Latin letters, which the lexicon handles well.
          </p>
        )}

        <textarea
          data-testid="caller-speech"
          value={p.draft}
          readOnly={p.typing}
          onChange={(e) => p.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              p.onSubmitDraft();
            }
          }}
          aria-label="Type instead"
          placeholder="Type instead (or dictate with Wispr Flow), then press Enter"
          rows={1}
          className={`mt-2 block w-full resize-none rounded-lg border bg-bg/70 px-3 py-2 text-base text-ink outline-none transition-colors duration-300 placeholder:text-muted/60 focus:border-accent/70 ${
            p.typing ? "border-accent/70" : "border-transparent"
          }`}
        />
      </div>
    </section>
  );
}
