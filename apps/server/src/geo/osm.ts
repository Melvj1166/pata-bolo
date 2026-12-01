import { KIND_LABELS, haversineKm, landmarkDistanceM, normalize, toLatinTitle, type Landmark, type LandmarkKind, type LatLng } from "@pata/core";

/** Raw Overpass element (`out center tags`). */
export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  /** `out geom` (roads only). */
  geometry?: ({ lat: number; lon: number } | null)[];
  tags?: Record<string, string>;
}

/** Raw Nominatim jsonv2 search item (subset). */
export interface NominatimItem {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  type?: string;
  addresstype?: string;
  category?: string;
  address?: Record<string, string>;
  namedetails?: Record<string, string> | null;
}

/** Nominatim POI (category/type + namedetails + extratags) -> pseudo Overpass element. */
export function elementFromNominatim(it: NominatimItem & { extratags?: Record<string, string> | null }): OsmElement | null {
  const lat = Number(it.lat);
  const lon = Number(it.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !it.osm_type || it.osm_id === undefined || !it.category || !it.type) return null;
  const tags: Record<string, string> = { ...(it.extratags ?? {}), ...(it.namedetails ?? {}), [it.category]: it.type };
  if (!tags.name && it.name) tags.name = it.name;
  const type = it.osm_type === "way" ? "way" : it.osm_type === "relation" ? "relation" : "node";
  return { type, id: it.osm_id, lat, lon, tags };
}

/** /api/geo/search result item. */
export interface GeoPlace {
  id: string;
  name: string;
  display: string;
  lat: number;
  lng: number;
  type: string;
  state: string | null;
  district: string | null;
  /** All other spellings / native-script names (Nominatim namedetails). */
  aliases: string[];
  /** Names by language: "local" (OSM name), "en", "hi", "ta", "ml", ... */
  nameByLang: Record<string, string>;
}

const LATIN = /^[\u0000-ɏ\s]*$/;
const LANG_KEYS = ["en", "hi", "ta", "ml", "kn", "te", "mr", "bn", "gu", "pa", "or", "ur"];

export function placeFromNominatim(it: NominatimItem): GeoPlace | null {
  const lat = Number(it.lat);
  const lng = Number(it.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !it.osm_type || it.osm_id === undefined) return null;
  const nd = it.namedetails ?? {};
  const display = it.display_name ?? "";
  const name = it.name || nd.name || display.split(",")[0]?.trim() || "";
  if (!name) return null;
  const nameByLang: Record<string, string> = { local: nd.name || name };
  for (const k of LANG_KEYS) if (nd[`name:${k}`]) nameByLang[k] = nd[`name:${k}`];
  if (!nameByLang.en && LATIN.test(name)) nameByLang.en = name;
  const aliases = [
    ...new Set(
      Object.entries(nd)
        .filter(([k]) => k === "name" || k.startsWith("name:") || /^(alt|old|short|official|loc)_name/.test(k))
        .flatMap(([, v]) => v.split(";").map((x) => x.trim()))
        .filter((v) => v && v !== name),
    ),
  ];
  const a = it.address ?? {};
  return {
    id: `osm_${it.osm_type[0]}${it.osm_id}`,
    name,
    display,
    lat,
    lng,
    type: it.addresstype || it.type || "place",
    state: a.state ?? null,
    district: a.state_district ?? a.county ?? a.district ?? a.city_district ?? null,
    aliases,
    nameByLang,
  };
}

const ADDR_SETTLEMENT_KEYS = ["village", "hamlet", "town", "suburb", "neighbourhood", "quarter"];
const SETTLEMENT_TYPES = new Set(["city", "town", "village", "hamlet", "suburb", "neighbourhood", "quarter", "locality", "isolated_dwelling", "municipality"]);

/**
 * A POI result (a health sub-centre, a school...) whose address names the village it is
 * in -> that village as a place (at the POI's position). Rural villages are often only
 * present in OSM as address parts ("SubCentre, Jarang Rampur, ..., Vaishali, Bihar").
 */
export function settlementFromAddress(it: NominatimItem): GeoPlace | null {
  const base = placeFromNominatim(it);
  if (!base || SETTLEMENT_TYPES.has(base.type)) return null;
  const a = it.address ?? {};
  const key = ADDR_SETTLEMENT_KEYS.find((k) => a[k]);
  if (!key) return null;
  const name = a[key];
  const parts = (it.display_name ?? "").split(",").map((x) => x.trim());
  const at = parts.indexOf(name);
  return {
    ...base,
    id: `${base.id}_${key}`,
    name,
    display: at >= 0 ? parts.slice(at).join(", ") : `${name}, ${parts.slice(1).join(", ")}`,
    type: key,
    aliases: [],
    nameByLang: { local: name, ...(LATIN.test(name) ? { en: name } : {}) },
  };
}

const WORSHIP_BY_RELIGION: Record<string, LandmarkKind> = {
  hindu: "temple", jain: "temple", buddhist: "temple", christian: "church", muslim: "mosque", sikh: "gurudwara",
};
const AMENITY: Record<string, LandmarkKind> = {
  school: "school", college: "college", university: "college", hospital: "hospital", clinic: "hospital",
  doctors: "hospital", pharmacy: "pharmacy", bank: "bank", atm: "atm", post_office: "post_office", police: "police",
  marketplace: "market", bus_station: "bus_stand", fuel: "fuel_station", community_centre: "community_centre",
  townhall: "townhall", cinema: "cinema", ferry_terminal: "ferry",
};
const BANYAN = /banyan|ficus|bargad|बरगद|peepal|pipal|पीपल|\baal\b|ആൽ|ஆல/i;

/** Landmark kind for OSM tags, or null when the feature is not a usable landmark. */
export function kindOf(tags: Record<string, string>): LandmarkKind | null {
  const am = tags.amenity;
  if (am === "place_of_worship") {
    // Cremation / burial grounds are often tagged as places of worship; they are not temples.
    if (tags.landuse === "cemetery" || /cremat|burial|cemetery|graveyard|kabrist|qabrist|shamshan|smashan|श्मशान|कब्रिस्तान|மயான|ശ്മശാന/i.test(tags.name ?? "")) return null;
    const rel = WORSHIP_BY_RELIGION[tags.religion ?? ""];
    if (rel) return rel;
    const n = Object.entries(tags).filter(([k]) => k.startsWith("name")).map(([, v]) => v).join(" ").toLowerCase();
    if (/masjid|mosque|juma|jama|dargah|मस्जिद|பள்ளிவாசல்|മസ്ജിദ്/.test(n)) return "mosque";
    if (/church|chapel|st\.? |cathedral|चर्च|தேவாலய|ചർച്ച്/.test(n)) return "church";
    if (/gurudwara|gurdwara|गुरुद्वारा/.test(n)) return "gurudwara";
    return "temple";
  }
  if (am && AMENITY[am]) return AMENITY[am];
  if (tags.highway === "bus_stop" || (tags.public_transport === "platform" && tags.bus === "yes")) return "bus_stand";
  if (tags.railway === "station" || tags.railway === "halt") return "railway_station";
  const mm = tags.man_made;
  if (mm === "water_tower" || mm === "water_tank" || (mm === "storage_tank" && tags.content === "water")) return "water_tank";
  if (mm === "water_well") return "well";
  if (mm === "bridge" || (tags.bridge && tags.bridge !== "no")) return "bridge";
  if (tags.waterway === "river" || tags.water === "river") return "river";
  if (tags.natural === "water" || tags.landuse === "reservoir" || tags.landuse === "basin") return "pond";
  if (tags.natural === "tree") return BANYAN.test(`${tags.name ?? ""} ${tags.species ?? ""} ${tags.genus ?? ""} ${tags["species:en"] ?? ""}`) ? "banyan" : null;
  if (tags.leisure === "park") return "park";
  if (tags.healthcare === "hospital") return "hospital";
  // Reference-only kinds: neighbouring settlements and named major roads.
  if (LOCALITY_PLACES.has(tags.place ?? "")) return "locality";
  if (ROAD_HIGHWAYS.has(tags.highway ?? "")) return "road";
  return null;
}
const LOCALITY_PLACES = new Set(["town", "village", "hamlet", "suburb", "neighbourhood", "quarter"]);
const ROAD_HIGHWAYS = new Set(["trunk", "primary", "secondary", "tertiary"]);

/** Convert one Overpass element to a core Landmark (null if unnamed / unknown kind). */
export function landmarkFromOsm(el: OsmElement): Landmark | null {
  const tags = el.tags ?? {};
  const kind = kindOf(tags);
  if (!kind) return null;
  // `out geom` ways (roads) have no centre: use the middle vertex.
  const mid = el.geometry?.filter(Boolean)[Math.floor((el.geometry.filter(Boolean).length - 1) / 2)];
  const lat = el.lat ?? el.center?.lat ?? mid?.lat;
  const lng = el.lon ?? el.center?.lon ?? mid?.lon;
  if (lat === undefined || lng === undefined) return null;
  // Roads: many Indian highways only carry a ref ("NH 22").
  const local = tags.name ?? LANG_KEYS.map((k) => tags[`name:${k}`]).find(Boolean) ?? (kind === "road" ? tags.ref : undefined);
  if (!local) return null;
  const name: Record<string, string> = { local };
  for (const k of LANG_KEYS) if (tags[`name:${k}`]) name[k] = tags[`name:${k}`];
  if (!name.en) name.en = LATIN.test(local) ? local : toLatinTitle(local) || local;
  const variants = Object.entries(tags)
    .filter(([k]) => k === "name" || k.startsWith("name:") || /^(alt|old|short|official|loc|int)_name/.test(k))
    .flatMap(([, v]) => v.split(";").map((x) => x.trim()))
    .filter(Boolean);
  const latinised = variants.filter((v) => !LATIN.test(v)).map(toLatinTitle).filter((v) => v.length >= 3);
  const lm: Landmark = {
    id: `osm_${el.type[0]}${el.id}`,
    kind,
    name,
    instanceAliases: [...new Set([...variants, ...latinised])],
    pos: { lat, lng },
  };
  if (kind === "road") {
    const pts = (el.geometry ?? []).filter((g): g is { lat: number; lon: number } => !!g).map((g) => ({ lat: g.lat, lng: g.lon }));
    if (pts.length >= 2) lm.line = [pts];
  }
  return lm;
}

const round5 = (p: LatLng): LatLng => ({ lat: Math.round(p.lat * 1e5) / 1e5, lng: Math.round(p.lng * 1e5) / 1e5 });

/** Keep at most `max` points over all polylines (endpoints kept), rounded to ~1 m. */
export function simplifyLines(lines: LatLng[][], max = 40): LatLng[][] {
  const total = lines.reduce((s, l) => s + l.length, 0);
  const step = Math.max(1, Math.ceil(total / max));
  return lines
    .map((l) => l.filter((_, i) => i === 0 || i === l.length - 1 || i % step === 0).map(round5))
    .filter((l) => l.length >= 2)
    .slice(0, Math.max(1, Math.floor(max / 2)));
}

/** Nearest point of a landmark's lines to `c` (its position when it has none). */
function nearestPoint(c: LatLng, lm: Landmark): LatLng {
  let best = lm.pos;
  let bd = Infinity;
  for (const l of lm.line ?? []) for (const p of l) {
    const d = haversineKm(c, p);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return round5(best);
}

/** Kinds that get a synthesised name when unnamed in OSM (sparse areas only). */
export const SYNTH_KINDS = new Set<LandmarkKind>(["temple", "mosque", "church", "gurudwara", "school", "water_tank"]);
const DIRS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

function bearingWord(from: LatLng, to: LatLng): string {
  const y = (to.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180);
  const x = to.lat - from.lat;
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return DIRS[Math.round(((deg + 360) % 360) / 45) % 8];
}

/** Unnamed element of a synthesisable kind -> {kind, pos, id} (null otherwise). */
function unnamedFeature(el: OsmElement): { id: string; kind: LandmarkKind; pos: LatLng } | null {
  const tags = el.tags ?? {};
  if (tags.name || LANG_KEYS.some((k) => tags[`name:${k}`])) return null;
  const kind = kindOf(tags);
  if (!kind || !SYNTH_KINDS.has(kind)) return null;
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (lat === undefined || lng === undefined) return null;
  return { id: `osm_${el.type[0]}${el.id}`, kind, pos: { lat, lng } };
}

/**
 * Elements -> landmarks: drop unnamed/unknown, drop anything further than
 * 1.2 x radius (river/way centres), merge duplicates (same kind + same name within
 * 60 m, e.g. a node and a way for one temple), sort by distance, cap.
 *
 * Reference-only kinds: road segments with the same name are merged into one road
 * (distance = to its nearest line point; pos = that point); a locality within 250 m
 * of the centre is the searched place itself and is dropped.
 *
 * `synthesize` (sparse areas only): unnamed temples/mosques/churches/gurudwaras/
 * schools/water tanks within `synthRadiusM` get a descriptive name from the nearest
 * named landmark within 600 m ("Temple, 300 m north of Bhagwanpur"), flagged
 * `synthetic` (never matched by name). Skipped when no named neighbour is close, or a
 * named landmark of the same kind is within 80 m (likely the same feature). Max 20.
 */
const PER_KIND_CAP = 60;
const REF_KIND_CAP = 25;
export const LOCALITY_SELF_M = 250;

export interface LandmarkBuildOptions {
  synthesize?: boolean;
  synthRadiusM?: number;
}

export function landmarksFromElements(
  els: OsmElement[],
  centre: { lat: number; lng: number },
  radiusM: number,
  cap = 400,
  opts: LandmarkBuildOptions = {},
): Landmark[] {
  const out: { lm: Landmark; d: number }[] = [];
  const roads = new Map<string, { lm: Landmark; lines: LatLng[][] }>();
  const unnamed: { id: string; kind: LandmarkKind; pos: LatLng }[] = [];
  for (const el of els) {
    const lm = landmarkFromOsm(el);
    if (!lm) {
      if (opts.synthesize) {
        const u = unnamedFeature(el);
        if (u) unnamed.push(u);
      }
      continue;
    }
    const key = normalize(lm.name.en ?? lm.name.local);
    if (lm.kind === "road") {
      const r = roads.get(key);
      if (r) r.lines.push(...(lm.line ?? []));
      else roads.set(key, { lm, lines: [...(lm.line ?? [])] });
      continue;
    }
    const d = haversineKm(centre, lm.pos) * 1000;
    if (d > radiusM * 1.2) continue;
    if (lm.kind === "locality" && d < LOCALITY_SELF_M) continue;
    const dup = out.find((o) => o.lm.kind === lm.kind && normalize(o.lm.name.en ?? o.lm.name.local) === key && haversineKm(o.lm.pos, lm.pos) * 1000 < (lm.kind === "river" ? 3000 : 60));
    if (dup) {
      if (d < dup.d) Object.assign(dup, { lm: { ...lm, id: dup.lm.id }, d });
      continue;
    }
    out.push({ lm, d });
  }
  for (const { lm, lines } of roads.values()) {
    const merged: Landmark = lines.length ? { ...lm, line: simplifyLines(lines) } : lm;
    const d = landmarkDistanceM(centre, merged);
    if (d > radiusM * 1.2) continue;
    merged.pos = nearestPoint(centre, merged);
    out.push({ lm: merged, d });
  }
  if (opts.synthesize && unnamed.length) {
    const synthR = opts.synthRadiusM ?? radiusM;
    const named = out.map((o) => o.lm);
    const made: { lm: Landmark; d: number }[] = [];
    for (const u of unnamed) {
      const d = haversineKm(centre, u.pos) * 1000;
      if (d > synthR || made.some((m) => m.lm.id === u.id)) continue;
      if (named.some((n) => n.kind === u.kind && haversineKm(n.pos, u.pos) * 1000 < 80)) continue;
      if (made.some((m) => m.lm.kind === u.kind && haversineKm(m.lm.pos, u.pos) * 1000 < 40)) continue;
      const near = named
        .filter((n) => n.kind !== "road")
        .map((n) => ({ n, dm: haversineKm(n.pos, u.pos) * 1000 }))
        .filter((x) => x.dm <= 600)
        .sort((a, b) => a.dm - b.dm)[0];
      if (!near) continue;
      const label = KIND_LABELS[u.kind].en;
      const ref = near.n.name.en ?? near.n.name.local;
      const where = near.dm < 80 ? `next to ${ref}` : `${Math.max(50, Math.round(near.dm / 50) * 50)} m ${bearingWord(near.n.pos, u.pos)} of ${ref}`;
      const en = `${label[0].toUpperCase()}${label.slice(1)}, ${where}`;
      made.push({ lm: { id: u.id, kind: u.kind, name: { local: en, en }, instanceAliases: [], pos: u.pos, synthetic: true }, d });
      if (made.length >= 20) break;
    }
    out.push(...made);
  }
  // Per-kind cap so clinics / bus stops in a city do not crowd out temples and schools.
  const perKind = new Map<string, number>();
  return out
    .sort((a, b) => a.d - b.d)
    .filter((o) => {
      const n = (perKind.get(o.lm.kind) ?? 0) + 1;
      perKind.set(o.lm.kind, n);
      return n <= (o.lm.kind === "locality" || o.lm.kind === "road" ? REF_KIND_CAP : PER_KIND_CAP);
    })
    .slice(0, cap)
    .map((o) => o.lm);
}

/** Named landmarks that count for "is this area sparse?" (not localities/roads/synthesised). */
export function namedCoreCount(lms: Landmark[]): number {
  return lms.filter((l) => !l.synthetic && l.kind !== "locality" && l.kind !== "road").length;
}

const around = (lat: number, lng: number, r: number) => `(around:${Math.round(r)},${lat.toFixed(6)},${lng.toFixed(6)})`;

/**
 * Core query (asked first, small, so the most useful kinds come back soonest):
 * worship, school, hospital/clinic, water tanks, bus stops/stations. `unnamed`
 * (sparse areas) also returns unnamed worship places/schools/water tanks for
 * synthesised names.
 */
export function overpassCoreQuery(lat: number, lng: number, r: number, unnamed = false): string {
  const a = around(lat, lng, r);
  const nm = unnamed ? "" : `["name"]`;
  return `[out:json][timeout:15];
(
  nwr${a}["amenity"~"^(place_of_worship|school)$"]${nm};
  nwr${a}["amenity"~"^(hospital|clinic|bus_station)$"]["name"];
  nwr${a}["man_made"~"^(water_tower|water_tank)$"]${nm};
  node${a}["highway"="bus_stop"]["name"];
);
out center tags;`;
}

/** Everything else, plus neighbouring settlements (place nodes) and named major roads (with geometry). */
export function overpassRestQuery(lat: number, lng: number, r: number): string {
  const a = around(lat, lng, r);
  return `[out:json][timeout:15];
(
  nwr${a}["amenity"~"^(college|university|pharmacy|bank|atm|post_office|police|marketplace|fuel|community_centre|townhall|cinema|ferry_terminal)$"]["name"];
  nwr${a}["railway"~"^(station|halt)$"]["name"];
  nwr${a}["man_made"~"^(water_well|bridge)$"]["name"];
  nwr${a}["natural"="water"]["name"];
  way${a}["waterway"="river"]["name"];
  nwr${a}["leisure"="park"]["name"];
  node${a}["place"~"^(town|village|hamlet|suburb|neighbourhood|quarter)$"]["name"];
);
out center tags;
(
  way${a}["highway"~"^(trunk|primary|secondary|tertiary)$"]["name"];
  way${a}["highway"~"^(trunk|primary)$"]["ref"];
);
out geom tags;`;
}

/** Single combined query (kept for callers that want one request). */
export function overpassLandmarksQuery(lat: number, lng: number, r: number): string {
  const a = around(lat, lng, r);
  return `[out:json][timeout:15];
(
  nwr${a}["amenity"~"^(place_of_worship|school|college|university|hospital|clinic|pharmacy|bank|atm|post_office|police|marketplace|bus_station|fuel|community_centre|townhall|cinema|ferry_terminal)$"]["name"];
  node${a}["highway"="bus_stop"]["name"];
  nwr${a}["railway"~"^(station|halt)$"]["name"];
  nwr${a}["man_made"~"^(water_tower|water_tank|water_well|bridge)$"]["name"];
  nwr${a}["natural"="water"]["name"];
  way${a}["waterway"="river"]["name"];
  nwr${a}["leisure"="park"]["name"];
);
out center tags;`;
}

export const NEAREST_TAGS: Record<string, string> = {
  hospital: `["amenity"="hospital"]`,
  police: `["amenity"="police"]`,
  fuel_station: `["amenity"="fuel"]`,
};

export function overpassNearestQuery(kind: string, lat: number, lng: number, r = 25000): string {
  const a = `(around:${r},${lat.toFixed(6)},${lng.toFixed(6)})`;
  // Hospitals: also healthcare=hospital without the amenity tag (ranked below amenity=hospital).
  const extra = kind === "hospital" ? `\n  nwr${a}["healthcare"="hospital"]["name"];` : "";
  return `[out:json][timeout:15];
(
  nwr${a}${NEAREST_TAGS[kind]}["name"];${extra}
);
out center tags 300;`;
}

const SPECIALIST_NAME =
  /\b(eye|eyes|netra|nethra|nethralaya|netralaya|optic\w*|dental|dentist|dentistry|teeth|tooth|skin|derma\w*|cosmetic|ivf|fertility|test tube|veterinary|vet|animal|pet|ayurved\w*|homoeo\w*|homeo\w*|unani|siddha|physio\w*|diagnostic\w*|scan\w*|imaging|lab|labs|laboratory|clinic|clinics|polyclinic|dialysis|de-?addiction|rehab\w*)\b/i;
const SPECIALIST_TAG = /ophthalm|dent|orthodont|dermat|veterin|optometr|alternative|ayurved|homeop|physio|fertility|cosmetic/i;

/**
 * Rank of a hospital element for "nearest hospital" (ambulance base): 0 = amenity=hospital,
 * 1 = healthcare=hospital only, 2 = obviously specialist / not a hospital (eye centre,
 * dental, clinic, diagnostic lab, veterinary, AYUSH...). Lower is better.
 */
export function hospitalRank(tags: Record<string, string>): number {
  const names = Object.entries(tags).filter(([k]) => k === "name" || k.startsWith("name:")).map(([, v]) => v).join(" ");
  const spec = `${tags["healthcare:speciality"] ?? ""} ${tags.healthcare && tags.healthcare !== "hospital" ? tags.healthcare : ""}`;
  if (SPECIALIST_NAME.test(names) || SPECIALIST_TAG.test(spec)) return 2;
  return tags.amenity === "hospital" ? 0 : 1;
}
