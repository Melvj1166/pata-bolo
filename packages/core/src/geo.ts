import type { LatLng } from "./types";

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Distance in metres from `p` to a landmark: to its polylines when it has any
 * (roads), else to its position. Local equirectangular projection; fine at < 50 km.
 */
export function landmarkDistanceM(p: LatLng, lm: { pos: LatLng; line?: LatLng[][] }): number {
  let best = haversineKm(p, lm.pos) * 1000;
  if (!lm.line?.length) return best;
  const kx = 111320 * Math.cos(toRad(p.lat));
  const ky = 110540;
  const xy = (q: LatLng): [number, number] => [(q.lng - p.lng) * kx, (q.lat - p.lat) * ky];
  for (const pl of lm.line) {
    for (let i = 0; i < pl.length; i++) {
      const [ax, ay] = xy(pl[i]);
      if (pl.length === 1) best = Math.min(best, Math.hypot(ax, ay));
      if (i + 1 >= pl.length) continue;
      const [bx, by] = xy(pl[i + 1]);
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best;
}
