import { makeLiveScenario } from "@pata/core";
import type { Lang, Landmark, LatLng, Scenario } from "@pata/core";
import type { GeoPlace } from "../api";

export type LandmarkStatus = "idle" | "loading" | "ready" | "error";

/** Everything the live scenario is built from. Kept in the store so the call survives the driver view. */
export interface LiveCtx {
  lang: Lang;
  place: GeoPlace | null;
  /** The spoken candidate that selected the place; null when set manually. */
  heard: string | null;
  landmarks: Landmark[];
  lmStatus: LandmarkStatus;
  lmError: string | null;
  lmRetryable: boolean;
  /** Landmarks came from the fast partial path (X-Geo-Partial: 1). */
  partial: boolean;
  /** Nearest hospital, else null (offset start). */
  ambulanceStart: LatLng | null;
}

export const freshLiveCtx = (lang: Lang = "hi"): LiveCtx => ({
  lang,
  place: null,
  heard: null,
  landmarks: [],
  lmStatus: "idle",
  lmError: null,
  lmRetryable: true,
  partial: false,
  ambulanceStart: null,
});

/** Rough centre of India: the map view before the place is known. */
const INDIA = { lat: 22.5, lng: 79 };

/** ~4 km south-west of the place, used when no hospital is found nearby. */
export function offsetStart(p: { lat: number; lng: number }): LatLng {
  return { lat: p.lat - 0.0255, lng: p.lng - 0.0265 };
}

/**
 * The live Scenario for the current context. With no place yet it is a
 * placeholder (village id "", no landmarks): turns can be taken and shown,
 * and the village is not counted (store.replay checks village.id).
 */
export function buildLiveScenario(ctx: LiveCtx): Scenario {
  if (!ctx.place) {
    const sc = makeLiveScenario({ village: { id: "", name: "", ...INDIA }, landmarks: [], lang: ctx.lang });
    return { ...sc, title: "Live call", callerStory: "Live call: place not known yet." };
  }
  const p = ctx.place;
  return makeLiveScenario({
    village: p,
    landmarks: ctx.landmarks,
    lang: ctx.lang,
    ambulanceStart: ctx.ambulanceStart ?? offsetStart(p),
  });
}
