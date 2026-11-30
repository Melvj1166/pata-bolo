import { useEffect, useRef } from "react";
import type { Scenario } from "@pata/core";
import { OFF_SCRIPT } from "../practice";

interface Props {
  scenario: Scenario;
  open: boolean;
  turnsDone: number;
  onClose: () => void;
}

const LINE_LABEL = ["Line 1 · Where", "Line 2 · Which landmark", "Line 3 · Which house", "Confirm · Readback"];

/** Teleprompter of the caller's lines for the user to read aloud. */
export default function PracticeDrawer({ scenario, open, turnsDone, onClose }: Props) {
  const next = Math.min(turnsDone, scenario.turns.length);
  const nextRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (open) nextRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open, next]);
  return (
    <aside
      data-testid="practice-drawer"
      data-open={open}
      aria-hidden={!open}
      aria-label="Practice script"
      className={`practice-drawer absolute inset-y-0 left-0 z-[1100] flex w-[440px] max-w-[48%] min-w-[340px] flex-col bg-panel/95 shadow-2xl shadow-black/50 backdrop-blur-md ${
        open ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-6 opacity-0"
      }`}
    >
      <header className="flex items-center justify-between px-6 pb-3 pt-5">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Practice script</h2>
          <p className="mt-1 text-sm text-muted">You are the caller. Read the highlighted line aloud.</p>
        </div>
        <button type="button" onClick={onClose} className="btn-quiet shrink-0 whitespace-nowrap" tabIndex={open ? 0 : -1}>
          Close <kbd className="kbd">P</kbd>
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <ol className="space-y-1.5">
          {scenario.turns.map((t, i) => {
            const isNext = i === next;
            const done = i < next;
            return (
              <li
                key={i}
                ref={isNext ? nextRef : undefined}
                data-testid="practice-line"
                data-index={i}
                data-next={isNext}
                className={`rounded-xl px-4 py-3 transition-[background-color,opacity] duration-500 ${
                  isNext ? "bg-accent/10 ring-1 ring-accent/50" : done ? "opacity-45" : ""
                }`}
              >
                <div className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.12em]">
                  <span className={isNext ? "text-accent" : "text-muted"}>{LINE_LABEL[i]}</span>
                  {isNext && <span className="text-accent">Read this next</span>}
                  {done && <span className="text-ok">✓</span>}
                </div>
                <p lang={scenario.lang} className={`leading-snug text-ink ${isNext ? "text-[22px]" : "text-lg"}`}>
                  {t.native}
                </p>
                <p className="mt-1 text-sm text-ink/70">{t.roman}</p>
                <p className="text-sm text-muted">{t.en}</p>
              </li>
            );
          })}
        </ol>
        {next >= scenario.turns.length && (
          <p className="mt-3 px-4 text-sm text-ok">Script complete. Confirm &amp; Dispatch when ready.</p>
        )}

        <h3 className="mt-6 px-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Off-script variants</h3>
        <ul className="mt-2 space-y-1.5">
          {OFF_SCRIPT[scenario.id].map((v, i) => (
            <li key={i} data-testid="practice-variant" className="rounded-xl px-4 py-3">
              <div className="mb-1 text-[11px] uppercase tracking-[0.12em] text-muted">
                Instead of line {v.replaces} · {v.note}
              </div>
              <p lang={scenario.lang} className="text-lg leading-snug text-ink">
                {v.native}
              </p>
              <p className="mt-1 text-sm text-ink/70">{v.roman}</p>
              <p className="text-sm text-muted">{v.en}</p>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
