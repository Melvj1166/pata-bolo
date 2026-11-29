# BUILD.md — Pata Bolo prototype

> **For the coding agent:** this file is the single source of truth. Build exactly what is described here, in the phase order of section 13, and do not stop until every check in section 14 passes **inside Docker**. Do not invent features, change numbers, rename things, or "improve" the scoring. If something is ambiguous, choose the simplest option that satisfies the acceptance checks and write the decision down in `DECISIONS.md`.

---

## 0. How to run this with oh-my-claudecode

From the repo root (empty folder containing only this file), inside Claude Code with oh-my-claudecode installed:

```
ralph: Read BUILD.md fully. Implement it phase by phase (section 13). After each phase, run that phase's checks. Do not stop until every acceptance check in section 14 passes inside Docker.
```

`autopilot: Build the project described in BUILD.md` also works. If you only want one phase, say so: `autopilot: Do Phase 3 of BUILD.md only`.

---

## 1. What we are building (context)

**Pata Bolo** ("say the address") is a voice AI for India's 108/112 emergency call-takers.

Tagline: **"GPS tells the ambulance where the caller is. Pata Bolo tells it where the patient is."**

The problem: Indian emergency callers are often not with the patient. For example, a son in Hyderabad calls about his father, who has collapsed in a village in Bihar, or a grandmother calls from a feature phone with no GPS. In those cases caller GPS is wrong or missing, and the only location information is spoken landmarks ("behind the Hanuman mandir, past the rice mill, blue gate"). Pata Bolo listens to the caller turn by turn, pulls the landmarks out, shows candidates on a map, suggests the one question that removes ambiguity, and lets the human call-taker confirm a pin before dispatch.

**This prototype is for a recorded YouTube demo video.** It must be visually polished, fully deterministic in Demo Mode, and work offline from paid APIs. Live speech (Wispr Flow API) and LLM understanding are optional enhancements that switch on only when keys are present.

### Non-goals (do NOT build)
- No login, users, auth, or multi-tenant anything.
- No real geocoding of real villages, and no Google Maps. All villages are fictional seed data.
- No real routing engine. Draw a straight line from the ambulance to the pin.
- No database server. Landmark Memory is a JSON file on a Docker volume.
- No mobile app. The driver view is a phone-sized web page.

---

## 2. Tech stack (fixed)

| Layer | Choice |
|---|---|
| Runtime | Node.js 20 (Alpine in Docker) |
| Language | TypeScript everywhere (`strict: true`) |
| Monorepo | npm workspaces |
| Frontend | Vite + React 18 + TypeScript, Tailwind CSS, Zustand for state, React Router |
| Map | Leaflet + react-leaflet, OpenStreetMap tiles (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, attribution required) |
| Fonts | `@fontsource/inter`, `@fontsource/noto-sans-devanagari`, `@fontsource/noto-sans-tamil`, `@fontsource/noto-sans-malayalam` (bundled; no Google Fonts CDN) |
| Backend | Express + TypeScript, Zod for validation |
| Fuzzy matching | `fastest-levenshtein` |
| LLM (optional) | `@anthropic-ai/sdk` |
| Tests | Vitest (unit), Playwright (e2e, optional phase) |
| Container | Docker multi-stage build + Docker Compose |

---

## 3. Repository layout

```
pata-bolo/
├─ BUILD.md                 (this file)
├─ DECISIONS.md             (agent writes any judgement calls here)
├─ README.md                (short: what it is, how to run)
├─ package.json             (workspaces: apps/*, packages/*)
├─ tsconfig.base.json
├─ Dockerfile
├─ docker-compose.yml
├─ docker-compose.dev.yml
├─ .dockerignore
├─ .env.example
├─ packages/
│  └─ core/                 (pure TS, no DOM, no Node APIs; shared by web + server)
│     ├─ src/types.ts
│     ├─ src/seed/scenarios.ts
│     ├─ src/seed/lexicon.ts
│     ├─ src/normalize.ts
│     ├─ src/extractRules.ts
│     ├─ src/scoring.ts
│     ├─ src/geo.ts          (haversine)
│     ├─ src/index.ts
│     └─ test/*.test.ts
├─ apps/
│  ├─ server/
│  │  ├─ src/index.ts       (Express app, serves API + built web)
│  │  ├─ src/routes/*.ts
│  │  ├─ src/wispr.ts
│  │  ├─ src/llm.ts
│  │  └─ src/memoryStore.ts
│  └─ web/
│     ├─ index.html
│     ├─ src/main.tsx
│     ├─ src/App.tsx
│     ├─ src/store.ts
│     ├─ src/pages/Home.tsx
│     ├─ src/pages/Console.tsx
│     ├─ src/pages/Driver.tsx
│     ├─ src/pages/Memory.tsx
│     ├─ src/components/*.tsx
│     └─ src/audio/recordWav.ts
└─ e2e/                     (optional Playwright tests)
```

Root `package.json` scripts: `build` (core → server → web), `test` (vitest in core), `dev` (server + vite concurrently), `start` (node apps/server/dist/index.js), `lint` (tsc --noEmit for all).

---

## 4. Docker (required)

The whole app runs as **one container**. Express serves the API under `/api/*` and the built React app for every other path (SPA fallback to `index.html`).

### 4.1 Dockerfile (multi-stage)

```dockerfile
# ---- deps ----
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci

# ---- build ----
FROM deps AS build
COPY . .
RUN npm run build

# ---- test (docker build --target test .) ----
FROM build AS test
RUN npm test

# ---- runtime ----
FROM node:20-alpine AS runtime
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
RUN mkdir -p /data && chown -R node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://localhost:8080/api/health || exit 1
CMD ["node", "apps/server/dist/index.js"]
```

`packages/core` must compile to `dist/` and its `package.json` must point `main`/`types` at `dist`, so the server can import it at runtime. The server finds the web build at `path.resolve(__dirname, "../../web/dist")`.

### 4.2 docker-compose.yml

```yaml
services:
  app:
    build:
      context: .
      target: runtime
    image: pata-bolo:latest
    ports:
      - "8080:8080"
    env_file:
      - .env
    volumes:
      - pata-data:/data
    restart: unless-stopped
volumes:
  pata-data:
```

### 4.3 docker-compose.dev.yml (hot reload, optional for humans)

Runs `node:20-alpine`, mounts the repo, runs `npm ci && npm run dev`, and exposes 5173 (Vite) and 8080 (API). Vite proxies `/api` to `http://localhost:8080`.

### 4.4 .env.example

```
# All optional. With nothing set, the app runs fully in Demo Mode.
WISPR_API_KEY=
ANTHROPIC_API_KEY=
LLM_MODEL=claude-haiku-5-5
PORT=8080
DATA_DIR=/data
```

If `.env` is missing, compose fails, so `README.md` must say `cp .env.example .env` first. Never commit `.env`. Add it to `.gitignore` and `.dockerignore`.

### 4.5 .dockerignore
`node_modules`, `**/node_modules`, `**/dist`, `.env`, `.git`, `e2e/test-results`, `playwright-report`.

### 4.6 Commands that must work
```
cp .env.example .env
docker build --target test -t pata-bolo-test .     # unit tests pass
docker compose up --build -d                        # app on http://localhost:8080
curl http://localhost:8080/api/health               # {"ok":true}
```

---

## 5. Core types (`packages/core/src/types.ts`)

```ts
export type Lang = "hi" | "ta" | "ml" | "en";
export type LatLng = { lat: number; lng: number };

export type LandmarkKind =
  | "temple" | "church" | "school" | "rice_mill" | "pond" | "bus_stand"
  | "water_tank" | "banyan" | "ferry" | "residence";

export interface Landmark {
  id: string;                 // e.g. "A_hanuman"
  kind: LandmarkKind;
  name: Record<"en" | Lang, string> | Record<string, string>; // display names
  instanceAliases: string[];  // words that identify THIS instance (e.g. "hanuman"), may be []
  featureAliases?: string[];  // residence only: "neela gate", "blue gate"...
  pos: LatLng;
}

export interface ScriptedTurn {
  native: string;             // native script
  roman: string;              // romanised (what Wispr Flow Hinglish may output)
  en: string;                 // English translation
}

export interface QuestionText { native: string; roman: string; en: string; }

export interface Scenario {
  id: "A" | "B" | "C";
  title: string;
  lang: Lang;                 // caller language
  callerStory: string;        // one line for the scenario card
  callerGps: LatLng | null;   // null = feature phone, show "No caller GPS"
  callerGpsLabel: string;     // "Hyderabad" | "Chennai" | "No caller GPS (feature phone)"
  village: { id: string; names: string[]; centre: LatLng; display: string };
  landmarks: Landmark[];
  anchorKind: LandmarkKind;   // the ambiguous landmark type (temple/church)
  targetResidenceId: string;
  ambulanceStart: LatLng;
  turns: ScriptedTurn[];      // exactly 4: three location turns + final "yes"
  questions: { ambiguousAnchor: QuestionText; houseDirection: QuestionText };
  readback: { native: string; en: string };
  driverDirections: Partial<Record<Lang, string>>; // en + hi + scenario lang
}

export interface Extraction {
  villageId: string | null;
  kindsMentioned: LandmarkKind[];
  instanceIds: string[];      // specific landmarks identified (incl. residence)
  relations: ("behind" | "near" | "past" | "opposite")[];
  unclearWords: string[];
  translationEn: string | null;
  source: "rules" | "llm";
}

export interface CallState {
  scenarioId: Scenario["id"];
  turnsText: { text: string; en: string | null; unclear: string[] }[];
  villageFound: boolean;
  anchorResolvedId: string | null;  // which temple/church instance
  anchorMentioned: boolean;
  relationBonus: boolean;
  residenceId: string | null;
  confidence: number;               // 0..95
  radiusM: 1000 | 300 | 50;
  estimate: LatLng | null;          // centre of the confidence circle / patient pin
  candidates: string[];             // landmark ids to highlight (pulse)
  greyed: string[];                 // eliminated landmark ids
  nextQuestion: "ambiguousAnchor" | "houseDirection" | null;
  conflict: boolean;                // last turn contradicted an earlier one
  questionsAsked: number;
  startedAt: number;                // ms timestamp of first turn
  pinnedAt: number | null;          // ms timestamp when confidence first reached >= 80
}
```

---

## 6. Seed data (`packages/core/src/seed/scenarios.ts`) — use exactly

All villages are **fictional**. Show "Fictional demo data" in small text on the map.

### Scenario A — Hindi / Hinglish
- title: `Son in Hyderabad, father in Bihar`
- lang `hi`; callerGps `{17.3850, 78.4867}` label `Hyderabad`
- village: id `rampur`, names `["rampur","raampur","रामपुर"]`, centre `{25.9500, 85.3500}`, display `Rampur, Bihar`
- ambulanceStart `{25.9300, 85.3300}`
- anchorKind `temple`, targetResidenceId `A_house`

| id | kind | display (en / hi) | instanceAliases | pos |
|---|---|---|---|---|
| A_hanuman | temple | Hanuman Mandir / हनुमान मंदिर | hanuman, hanumaan, hanumanji, हनुमान | 25.9510, 85.3505 |
| A_shiv | temple | Shiv Mandir / शिव मंदिर | shiv, shiva, shivji, शिव | 25.9475, 85.3480 |
| A_school | school | Government School / सरकारी स्कूल | — | 25.9515, 85.3512 |
| A_ricemill | rice_mill | Rice Mill / राइस मिल | — | 25.9520, 85.3520 |
| A_pond | pond | Pond / तालाब | — | 25.9490, 85.3530 |
| A_house | residence | Blue-gate house / नीले गेट वाला घर | featureAliases: neela gate, nila gate, neele gate, नीला गेट, नीले गेट, blue gate | 25.9524, 85.3526 |

Turns:
1. native `पापा गिर गए हैं, रामपुर में, मंदिर के पीछे वाला घर।` · roman `Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar.` · en `Dad has fallen, in Rampur, the house behind the temple.`
2. native `हनुमान मंदिर, स्कूल के पास वाला।` · roman `Hanuman mandir, school ke paas wala.` · en `Hanuman temple, the one near the school.`
3. native `हाँ, राइस मिल के आगे, नीला गेट।` · roman `Haan, rice mill ke aage, neela gate.` · en `Yes, past the rice mill, blue gate.`
4. native `हाँ, सही है।` · roman `Haan, sahi hai.` · en `Yes, that's right.`

Questions:
- ambiguousAnchor: native `रामपुर में दो मंदिर हैं। हनुमान मंदिर या शिव मंदिर?` · roman `Rampur mein do mandir hain. Hanuman mandir ya Shiv mandir?` · en `There are two temples in Rampur. Hanuman Mandir or Shiv Mandir?`
- houseDirection: native `मंदिर से घर किस तरफ़ है? राइस मिल की तरफ़?` · roman `Mandir se ghar kis taraf hai? Rice mill ki taraf?` · en `Which side of the temple is the house? Towards the rice mill?`

Readback: native `नीले गेट वाला घर, राइस मिल के आगे, हनुमान मंदिर के पास, रामपुर। सही है?` · en `Blue-gate house, past the rice mill, near Hanuman Mandir, Rampur. Correct?`

Driver directions:
- en `Go to Hanuman Mandir in Rampur. Pass the government school and continue towards the rice mill. The house with the blue gate is just past the rice mill.`
- hi `रामपुर में हनुमान मंदिर जाइए। सरकारी स्कूल के आगे से राइस मिल की तरफ़ चलिए। राइस मिल के ठीक आगे नीले गेट वाला घर है।`

### Scenario B — Tamil
- title: `Daughter in Chennai, mother near Madurai`
- lang `ta`; callerGps `{13.0827, 80.2707}` label `Chennai`
- village: id `pudhur`, names `["pudhur","puthur","புதூர்"]`, centre `{9.9800, 78.0500}`, display `Pudhur, near Madurai`
- ambulanceStart `{9.9600, 78.0700}`
- anchorKind `temple`, targetResidenceId `B_house`

| id | kind | display (en / ta) | instanceAliases | pos |
|---|---|---|---|---|
| B_mt_bus | temple | Mariamman Kovil (bus stand) / மாரியம்மன் கோவில் (பஸ் ஸ்டாண்ட்) | — | 9.9812, 78.0488 |
| B_mt_tank | temple | Mariamman Kovil (water tank) / மாரியம்மன் கோவில் (தண்ணீர் தொட்டி) | — | 9.9788, 78.0516 |
| B_busstand | bus_stand | Bus Stand / பஸ் ஸ்டாண்ட் | — | 9.9816, 78.0482 |
| B_tank | water_tank | Water Tank / தண்ணீர் தொட்டி | — | 9.9784, 78.0522 |
| B_house | residence | Green-door house / பச்சை கதவு வீடு | featureAliases: pachai kadhavu, pacha kadavu, pachai kathavu, பச்சை கதவு, green door | 9.9785, 78.0510 |

Both temples are "Mariamman". They can only be told apart by a nearby unique landmark. That is the point of this scenario.

Turns:
1. native `அம்மா கீழே விழுந்துட்டாங்க, புதூர்ல, மாரியம்மன் கோவில் பக்கத்துல வீடு.` · roman `Amma keezhe vizhunthutaanga, Pudhur-la, Mariamman kovil pakkathula veedu.` · en `Mother has fallen, in Pudhur, the house next to the Mariamman temple.`
2. native `தண்ணீர் தொட்டி பக்கத்துல இருக்க கோவில்.` · roman `Thanneer thotti pakkathula irukka kovil.` · en `The temple near the water tank.`
3. native `கோவில் பின்னாடி, பச்சை கதவு வீடு.` · roman `Kovil pinnaadi, pachai kadhavu veedu.` · en `Behind the temple, the house with the green door.`
4. native `ஆமா, சரி.` · roman `Aamaa, sari.` · en `Yes, correct.`

Questions:
- ambiguousAnchor: native `புதூர்ல ரெண்டு மாரியம்மன் கோவில் இருக்கு. பஸ் ஸ்டாண்ட் பக்கத்துலயா, தண்ணீர் தொட்டி பக்கத்துலயா?` · roman `Pudhur-la rendu Mariamman kovil irukku. Bus stand pakkathulaya, thanneer thotti pakkathulaya?` · en `There are two Mariamman temples in Pudhur. The one near the bus stand or near the water tank?`
- houseDirection: native `கோவில்லேருந்து வீடு எந்தப் பக்கம்?` · roman `Kovil-lerundhu veedu endha pakkam?` · en `Which side of the temple is the house?`

Readback: native `பச்சை கதவு வீடு, தண்ணீர் தொட்டி பக்கத்து மாரியம்மன் கோவில் பின்னால், புதூர். சரியா?` · en `Green-door house behind the Mariamman temple near the water tank, Pudhur. Correct?`

Driver directions:
- en `Go to Pudhur and take the road past the water tank. Stop at the Mariamman temple next to the tank. The house with the green door is right behind the temple.`
- hi `पुदूर जाइए और पानी की टंकी वाली सड़क लीजिए। टंकी के पास वाले मारियम्मन मंदिर पर रुकिए। हरे दरवाज़े वाला घर मंदिर के ठीक पीछे है।`
- ta `புதூருக்குச் சென்று தண்ணீர் தொட்டி வழியாகச் செல்லுங்கள். தொட்டி பக்கத்தில் உள்ள மாரியம்மன் கோவிலில் நிறுத்துங்கள். பச்சை கதவு வீடு கோவிலுக்கு நேர் பின்னால் உள்ளது.`

### Scenario C — Malayalam
- title: `Grandmother on a feature phone, Kerala`
- lang `ml`; callerGps `null` label `No caller GPS (feature phone)`
- village: id `puthenkadavu`, names `["puthenkadavu","puthankadavu","പുത്തൻകടവ്","പുത്തൻകടവിൽ"]`, centre `{9.9500, 76.4500}`, display `Puthenkadavu, Kerala`
- ambulanceStart `{9.9700, 76.4300}`
- anchorKind `church`, targetResidenceId `C_house`

| id | kind | display (en / ml) | instanceAliases | pos |
|---|---|---|---|---|
| C_ch_ferry | church | St. George's Church (ferry) / സെന്റ് ജോർജ് പള്ളി | george, ജോർജ് | 9.9512, 76.4486 |
| C_ch_banyan | church | St. Mary's Church (banyan) / സെന്റ് മേരീസ് പള്ളി | mary, marys, മേരീസ് | 9.9490, 76.4514 |
| C_ferry | ferry | Ferry point / കടവ് | — | 9.9518, 76.4478 |
| C_banyan | banyan | Fallen banyan tree / വീണ ആൽമരം | — | 9.9486, 76.4520 |
| C_house | residence | Yellow-wall house / മഞ്ഞ മതിലുള്ള വീട് | featureAliases: manja mathil, manja mathilulla, മഞ്ഞ മതിൽ, മഞ്ഞ മതിലുള്ള, yellow wall | 9.9493, 76.4519 |

Turns:
1. native `എന്റെ ഭർത്താവ് വീണു, പുത്തൻകടവ്, പള്ളിയുടെ അടുത്ത വീട്.` · roman `Ente bharthavu veenu, Puthenkadavu, palliyude adutha veedu.` · en `My husband fell, Puthenkadavu, the house near the church.`
2. native `വീണ ആൽമരത്തിന്റെ അടുത്തുള്ള പള്ളി.` · roman `Veena aalmarathinte aduthulla palli.` · en `The church near the fallen banyan tree.`
3. native `പള്ളിയുടെ എതിരെ, മഞ്ഞ മതിലുള്ള വീട്.` · roman `Palliyude ethire, manja mathilulla veedu.` · en `Opposite the church, the house with the yellow wall.`
4. native `അതെ, ശരിയാണ്.` · roman `Athe, sheriyaanu.` · en `Yes, that's right.`

Questions:
- ambiguousAnchor: native `പുത്തൻകടവിൽ രണ്ട് പള്ളി ഉണ്ട്. കടവിന്റെ അടുത്തുള്ളതോ, ആൽമരത്തിന്റെ അടുത്തുള്ളതോ?` · roman `Puthenkadavil randu palli undu. Kadavinte aduthullatho, aalmarathinte aduthullatho?` · en `There are two churches in Puthenkadavu. The one near the ferry or near the banyan tree?`
- houseDirection: native `പള്ളിയിൽ നിന്ന് വീട് ഏത് ഭാഗത്താണ്?` · roman `Palliyil ninnu veedu ethu bhaagathaanu?` · en `Which side of the church is the house?`

Readback: native `മഞ്ഞ മതിലുള്ള വീട്, വീണ ആൽമരത്തിനടുത്തുള്ള പള്ളിയുടെ എതിരെ, പുത്തൻകടവ്. ശരിയാണോ?` · en `Yellow-wall house opposite St. Mary's church near the fallen banyan, Puthenkadavu. Correct?`

Driver directions:
- en `Go to Puthenkadavu and find the fallen banyan tree. St. Mary's church is next to it. The house with the yellow wall is directly opposite the church.`
- hi `पुथेनकडवु जाइए और गिरा हुआ बरगद का पेड़ ढूँढिए। उसके पास सेंट मैरी चर्च है। पीली दीवार वाला घर चर्च के ठीक सामने है।`
- ml `പുത്തൻകടവിൽ ചെന്ന് വീണുകിടക്കുന്ന ആൽമരം കണ്ടെത്തുക. അതിനടുത്താണ് സെന്റ് മേരീസ് പള്ളി. മഞ്ഞ മതിലുള്ള വീട് പള്ളിയുടെ നേരെ എതിർവശത്താണ്.`

> Native-language strings should be proofread by a native speaker before the final video. Keep them in this one file so they are easy to fix.

---

## 7. Lexicon (`packages/core/src/seed/lexicon.ts`)

Landmark-kind words are **per language**, because the same word means different things in different languages. "palli" is a **school** in Tamil but a **church** in Malayalam. The rule extractor must use only the caller's scenario language plus English.

```ts
export const KIND_WORDS: Record<Lang, Partial<Record<LandmarkKind, string[]>>> = {
  hi: {
    temple: ["mandir","mandeer","मंदिर"],
    school: ["school","skool","स्कूल","vidyalay","विद्यालय"],
    rice_mill: ["rice mill","raais mil","राइस मिल","chawal mill","चावल मिल"],
    pond: ["talab","taalaab","तालाब","pokhar","पोखर"],
    residence: ["ghar","घर","makaan","मकान"],
  },
  ta: {
    temple: ["kovil","koil","கோவில்","கோயில்"],
    school: ["palli","பள்ளி","school"],
    bus_stand: ["bus stand","பஸ் ஸ்டாண்ட்","perundhu nilaiyam","பேருந்து நிலையம்"],
    water_tank: ["thanneer thotti","thanni thotti","தண்ணீர் தொட்டி","தண்ணி தொட்டி"],
    residence: ["veedu","வீடு"],
  },
  ml: {
    church: ["palli","പള്ളി"],
    banyan: ["aalmaram","aal maram","aalmarathinte","ആൽമര"],
    ferry: ["kadavu","kadavinte","കടവ്","കടവിന്റെ"],
    residence: ["veedu","വീട്"],
  },
  en: {
    temple: ["temple","mandir","kovil"],
    church: ["church"],
    school: ["school"],
    rice_mill: ["rice mill"],
    pond: ["pond"],
    bus_stand: ["bus stand"],
    water_tank: ["water tank","tank"],
    banyan: ["banyan"],
    ferry: ["ferry","jetty"],
    residence: ["house","home"],
  },
};

export const RELATION_WORDS = {
  behind:   ["peeche","पीछे","pinnaadi","பின்னாடி","பின்னால்","pinnil","പിന്നിൽ","behind"],
  near:     ["paas","पास","pakkathula","pakkathil","பக்கத்துல","பக்கத்தில்","aduthulla","adutha","അടുത്തുള്ള","അടുത്ത","near","next to"],
  past:     ["aage","आगे","thaandi","தாண்டி","past","after"],
  opposite: ["saamne","सामने","ethire","எதிரே","എതിരെ","opposite"],
};
```

---

## 8. Rule-based extractor (`extractRules.ts`) — primary, deterministic

Signature: `extractRules(text: string, scenario: Scenario): Extraction`

1. **Normalize** (`normalize.ts`): Unicode NFC, lowercase Latin, replace punctuation (`.,!?।;:"'-` and similar) with spaces, collapse whitespace.
2. **Village first:** if any village name matches, set `villageId`. Then **remove the matched village span** from the text before further matching ("Puthenkadavu" contains "kadavu", which must not count as the ferry).
3. **Matching rule per alias:**
   - Alias contains non-Latin script → **substring match** on the normalized text. This handles agglutination like `ആൽമരത്തിന്റെ` containing `ആൽമര`.
   - Latin alias → compare against every token window of the same word count. It is a match if normalized Levenshtein similarity is ≥ 0.80, **or** if the window starts with the alias and the alias is ≥ 4 characters. The prefix rule handles romanised Tamil/Malayalam suffixes: `palliyude` → `palli`, `kadavinte` → `kadavu`, `mathilulla` → `mathil`.
   - Unclear words: a single token of ≥ 5 characters with similarity 0.70–0.79 to any alias (and no match) goes into `unclearWords` (rendered amber). Keep this threshold, because lower values underline ordinary words like "wala" and spoil the demo.
4. **Kinds:** add every `LandmarkKind` whose word (scenario language + `en`) matches.
5. **Instances:**
   - A landmark is identified if any of its `instanceAliases` matches (e.g. "hanuman").
   - A residence is identified if any of its `featureAliases` matches.
   - **Unique non-anchor landmarks** (kinds with exactly one instance in the scenario, excluding residence) are identified when their kind is mentioned (e.g. "school" → `A_school`, "thanneer thotti" → `B_tank`, "aalmaram" → `C_banyan`).
6. **Relations:** add each relation whose word matches.
7. **Translation:** if the input is a fuzzy match (≥ 0.6 similarity on the whole normalized string) to one of the scenario's scripted turns (native or roman), return that turn's `en`. Otherwise `null`, and the UI shows "English translation needs LLM mode".
8. Pure function, no side effects, fully unit-tested.

## 8b. LLM extractor (optional, server-side, `apps/server/src/llm.ts`)

Used only when `ANTHROPIC_API_KEY` is set **and** the input text is not a fuzzy match to a scripted turn, because scripted turns always use rules so the demo stays deterministic.
- Model: `process.env.LLM_MODEL` (default `claude-haiku-5-5`), temperature 0, max 600 tokens.
- System prompt: you extract location clues from Indian emergency calls; reply with JSON only. Give the model the scenario language, the village names, and the landmark list (id, kind, en + native display names, aliases). Instruct it to return **only ids from that list**, and to put misheard or uncertain words in `unclearWords`.
- Output must validate against a Zod schema of `Extraction` (with `source:"llm"`). On any error, timeout (6 s) or invalid JSON, fall back to `extractRules`. Never crash.

---

## 9. Scoring (`scoring.ts`) — exact, deterministic, unit-tested

Signature: `applyTurn(state: CallState, ex: Extraction, scenario: Scenario, now: number): CallState`

**Yes-turn rule (checked first):** if the text contains a yes-word (list below) and the extraction finds nothing, it is a confirmation turn. The state is unchanged and **no** "Didn't catch that" toast appears.

**Empty-turn rule:** otherwise, if the trimmed text is shorter than 2 characters, or the extraction found nothing (no village, kinds, instances, or relations), return the state unchanged and show the "Didn't catch that" toast (UI-only).

**Accumulate facts across turns:**
- `villageFound` ← true once `villageId` matches.
- `anchorMentioned` ← true once `scenario.anchorKind` is in `kindsMentioned`, or an anchor instance is identified.
- **Anchor resolution** (which temple/church). In this turn, an anchor instance is resolved if:
  (a) an anchor instance id is in `instanceIds` (named, e.g. "Hanuman"), **or**
  (b) the anchor kind is mentioned (now or earlier) **and** a unique non-anchor landmark is identified in this turn **and** exactly one anchor instance lies within 300 m of it (haversine).
- **Relation bonus** (awarded once per call): set `relationBonus = true` when, in the same turn, the anchor gets resolved **and** another non-residence landmark is identified within 300 m of the resolved anchor **and** at least one relation word is present.
- **Conflict:** if `anchorResolvedId` was already set and this turn resolves a **different** anchor instance, set `conflict = true`, keep the newer id, and apply −20 to the computed confidence for this turn only (floor 0). Otherwise `conflict = false`.
- `residenceId` ← set when the scenario residence is identified.

**Confidence formula** (recompute from facts every turn):
```
c = 0
if villageFound: c += 20
if anchorResolvedId: c += 30
else if anchorMentioned: c += 15
if relationBonus: c += 15
if residenceId: c += 30
c = min(c, 95)
if conflict: c = max(0, c - 20)
```

**Radius:** `c >= 80 → 50 m`, `50 ≤ c < 80 → 300 m`, `c < 50 → 1000 m`.

**Estimate (patient pin / circle centre):** residence pos if `residenceId`, else resolved anchor pos, else the midpoint of all anchor instances if anchor mentioned, else village centre if found, else `null`.

**Map highlights:**
- `candidates`: all anchor instances while unresolved and mentioned; the resolved anchor once resolved; plus the residence once found.
- `greyed`: anchor instances that were not chosen, after resolution.

**Next question:** `c >= 80` → `null`; else if anchor mentioned and unresolved → `"ambiguousAnchor"`; else if anchor resolved and no residence → `"houseDirection"`; else `null`. Each time a question card appears that was not showing before, increment `questionsAsked`.

**Timing:** `startedAt` is set on the first non-empty turn. `pinnedAt` is set the first time `c >= 80`.

**Expected results with the scripted turns (unit tests must assert these exact numbers for A, B and C):**

| After turn | Confidence | Radius | Question shown |
|---|---|---|---|
| 1 | 35 | 1000 m | ambiguousAnchor |
| 2 | 65 | 300 m | houseDirection |
| 3 | 95 | 50 m | none (readback card shows) |
| 4 ("yes") | 95 | 50 m | none |

Check: Turn 1 = village 20 + anchor mentioned 15. Turn 2 = 20 + resolved 30 + relation 15 (A: Hanuman named + school within 300 m + "paas"; B: water tank → one temple within 300 m + "pakkathula"; C: banyan → one church + "aduthulla"). Turn 3 = 65 + residence 30 = 95 (cap). `questionsAsked` = 2 at the end.

Turn 4 ("yes") must be a no-op for scoring, but the UI treats it as the caller confirming the readback. Recognise yes-words (`haan, हाँ, sahi, सही, aamaa, ஆமா, sari, சரி, athe, അതെ, sheri, ശരി, yes, correct`) and show a green "Caller confirmed ✓" chip on the readback card.

Also export `haversineKm(a,b)` from `geo.ts`.

---

## 10. Server API (`apps/server`)

All JSON. Validate request bodies with Zod; return 400 with a message on invalid input.

| Method & path | Purpose |
|---|---|
| `GET /api/health` | `{ ok: true }` |
| `GET /api/config` | `{ wisprEnabled: boolean, llmEnabled: boolean }`, based on env keys being non-empty |
| `GET /api/scenarios` | full seed scenarios |
| `POST /api/understand` | body `{ scenarioId, text, lang }` → `Extraction` (rules first if scripted-match; else LLM if enabled; else rules) |
| `POST /api/transcribe` | body `{ audioBase64, lang }` → `{ text }` via Wispr Flow. 503 if no key |
| `GET /api/memory` | list of memory entries |
| `POST /api/memory` | body `{ scenarioId, landmarkId }` → upsert, increment `confirmedCount`, set `lastConfirmedAt` |
| `DELETE /api/memory` | reset to empty |

### 10.1 Wispr Flow call (`wispr.ts`)
```
POST https://platform-api.wisprflow.ai/api/v1/dash/api
Authorization: Bearer ${WISPR_API_KEY}
Content-Type: application/json
{
  "audio": "<base64 16kHz mono WAV>",
  "language": ["<one ISO 639-1 code: hi|ta|ml|en>"],
  "context": {
    "app": { "name": "Pata Bolo", "type": "other" },
    "dictionary_context": [ ...village names, landmark display names and instance/feature aliases for this scenario ]
  }
}
```
- Always send **exactly one** language code. Flow is most accurate with one language per recording.
- `dictionary_context` is a key feature: it biases Flow toward local names like "Mariamman".
- The response schema is not well documented. Parse defensively: use `res.text`, else `res.body?.text`, else the first string field named `text` found anywhere. Log the raw response once at debug level. Timeout 15 s. The key never goes to the browser.

### 10.2 Memory store (`memoryStore.ts`)
File `${DATA_DIR}/memory.json`. Entry: `{ id, scenarioId, landmarkId, label, pos, confirmedCount, lastConfirmedAt }`. Write atomically (temp file + rename). Create the file if it is missing.

### 10.3 Static hosting
Serve `apps/web/dist` with SPA fallback. No CORS needed (same origin). Add security headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.

---

## 11. Frontend (`apps/web`)

### 11.1 Visual design
- Dark "emergency ops" theme, high contrast, readable on a projector and in a 1080p video.
- Colours: background `#0B1220`, panel `#111A2E`, panel border `#1E2A44`, text `#E6EDF7`, muted `#8FA0BF`, blue (patient/primary) `#3B82F6`, red (caller GPS / alert) `#EF4444`, amber (unclear/ambiguous) `#F59E0B`, green (confirmed) `#22C55E`.
- Fonts: Inter for Latin, with the Noto Sans Devanagari/Tamil/Malayalam fallback chain. Base size 16 px; transcript text 18 px; confidence number 40 px.
- Rounded 12 px panels, subtle shadows, smooth transitions (300–600 ms). No emoji in the UI except ✓.
- Header on every page: "Pata Bolo" wordmark + tagline. Footer: "Powered by Wispr Flow · Fictional demo data".

### 11.2 Routes
- `/` Home
- `/console/:scenarioId` Call-taker console
- `/driver/:scenarioId` Driver view
- `/memory` Landmark Memory

### 11.3 Home (`/`)
- Hero: tagline, plus one line: "Indian emergency callers are often not with the patient. Pata Bolo turns spoken landmarks into a confirmed pin."
- Three scenario cards (A, B, C): title, language badge (Hindi / தமிழ் / മലയാളം), callerStory, "Start call" button.
- A mode badge in the corner: `Live: Wispr Flow` (green) if `wisprEnabled`, else `Demo Mode` (amber).

### 11.4 Call-taker console (`/console/:scenarioId`) — the main screen

Three columns (25% / 50% / 25%) above a full-width metrics bar.

**Left column — Call panel**
- Scenario title, caller language label, a call timer (mm:ss, starts at the first turn).
- **Caller speech box** (the main input for the video): a large textarea with the placeholder `Caller speech: dictate with Wispr Flow or type, then press Enter`. Enter submits; Shift+Enter adds a newline. Submitting sends the text to `/api/understand`, then `applyTurn`.
- **Push-to-talk** button (shown only if `wisprEnabled`): hold to record (or click to start/stop), then convert to 16 kHz mono WAV in the browser (`audio/recordWav.ts`: MediaRecorder or getUserMedia → AudioContext decode → resample to 16 kHz → PCM16 WAV → base64), then `/api/transcribe`, then fill the transcript and submit as a turn. While recording, show a pulsing red dot. Mic needs a secure context; localhost is fine.
- **Demo controls:** a "Play next caller line" button that types the next scripted turn into the transcript with a typing animation (about 35 ms per character, roman text) and submits it. A "Show native script" toggle switches between roman and native for scripted turns. "Reset call".
- **Transcript list:** each turn shows the caller text (unclear words underlined in amber; clicking an amber word opens an inline edit box to correct it and re-run the turn), with the English translation below in muted text. The newest turn is at the bottom, with auto-scroll.
- A "Didn't catch that. Ask the caller to repeat slowly." toast for empty turns.

**Centre column — Map**
- Initial view: all of India (centre `{22.5, 79}`, zoom 5). If callerGps exists, show a red marker with the permanent label "Caller GPS: Hyderabad. This is where GPS would send the ambulance". For scenario C, show a red chip over the map: "No caller GPS (feature phone)".
- After the first turn where the village is found: `flyTo` the village centre at zoom 16 (about 2 s animation), but **fit bounds to include the caller GPS marker first for 1.5 s**, so the distance is visible. Then fly in.
- Landmarks: small labelled markers for every scenario landmark (label = en name + native name). Candidates pulse (CSS animation, amber ring). Greyed landmarks go to 35% opacity.
- Confidence circle: blue, centred on `estimate`, radius from state, animated between turns.
- Patient pin: a blue pin at `estimate` once `c >= 50`. It turns green after dispatch.
- Small text bottom-left: "Fictional demo data". OSM attribution bottom-right.

**Right column — Intelligence**
- Big confidence % with a coloured bar (red < 50, amber 50–79, green ≥ 80).
- Clue chips: `Village: Rampur`, `Landmark: temple`, `Resolved: Hanuman Mandir`, `Relation: near`, `House: Blue gate`.
- **Suggested question card** (when `nextQuestion`): native text (large), roman (muted), English (muted), and a small "Asked ✓" button (cosmetic).
- **Conflict banner** (amber) when `conflict`: "Conflicting answer. Confirm which landmark the caller means."
- **Readback card** (when `c >= 80`): native + English readback text. It shows a "Caller confirmed ✓" chip after a yes-turn.
- **Confirm & Dispatch** button: disabled below 80% (tooltip: "Needs 80% confidence"). On click:
  1. POST `/api/memory` for the residence and the resolved anchor.
  2. Mark dispatched (the pin turns green and a banner says "Ambulance dispatched").
  3. Show an "Open driver view" button.
- The patient pin is draggable by the call-taker. Dragging sets `estimate` manually and shows the chip "Manually adjusted". Only a human click dispatches.

**Metrics bar (bottom, full width)** — four tiles:
1. Time to pin: seconds from `startedAt` to `pinnedAt` (or a running count).
2. Questions asked: `questionsAsked`.
3. Confidence: current %.
4. GPS error: if callerGps, `GPS would have sent the ambulance {haversineKm(callerGps, estimate)|round} km away`. If null: `No GPS available. Voice was the only source`.

**Keyboard shortcuts (for recording the video):** `N` = play next caller line, `R` = reset, `D` = dispatch (if enabled), `1/2/3` = switch scenario A/B/C, `V` = open driver view. Shortcuts are ignored while typing in the textarea.

### 11.5 Driver view (`/driver/:scenarioId`)
- Phone frame (max-width 420 px, centred, rounded).
- Language selector: English, Hindi, and the scenario language (if different).
- A mini map with the ambulance start marker, the patient pin, and a straight dashed line between them, with distance in km.
- A directions card in the selected language (large text).
- A "Read aloud" button: `speechSynthesis` with `lang` `en-IN`, `hi-IN`, `ta-IN` or `ml-IN`. If no matching voice is installed, show the toast "No voice installed for this language on this device" instead of failing.

### 11.6 Landmark Memory (`/memory`)
- Table: landmark, village, times confirmed, last confirmed (relative time).
- A map with all memory entries as green markers.
- Header line: "Every confirmed call teaches Pata Bolo a village landmark that no map has."
- "Reset memory" button (with a confirm modal; use an in-app modal, not `window.confirm`).

### 11.7 State
Zustand store holding: config, scenarios, the current `CallState`, dispatched flag, a manual pin override, and the demo turn index. All scoring runs client-side via `@pata/core`. The server only does understanding, transcription and memory.

---

## 12. Error handling & edge cases (must implement)

| Case | Behaviour |
|---|---|
| Empty or very short input (< 2 chars) or nothing extracted | Toast "Didn't catch that. Ask the caller to repeat slowly." State unchanged. |
| Misheard landmark name (similarity 0.60–0.79) | Word underlined amber; click to edit; re-run that turn (recompute state by replaying all turns from scratch). |
| Code-mixed or romanised input | Handled by the lexicon (roman + native aliases) and fuzzy matching. |
| Same word, different meaning across languages ("palli") | The lexicon is scoped to the scenario language + English. |
| Village name contains a landmark word ("Puthenkadavu" / "kadavu") | Strip the matched village span before landmark matching. |
| Contradictory answer (different anchor later) | −20 for that turn, amber conflict banner, question re-shown. |
| Wispr API missing, failing or timing out | Push-to-talk hidden (missing) or toast "Live transcription unavailable, switched to Demo Mode"; text box + demo controls still work. |
| LLM missing, failing or returning invalid JSON | Silent fallback to rules; a small "rules" badge on that transcript turn. |
| Mic permission denied | Toast with instructions; app keeps working. |
| No TTS voice | Toast; no crash. |
| OSM tiles slow or offline | Markers, circle and pins still render on a plain dark background. |

Replaying turns: always recompute `CallState` by folding `applyTurn` over all turns from the initial state. Never mutate state in place. This makes corrections and resets trivial.

---

## 13. Build phases (do in order; each ends with its checks)

**Phase 0 — Scaffold + Docker.** Workspaces, tsconfig, Dockerfile, compose files, .env.example, .dockerignore, .gitignore, a README stub, and a placeholder server with `/api/health` serving a placeholder page.
Check: `docker compose up --build -d` and `curl localhost:8080/api/health` → `{"ok":true}`.

**Phase 1 — Core.** Types, seed scenarios (section 6 exactly), lexicon, normalize, extractRules, scoring, geo.
Unit tests:
- For each scenario A/B/C, feeding the 4 scripted turns in **roman** gives exactly 35/65/95/95, radius 1000/300/50/50, questions ambiguousAnchor → houseDirection → none, and `questionsAsked = 2`.
- The same with **native** script turns.
- "Puthenkadavu" alone does not identify `C_ferry`.
- "palli" in scenario B is kind `school`; in C it is `church`.
- "Hanumaan mandhir" resolves `A_hanuman`.
- Romanised "palliyude" (scenario C) is kind `church` via the prefix rule.
- No scripted turn in any scenario produces any `unclearWords`.
- Turn 4 ("yes") of each scenario does not trigger the empty-turn toast.
- A conflict turn (resolve A_hanuman, then a later turn says "shiv mandir") → conflict true, confidence reduced by 20.
- Empty string → unchanged state.
- haversineKm(Hyderabad, Rampur centre) is between 900 and 1300.
Check: `docker build --target test .` passes.

**Phase 2 — Server.** All endpoints in section 10, the memory store, Wispr and LLM modules with fallbacks, and static serving.
Check: curl each endpoint. `/api/transcribe` without a key → 503. `/api/understand` with a scripted A turn 1 returns the village and the temple kind.

**Phase 3 — Console page.** Full section 11.4, including the demo controls, keyboard shortcuts, map animations and metrics.
Check: manually (or via Playwright), Scenario A via "Play next caller line" ×4 → 95%, readback shown, caller confirmed, dispatch works.

**Phase 4 — Home, Driver, Memory pages.** Sections 11.3, 11.5 and 11.6.
Check: after dispatching A, the memory page lists the Blue-gate house (count 1) and Hanuman Mandir. Driver view shows Hindi directions and Read aloud does not crash.

**Phase 5 — Live input.** Push-to-talk recording → WAV → `/api/transcribe` → turn. LLM path in `/api/understand`.
Check: with keys set, a spoken Hindi sentence produces a transcript. With keys unset, everything still works in Demo Mode.

**Phase 6 — Polish for video.** Transitions, fly-to sequence, pulsing candidates, typing animation, 1080p layout check at browser zoom 110%, and no console errors.

**Phase 7 — E2E (optional but recommended).** Playwright test: for each scenario, open the console, press `N` four times, assert 95%, click Confirm & Dispatch, open the driver view, open memory and assert the entries. Run it in a Docker stage or service based on the official Playwright image matching the installed `@playwright/test` version.

---

## 14. Acceptance checklist (Definition of Done)

All of these must be true when running from Docker (`docker compose up --build`):

- [ ] `docker build --target test .` passes all unit tests.
- [ ] `http://localhost:8080` loads Home with three scenario cards and a `Demo Mode` badge (no keys set).
- [ ] For each of A, B and C: pressing `N` four times reaches **95%**, with the exact sequence 35 → 65 → 95 and the radius shrinking 1000 → 300 → 50 m, the two suggested questions shown in native + roman + English, the readback card, and "Caller confirmed ✓". The whole run takes under 90 seconds.
- [ ] Scenario A's map first shows the red Hyderabad caller GPS marker and then flies to Rampur. The metrics tile shows the GPS error in km (about 1,190 km).
- [ ] Scenario C shows "No caller GPS (feature phone)".
- [ ] Typing (or dictating with the Wispr Flow desktop app) `Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar` into the Caller speech box gives the same result as the scripted turn 1.
- [ ] Typing `Hanumaan mandhir, skool ke paas` still resolves Hanuman Mandir.
- [ ] Confirm & Dispatch is disabled below 80% and works at 95%. The driver view shows the line, distance, and directions in en/hi(/ta/ml). Read aloud never crashes.
- [ ] The memory page shows the confirmed landmarks, the counts increase on repeat runs, and data survives `docker compose down && docker compose up` (volume). Reset works.
- [ ] An empty submit shows the "Didn't catch that" toast with no state change.
- [ ] With `WISPR_API_KEY` set, push-to-talk appears and returns transcripts. With it unset, the button is hidden. With an invalid key, a toast appears and Demo Mode keeps working.
- [ ] No browser console errors during any scenario run. `npm run lint` (tsc) is clean.
- [ ] The API keys never appear in any response sent to the browser (grep the built web bundle for `WISPR_API_KEY`/`ANTHROPIC` values).

---

## 15. Recording the demo video (for the human)

1. Run `docker compose up --build -d` and open `http://localhost:8080` in Chrome at 1920×1080, browser zoom 110%, with the bookmarks bar hidden.
2. Scenario A: click into the Caller speech box and dictate the three Hindi caller lines with the **Wispr Flow desktop app** (select Hindi/Hinglish in Flow's language settings). This shows real Wispr Flow voice input on screen. If a take goes wrong, press `R` and use `N` (scripted).
3. Pause briefly on each map change: the caller GPS marker in Hyderabad, the fly-in, two temples pulsing, the question card, the circle shrinking, readback, dispatch.
4. Press `V` for the driver view, choose Hindi, and press Read aloud.
5. Show quick cuts of B (Tamil) and C (Malayalam) using `N`, then the Memory page.
6. End on the metrics bar and the tagline. Upload to YouTube as **Unlisted**.