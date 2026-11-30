import { useEffect, useState } from "react";
import { makeLiveScenario } from "@pata/core";
import type { Lang, Landmark } from "@pata/core";
import { GeoError, geoLandmarks, geoNearestHospital, geoSearch } from "../api";
import type { GeoPlace } from "../api";
import { useStore } from "../store";
import { LANG_LABEL } from "../labels";

const LANGS: Lang[] = ["hi", "ta", "ml", "en"];

/** 4 km south-west of the place, used when no hospital is found nearby. */
function offsetStart(p: GeoPlace) {
  return { lat: p.lat - 0.0255, lng: p.lng - 0.0265 };
}

/** Live mode, step 1: pick the place and load its OSM landmarks, then start the call. */
export default function LivePlace() {
  const setLiveScenario = useStore((s) => s.setLiveScenario);
  const resetCall = useStore((s) => s.resetCall);
  const answer = useStore((s) => s.answer);
  const [q, setQ] = useState("");
  const [lang, setLang] = useState<Lang>("hi");
  const [results, setResults] = useState<GeoPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [picked, setPicked] = useState<GeoPlace | null>(null);
  const [loadError, setLoadError] = useState<GeoError | null>(null);
  const [loading, setLoading] = useState(false);

  // Debounced search (Nominatim policy: no per-keystroke requests).
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      geoSearch(text)
        .then((r) => !cancelled && setResults(r))
        .catch((e: unknown) => !cancelled && setSearchError(e instanceof Error ? e.message : "Search failed"))
        .finally(() => !cancelled && setSearching(false));
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const load = async (place: GeoPlace) => {
    setPicked(place);
    setLoading(true);
    setLoadError(null);
    let landmarks: Landmark[];
    try {
      landmarks = await geoLandmarks(place.lat, place.lng);
    } catch (e) {
      setLoadError(e instanceof GeoError ? e : new GeoError("Map data unavailable", true));
      setLoading(false);
      return;
    }
    let start = offsetStart(place);
    try {
      const { landmark } = await geoNearestHospital(place.lat, place.lng);
      if (landmark) start = landmark.pos;
    } catch {
      // keep the offset start
    }
    const scenario = makeLiveScenario({ village: place, landmarks, lang, ambulanceStart: start });
    setLiveScenario(scenario);
    resetCall("LIVE");
    answer();
  };

  return (
    <div data-testid="live-place" className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Any place in India (live)</h1>
      <p className="text-sm text-muted">Uses OpenStreetMap data. Landmark coverage varies; rural areas may be sparse.</p>

      <div className="flex gap-3">
        <input
          data-testid="live-search"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Village, town or locality (e.g. Kothrud Pune)"
          className="flex-1 rounded-lg border border-line bg-panel px-3 py-2 text-ink"
          disabled={loading}
        />
        <select
          data-testid="live-lang"
          value={lang}
          onChange={(e) => setLang(e.target.value as Lang)}
          className="rounded-lg border border-line bg-panel px-2 py-2 text-ink"
          disabled={loading}
        >
          {LANGS.map((l) => (
            <option key={l} value={l}>
              {LANG_LABEL[l]}
            </option>
          ))}
        </select>
      </div>

      {searching && <p className="text-sm text-muted">Searching…</p>}
      {searchError && <p className="text-sm text-alert">Search failed: {searchError}</p>}
      {!searching && !searchError && q.trim().length >= 2 && results.length === 0 && (
        <p className="text-sm text-muted">No results yet. Try another spelling.</p>
      )}

      {!picked && results.length > 0 && (
        <ul data-testid="live-results" className="flex flex-col gap-1">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                data-testid="live-result"
                onClick={() => void load(r)}
                className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-left hover:bg-bg"
              >
                <span className="font-semibold">{r.name}</span>
                {r.type && <span className="ml-2 text-xs text-muted">{r.type}</span>}
                <span className="block text-sm text-muted">{r.display}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {picked && (
        <div className="rounded-lg border border-line bg-panel px-4 py-3">
          <p className="font-semibold">{picked.display}</p>
          {loading && <p data-testid="live-loading" className="mt-1 text-sm text-muted">Loading landmarks from OpenStreetMap… (up to ~30 s)</p>}
          {loadError && (
            <div className="mt-2 flex items-center gap-3">
              <span className="text-sm text-alert">Map data unavailable: {loadError.message}</span>
              {loadError.retryable && (
                <button type="button" data-testid="live-retry" className="btn-quiet" onClick={() => void load(picked)}>
                  Retry
                </button>
              )}
              <button type="button" className="btn-quiet" onClick={() => setPicked(null)}>
                Pick another place
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
