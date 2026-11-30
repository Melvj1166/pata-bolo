import { useCallback, useEffect, useRef, useState } from "react";
import type { Scenario } from "@pata/core";
import { MicPermissionError, startRecording } from "../audio/recordWav";
import type { Recording } from "../audio/recordWav";
import { transcribe } from "../api";
import { useStore } from "../store";
import type { SubmitFn, VoiceEngine, VoiceState } from "./types";

/** Wispr Flow push-to-talk: record 16 kHz WAV in the browser, transcribe on the server. */
export function useWisprPTT(scenario: Scenario, onSubmit: SubmitFn): VoiceEngine {
  const [state, setState] = useState<VoiceState>("idle");
  const rec = useRef<Recording | null>(null);
  const toast = useStore((s) => s.toast);
  const disableLive = useStore((s) => s.disableLive);
  const submitRef = useRef(onSubmit);
  submitRef.current = onSubmit;

  const start = useCallback(async () => {
    if (rec.current) return;
    setState("listening");
    try {
      rec.current = await startRecording();
    } catch (e) {
      rec.current = null;
      setState("idle");
      toast(
        e instanceof MicPermissionError
          ? "Microphone blocked. Allow microphone access for this site in the address bar, then try again. Typing still works."
          : "Could not start recording. Typing still works.",
        "warn",
      );
    }
  }, [toast]);

  const stop = useCallback(async () => {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    setState("processing");
    try {
      const b64 = await r.stop();
      const text = await transcribe(b64, scenario.lang, scenario.id);
      if (text.trim()) await submitRef.current(text);
      else toast("Didn't catch that. Ask the caller to repeat slowly.");
    } catch {
      toast("Live transcription unavailable, switched to Demo Mode", "warn");
      disableLive();
    } finally {
      setState("idle");
    }
  }, [scenario.lang, scenario.id, toast, disableLive]);

  const cancel = useCallback(() => {
    rec.current?.cancel();
    rec.current = null;
    setState("idle");
  }, []);

  useEffect(() => () => rec.current?.cancel(), []);

  return {
    supported: true,
    state,
    interim: "",
    start: () => void start(),
    stop: () => void stop(),
    cancel,
  };
}
