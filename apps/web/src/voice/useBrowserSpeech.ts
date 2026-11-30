import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import type { SubmitFn, VoiceDiag, VoiceEngine, VoiceState } from "./types";

/** Silence after the last recognised word that ends the caller's turn. */
export const SILENCE_MS = 1500;
/** Safety cap on one turn so a stuck session cannot keep the mic open. */
const MAX_TURN_MS = 25_000;
/** If the recogniser never fires `end` after stop(), submit anyway. */
const END_FALLBACK_MS = 1200;
/** No soundstart this long after listening began: the mic is probably wrong. */
const NO_SOUND_MS = 4000;
/** Speech ended but no words this long afterwards: the recogniser returned nothing. */
const NO_WORDS_AFTER_SPEECH_MS = 5000;
/** Never leave a blank "Hearing…" longer than this without a hint. */
const BLANK_MAX_MS = 8000;
const HINT_TOAST_MS = 9000;

// Minimal Web Speech API typings (not in lib.dom for TS 5.6).
interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: RecognitionAlternative;
}
export interface RecognitionEvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; [index: number]: RecognitionResult };
}
interface RecognitionErrorEvent {
  readonly error: string;
  readonly message?: string;
}
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart?: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onsoundstart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onsoundend?: (() => void) | null;
  onaudioend?: (() => void) | null;
  onnomatch?: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => Recognition;

export function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERROR_TOAST: Record<string, string> = {
  "not-allowed": "Microphone blocked. Allow microphone access for this site in the address bar, then press Space again. Typing still works.",
  "service-not-allowed": "Speech recognition is blocked in this browser. Use Chrome or Edge, or type instead.",
  "no-speech": "No speech heard. Press Space and read the caller's line again.",
  "audio-capture": "No microphone found. Plug one in, or type instead.",
  network: "Speech service unreachable (network). Type instead, or press N for the scripted line.",
  "language-not-supported": "This language is not supported by the browser's recogniser. Type instead.",
};

const RECOG_NAME: Record<string, string> = {
  "hi-IN": "Hindi",
  "ta-IN": "Tamil",
  "ml-IN": "Malayalam",
  "en-IN": "English (India)",
};

export const NO_SOUND_HINT =
  "Mic is open but no sound is arriving. Check the input device in macOS Sound settings / Chrome mic selector (chrome://settings/content/microphone).";

export function noWordsHint(lang: string): string {
  const name = RECOG_NAME[lang] ?? lang;
  return lang === "en-IN"
    ? `Chrome heard you but its ${name} recogniser returned nothing. Type the caller's words, or use Wispr Flow.`
    : `Chrome heard you but its ${name} recogniser returned nothing. Try Recognition language: English (India), or type / use Wispr Flow.`;
}

const NO_DIAG: VoiceDiag = { mic: false, sound: false, speech: false, words: false };

interface Meter {
  stream: MediaStream;
  ctx: AudioContext;
  raf: number;
}

/**
 * Browser speech recognition (Chrome/Edge). One activation = one caller turn:
 * live interim captions, auto-finalised after SILENCE_MS of silence or on stop().
 * Self-diagnosing: lifecycle ticks, a mic level meter, and hints instead of a silent blank.
 * If a continuous session ends with no words and no error, it retries once with continuous=false.
 */
export function useBrowserSpeech(lang: string, onSubmit: SubmitFn): VoiceEngine {
  const [Ctor] = useState(getRecognitionCtor);
  const [state, setState] = useState<VoiceState>("idle");
  const [interim, setInterim] = useState("");
  const [diag, setDiagState] = useState<VoiceDiag>(NO_DIAG);
  const [hint, setHintState] = useState<string | null>(null);
  const [levelError, setLevelError] = useState<string | null>(null);
  const toast = useStore((s) => s.toast);

  const rec = useRef<Recognition | null>(null);
  const heard = useRef("");
  const done = useRef(true);
  const stopping = useRef(false);
  const timers = useRef<number[]>([]);
  const silence = useRef<number | null>(null);
  const afterSpeech = useRef<number | null>(null);
  const diagRef = useRef<VoiceDiag>(NO_DIAG);
  const hintRef = useRef<string | null>(null);
  const errored = useRef(false);
  const level = useRef(0);
  const meter = useRef<Meter | null>(null);
  const meterToken = useRef(0);
  const submitRef = useRef(onSubmit);
  submitRef.current = onSubmit;

  const tick = useCallback((k: keyof VoiceDiag) => {
    if (diagRef.current[k]) return;
    diagRef.current = { ...diagRef.current, [k]: true };
    setDiagState(diagRef.current);
  }, []);

  /** Show a hint inline and (once per turn) as a toast. */
  const showHint = useCallback(
    (text: string) => {
      if (hintRef.current === text) return;
      const first = hintRef.current === null;
      hintRef.current = text;
      setHintState(text);
      if (first) toast(text, "warn", HINT_TOAST_MS);
    },
    [toast],
  );

  const hintForNoWords = useCallback(
    () => (diagRef.current.sound || diagRef.current.speech ? noWordsHint(lang) : NO_SOUND_HINT),
    [lang],
  );

  const clearTimers = () => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current = [];
    if (silence.current !== null) clearTimeout(silence.current);
    silence.current = null;
    if (afterSpeech.current !== null) clearTimeout(afterSpeech.current);
    afterSpeech.current = null;
  };

  const stopMeter = () => {
    meterToken.current += 1;
    const m = meter.current;
    meter.current = null;
    level.current = 0;
    if (!m) return;
    cancelAnimationFrame(m.raf);
    m.stream.getTracks().forEach((t) => t.stop());
    void m.ctx.close().catch(() => undefined);
  };

  /** Level meter on a separate getUserMedia stream; failures never affect recognition. */
  const startMeter = () => {
    const token = ++meterToken.current;
    setLevelError(null);
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    const AC = typeof window !== "undefined" ? window.AudioContext : undefined;
    if (!md?.getUserMedia || !AC) {
      setLevelError("Level meter unavailable in this browser");
      return;
    }
    md.getUserMedia({ audio: true })
      .then((stream) => {
        if (token !== meterToken.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const ctx = new AC();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        const m: Meter = { stream, ctx, raf: 0 };
        const loop = () => {
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          level.current = Math.min(1, Math.sqrt(sum / buf.length) * 5);
          m.raf = requestAnimationFrame(loop);
        };
        m.raf = requestAnimationFrame(loop);
        meter.current = m;
      })
      .catch((err: unknown) => {
        if (token !== meterToken.current) return;
        const name = err instanceof DOMException ? err.name : "";
        setLevelError(
          name === "NotAllowedError"
            ? "Level meter blocked: microphone permission denied"
            : name === "NotFoundError"
              ? "Level meter: no microphone found"
              : "Level meter unavailable",
        );
      });
  };

  const detach = (r: Recognition) => {
    r.onresult = null;
    r.onerror = null;
    r.onend = null;
    r.onaudiostart = null;
    r.onsoundstart = null;
    r.onspeechstart = null;
    r.onspeechend = null;
    r.onsoundend = null;
    r.onaudioend = null;
  };

  /** End the session exactly once; optionally submit the words heard. */
  const finish = useCallback(async (submit: boolean) => {
    if (done.current) return;
    done.current = true;
    clearTimers();
    stopMeter();
    const r = rec.current;
    rec.current = null;
    if (r) {
      detach(r);
      try {
        r.abort();
      } catch {
        // already stopped
      }
    }
    const text = heard.current.trim();
    heard.current = "";
    if (submit && text) {
      setState("processing");
      try {
        await submitRef.current(text);
      } catch {
        // submit path has its own fallbacks
      }
    }
    setInterim("");
    setState("idle");
  }, []);

  /** Ask the recogniser to flush its final result, then submit on `end`. */
  const requestStop = useCallback(() => {
    const r = rec.current;
    if (!r || done.current || stopping.current) return;
    stopping.current = true;
    setState("processing");
    if (silence.current !== null) clearTimeout(silence.current);
    silence.current = null;
    try {
      r.stop();
    } catch {
      void finish(true);
      return;
    }
    timers.current.push(
      window.setTimeout(() => {
        if (!heard.current && diagRef.current.speech) showHint(noWordsHint(lang));
        void finish(true);
      }, END_FALLBACK_MS),
    );
  }, [finish, showHint, lang]);

  /** Create and start one recogniser; returns false if it could not start. */
  const launch = useCallback(
    (continuous: boolean): boolean => {
      if (!Ctor) return false;
      let r: Recognition;
      try {
        r = new Ctor();
      } catch {
        return false;
      }
      r.lang = lang;
      r.continuous = continuous;
      r.interimResults = true;
      r.maxAlternatives = 1;
      r.onaudiostart = () => tick("mic");
      r.onsoundstart = () => {
        tick("mic");
        tick("sound");
      };
      r.onspeechstart = () => {
        tick("mic");
        tick("sound");
        tick("speech");
      };
      r.onspeechend = () => {
        if (afterSpeech.current !== null) clearTimeout(afterSpeech.current);
        afterSpeech.current = window.setTimeout(() => {
          if (!done.current && !heard.current) showHint(noWordsHint(lang));
        }, NO_WORDS_AFTER_SPEECH_MS);
      };
      r.onresult = (e) => {
        let text = "";
        for (let i = 0; i < e.results.length; i++) text += ` ${e.results[i][0]?.transcript ?? ""}`;
        heard.current = text.replace(/\s+/g, " ").trim();
        setInterim(heard.current);
        if (heard.current) {
          tick("words");
          if (hintRef.current) {
            hintRef.current = null;
            setHintState(null);
          }
        }
        if (stopping.current) return;
        if (silence.current !== null) clearTimeout(silence.current);
        silence.current = window.setTimeout(requestStop, SILENCE_MS);
      };
      r.onerror = (e) => {
        if (e.error === "aborted") return;
        errored.current = true;
        toast(ERROR_TOAST[e.error] ?? "Voice input stopped. Press Space to try again, or type instead.", "warn");
        // Keep any words already heard for no-speech/network; drop them on permission errors.
        void finish(e.error !== "not-allowed" && e.error !== "service-not-allowed");
      };
      r.onend = () => {
        if (done.current) return;
        if (!heard.current && !errored.current) {
          if (!stopping.current && continuous) {
            // Some Chrome language packs return nothing in continuous mode: retry once, one-shot.
            detach(r);
            rec.current = null;
            if (launch(false)) return;
          }
          if (!stopping.current || diagRef.current.speech) showHint(hintForNoWords());
        }
        void finish(true);
      };
      rec.current = r;
      try {
        r.start();
      } catch {
        rec.current = null;
        return false;
      }
      return true;
    },
    [Ctor, lang, tick, showHint, hintForNoWords, requestStop, toast, finish],
  );

  const start = useCallback(() => {
    if (!Ctor) {
      toast("Voice needs Chrome or Edge. Type the caller's words instead.", "warn");
      return;
    }
    if (!done.current) return;
    heard.current = "";
    done.current = false;
    stopping.current = false;
    errored.current = false;
    diagRef.current = NO_DIAG;
    hintRef.current = null;
    setDiagState(NO_DIAG);
    setHintState(null);
    setInterim("");
    setState("listening");
    if (!launch(true)) {
      done.current = true;
      setState("idle");
      toast("Could not start speech recognition. Typing still works.", "warn");
      return;
    }
    startMeter();
    timers.current.push(window.setTimeout(requestStop, MAX_TURN_MS));
    timers.current.push(
      window.setTimeout(() => {
        if (!done.current && !diagRef.current.sound && !heard.current) showHint(NO_SOUND_HINT);
      }, NO_SOUND_MS),
    );
    timers.current.push(
      window.setTimeout(() => {
        if (!done.current && !heard.current && hintRef.current === null) showHint(hintForNoWords());
      }, BLANK_MAX_MS),
    );
  },[Ctor, toast, launch, requestStop, showHint, hintForNoWords]);

  const cancel = useCallback(() => {
    heard.current = "";
    void finish(false);
  }, [finish]);

  useEffect(() => () => cancel(), [cancel]);

  return {
    supported: Ctor !== null,
    state,
    interim,
    start,
    stop: requestStop,
    cancel,
    diag,
    level,
    levelError,
    hint,
  };
}
