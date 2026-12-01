# Live mode: real places from OpenStreetMap

The seed scenarios A/B/C are fictional and scripted. Live mode works for any town,
village or locality in India using OpenStreetMap (OSM) data:

1. The caller says the place name (the call-taker can also type it). `POST /api/live/understand`
   with `village: null` returns `placeCandidates` taken from the speech. See "Web UI" below.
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
  | "townhall" | "cinema" | "park"
  // reference-only live kinds (REFERENCE_ONLY_KINDS): never the anchor, no relation bonus
  | "locality" | "road";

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
// Additive optional fields (live only):
//   synthetic?: true      name synthesised for an unnamed OSM feature ("Temple, 300 m north of Jarang Tola");
//                         never matched by name, never used as a "near X" reference
//   line?: LatLng[][]     kind "road": simplified polylines (<= 40 points); pos = nearest point to the centre
```

`LANDMARK_KINDS: LandmarkKind[]` lists every kind. `landmarkDistanceM(p, lm)` measures to
`lm.line` when present (roads), else to `lm.pos`.

**Reference-only kinds** (`locality`, `road`; DECISIONS 34): a *named* locality ("Jarang Tola
ke paas wala mandir") narrows the anchor candidates to those within 1000 m of it, a road
("main road ke paas") to those within 150 m of its line. They never become the anchor, never
earn the relation bonus and are never ambiguous kinds, so they cannot raise confidence alone.
Locality words ("gaon", "nagar", "தெரு"...) are consumed but not reported as a mentioned kind.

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
**Query variants** (Nominatim does not fuzzy-match; DECISIONS 38). Tried in order at
1 request/s, stopping at the first that gives a settlement/locality matching the name and
hints: as typed -> Latin transliteration of native script ("रामपुर" -> "Rampur") -> suffix
words stripped ("Rampur gaon", "कोथरूड में", "... village/nagar/gram/mein") -> `name, <state>`
-> the name alone (limit 10). Structured queries work: `Rampur, Vaishali, Bihar` (commas)
and `Rampur Bihar` / `... UP` (trailing state) give *hints*; if nothing at all is found,
the last word is tried as a district (`Bhagwanpur Vaishali` -> `Bhagwanpur, Vaishali`).
No new variant starts after ~7 s.

**Ranking** of the merged, deduped results (max 8): fits the query (name + hints) ->
fewest hints missed -> name match (exact/phonetic, then whole word) -> settlement
(city/town/village/hamlet) < locality (suburb/neighbourhood/residential...) < other
feature (railway station, road, POI) < admin area (county = taluk, district: the centroid
can be kilometres from the town) -> variant order -> Nominatim order. A village that OSM
only has as the address of a POI is added as a place of its own (`id: "<poi id>_village"`,
at the POI's position). Let the call-taker choose when several remain. A `GeoPlace` can be
passed directly as `makeLiveScenario({ village: place, ... })` and as `village` in
`/api/live/understand`.

If Nominatim is unreachable, places from the bundled seed whose name matches are returned
(`X-Geo-Source: seed`; normal answers carry `X-Geo-Source: nominatim`).

### `GET /api/geo/landmarks?lat=&lng=&radius=1500`
`radius` defaults to **1500** (min 200, capped at 5000). Returns `Landmark[]` (shape above):
named features (plus, in sparse areas only, synthesised names for unnamed worship
places/schools/water tanks), duplicates merged, nearest first, max 60 per kind (25 for
`locality` / `road`), max 400.

Response headers:
- `X-Geo-Source`: `overpass` | `seed` | `nominatim-fallback` (where the data came from,
  also for cache hits).
- `X-Geo-Partial: 1`: a fuller set may follow. Re-fetch after ~8-20 s. Sent for the
  Nominatim fallback, the seed, a core-only Overpass answer, and a narrow answer while
  wider passes are still running.
- `X-Geo-Cache`: `miss` (fetched now) | `hit` (fresh cache) | `stale` (expired cache served
  instantly while it refreshes in the background).

How a cold lookup works:
1. **Overpass, two queries in parallel, all mirrors raced** (overpass-api.de,
   lz4.overpass-api.de, overpass.kumi.systems, maps.mail.ru, overpass.private.coffee).
   The *core* query (worship, school, hospital/clinic, water tanks, bus stops/stations)
   is small and returns first. The *rest* query covers other amenities, railway, water,
   river, park, bridges/wells, neighbouring settlements (`place=town|village|hamlet|
   suburb|neighbourhood|quarter` -> `locality`) and named major roads (`out geom` ->
   `road`, with `line`). If the rest has not answered 2.5 s after the core, the core set
   goes out as partial. A mirror that failed is skipped for 60 s (`/api/geo/status`
   `mirrors[].coolingDownMs`). Identical in-flight requests are shared. Each request
   times out after 20 s.
2. **Adaptive coverage:** fewer than 6 named landmarks (localities, roads and
   synthesised ones do not count) -> passes at **3 km, then 6 km**. These also return
   unnamed temples/mosques/churches/schools/water tanks. Within 3 km those get a
   synthesised name from the nearest named landmark or locality within 600 m
   ("Temple, 300 m north of Jarang Tola"; DECISIONS 35). After a 12 s widening budget,
   the narrow set goes out as partial and the widened set replaces it in the cache.
3. **Seed:** if Overpass has not answered within **2.5 s** (or has failed) and the place
   is within 1.5 km of a place in the bundled `apps/server/data/geo-seed.json` (8 demo
   places, see below), the seed set is returned at once (`X-Geo-Source: seed`, partial).
4. **Nominatim partial path:** otherwise, after **6 s** (or when every mirror has
   failed), 6 viewbox-bounded Nominatim POI searches run (temple, mosque, church, school,
   hospital, bus stop). Their result is returned only if it is not empty
   (`X-Geo-Source: nominatim-fallback`, partial).
5. Partial answers are cached for 10 minutes and replaced when the full Overpass result
   arrives in the background.
6. **Repeat lookups** (same lat/lng to 4 decimals and same radius) come from the cache
   (memory + `DATA_DIR/geo-cache.json`) in a few ms. They are fresh for 7 days and served
   *stale* up to 30 days: returned instantly, then refreshed in the background. Only a
   live Overpass answer may replace them. Nothing is prewarmed at startup.

**Seed places** (`node apps/server/scripts/prefetch-geo.mjs` regenerates them; full
Overpass answers only): Kothrud (Pune), Kudappanakunnu (Thiruvananthapuram), Mannargudi,
Hajipur (Bihar), Lanka (Varanasi), Jayanagar (Bengaluru), Navrangpura (Ahmedabad),
Ballygunge (Kolkata). Each has its search hit, the 1500 m landmark set and the nearest
hospital. With no network at all, these places still work end to end.

**When everything fails** (no cache, no seed nearby, all Overpass mirrors and the
Nominatim fallback, e.g. no internet in a non-demo place): the response is **HTTP 503**
`{"error":"all Overpass mirrors failed: <per-mirror reasons>","retryable":true}`
(502 instead of 503 only if every mirror returned a malformed answer).
The server never crashes. The UI should show "Map data unavailable, retry", keep the call
going with the village pin only, and offer a Retry button. Invalid parameters give 400
`{error, retryable:false}`. An area with **no named landmarks in OSM** returns `200 []`,
which is not an error: show "No mapped landmarks here, ask for a nearby landmark's name"
and let the call-taker place the pin by hand.

**Real-place measurement, 2026-12-01** (`node apps/server/scripts/measure-geo.mjs`: production
config with the seed, empty cache, default 1500 m radius; it skips when offline). Public
Overpass was badly degraded that day: overpass-api.de and z. answered 502 "at capacity",
kumi and private.coffee timed out, mail.ru returned dispatcher errors, and lz4. answered in
30-120 s. So most cold lookups were served by the partial paths. The rows for Bhagwanpur,
Rampur and Piprahwa are a re-run after the mirror-cooldown fix (DECISIONS 36): in the
first run all mirrors were cooling down and those three got an instant 503. "Named core"
excludes localities, roads and synthesised names. Kinds: tmp temple, hosp hospital,
sch school, bus bus stop, chu church, msq mosque, gur gurudwara, loc locality, brg bridge,
mkt market, rail railway, tank water tank.

| Place (query) | Search top hit | Correct? | Landmarks (named core / total) | By kind | Cold | Warm | Source | Nearest hospital |
|---|---|---|---|---|---|---|---|---|
| city: Indiranagar, Bengaluru | Indiranagar, Jogpalya, Bengaluru Central City Corporation [suburb] | yes | 228 / 228 | tmp 60, hosp 60, sch 51, bus 39, chu 10, msq 6, tank 2 | 11.5 s | 0 ms | overpass (partial) | Hospital (3.71 km) |
| city: Mylapore Chennai | Mylapore, Zone 9 Teynampet, Chennai [suburb] | yes | 92 / 92 | hosp 32, bus 29, sch 20, chu 6, tmp 5 | 5.6 s | 0 ms | nominatim-fallback (partial) | CSI Kalyani Hospital (1.32 km) |
| city: Gomti Nagar Lucknow | Gomti Nagar, Lucknow, Uttar Pradesh [suburb] | yes | 19 / 19 | hosp 13, sch 6 | 6.0 s | 0 ms | nominatim-fallback (partial) | Forrd Hospital / Nova Hospital Ltd. (0.09 km) |
| town: Mannargudi | Mannargudi, Thiruvarur, Tamil Nadu [town] | yes | 57 / 66 | hosp 46, road 7, tmp 3, loc 2, brg 2, mkt 1, bus 1, park 1, fuel 1, rail 1, sch 1 | 2 ms | 0 ms | seed (partial) | M.S Hospital (0.48 km) |
| town: Bhagwanpur Vaishali | Bhagwanpur, Vaishali, Bihar [town] | yes | 4 / 6 | bank 2, road 2, rail 1, fuel 1 | 22.1 s | 0 ms | overpass (partial) | Mani Mahadev Emergency Hospital (2.41 km) |
| town: Pushkar | Pushkar, Pushkar Tehsil, Ajmer [town] | yes | 23 / 23 | tmp 17, sch 3, gur 1, bus 1, hosp 1 | 5.4 s | 0 ms | nominatim-fallback (partial) | Shree Charbhuja Hospital (4.83 km) |
| village: Rampur, Vaishali, Bihar | SubCentre, Jarang Rampur, Fakuli - Lalganj Road [healthcare] | yes | 0 / 0 |  | 32.0 s | 0 ms | overpass (partial) | Lalganj (8.24 km) |
| village: Piprahwa | SubCentre, Piprahwa Joga Gaon, SH96A [healthcare] | yes | 0 / 0 |  | 21.3 s | 0 ms | overpass (partial) | distict hospital (15.47 km) |
| village: Rohet, Pali | none | NO | - / - | - | - | - | - | - |
| village: Raghurajpur, Puri | Raghurajpur, Chandanpur, Puri [village] | yes | 4 / 4 | tmp 3, bus 1 | 6.0 s | 0 ms | nominatim-fallback (partial) | CHC, Chandanpur (2.24 km) |
| village: Kanadukathan | Kanadukathan, Karaikkudi, Sivagangai [village] | yes | 1 / 1 | hosp 1 | 11.9 s | 0 ms | nominatim-fallback (partial) | Government Hospital Kanadukathan (0.86 km) |
| village: Kumbalangi | Kumbalangi, Kochi, Ernakulam [village] | yes | 30 / 30 | bus 12, tmp 8, chu 5, sch 4, hosp 1 | 6.6 s | 0 ms | nominatim-fallback (partial) | St. Joseph's Hospital (2.61 km) |

What this shows, honestly:
- **Search is right for 11 of 12.** "Rohet, Pali" (Rajasthan) is not in Nominatim at all
  (no variant finds it). For "Rampur, Vaishali, Bihar" and "Piprahwa" OSM has no settlement
  of that name in its index: the best hits are health sub-centres *in* the right
  village/district ("SubCentre, Jarang Rampur", Vaishali; "SubCentre, Piprahwa Joga
  Gaon"). They rank first because they match the district/state hints and contain the
  name. The call-taker confirms.
- **Rural Bihar/UP is thin in OSM itself, not only slow.** Even with no time limit (no
  budgets, 60 s per request, widening to 6 km) Bhagwanpur (Vaishali) returned 3 named
  landmarks (1 hospital, 2 schools) after 126 s, and there were no unnamed features with a
  named neighbour to describe. Jarang Rampur gave only a road and a bridge, because the
  core query failed on every mirror. The question then asks for a nearby landmark's name.
- **Cities and Kerala are fine** even on this bad day: Indiranagar had 228 landmarks in
  11.5 s (core first, rest still loading), and Kumbalangi village 30.
- **Warm lookups take 0-3 ms.** A seed place answers in 2 ms (Mannargudi). In a container
  with no network and an invalid `OVERPASS_URLS`, Kothrud returned its 192 seed landmarks
  (`X-Geo-Source: seed`, `X-Geo-Partial: 1`), search returned the seed place and nearest
  hospital returned the seed hospital. A non-seed place returned a clean 503.

Earlier numbers (2026-11-30, before this change): Kothrud 8.9 s / 161 landmarks,
Kudappanakunnu 7.4 s / 86, Mannargudi 11.8 s / 20 (Nominatim partial), rural Vaishali
21.8 s / 0.

OSM tags used: `amenity` = place_of_worship (religion -> temple/church/mosque/gurudwara;
unknown religion is guessed from the name, default temple; crematoria and burial grounds
are skipped), school, college/university, hospital/clinic, pharmacy, bank, atm,
post_office, police, marketplace, bus_station, fuel, community_centre, townhall, cinema,
ferry_terminal; `highway=bus_stop`; `railway=station|halt`;
`man_made=water_tower|water_tank|water_well|bridge`; `natural=water`; `waterway=river`;
`leisure=park`; `healthcare=hospital`; `place=town|village|hamlet|suburb|neighbourhood|quarter`
(nodes, kind `locality`); `highway=trunk|primary|secondary|tertiary` with a name (or a `ref`
for trunk/primary; kind `road`). The Nominatim fallback can also return named trees
(banyan/peepal only).

### `GET /api/geo/nearest?kind=hospital&lat=&lng=`
`kind`: `hospital` (default) | `police` | `fuel_station`. The nearest named one within 8 km,
else within 25 km. Hospitals: `amenity=hospital` is preferred over `healthcare=hospital`,
and obviously specialist places (eye/netra, dental, clinic, skin, IVF, veterinary,
diagnostic/lab, physio, AYUSH) are used only when no proper hospital is in range
(DECISIONS 39). If Overpass is down, one viewbox-bounded Nominatim search is used instead,
then the seed's hospital:
`{ landmark: Landmark | null, distanceKm: number | null }`. Use it as the simulated
ambulance start, and fall back to the default when it is null.

### `GET /api/geo/status`
`{ liveEnabled: true, nominatimUrl, overpassUrls: string[], cacheEntries: number,
mirrors: [{ url, coolingDownMs }], seedPlaces: number }` (the last two are additive).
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

## Web UI: voice-first live call (`/live`)

`/live` (Home card "Any place in India (live): Just say where the patient is.") opens straight into
an answered live call: mic ready (Space / click), caller language selector (default Hindi), no
place yet. Caller GPS is not needed. Code: `apps/web/src/live/` (pure `placeMatch.ts`,
`liveScenario.ts`, the `useLiveFlow.ts` hook) and `components/LivePanel.tsx`.

1. **Before the place is known** the scenario is a placeholder (village id `""`, no landmarks).
   Turns are shown in the transcript but not scored (confidence 0, no clue chips); the question
   card asks "Where is the patient? Which village or locality, and which district?" in the caller
   language. A place-only turn ("कोथरूड पुणे") is kept even though nothing else was extracted.
2. **Each turn without a place** goes through `POST /api/live/understand` with `village: null`
   (client fallback: `extractRules` + `extractPlaceCandidates`). `placeQueries` merges the core
   candidates, the server's `placeCandidates` and `villageQuery`, each native-script candidate
   followed by its Latin form (`toLatinTitle`). Up to 4 are searched one by one
   (`/api/geo/search`, cached per session), stopping as soon as one is decisive, then up to 2
   refinement queries: the Latin names of close non-settlement hits (Nominatim finds "कोथरूड" only
   as a metro station; its name "Kothrud" then finds the locality).
3. **`decidePlace`** scores each result: name similarity (same script directly, else phonetic
   skeletons; word windows so "Kothrud Pune" matches "Kothrud"), settlement type, and context
   (another word of the transcript matches the district / state / parent city in its address).
   - *strong* = settlement type + similarity >= 0.8. Strong hits within 4 km are one place
     (Nominatim returns suburb + residential + admin). A strong hit whose name is the address of
     another strong hit ("Pune" for "Kothrud, Pune") is context and is dropped.
   - exactly one strong place -> **auto-select**; several -> auto only if exactly one has
     context ("மன்னார்குடி, திருவாரூர் மாவட்டம்" picks the town, not the Cuddalore village);
   - otherwise strong / plausible (similarity >= 0.65, never a road) -> **"Which place?"** chooser
     (name, district, state, type; max 5; "None of these: search instead");
   - none -> toast, and the "Set place manually" box gets the heard candidate and focus
     (Escape gives Space back to the mic).
4. **Place set** (spoken, chosen or searched): chip `Place: X, District, State (heard "Y") · change`
   ("set by you" when searched). The village counts (+20) via `liveVillageExtraction`, every turn
   is re-understood against the new scenario and replayed (build.md sec 12), and the landmarks
   load: progress text with seconds, Retry on error (and after 20 s), the transcript is never
   blocked. When they arrive the scenario is rebuilt and **all turns are re-understood and
   replayed again**, so nothing said before is lost. Fewer than 6 landmarks shows "Few mapped
   landmarks here; ask for a nearby larger landmark (bus stand, school, temple, hospital, bank)".
   A partial result (`X-Geo-Partial: 1`) is re-fetched once after 8 s and re-scored. The nearest
   hospital is fetched afterwards in the background (ambulance start only, no re-score).
5. **Controls**: "change" re-opens the search (the transcript stays); **R / Demo tools "Reset call
   (keep place)"** clears the transcript and keeps the place and landmarks; **"New place"** (call
   bar, also in Demo tools) starts a clean live call. Changing the caller language rebuilds the
   scenario and re-scores. Navigating to `/live` resumes the current live call; the Home card
   always starts a new one. **P** shows the live practice lines (real places, CALL_SCRIPTS.md).
6. Re-scoring runs in the same serial queue as caller turns, so turns and replays never
   interleave.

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
  mention level. See the real-place measurement under `GET /api/geo/landmarks`.
- **Houses are not mapped.** The house feature raises the confidence, but the pin stays
  on the landmark until the call-taker drags it. The 50 m radius at 95% means "near this
  landmark, the house is described", not a verified house position.
- **Internet required** for geocoding and landmarks (Nominatim and the public Overpass
  mirrors), except for the 8 bundled seed places. Cached areas keep working offline (fresh
  7 days, served stale up to 30 days). With no internet, a place that is neither cached
  nor seeded gets 503 `{error, retryable:true}`.
- **Public Overpass is flaky.** On 2026-12-01 it was mostly down (see the measurement).
  Racing the mirrors, the cooldowns, the seed and the Nominatim partial path keep the call
  going, but Nominatim partial results only cover 6 kinds, and rural areas can come back
  empty until Overpass recovers. For a real deployment run your own Overpass
  (`OVERPASS_URLS`).
- **Nominatim usage policy**: max 1 request/s, identifying User-Agent
  (`PataBolo-prototype/0.1 (hackathon demo)`), results cached, no bulk/autocomplete use.
  Do not call search on every keystroke. Overpass public mirrors have fair-use limits and
  can return 429/504 under load; the server then tries the next mirror. For heavier use
  set `NOMINATIM_URL` / `OVERPASS_URLS` to your own instances.
- **Name matching is phonetic and heuristic.** The transliteration is rough. Christian
  names written in Latin vs. Malayalam (George / ജോർജ്) may not match unless OSM has
  `name:ml`. Name words shorter than 3 letters and yes/no words are never used to match a
  name (DECISIONS 40), so "Jay Bhavani Nagar" is found by its kind (bus stop), not its name.
- **Place candidates are heuristics.** A native-script village name is sent as-is plus a
  rough Latin form. Nominatim does not fuzzy-match. The server tries variants
  (transliteration, suffix words stripped, `name, district/state`), but a misspelling
  ("Putthankadavu" for "Puthenkadavu") still has to be retyped.
- Generated hi/ta/ml question/readback text needs native proofreading.
