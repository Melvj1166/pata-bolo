# Pata Bolo

"Say the address": a voice AI for India's 108/112 emergency call-takers.

> GPS tells the ambulance where the caller is. Pata Bolo tells it where the patient is.

The caller speaks landmarks ("behind the Hanuman mandir, past the rice mill, blue gate"). Pata Bolo extracts them turn by turn, shows candidates on a map, suggests the one question that removes ambiguity, and lets the human call-taker confirm a pin before dispatch. All villages are fictional demo data. With no API keys set, the app runs fully in Demo Mode.

See `build.md` for the full specification and `DECISIONS.md` for judgement calls.

## Run with Docker

```
cp .env.example .env
docker build --target test -t pata-bolo-test .     # unit tests
docker compose up --build -d                        # http://localhost:8080
curl http://localhost:8080/api/health               # {"ok":true}
```

`.env` is required by docker compose (copy it from `.env.example` first) and must never be committed.

## Run locally

```
npm install
npm run build
npm test
npm run lint
npm run dev     # API on :8080, Vite on :5173
npm start       # serve the built app on :8080
```

## Voice input (voice-first)

On the console you play the caller. Click **Answer** (or press Space), then press **Space** (or tap the mic) and read the caller's line aloud. Live captions appear under "Hearing…". The turn is sent after about 1.5 s of silence, or when you press Space or tap the mic again. Browser voice uses the Web Speech API in **Chrome or Edge** (no key needed; Chrome uses Google's online speech service). In other browsers the console shows "Voice needs Chrome/Edge; use typing". With `WISPR_API_KEY` set, Wispr Flow push-to-talk becomes the default engine. The "Type instead" box still accepts typing and Wispr Flow desktop dictation.

- **Practice script**: press **P** (or "Practice script") on the console for a teleprompter of the caller's lines in native script, roman and English, plus off-script variants. The next line to read is highlighted.
- **CALL_SCRIPTS.md**: the full call scripts for scenarios A/B/C, with the question and confidence to expect after each line, off-script variants and what the system should do with them, and tips for speaking.
- Shortcuts: Space mic (or Answer), N next scripted line, P practice script, R reset, D dispatch, V driver view, 1/2/3 switch scenario. "Demo tools" holds Play next / Show native / Reset.

## Layout

- `packages/core`: pure TypeScript (types, seed scenarios, lexicon, rule extractor, scoring, haversine), shared by web and server.
- `apps/server`: Express API and static hosting of the built web app.
- `apps/web`: Vite + React + Tailwind front end.

## E2E tests

Playwright tests live in `e2e/` (separate package, not a root workspace). With the app running (`docker compose up --build -d`):

```
npm --prefix e2e install
npx --prefix e2e playwright install chromium   # once
npm run e2e                                    # E2E_BASE_URL defaults to http://localhost:8080
```

Set `E2E_CHROMIUM_PATH` to use an existing Chromium binary instead of the downloaded one. Tests reset memory via `DELETE /api/memory`. Live-mode tests (`e2e/tests/live.spec.ts`) mock `/api/geo/*` with fixtures in `e2e/fixtures/` and run offline; `E2E_LIVE_NET=1 npm run e2e -- -g "real internet"` also runs the live practice lines against real OpenStreetMap.
