import { useEffect, useRef, useState } from "react";
import type { Scenario } from "@pata/core";
import { MicPermissionError, startRecording } from "../audio/recordWav";
import type { Recording } from "../audio/recordWav";
import { transcribe } from "../api";
import { useStore } from "../store";

const HOLD_MS = 400;

/** Hold to record, or click to start / click again to stop. */
export default function PushToTalk({ scenario, onText }: { scenario: Scenario; onText: (text: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const rec = useRef<Recording | null>(null);
  const downAt = useRef(0);
  const toast = useStore((s) => s.toast);
  const disableLive = useStore((s) => s.disableLive);

  useEffect(() => () => rec.current?.cancel(), []);

  const start = async () => {
    try {
      rec.current = await startRecording();
      setRecording(true);
    } catch (e) {
      rec.current = null;
      toast(
        e instanceof MicPermissionError
          ? "Microphone blocked. Allow microphone access for this site in the address bar, then try again. Typing still works."
          : "Could not start recording. Typing still works.",
        "warn",
      );
    }
  };

  const stop = async () => {
    const r = rec.current;
    rec.current = null;
    setRecording(false);
    if (!r) return;
    setBusy(true);
    try {
      const b64 = await r.stop();
      const text = await transcribe(b64, scenario.lang, scenario.id);
      if (text.trim()) onText(text);
      else toast("Didn't catch that. Ask the caller to repeat slowly.");
    } catch {
      toast("Live transcription unavailable, switched to Demo Mode", "warn");
      disableLive();
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      data-testid="ptt-button"
      disabled={busy}
      onPointerDown={() => {
        downAt.current = Date.now();
        if (recording) void stop();
        else void start();
      }}
      onPointerUp={() => {
        if (recording && Date.now() - downAt.current > HOLD_MS) void stop();
      }}
      className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2 font-semibold transition-colors duration-300 ${
        recording ? "border-alert bg-alert/15 text-alert" : "border-line bg-bg text-ink hover:border-accent"
      } disabled:opacity-50`}
    >
      {recording && <span data-testid="recording-dot" className="rec-dot h-3 w-3 rounded-full bg-alert" />}
      {busy ? "Transcribing…" : recording ? "Recording… release or click to send" : "Push to talk (Wispr Flow)"}
    </button>
  );
}
