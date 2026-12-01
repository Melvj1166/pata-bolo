import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lang, Landmark } from "@pata/core";
import { GeoError, geoLandmarksMeta, geoNearestHospital, geoSearch, understand } from "../api";
import type { GeoPlace, LiveUnderstanding } from "../api";
import { useStore } from "../store";
import { decidePlace, placeQueries, refineQueries } from "./placeMatch";
import type { PlaceHit, PlaceQuery, SearchResult } from "./placeMatch";

/** Re-fetch a partial (Nominatim fallback) landmark set once, after this long. */
export const PARTIAL_REFETCH_MS = 8000;
/** At most this many spoken candidates are searched per turn (Nominatim allows 1 request/s). */
const MAX_QUERIES = 4;

export interface Chooser {
  options: PlaceHit[];
  heard: string;
}

export interface PlaceSearchUi {
  /** Manual search panel shown while a place is set ("change"); always shown with no place. */
  open: boolean;
  /** Prefill for the search box. */
  q: string;
  /** Bumped to (re)apply the prefill and focus the box. */
  nonce: number;
}

type Enqueue = (job: () => Promise<void>) => Promise<void>;

/**
 * Voice-first live mode: find the place in what the caller said, load its OSM
 * landmarks, and re-score every turn against the new scenario (build.md sec 12:
 * state is always a replay of all turns).
 */
export function useLiveFlow(enqueue: Enqueue) {
  const toast = useStore((s) => s.toast);
  const [chooser, setChooserState] = useState<Chooser | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const [search, setSearch] = useState<PlaceSearchUi>({ open: false, q: "", nonce: 0 });
  const [lmStartedAt, setLmStartedAt] = useState<number | null>(null);
  const chooserRef = useRef<Chooser | null>(null);
  /** Bumped on reset / new place: drops a place lookup still in flight. */
  const resolveGen = useRef(0);
  /** Bumped when the place changes: drops landmark results for the previous place. */
  const lmGen = useRef(0);
  const cache = useRef(new Map<string, GeoPlace[]>());
  const placeChain = useRef<Promise<void>>(Promise.resolve());
  const refetchTimer = useRef<number | null>(null);

  const setChooser = (c: Chooser | null) => {
    chooserRef.current = c;
    setChooserState(c);
  };

  const clearRefetch = () => {
    if (refetchTimer.current !== null) clearTimeout(refetchTimer.current);
    refetchTimer.current = null;
  };
  useEffect(() => clearRefetch, []);

  /** Re-understand every turn against the current scenario, then replay (queued after pending turns). */
  const rescore = useCallback(
    () =>
      enqueue(async () => {
        const s = useStore.getState();
        const sc = s.scenario();
        const turns = s.turns;
        if (turns.length === 0) return;
        const exs = await Promise.all(turns.map((t) => understand(sc, t.text, sc.lang)));
        useStore.getState().reextractTurns(turns.map((t, i) => ({ id: t.id, ex: exs[i] })));
      }),
    [enqueue],
  );

  const loadLandmarks = useCallback(
    async (place: GeoPlace, refetch = false): Promise<void> => {
      const g = lmGen.current;
      const { setLive } = useStore.getState();
      if (!refetch) {
        clearRefetch();
        setLive({ lmStatus: "loading", lmError: null, partial: false, landmarks: [] });
        setLmStartedAt(Date.now());
      }
      let r: { landmarks: Landmark[]; partial: boolean };
      try {
        r = await geoLandmarksMeta(place.lat, place.lng);
      } catch (e) {
        if (g !== lmGen.current || refetch) return; // a failed re-fetch keeps the partial set
        const ge = e instanceof GeoError ? e : new GeoError("Map data unavailable", true);
        setLive({ lmStatus: "error", lmError: ge.message, lmRetryable: ge.retryable });
        return;
      }
      if (g !== lmGen.current) return;
      setLive({ landmarks: r.landmarks, partial: r.partial, lmStatus: "ready", lmError: null });
      void rescore();
      if (refetch) return;
      geoNearestHospital(place.lat, place.lng)
        .then(({ landmark }) => {
          if (g === lmGen.current && landmark) useStore.getState().setLive({ ambulanceStart: landmark.pos });
        })
        .catch(() => undefined);
      if (r.partial) {
        refetchTimer.current = window.setTimeout(() => {
          refetchTimer.current = null;
          if (g === lmGen.current) void loadLandmarks(place, true);
        }, PARTIAL_REFETCH_MS);
      }
    },
    [rescore],
  );

  /** Set the place (spoken + auto-selected, chosen, or searched), re-score turns, load landmarks. */
  const setPlace = useCallback(
    (place: GeoPlace, heard: string | null) => {
      resolveGen.current += 1;
      lmGen.current += 1;
      clearRefetch();
      setChooser(null);
      setResolving(null);
      setSearch((s) => ({ ...s, open: false }));
      useStore.getState().setLive({ place, heard, landmarks: [], ambulanceStart: null, partial: false, lmError: null, lmStatus: "loading" });
      void rescore(); // the village now counts; the caller's words are re-read against the place
      void loadLandmarks(place);
    },
    [rescore, loadLandmarks],
  );

  const openSearch = useCallback((prefill?: string) => {
    setSearch((s) => ({ open: true, q: prefill ?? s.q, nonce: s.nonce + 1 }));
  }, []);

  /**
   * A caller turn arrived while no place is set: search its place candidates and
   * auto-select / ask / fall back to manual search. Lookups run one at a time.
   */
  const onTurnWithoutPlace = useCallback(
    (text: string, lang: Lang, und: LiveUnderstanding) => {
      const queries = placeQueries(text, lang, und.placeCandidates, und.extraction.villageQuery ?? null);
      if (queries.length === 0) {
        if (!chooserRef.current) toast("Place not heard yet. Ask for the village or town and district, or set it manually.", "info");
        return;
      }
      const g = resolveGen.current;
      placeChain.current = placeChain.current.then(async () => {
        if (g !== resolveGen.current || useStore.getState().live.place || chooserRef.current) return;
        setResolving(queries[0].heard);
        const results: SearchResult[] = [];
        let failures = 0;
        const run = async (q: PlaceQuery) => {
          const key = q.q.toLowerCase();
          let places = cache.current.get(key);
          if (!places) {
            try {
              places = await geoSearch(q.q);
              cache.current.set(key, places);
            } catch {
              failures += 1;
              places = [];
            }
          }
          results.push({ query: q, places });
        };
        try {
          for (const q of queries.slice(0, MAX_QUERIES)) {
            await run(q);
            if (g !== resolveGen.current) return;
            if (decidePlace(results, text).kind === "auto") break;
          }
          if (decidePlace(results, text).kind !== "auto") {
            for (const q of refineQueries(results, text)) {
              await run(q);
              if (g !== resolveGen.current) return;
              if (decidePlace(results, text).kind === "auto") break;
            }
          }
          if (g !== resolveGen.current || useStore.getState().live.place) return;
          const d = decidePlace(results, text);
          if (d.kind === "auto") setPlace(d.hit.place, d.hit.heard);
          else if (d.kind === "choose") setChooser({ options: d.options, heard: queries[0].heard });
          else if (failures === results.length) {
            toast("Place search is unavailable (network). Set the place manually.", "warn", 6000);
            openSearch(queries[0].q);
          } else {
            toast(`No place called "${queries[0].heard}" found on the map. Check the spelling, then search.`, "warn", 6000);
            openSearch(queries[0].q);
          }
        } finally {
          if (g === resolveGen.current) setResolving(null);
        }
      });
    },
    [toast, setPlace, openSearch],
  );

  /** Reset call (keep the place): drop any lookup or chooser for the old transcript. */
  const onReset = useCallback(() => {
    resolveGen.current += 1;
    setChooser(null);
    setResolving(null);
  }, []);

  /** New place / new live call: clear the place, landmarks and transcript. */
  const newPlace = useCallback(() => {
    resolveGen.current += 1;
    lmGen.current += 1;
    clearRefetch();
    setChooser(null);
    setResolving(null);
    setLmStartedAt(null);
    setSearch({ open: false, q: "", nonce: 0 });
    useStore.getState().startLive();
  }, []);

  const setLang = useCallback(
    (lang: Lang) => {
      useStore.getState().setLive({ lang });
      void rescore();
    },
    [rescore],
  );

  const retryLandmarks = useCallback(() => {
    const place = useStore.getState().live.place;
    if (place) {
      lmGen.current += 1;
      void loadLandmarks(place);
    }
  }, [loadLandmarks]);

  const choose = useCallback((hit: PlaceHit) => setPlace(hit.place, hit.heard), [setPlace]);
  const pickManual = useCallback((place: GeoPlace) => setPlace(place, null), [setPlace]);
  const dismissChooser = useCallback(() => {
    const c = chooserRef.current;
    setChooser(null);
    if (c) openSearch(c.heard);
  }, [openSearch]);
  const closeSearch = useCallback(() => setSearch((s) => ({ ...s, open: false })), []);

  return useMemo(
    () => ({
      chooser,
      resolving,
      search,
      lmStartedAt,
      onTurnWithoutPlace,
      choose,
      dismissChooser,
      pickManual,
      openSearch,
      closeSearch,
      onReset,
      newPlace,
      setLang,
      retryLandmarks,
    }),
    [chooser, resolving, search, lmStartedAt, onTurnWithoutPlace, choose, dismissChooser, pickManual, openSearch, closeSearch, onReset, newPlace, setLang, retryLandmarks],
  );
}

export type LiveFlow = ReturnType<typeof useLiveFlow>;
