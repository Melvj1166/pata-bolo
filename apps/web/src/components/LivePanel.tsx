import { useEffect, useRef, useState } from "react";
import type { Lang } from "@pata/core";
import { geoSearch } from "../api";
import type { GeoPlace } from "../api";
import { LANG_LABEL } from "../labels";
import { placeArea, SPARSE_LANDMARKS } from "../live/placeMatch";
import type { LiveCtx } from "../live/liveScenario";
import type { Chooser, LiveFlow } from "../live/useLiveFlow";

const LANGS: Lang[] = ["hi", "ta", "ml", "en"];

function Spinner({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return <span aria-hidden="true" className={`mic-spin inline-block shrink-0 rounded-full border-2 border-line border-t-current ${className}`} />;
}

const card = "pointer-events-auto rounded-xl border border-line/80 bg-panel/95 shadow-2xl shadow-black/40 backdrop-blur-md";

/** Manual place search: the visible fallback / override for the spoken place. Debounced (Nominatim policy). */
export function PlaceSearch({
  prefill,
  nonce,
  onPick,
  onClose,
}: {
  prefill: string;
  nonce: number;
  onPick: (p: GeoPlace) => void;
  onClose?: () => void;
}) {
  const [q, setQ] = useState(prefill);
  const [results, setResults] = useState<GeoPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(0); // bump to search at once (Enter)
  const input = useRef<HTMLInputElement>(null);

  // A new prefill (no match for the spoken name): apply it and focus the box.
  useEffect(() => {
    if (nonce === 0) return;
    setQ(prefill);
    input.current?.focus();
    input.current?.select();
  }, [nonce, prefill]);

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setResults([]);
      setError(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(
      () => {
        setSearching(true);
        setError(null);
        geoSearch(text)
          .then((r) => !cancelled && setResults(r))
          .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Search failed"))
          .finally(() => !cancelled && setSearching(false));
      },
      now ? 0 : 700,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, now]);

  const typed = q.trim().length >= 2;
  return (
    <div data-testid="live-search-panel" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Set place manually</span>
          <svg viewBox="0 0 20 20" aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="9" cy="9" r="5.5" />
            <path d="M13.5 13.5L17 17" strokeLinecap="round" />
          </svg>
          <input
            ref={input}
            data-testid="live-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setNow((n) => n + 1);
              } else if (e.key === "Escape") {
                e.currentTarget.blur(); // give Space back to the mic
                onClose?.();
              }
            }}
            placeholder="Set place manually: village, town or locality"
            className="w-full rounded-lg border border-line bg-bg/80 py-2 pl-8 pr-3 text-[15px] text-ink outline-none placeholder:text-muted/70 focus:border-accent/70"
          />
        </label>
        {onClose && (
          <button type="button" data-testid="live-search-close" onClick={onClose} className="btn-quiet shrink-0">
            Cancel
          </button>
        )}
      </div>
      {searching && (
        <p className="flex items-center gap-2 px-1 text-sm text-muted">
          <Spinner /> Searching OpenStreetMap…
        </p>
      )}
      {error && <p className="px-1 text-sm text-alert">Search failed: {error}</p>}
      {!searching && !error && typed && results.length === 0 && (
        <p data-testid="live-no-results" className="px-1 text-sm text-muted">
          No results yet. Try another spelling, or add the district.
        </p>
      )}
      {results.length > 0 && (
        <ul data-testid="live-results" className="max-h-[260px] space-y-1 overflow-y-auto">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                data-testid="live-result"
                onClick={() => onPick(r)}
                className="w-full rounded-lg px-3 py-2 text-left transition-colors duration-200 hover:bg-line/60"
              >
                <span className="font-semibold text-ink">{r.name}</span>
                {r.type && <span className="ml-2 text-xs text-muted">{r.type.replace(/_/g, " ")}</span>}
                <span className="block truncate text-sm text-muted">{r.display}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "Which place?" when the spoken name matches several places. */
export function PlaceChooser({ chooser, onChoose, onDismiss }: { chooser: Chooser; onChoose: LiveFlow["choose"]; onDismiss: () => void }) {
  return (
    <div data-testid="live-chooser" className="turn-in">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber">Which place?</p>
      <p className="mt-0.5 text-sm text-muted">
        Heard <span className="text-ink">“{chooser.heard}”</span>. Ask the caller for the district, then tap one.
      </p>
      <ul className="mt-2 space-y-1">
        {chooser.options.map((o) => (
          <li key={o.place.id}>
            <button
              type="button"
              data-testid="live-choice"
              onClick={() => onChoose(o)}
              className="flex w-full items-baseline justify-between gap-3 rounded-lg border border-line/70 bg-bg/60 px-3 py-2 text-left transition-colors duration-200 hover:border-accent/60 hover:bg-accent/10"
            >
              <span className="min-w-0">
                <span className="font-semibold text-ink">{o.place.name}</span>
                <span className="ml-2 text-sm text-muted">{placeArea(o.place)}</span>
              </span>
              {o.place.type && <span className="shrink-0 text-xs text-muted">{o.place.type.replace(/_/g, " ")}</span>}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" data-testid="live-chooser-none" onClick={onDismiss} className="mt-2 text-sm text-accent/90 hover:text-accent hover:underline">
        None of these: search instead
      </button>
    </div>
  );
}

function useSeconds(from: number | null, active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  return from ? Math.max(0, Math.floor((now - from) / 1000)) : 0;
}

/** Landmark loading / error / sparse note. Never blocks the transcript. */
export function LandmarkStatus({ live, startedAt, onRetry }: { live: LiveCtx; startedAt: number | null; onRetry: () => void }) {
  const loading = live.lmStatus === "loading";
  const secs = useSeconds(startedAt, loading);
  if (!live.place) return null;
  const name = live.place.name;
  if (loading) {
    return (
      <div data-testid="live-loading" className="flex items-center gap-2.5 text-sm text-ink/90">
        <Spinner className="h-4 w-4 text-accent" />
        <span>
          Loading landmarks around {name} from OpenStreetMap… <span className="tabular-nums text-muted">{secs} s</span>
          <span className="block text-xs text-muted">Usually 5–15 s. Keep talking: the transcript is kept and re-scored.</span>
        </span>
        {secs >= 20 && (
          <button type="button" data-testid="live-retry" onClick={onRetry} className="btn-quiet ml-auto shrink-0">
            Retry
          </button>
        )}
      </div>
    );
  }
  if (live.lmStatus === "error") {
    return (
      <div data-testid="live-load-error" className="flex items-center gap-2.5 text-sm">
        <span className="h-2 w-2 shrink-0 rounded-full bg-alert" />
        <span className="text-ink/90">
          Map data unavailable{live.lmError ? `: ${live.lmError}` : ""}.
          <span className="block text-xs text-muted">The call goes on with the place pin only.</span>
        </span>
        {live.lmRetryable && (
          <button type="button" data-testid="live-retry" onClick={onRetry} className="btn-quiet ml-auto shrink-0">
            Retry
          </button>
        )}
      </div>
    );
  }
  if (live.lmStatus !== "ready") return null;
  const n = live.landmarks.length;
  return (
    <div className="flex flex-col gap-1.5">
      <div data-testid="live-landmarks-ready" data-count={n} className="flex items-center gap-2 text-sm text-ink/85">
        <span className={`h-2 w-2 shrink-0 rounded-full ${n >= SPARSE_LANDMARKS ? "bg-ok" : "bg-amber"}`} />
        {n} mapped landmark{n === 1 ? "" : "s"} around {name}
        {live.partial && <span className="text-xs text-muted">· partial set, fetching the full one…</span>}
      </div>
      {n < SPARSE_LANDMARKS && (
        <p data-testid="live-sparse" className="rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-sm leading-snug text-amber">
          Few mapped landmarks here; ask for a nearby larger landmark (bus stand, school, temple, hospital, bank).
        </p>
      )}
    </div>
  );
}

/** Overlay on the live map: place search / chooser before the place is known, then landmark status. */
export function LiveMapOverlay({ live, flow }: { live: LiveCtx; flow: LiveFlow }) {
  const noPlace = !live.place;
  return (
    <div className="pointer-events-none absolute left-14 top-3 z-[1000] flex w-[420px] max-w-[calc(100%-68px)] flex-col gap-2">
      {noPlace && (
        <div data-testid="live-where" className={`${card} p-4`}>
          {flow.chooser ? (
            <PlaceChooser chooser={flow.chooser} onChoose={flow.choose} onDismiss={flow.dismissChooser} />
          ) : (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Where is the patient?</p>
              {flow.resolving ? (
                <p data-testid="live-resolving" className="mt-1.5 flex items-center gap-2 text-[15px] text-ink">
                  <Spinner className="h-4 w-4 text-accent" /> Finding “{flow.resolving}” on the map…
                </p>
              ) : (
                <p className="mt-1.5 text-[15px] leading-snug text-ink/90">
                  Press <kbd className="kbd">Space</kbd> and let the caller say the place and a nearby landmark. Pata Bolo finds it on
                  the map.
                </p>
              )}
            </>
          )}
          <div className="mt-3 border-t border-line/60 pt-3">
            <PlaceSearch prefill={flow.search.q} nonce={flow.search.nonce} onPick={flow.pickManual} />
          </div>
        </div>
      )}
      {!noPlace && flow.search.open && (
        <div className={`${card} p-4`}>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Change place</p>
          <PlaceSearch prefill={flow.search.q} nonce={flow.search.nonce} onPick={flow.pickManual} onClose={flow.closeSearch} />
        </div>
      )}
      {!noPlace && (live.lmStatus !== "ready" || live.landmarks.length < SPARSE_LANDMARKS || live.partial) && (
        <div className={`${card} px-4 py-3`}>
          <LandmarkStatus live={live} startedAt={flow.lmStartedAt} onRetry={flow.retryLandmarks} />
        </div>
      )}
      {!noPlace && live.lmStatus === "ready" && live.landmarks.length >= SPARSE_LANDMARKS && !live.partial && (
        <div className={`${card} w-fit px-3 py-1.5`}>
          <LandmarkStatus live={live} startedAt={flow.lmStartedAt} onRetry={flow.retryLandmarks} />
        </div>
      )}
    </div>
  );
}

/** Call bar: "Place: X (heard "Y") · change", language, New place. */
export function LiveCallControls({ live, flow, onNewPlace }: { live: LiveCtx; flow: LiveFlow; onNewPlace: () => void }) {
  return (
    <>
      {live.place ? (
        <span data-testid="live-place-chip" className="flex min-w-0 items-center gap-2 rounded-full border border-ok/40 bg-ok/10 py-1 pl-3 pr-1 text-sm">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ok" />
          <span className="truncate text-ink">
            Place: <span className="font-semibold">{live.place.name}</span>
            <span className="text-muted">, {placeArea(live.place)}</span>
            {live.heard ? <span className="text-muted"> (heard “{live.heard}”)</span> : <span className="text-muted"> (set by you)</span>}
          </span>
          <button
            type="button"
            data-testid="live-place-change"
            onClick={() => flow.openSearch(live.place?.name)}
            className="shrink-0 rounded-full px-2.5 py-0.5 text-accent transition-colors duration-200 hover:bg-accent/15"
          >
            change
          </button>
        </span>
      ) : (
        <span data-testid="live-place-pending" className="flex items-center gap-2 text-sm text-amber">
          <span className="h-1.5 w-1.5 rounded-full bg-amber" />
          {flow.resolving ? "Finding the place…" : "Place not set yet"}
        </span>
      )}
      <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
        Caller language
        <select
          data-testid="live-lang"
          value={live.lang}
          onChange={(e) => {
            flow.setLang(e.target.value as Lang);
            e.currentTarget.blur(); // keep Space as the mic shortcut
          }}
          className="rounded-md border border-line bg-bg px-1.5 py-1 text-xs text-ink outline-none focus:border-accent/70"
        >
          {LANGS.map((l) => (
            <option key={l} value={l}>
              {LANG_LABEL[l]}
            </option>
          ))}
        </select>
      </label>
      <button type="button" data-testid="live-new-place" onClick={onNewPlace} title="Start a new live call: clears the place and the transcript" className="btn-quiet shrink-0">
        New place
      </button>
    </>
  );
}
