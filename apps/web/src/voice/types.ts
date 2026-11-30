import type { MutableRefObject } from "react";

export type VoiceState = "idle" | "listening" | "processing";

/** Recogniser lifecycle ticks for the live diagnostics row. */
export interface VoiceDiag {
  /** audiostart: the recogniser opened the mic. */
  mic: boolean;
  /** soundstart: some sound reached the recogniser. */
  sound: boolean;
  /** speechstart: the recogniser thinks it is hearing speech. */
  speech: boolean;
  /** First non-empty result arrived. */
  words: boolean;
}

/** Common shape for the browser (Web Speech API) and Wispr Flow voice engines. */
export interface VoiceEngine {
  supported: boolean;
  state: VoiceState;
  /** Words heard so far in this turn (live captions). */
  interim: string;
  start: () => void;
  /** Stop listening and submit what was heard. */
  stop: () => void;
  /** Stop listening and discard (reset, unmount). */
  cancel: () => void;
  /** Browser engine only: lifecycle ticks for this turn. */
  diag?: VoiceDiag;
  /** Browser engine only: 0..1 mic level, updated every animation frame (read it, do not render from it). */
  level?: MutableRefObject<number>;
  /** Browser engine only: why the level meter is unavailable (permission etc.). */
  levelError?: string | null;
  /** Browser engine only: actionable hint when nothing is being transcribed. */
  hint?: string | null;
}

export type SubmitFn = (text: string) => Promise<void> | void;
