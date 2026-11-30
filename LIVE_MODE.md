# Live mode: real places from OpenStreetMap

The seed scenarios A/B/C are fictional and scripted. Live mode works for any town,
village or locality in India using OpenStreetMap (OSM) data:

1. The call-taker types (or the caller says) a place name. `POST /api/live/understand`
   with `village: null` returns `placeCandidates` taken from the speech.
2. `GET /api/geo/search?q=` geocodes the place (Nominatim). The call-taker picks the
   right result: there are many Rampurs, so show `state` / `district`.
3. `GET /api/geo/landmarks?lat=&lng=` loads the named OSM landmarks around it (Overpass).
4. `makeLiveScenario(...)` (core) builds a `Scenario` from the village and its landmarks.
5. Each caller turn goes through `POST /api/live/understand` (rules, plus an LLM if one
   is configured), or the client-side `extractRules(text, scenario)` fallback, then
   `applyTurn` as usual. The same `CallState` fields drive the map and the cards.
6. The suggested question comes from `buildLiveQuestion(scenario, state, state.nextQuestion)`
   and names the area's real landmarks, e.g. "There are 2 temples called Hanuman Mandir in
   Sonbarsa. The one near Rajkiya Madhya Vidyalaya or near the bank?"
7. At >= 80% the readback is `buildLiveReadback(scenario, state)`. **The call-taker must
   drag the pin onto the house.** Houses are not in OSM, so the estimate is the resolved
   landmark itself.
8. On dispatch, `POST /api/memory` with `scenarioId: "LIVE"`.

No API key is needed. An internet connection is needed for the lookups (Nominatim and
Overpass), and for Chrome's speech recognition anyway. The pipeline works on rules
alone. An LLM (Ollama / Anthropic, configured as in `llm.ts`) can only add clues.

---

## Core API (`@pata/core`)

All functions are pure. Types live in `packages/core/src/types.ts`, and every change
to them is additive.

### Types

```ts
type LandmarkKind =
  | "temple" | "church" | "school" | "rice_mill" | "pond" | "bus_stand" | "water_tank" | "banyan" | "ferry" | "residence"
  // live-only kinds
  | "mosque" | "gurudwara" | "college" | "hospital" | "pharmacy" | "bank" | "atm" | "post_office" | "police"
  | "market" | "railway_station" | "fuel_station" | "well" | "bridge" | "river" | "community_centre"
  | "townhall" | "cinema" | "park";

type ScriptedScenarioId = "A" | "B" | "C";
type ScenarioId = ScriptedScenarioId | "LIVE";     // Scenario.id and CallState.scenarioId

interface Scenario { /* ...unchanged fields... */ id: ScenarioId; live?: LiveInfo }
interface LiveInfo {
  ambiguousKinds: LandmarkKind[];        // kinds with >= 2 instances in the area
  presentKinds: LandmarkKind[];
  villageNames: Record<string, string>;  // "local", "en", "hi", "ta", "ml"...
}

interface Extraction {                   // existing fields unchanged, plus (live only):
  houseFeature?: string | null;          // e.g. "नीला गेट", "பச்சை கதவு", "yellow wall"
  villageQuery?: string | null;          // place name to geocode when the village was not matched
  kindGroups?: { kinds: LandmarkKind[]; pos: number }[]; // per kind word; ml "palli" -> ["church","mosque"]
}

interface CallState {                    // existing fields unchanged, plus (live only):
  anchorKinds?: LandmarkKind[];          // the anchor group being discussed, e.g. ["temple"]
  houseFeature?: string | null;
}

// Landmark (unchanged shape). Live landmarks from the server look like:
// { id: "osm_n123" | "osm_w456" | "osm_r789", kind, pos: {lat,lng},
//   name: { local: <OSM name>, en: <name:en, or the Latin name, or a transliteration>, hi?, ta?, ml?, kn?, ... },
//   instanceAliases: [every name variant incl. alt_name/old_name/name:xx + Latin transliterations] }
```

`LANDMARK_KINDS: LandmarkKind[]` lists every kind.

### Functions

```ts
makeLiveScenario(input: LiveScenarioInput): Scenario
interface LiveScenarioInput {
  village: LiveVillageInput;          // a GeoPlace from /api/geo/search fits as-is
  landmarks: Landmark[];              // from /api/geo/landmarks
  lang: Lang;                         // caller language: "hi" | "ta" | "ml" | "en"
  callerGps?: LatLng | null;          // default null
  callerGpsLabel?: string;
  ambulanceStart?: LatLng | null;     // e.g. /api/geo/nearest hospital pos; default ~2.5 km SW of the village
}
interface LiveVillageInput { id: string; name: string; lat: number; lng: number; aliases?: string[]; nameByLang?: Record<string, string> }
```
This returns a `Scenario` with `id: "LIVE"`, `turns: []`, `targetResidenceId: ""` and
`live` set. `anchorKind` is the highest-priority ambiguous kind (informational only).
`questions` / `readback` / `driverDirections` hold generic defaults. Use the builders
below with the current state. `village.names` holds every spelling, including native
names from Nominatim and Latin transliterations. Residence landmarks are dropped.

```ts
extractRules(text, scenario): Extraction      // live scenario -> extractLive (same function as before)
applyTurn(state, ex, scenario, now, text?): CallState   // live scenario -> applyLiveTurn
initialCallState("LIVE"): CallState
classifyTurn(text, ex)                        // unchanged; a house feature alone counts as "ok"

liveVillageExtraction(scenario): Extraction
//   "village found" only. Fold it through applyTurn when the call-taker picked the
//   village from search (the caller may never say it): +20, estimate = village centre.

buildLiveQuestion(scenario, state, which: "ambiguousAnchor" | "houseDirection"): QuestionText  // {native, roman, en}
buildLiveReadback(scenario, state): { native: string; en: string }
buildLiveDirections(scenario, state): Partial<Record<Lang, string>>   // en + hi + caller language

extractPlaceCandidates(text: string, lang: Lang): string[]  // best first, max 6; native candidates followed by a rough Latin form
detectHouseFeature(text: string): string | null
landmarkLabel(lm: Landmark, lang: Lang): { native, roman, en }  // display name for the map / cards
distinguishingLandmarks(scenario, candidateIds, groupKinds): (Landmark | null)[]
ambiguousKinds(landmarks): LandmarkKind[]
matchLandmarkNames(tokens: string[], landmarks): { id; matched; tokens }[]
distinctiveKeys(name: string): string[]
toLatin(text): string; toLatinTitle(text): string; skeleton(token): string
extractLive(text, scenario); applyLiveTurn(state, ex, scenario, now, text)   // what the dispatchers call
LIVE_KIND_WORDS, HOUSE_WORDS, GENERIC_NAME_WORDS, KIND_LABELS, KIND_TIER, PLACE_CUES, LANDMARK_KINDS
```

### Live scoring (same formula, generalised)

```
village found                          +20   (caller says it, or liveVillageExtraction)
anchor resolved                        +30
  else anchor mentioned                +15
relation bonus (once)                  +15   (anchor resolved this turn + relation word
                                              + another heard landmark within 300 m of it)
house feature (anchor resolved)        +30   (replaces "residence identified")
cap 95; conflict -20 for that turn; radius >=80 -> 50 m, >=50 -> 300 m, else 1000 m
```

- **Anchor** is the kind group the caller talks about. With several kinds in one turn,
  the highest-priority tier wins (`KIND_TIER`: worship 0 < school/college/hospital 1 <
  other amenities 2 < water/nature 3). On a tie it is the last-mentioned kind for hi/ta/ml
  and the first-mentioned for en. Once resolved, the anchor group stays. While unresolved,
  a higher-tier kind replaces it.
- **Candidates** (`state.candidates`, which persist across turns while unresolved) are
  the instances of the group, narrowed by:
  1. names heard. "Hanuman" keeps only the Hanuman temples. Matching is phonetic, so
     native-script speech matches Latin OSM names. Honorifics and kind words are ignored.
  2. any other landmark heard: one named, the only instance of its kind, or every
     instance of another mentioned kind. A candidate is kept if it lies within 300 m of
     one of them. A filter that would leave nothing is ignored.
  Exactly one candidate left = resolved. **A kind with a single instance in the area
  resolves at once.**
- **Conflict**: when already resolved, naming a different instance of the group (or naming
  the group again with a specific landmark that points to another instance) switches the
  anchor, sets `conflict: true` and takes -20 for that turn.
- **House feature**: colour + part ("neela gate"), colour + house word ("pachai veedu"),
  colour + weak part ("green shop"), or strong part + house word ("gate wala ghar"), in
  hi/ta/ml/en and native script. A feature heard before the anchor is resolved is kept and
  scores on resolution. `residenceId` stays `null` in live mode.
- **Estimate**: resolved anchor pos, else the centroid of the candidates, else the village
  centre once found, else null. `greyed` = group instances that are no longer candidates.
- **nextQuestion**: below 80, `ambiguousAnchor` while the anchor is mentioned but not
  resolved, and `houseDirection` once it is resolved with no house feature.
  `questionsAsked` works as before.

Typical numbers: two same-named temples, then "near the school", then "blue gate" gives
35 -> 65 -> 95. A single temple, then "green gate" gives 50 -> 80.

### Question templates (`buildLiveQuestion`)

| Situation | en example |
|---|---|
| 2-3 candidates, different names | `There are 2 churches in Thekkumkara. St. Mary's Church or St. George's Church?` |
| 2-3 candidates, same or generic names | `There are 2 temples called Hanuman Mandir in Sonbarsa. The one near <A> or near <B>?` (A/B = nearest landmark that is clearly closer to that candidate than to the others, within 600 m) |
| > 3 candidates | `There are 7 temples in X. Is it A, B or C? Or what is right next to it?` (the 3 nearest to the centre) |
| none of that kind mapped | `No mosque in X is on our map. What is its name, or what is right next to it?` |
| houseDirection | `Which side of <anchor> is the house? Towards <nearest other landmark>? What colour is the gate or wall?` |

hi/ta/ml versions are template-generated, with native names from OSM `name:hi/ta/ml`
tags, falling back to the Latin name. A native speaker should proofread them.

---

## Server endpoints

Errors from the geo layer are always JSON `{ error: string, retryable: boolean }`:
**503** when upstream is unavailable (timeout, 429, 5xx, every mirror failed; retryable),
**502** for a bad upstream response, **400** for invalid parameters (`retryable:false`).

### `GET /api/geo/search?q=<2..120 chars>`
Nominatim (`countrycodes=in`, `format=jsonv2`, `addressdetails=1`, `namedetails=1`,
`limit=6`, `accept-language=en`). Response:
```ts
GeoPlace[] = [{
  id: "osm_r123",            // osm_<n|w|r><osm id>
  name: "Kothrud",
  display: "Kothrud, Pune City, Pune, Maharashtra, 411038, India",
  lat: 18.5074, lng: 73.8077,
  type: "suburb",            // Nominatim addresstype: village | town | suburb | city | hamlet | ...
  state: "Maharashtra" | null,
  district: "Pune" | null,
  aliases: ["कोथरूड", ...],    // other spellings / native names
  nameByLang: { local: "Kothrud", en: "Kothrud", hi: "कोथरूड", mr: "कोथरूड" }
}]
```
Results are ordered settlements first (city/town/village/hamlet/suburb/locality/residential...),
then other features (e.g. a railway station named after the town), then admin areas
(county = taluk, district), whose centroid can be kilometres from the town. Nominatim
also returns roads ("Cherunniyoor - Puthenkadavu Road"), so let the call-taker choose. A `GeoPlace` can be passed directly as `makeLiveScenario({ village: place, ... })` and as
`village` in `/api/live/understand`.

### `GET /api/geo/landmarks?lat=&lng=&radius=1500`
`radius` defaults to **1500** (min 200, capped at 5000). If fewer than 6 named landmarks
come back, one wider pass runs at 3000 m. Returns `Landmark[]` (shape above): only named
features, duplicates merged, nearest first, max 60 per kind, max 400.

How a cold lookup works:
1. **Overpass, all mirrors raced in parallel** (overpass-api.de, overpass.kumi.systems,
   maps.mail.ru, overpass.private.coffee). The first valid answer wins and the other
   requests are aborted. The query is tight: `[timeout:15]`, only the mapped tag filters,
   `out center tags`. Each request times out after 20 s.
2. **Fast partial path:** if Overpass has not answered within **6 s** (or every mirror has
   already failed), the server runs 6 Nominatim POI searches (temple, mosque, church,
   school, hospital, bus stop) bounded to the area's viewbox (~6-8 s at 1 request/s).
   Whichever finishes first is returned. A partial result has the headers
   `X-Geo-Source: nominatim-fallback` and `X-Geo-Partial: 1`. It is cached for 10 minutes
   only, and is replaced as soon as Overpass answers in the background, so re-fetching
   later gives the full set (`X-Geo-Source: overpass`).
3. **Repeat lookups** (same lat/lng to 4 decimals and same radius) come from the cache
   (memory + `DATA_DIR/geo-cache.json`, 7 days) in a few ms. Nothing is prewarmed at
   startup.

**When everything fails** (all Overpass mirrors and the Nominatim fallback, e.g. no
internet): the response is **HTTP 503** `{"error":"all Overpass mirrors failed: <per-mirror reasons>","retryable":true}`
(502 instead of 503 only if every mirror returned a malformed answer).
The server never crashes. The UI should show "Map data unavailable, retry", keep the call
going with the village pin only, and offer a Retry button. Invalid parameters give 400
`{error, retryable:false}`. An area with **no named landmarks in OSM** returns `200 []`,
which is not an error: show "No mapped landmarks here, ask for a nearby landmark's name"
and let the call-taker place the pin by hand.

Measured in Docker on 2026-11-30 (public Overpass was degraded that day, with overpass-api.de
answering 502 and several mirrors timing out):

| Place (default radius) | Cold | Warm | Landmarks | Source |
|---|---|---|---|---|
| Kothrud, Pune (18.5072, 73.8056) | 8.9 s | 3 ms | 161 | overpass |
| Kudappanakunnu, Thiruvananthapuram (8.5501, 76.9609) | 7.4 s | 3 ms | 86 | overpass |
| Mannargudi town, Tamil Nadu (10.6649, 79.4510) | 11.8 s | 2 ms | 20 | nominatim-fallback (partial) |
| Rural Vaishali, Bihar (25.96, 85.24) | 21.8 s | 3 ms | 0 | overpass (1500 m + 3000 m passes, both empty) |

Before this change, Kothrud took 29 s cold (sequential mirrors, 2000-3000 m radius).

OSM tags used: `amenity` = place_of_worship (religion -> temple/church/mosque/gurudwara;
unknown religion is guessed from the name, default temple; crematoria and burial grounds
are skipped), school, college/university, hospital/clinic, pharmacy, bank, atm,
post_office, police, marketplace, bus_station, fuel, community_centre, townhall, cinema,
ferry_terminal; `highway=bus_stop`; `railway=station|halt`;
`man_made=water_tower|water_tank|water_well|bridge`; `natural=water`; `waterway=river`;
`leisure=park`. The Nominatim fallback can also return named trees (banyan/peepal only).

### `GET /api/geo/nearest?kind=hospital&lat=&lng=`
`kind`: `hospital` (default) | `police` | `fuel_station`. The nearest named one within 8 km,
else within 25 km. If Overpass is down, one viewbox-bounded Nominatim search is used instead:
`{ landmark: Landmark | null, distanceKm: number | null }`. Use it as the simulated
ambulance start, and fall back to the default when it is null.

### `GET /api/geo/status`
`{ liveEnabled: true, nominatimUrl, overpassUrls: string[], cacheEntries: number }`.
`/api/config` is unchanged (see DECISIONS 24). Live mode is always available.

### `POST /api/live/understand`
```ts
body: {
  text: string;                       // <= 2000 chars
  lang: "hi" | "ta" | "ml" | "en";
  village: { id, name, lat, lng, aliases?, nameByLang? } | null;   // null before the place is chosen
  landmarks: Landmark[];              // <= 1000, from /api/geo/landmarks (may be [])
}
response: {
  extraction: Extraction;             // incl. houseFeature, villageQuery, kindGroups
  placeCandidates: string[];          // for /api/geo/search, best first
}
```
The rules always run. If Ollama or Anthropic is configured, the LLM sees the ~80
landmarks nearest the village. It may add kinds, relations, a `villageQuery`, and named
landmark ids, but only ids from the list that also sound like something said; it can
never invent an id. The house feature is accepted only if its words are in the text.
`source: "llm"` means the LLM added something. The response is identical whether or
not an LLM is configured. The client can also run `extractRules` locally as an offline
fallback, which gives the same rules result.

### `POST /api/memory` (generalised) / `GET /api/memory`
Seeded scenarios: unchanged `{ scenarioId: "A"|"B"|"C", landmarkId }`.
Live: `{ scenarioId: "LIVE", landmarkId: /^[\w:.-]{1,120}$/, label: string, pos: {lat,lng}, village: string }`.
The entry id is `LIVE:<landmarkId>`. Re-confirming increments `confirmedCount` and updates
label/pos/village. For the dragged house pin, use your own id, e.g. `house_<lat5>_<lng5>`.
`GET` returns all entries. Live ones have `scenarioId: "LIVE"` and `village`.

---

## Suggested client flow (for the web UI)

```ts
// 1. place
const { placeCandidates } = await post("/api/live/understand", { text, lang, village: null, landmarks: [] });
const places = await get(`/api/geo/search?q=${encodeURIComponent(placeCandidates[0] ?? typed)}`); // try the next candidate if []
// 2. landmarks + ambulance
const landmarks = await get(`/api/geo/landmarks?lat=${p.lat}&lng=${p.lng}`); // if X-Geo-Partial: 1, re-fetch after ~20 s for the full set
const { landmark: hosp } = await get(`/api/geo/nearest?kind=hospital&lat=${p.lat}&lng=${p.lng}`);
const scenario = makeLiveScenario({ village: p, landmarks, lang, ambulanceStart: hosp?.pos ?? null });
// 3. turns (fold from initialCallState("LIVE"); optionally fold liveVillageExtraction(scenario) first)
const { extraction } = await post("/api/live/understand", { text, lang, village: p, landmarks });
state = applyTurn(state, extraction, scenario, Date.now(), text);
const q = state.nextQuestion && buildLiveQuestion(scenario, state, state.nextQuestion);
// 4. at >= 80: buildLiveReadback; call-taker drags the pin; POST /api/memory {scenarioId:"LIVE", ...}
```
Requests go one at a time: Nominatim allows 1 request/s, and the server throttles and
caches (memory + `DATA_DIR/geo-cache.json`, 7 days). Show a spinner: a cold landmark
lookup took 7-12 s for real towns in our tests (up to ~22 s for an empty rural area), and
a repeat takes a few ms.

---

## Limits (be honest in the demo)

- **OSM coverage varies a lot.** Cities and Kerala are well mapped. Many North Indian
  villages have few or no named temples, schools or ponds in OSM. With no candidates the
  question asks for a name or a nearby landmark, and the confidence stops at the
  mention level. See "Real-place coverage" below.
- **Houses are not mapped.** The house feature raises the confidence, but the pin stays
  on the landmark until the call-taker drags it. The 50 m radius at 95% means "near this
  landmark, the house is described", not a verified house position.
- **Internet required** for geocoding and landmarks (Nominatim and the public Overpass
  mirrors). Cached areas keep working offline for 7 days. With no internet the geo
  endpoints return 503 `{error, retryable:true}`.
- **Public Overpass is flaky.** On the test day, overpass-api.de answered 502 and the
  other mirrors were slow. Racing the mirrors and the Nominatim partial path keep the
  call going, but partial results only cover 6 kinds.
- **Nominatim usage policy**: max 1 request/s, identifying User-Agent
  (`PataBolo-prototype/0.1 (hackathon demo)`), results cached, no bulk/autocomplete use.
  Do not call search on every keystroke. Overpass public mirrors have fair-use limits and
  can return 429/504 under load; the server then tries the next mirror. For heavier use
  set `NOMINATIM_URL` / `OVERPASS_URLS` to your own instances.
- **Name matching is phonetic and heuristic.** The transliteration is rough. Christian
  names written in Latin vs. Malayalam (George / ജോർജ്) may not match unless OSM has
  `name:ml`. Very short names (2 letters) need exact matches.
- **Place candidates are heuristics.** A native-script village name is sent as-is plus a
  rough Latin form. Nominatim does not fuzzy-match, so the call-taker may need to retype
  the spelling (e.g. "Putthankadavu" -> "Puthenkadavu").
- Generated hi/ta/ml question/readback text needs native proofreading.
