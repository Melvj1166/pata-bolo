import { useCallback, useEffect, useRef, useState } from "react";
import { getRecognitionCtor } from "../voice/useBrowserSpeech";
import type { Recognition } from "../voice/useBrowserSpeech";

const TEST_MS = 6000;

interface Props {
  lang: string;
  onClose: () => void;
}

/** Raw 6 s SpeechRecognition session that prints every event, for copy/paste to the developer. */
export default function VoiceTest({ lang, onClose }: Props) {
  const [log, setLog] = useState<string[]>([]);
  const [transcript, setTranscript] = useState("");
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const timer = useRef<number | null>(null);

  const halt = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    const r = rec.current;
    rec.current = null;
    if (r) {
      try {
        r.abort();
      } catch {
        // already stopped
      }
    }
  }, []);

  const run = useCallback(() => {
    halt();
    const t0 = performance.now();
    const lines: string[] = [];
    const add = (s: string) => {
      lines.push(`${((performance.now() - t0) / 1000).toFixed(2)}s  ${s}`);
      setLog([...lines]);
    };
    setTranscript("");
    setCopied(false);
    add(`lang=${lang} continuous=true interimResults=true`);
    add(`ua=${navigator.userAgent}`);
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      add("SpeechRecognition NOT available in this browser");
      return;
    }
    let r: Recognition;
    try {
      r = new Ctor();
    } catch (err) {
      add(`constructor threw: ${String(err)}`);
      return;
    }
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onstart = () => add("start");
    r.onaudiostart = () => add("audiostart (mic open)");
    r.onsoundstart = () => add("soundstart (sound heard)");
    r.onspeechstart = () => add("speechstart (speech detected)");
    r.onspeechend = () => add("speechend");
    r.onsoundend = () => add("soundend");
    r.onaudioend = () => add("audioend");
    r.onnomatch = () => add("nomatch");
    r.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += ` ${e.results[i][0]?.transcript ?? ""}`;
      text = text.replace(/\s+/g, " ").trim();
      const last = e.results[e.results.length - 1];
      add(`result #${e.resultIndex} ${last?.isFinal ? "final" : "interim"}: "${text}"`);
      setTranscript(text);
    };
    r.onerror = (e) => add(`error: ${e.error}${e.message ? ` (${e.message})` : ""}`);
    r.onend = () => {
      add("end");
      if (rec.current === r) rec.current = null;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      setRunning(false);
    };
    rec.current = r;
    setRunning(true);
    try {
      r.start();
      add("start() called");
    } catch (err) {
      add(`start() threw: ${String(err)}`);
      rec.current = null;
      setRunning(false);
      return;
    }
    timer.current = window.setTimeout(() => {
      add("6 s elapsed: stop()");
      try {
        r.stop();
      } catch {
        // already stopped
      }
    }, TEST_MS);
  }, [lang, halt]);

  useEffect(() => {
    run();
    return halt;
  }, [run, halt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const text = [...log, "", `transcript: ${transcript || "(none)"}`].join("\n");

  return (
    <div
      role="dialog"
      aria-label="Voice test"
      data-testid="voice-test-panel"
      data-running={running}
      className="toast-in fixed bottom-6 left-1/2 z-[1800] w-[min(680px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-line bg-panel p-4 shadow-2xl shadow-black/50"
    >
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Test mic &amp; recognition</h2>
          <p className="text-xs text-muted">
            {running ? `Speak now · ${lang} · 6 s raw session` : `Done · ${lang}. Copy the log and send it to the developer.`}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-quiet" disabled={running} onClick={run} data-testid="voice-test-run">
            Run again
          </button>
          <button
            type="button"
            className="btn-quiet"
            data-testid="voice-test-copy"
            onClick={() => {
              void navigator.clipboard?.writeText(text).then(
                () => setCopied(true),
                () => setCopied(false),
              );
            }}
          >
            {copied ? "Copied" : "Copy log"}
          </button>
          <button type="button" className="btn-quiet" onClick={onClose} aria-label="Close voice test" data-testid="voice-test-close">
            Close
          </button>
        </div>
      </div>
      <pre
        data-testid="voice-test-log"
        className="mt-3 max-h-56 select-text overflow-auto whitespace-pre-wrap break-words rounded-lg bg-bg/80 p-3 font-mono text-[11px] leading-relaxed text-ink/90"
      >
        {text}
      </pre>
    </div>
  );
}
