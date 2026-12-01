import { useEffect, useRef, useState } from "react";

interface Props {
  canPlay: boolean;
  onPlayNext: () => void;
  showNative: boolean;
  onShowNative: (v: boolean) => void;
  onReset: () => void;
  onVoiceTest: () => void;
  /** Live mode: "Reset call (keep place)". */
  resetLabel?: string;
  /** Live mode: start a new live call (clears the place too). */
  onNewPlace?: () => void;
}

/** Small popover holding the scripted-demo controls, out of the way of the live call. */
export default function DemoTools({ canPlay, onPlayNext, showNative, onShowNative, onReset, onVoiceTest, resetLabel, onNewPlace }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item =
    "flex w-full items-center justify-between gap-6 rounded-lg px-3 py-2 text-left text-sm text-ink transition-colors duration-200 hover:bg-line/70 disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        data-testid="demo-tools-button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
        className={`btn-quiet ${open ? "bg-line text-ink" : ""}`}
      >
        Demo tools
        <svg viewBox="0 0 20 20" aria-hidden="true" className={`h-4 w-4 transition-transform duration-300 ${open ? "rotate-180" : ""}`} fill="currentColor">
          <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4z" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          data-testid="demo-tools-menu"
          className="toast-in absolute right-0 top-[calc(100%+6px)] z-[1500] w-72 rounded-xl border border-line bg-panel p-1.5 shadow-2xl shadow-black/50"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="play-next"
            disabled={!canPlay}
            onClick={() => {
              setOpen(false);
              onPlayNext();
            }}
            className={item}
          >
            Play next caller line <kbd className="kbd">N</kbd>
          </button>
          <label role="menuitemcheckbox" aria-checked={showNative} className={`${item} cursor-pointer`}>
            Show native script
            <input
              type="checkbox"
              data-testid="toggle-native"
              checked={showNative}
              onChange={(e) => onShowNative(e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
          </label>
          <button
            type="button"
            role="menuitem"
            data-testid="voice-test-open"
            onClick={() => {
              setOpen(false);
              onVoiceTest();
            }}
            className={item}
          >
            Test mic &amp; recognition
          </button>
          <div className="my-1 h-px bg-line" />
          <button
            type="button"
            role="menuitem"
            data-testid="reset-call"
            onClick={() => {
              setOpen(false);
              onReset();
            }}
            className={item}
          >
            {resetLabel ?? "Reset call"} <kbd className="kbd">R</kbd>
          </button>
          {onNewPlace && (
            <button
              type="button"
              role="menuitem"
              data-testid="new-live-call"
              onClick={() => {
                setOpen(false);
                onNewPlace();
              }}
              className={item}
            >
              New place (new live call)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
