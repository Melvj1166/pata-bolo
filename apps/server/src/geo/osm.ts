import { haversineKm, normalize, toLatinTitle, type Landmark, type LandmarkKind } from "@pata/core";

/** Raw Overpass element (`out center tags`). */
export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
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
  return null;
}

/** Convert one Overpass element to a core Landmark (null if unnamed / unknown kind). */
export function landmarkFromOsm(el: OsmElement): Landmark | null {
  const tags = el.tags ?? {};
  const kind = kindOf(tags);
  if (!kind) return null;
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (lat === undefined || lng === undefined) return null;
  const local = tags.name ?? LANG_KEYS.map((k) => tags[`name:${k}`]).find(Boolean);
  if (!local) return null;
  const name: Record<string, string> = { local };
  for (const k of LANG_KEYS) if (tags[`name:${k}`]) name[k] = tags[`name:${k}`];
  if (!name.en) name.en = LATIN.test(local) ? local : toLatinTitle(local) || local;
  const variants = Object.entries(tags)
    .filter(([k]) => k === "name" || k.startsWith("name:") || /^(alt|old|short|official|loc|int)_name/.test(k))
    .flatMap(([, v]) => v.split(";").map((x) => x.trim()))
    .filter(Boolean);
  const latinised = variants.filter((v) => !LATIN.test(v)).map(toLatinTitle).filter((v) => v.length >= 3);
  return {
    id: `osm_${el.type[0]}${el.id}`,
    kind,
    name,
    instanceAliases: [...new Set([...variants, ...latinised])],
    pos: { lat, lng },
  };
}

/**
 * Elements -> landmarks: drop unnamed/unknown, drop anything further than
 * 1.2 x radius (river/way centres), merge duplicates (same kind + same name within
 * 60 m, e.g. a node and a way for one temple), sort by distance, cap.
 */
const PER_KIND_CAP = 60;

export function landmarksFromElements(els: OsmElement[], centre: { lat: number; lng: number }, radiusM: number, cap = 400): Landmark[] {
  const out: { lm: Landmark; d: number }[] = [];
  for (const el of els) {
    const lm = landmarkFromOsm(el);
    if (!lm) continue;
    const d = haversineKm(centre, lm.pos) * 1000;
    if (d > radiusM * 1.2) continue;
    const key = normalize(lm.name.en ?? lm.name.local);
    const dup = out.find((o) => o.lm.kind === lm.kind && normalize(o.lm.name.en ?? o.lm.name.local) === key && haversineKm(o.lm.pos, lm.pos) * 1000 < (lm.kind === "river" ? 3000 : 60));
    if (dup) {
      if (d < dup.d) Object.assign(dup, { lm: { ...lm, id: dup.lm.id }, d });
      continue;
    }
    out.push({ lm, d });
  }
  // Per-kind cap so clinics / bus stops in a city do not crowd out temples and schools.
  const perKind = new Map<string, number>();
  return out
    .sort((a, b) => a.d - b.d)
    .filter((o) => {
      const n = (perKind.get(o.lm.kind) ?? 0) + 1;
      perKind.set(o.lm.kind, n);
      return n <= PER_KIND_CAP;
    })
    .slice(0, cap)
    .map((o) => o.lm);
}

export function overpassLandmarksQuery(lat: number, lng: number, r: number): string {
  const a = `(around:${Math.round(r)},${lat.toFixed(6)},${lng.toFixed(6)})`;
  // Tight on purpose: only named features, only the tags we map, [timeout:15].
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
  return `[out:json][timeout:15];
nwr(around:${r},${lat.toFixed(6)},${lng.toFixed(6)})${NEAREST_TAGS[kind]}["name"];
out center tags 300;`;
}
