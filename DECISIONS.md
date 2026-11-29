# Decisions

1. **Core module format: dual CJS + ESM.** `@pata/core` is built twice with `tsc` into `dist/cjs` (with `.d.ts`) and `dist/esm`, selected through the `exports` map (`require` / `import`) and `main`/`module`/`types`. The Node server (CommonJS) uses `require`; Vite uses the ESM build, so no CJS interop config is needed in Vite. `dist/*/package.json` markers set the `type` for each folder.
2. **`applyTurn` takes an optional fifth argument `text`.** The spec signature `applyTurn(state, ex, scenario, now)` gives the function no raw text, but the yes-turn and under-2-characters rules need it. `applyTurn(state, ex, scenario, now, text = "")` keeps the spec behaviour when `text` is omitted (empty extraction leaves the state unchanged). The text is also stored in `turnsText`. Empty and yes turns leave the state fully unchanged (they are not appended to `turnsText`); the UI keeps its own list of displayed turns.
3. **`classifyTurn(text, ex)` is exported** (`"empty" | "confirm" | "ok"`) so the UI can decide whether to show the "Didn't catch that" toast or the "Caller confirmed" chip. `isYesText(text)` is also exported.
4. **`startedAt` = 0 and `pinnedAt` = null in the initial state.** `0` means "not started".
5. **Landmark `name`** is `Record<string, string>` with keys `en` and the scenario language code.
6. **Yes-word matching** uses the same alias matcher as landmarks (token fuzzy match / prefix rule for Latin, substring for native script), so `sheriyaanu` matches `sheri`.
7. **Unclear words** are only drawn from single-word Latin aliases (kind words, instance aliases, feature aliases, village names) for the scenario language plus English; tokens already consumed by a match are never flagged.
8. **Relation bonus**: "another non-residence landmark identified within 300 m of the resolved anchor" is any identified non-residence landmark other than the resolved anchor itself.
9. **Anchor named twice in one turn**: if the previously resolved anchor is among the named ones it is kept (no conflict); otherwise the first named one wins.
10. **Tailwind v3** (with postcss + autoprefixer) is used for the web app, as listed in the spec stack.

11. **Referrer-Policy**: build.md sec 10.3 says `no-referrer`, but openstreetmap.org tile servers return 403 for browser requests with no Referer (tile usage policy). Using `strict-origin-when-cross-origin` so tiles load; only the origin is sent cross-site.
