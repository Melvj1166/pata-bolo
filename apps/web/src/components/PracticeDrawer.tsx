import { useEffect, useRef } from "react";
import type { Scenario } from "@pata/core";
import { LIVE_PRACTICE, OFF_SCRIPT } from "../practice";
import { LANG_NAME } from "../labels";

interface Props {
  scenario: Scenario;
  open: boolean;
  turnsDone: number;
  onClose: () => void;
}

const LINE_LABEL = ["Line 1 · Where", "Line 2 · Which landmark", "Line 3 · Which house", "Confirm · Readback"];

/** Teleprompter of the caller's lines for the user to read aloud. */
export default function PracticeDrawer({ scenario, open, turnsDone, onClose }: Props) {
  if (scenario.live) return <LivePracticeDrawer scenario={scenario} open={open} turnsDone={turnsDone} onClose={onClose} />;
  return <ScriptedPracticeDrawer scenario={scenario} open={open} turnsDone={turnsDone} onClose={onClose} />;
}

const drawerCls = (open: boolean) =>
  `practice-drawer absolute inset-y-0 left-0 z-[1100] flex w-[440px] max-w-[48%] min-w-[340px] flex-col bg-panel/95 shadow-2xl shadow-black/50 backdrop-blur-md ${
    open ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-6 opacity-0"
  }`;

/** Live mode: real places with good OSM coverage; the caller language's set first. */
function LivePracticeDrawer({ scenario, open, turnsDone, onClose }: Props) {
  const sets = [...LIVE_PRACTICE].sort((a, b) => Number(b.lang === scenario.lang) - Number(a.lang === scenario.lang));
  return (
    <aside data-testid="practice-drawer" data-open={open} aria-hidden={!open} aria-label="Live practice lines" className={drawerCls(open)}>
      <header className="flex items-center justify-between px-6 pb-3 pt-5">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Live practice lines</h2>
          <p className="mt-1 text-sm text-muted">Real places. Start with no place set and read line 1 aloud.</p>
        </div>
        <button type="button" onClick={onClose} className="btn-quiet shrink-0 whitespace-nowrap" tabIndex={open ? 0 : -1}>
          Close <kbd className="kbd">P</kbd>
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-6">
        {sets.map((set) => {
          const current = set.lang === scenario.lang;
          return (
            <section key={set.lang + set.place} data-testid="live-practice-set" data-lang={set.lang}>
              <h3 className={`px-4 text-[11px] font-semibold uppercase tracking-[0.12em] ${current ? "text-accent" : "text-muted"}`}>
                {LANG_NAME[set.lang]} · {set.place}
                {!current && <span className="ml-1 normal-case tracking-normal text-muted/70">(switch caller language)</span>}
              </h3>
              <ol className="mt-1.5 space-y-1">
                {set.lines.map((t, i) => {
                  const isNext = current && i === Math.min(turnsDone, set.lines.length);
                  return (
                    <li
                      key={i}
                      data-testid="live-practice-line"
                      data-next={isNext}
                      className={`rounded-xl px-4 py-2.5 ${isNext ? "bg-accent/10 ring-1 ring-accent/50" : current && i < turnsDone ? "opacity-45" : ""}`}
                    >
                      <p lang={set.lang} className={`leading-snug text-ink ${isNext ? "text-[20px]" : "text-[17px]"}`}>
                        {t.native}
                      </p>
                      {t.roman && <p className="mt-0.5 text-sm text-ink/70">{t.roman}</p>}
                      {t.en && <p className="text-sm text-muted">{t.en}</p>}
                      <p className="mt-1 text-xs text-ok/80">→ {set.expect[i]}</p>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </aside>
  );
}

function ScriptedPracticeDrawer({ scenario, open, turnsDone, onClose }: Props) {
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
      className={drawerCls(open)}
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
