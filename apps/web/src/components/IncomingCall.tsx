import type { Scenario } from "@pata/core";
import { CALLER_LINE, LANG_LABEL, SPEECH_LANG } from "../labels";

function PhoneGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" />
    </svg>
  );
}

/** Ringing state before the call-taker answers. */
export default function IncomingCall({
  scenario,
  onAnswer,
  voiceSupported,
}: {
  scenario: Scenario;
  onAnswer: () => void;
  voiceSupported: boolean;
}) {
  return (
    <div data-testid="incoming-call" className="incoming-bg grid h-full place-items-center px-6">
      <div className="flex w-full max-w-[560px] flex-col items-center text-center">
        <div className="ring-stack relative mb-10 grid h-40 w-40 place-items-center">
          <span className="ring-wave" />
          <span className="ring-wave ring-wave-2" />
          <span className="ring-wave ring-wave-3" />
          <span className="ring-core relative grid h-24 w-24 place-items-center rounded-full bg-ok/15 text-ok ring-1 ring-ok/40">
            <PhoneGlyph className="h-10 w-10" />
          </span>
        </div>

        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-ok">Incoming emergency call · 108</p>
        <p data-testid="caller-line" className="mt-3 text-[34px] font-semibold tabular-nums tracking-wide text-ink">
          {CALLER_LINE[scenario.id]}
        </p>
        <p className="mt-2 max-w-md text-muted">{scenario.callerStory}</p>

        <dl className="mt-8 grid w-full grid-cols-2 gap-px overflow-hidden rounded-xl bg-line/60 text-left">
          <div className="bg-panel px-5 py-4">
            <dt className="text-xs uppercase tracking-[0.12em] text-muted">Caller language</dt>
            <dd data-testid="incoming-language" className="mt-1 text-lg font-semibold">
              {LANG_LABEL[scenario.lang]}
            </dd>
          </div>
          <div className="bg-panel px-5 py-4">
            <dt className="text-xs uppercase tracking-[0.12em] text-muted">Caller GPS</dt>
            <dd data-testid="incoming-gps" className={`mt-1 text-lg font-semibold ${scenario.callerGps ? "text-alert" : "text-amber"}`}>
              {scenario.callerGps ? scenario.callerGpsLabel : "None (feature phone)"}
            </dd>
          </div>
        </dl>

        <button
          type="button"
          data-testid="answer-call"
          onClick={onAnswer}
          autoFocus
          className="mt-10 flex items-center gap-3 rounded-full bg-ok px-10 py-4 text-lg font-bold text-bg shadow-[0_10px_40px_-10px_rgba(34,197,94,0.8)] outline-none transition-transform duration-300 hover:scale-[1.03] focus-visible:ring-4 focus-visible:ring-ok/40"
        >
          <PhoneGlyph className="h-5 w-5" />
          Answer
          <kbd className="ml-1 rounded bg-bg/15 px-1.5 py-0.5 text-xs font-semibold">Space</kbd>
        </button>

        <p className="mt-6 text-sm text-muted">
          {voiceSupported ? (
            <>
              After answering, press <kbd className="kbd">Space</kbd> and read the caller's line aloud ({SPEECH_LANG[scenario.lang]}).
              Press <kbd className="kbd">P</kbd> for the practice script.
            </>
          ) : (
            <span className="text-amber">Voice needs Chrome/Edge; use typing. Press N for the scripted caller line.</span>
          )}
        </p>
      </div>
    </div>
  );
}
