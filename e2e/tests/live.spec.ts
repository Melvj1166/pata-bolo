import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect, type Page, type Route } from "@playwright/test";

/**
 * Live mode (voice-first), offline and deterministic: /api/geo/* is mocked with
 * fixtures trimmed from real OpenStreetMap answers, and /api/live/understand is
 * aborted so the client runs the same core rules locally (no LLM variance).
 */

const fixture = (name: string): unknown => JSON.parse(readFileSync(join(__dirname, "..", "fixtures", name), "utf8"));
const SEARCH_KOTHRUD = fixture("search-kothrud.json");
const SEARCH_KOTHRUD_HI = fixture("search-kothrud-hi.json");
const SEARCH_RAMPUR = fixture("search-rampur.json");
const KOTHRUD_LMS = fixture("kothrud-landmarks.json") as unknown[];
const RAMPUR_LMS = fixture("rampur-vaishali-landmarks.json");

interface GeoMock {
  searches: string[];
  landmarkCalls: number;
}

async function mockGeo(page: Page, opts: { landmarkDelayMs?: number; partialFirst?: boolean } = {}): Promise<GeoMock> {
  const m: GeoMock = { searches: [], landmarkCalls: 0 };
  await page.route("**/api/live/understand", (route) => route.abort());
  await page.route("**/api/geo/search?*", async (route: Route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    m.searches.push(q);
    let body: unknown = [];
    if (q === "कोथरूड") body = SEARCH_KOTHRUD_HI;
    else if (/kothrud/i.test(q)) body = SEARCH_KOTHRUD;
    else if (/rampur|रामपुर/i.test(q)) body = SEARCH_RAMPUR;
    await route.fulfill({ json: body });
  });
  await page.route("**/api/geo/landmarks?*", async (route: Route) => {
    m.landmarkCalls += 1;
    const lat = Number(new URL(route.request().url()).searchParams.get("lat"));
    if (opts.landmarkDelayMs) await new Promise((r) => setTimeout(r, opts.landmarkDelayMs));
    const isRampur = Math.abs(lat - 25.9588) < 0.01;
    if (isRampur) return route.fulfill({ json: RAMPUR_LMS, headers: { "X-Geo-Source": "overpass" } });
    if (opts.partialFirst && m.landmarkCalls === 1) {
      return route.fulfill({ json: KOTHRUD_LMS.slice(0, 10), headers: { "X-Geo-Source": "nominatim-fallback", "X-Geo-Partial": "1" } });
    }
    await route.fulfill({ json: KOTHRUD_LMS, headers: { "X-Geo-Source": "overpass" } });
  });
  await page.route("**/api/geo/nearest?*", (route) => route.fulfill({ json: { landmark: null, distanceKm: null } }));
  return m;
}

/** Fake Chrome speech recognition: each mic activation "hears" the next line. */
async function fakeSpeech(page: Page, lines: string[]) {
  await page.addInitScript((said: string[]) => {
    const w = window as unknown as Record<string, unknown>;
    let n = 0;
    const result = (text: string, isFinal: boolean) => Object.assign([{ transcript: text }], { isFinal });
    class MockRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      timers: ReturnType<typeof setTimeout>[] = [];
      ended = false;
      start() {
        const line = said[n++] ?? "";
        const words = line.split(" ");
        this.timers.push(setTimeout(() => this.onresult?.({ resultIndex: 0, results: [result(words.slice(0, 2).join(" "), false)] }), 200));
        this.timers.push(setTimeout(() => this.onresult?.({ resultIndex: 0, results: [result(line, true)] }), 500));
      }
      stop() {
        this.timers.forEach(clearTimeout);
        setTimeout(() => this.end(), 30);
      }
      abort() {
        this.timers.forEach(clearTimeout);
        this.end();
      }
      end() {
        if (this.ended) return;
        this.ended = true;
        this.onend?.();
      }
    }
    w.SpeechRecognition = MockRecognition;
    w.webkitSpeechRecognition = MockRecognition;
  }, lines);
}

async function openLive(page: Page) {
  await page.goto("/");
  await page.getByTestId("live-mode-card").click();
  await expect(page).toHaveURL(/\/live$/);
  // Straight into the call: no ringing screen, mic ready, place search visible as a fallback.
  await expect(page.getByTestId("incoming-call")).toHaveCount(0);
  await expect(page.getByTestId("mic-button")).toBeEnabled();
  await expect(page.getByTestId("live-where")).toBeVisible();
  await expect(page.getByTestId("live-search")).toBeVisible();
  await expect(page.getByTestId("live-place-pending")).toBeVisible();
  await expect(page.getByTestId("question-card")).toHaveAttribute("data-question", "place");
}

const confidence = async (page: Page) => Number((await page.getByTestId("confidence-value").innerText()).replace("%", ""));

test("live voice-first: spoken place is auto-selected, landmarks load, the turn is re-scored", async ({ page }) => {
  await fakeSpeech(page, ["मेरे पापा गिर गए हैं, कोथरूड में, मारुति मंदिर के पास वाला घर"]);
  const geo = await mockGeo(page, { landmarkDelayMs: 1500, partialFirst: true });
  await openLive(page);

  await page.getByTestId("mic-button").click();
  // The turn is kept in the transcript before the place is known.
  await expect(page.getByTestId("transcript-turn")).toHaveCount(1, { timeout: 15_000 });

  const chip = page.getByTestId("live-place-chip");
  await expect(chip).toContainText("Kothrud", { timeout: 15_000 });
  await expect(chip).toContainText("heard “कोथरूड”");
  // The native query found only the metro station; its Latin name found the locality.
  expect(geo.searches.slice(0, 2)).toEqual(["कोथरूड", "Kothrud"]);

  await expect(page.getByTestId("live-loading")).toBeVisible();
  await expect(page.getByTestId("transcript-turn")).toHaveCount(1);

  // Partial set first (X-Geo-Partial: 1), re-scored: Maruti Mandir resolves -> 50%.
  await expect(page.getByTestId("confidence-value")).toHaveText("50%", { timeout: 15_000 });
  await expect(page.getByTestId("clue-resolved")).toContainText("Maruti Mandir");
  expect(await confidence(page)).toBeGreaterThan(0);
  await expect(page.getByTestId("question-card")).toHaveAttribute("data-question", "houseDirection");

  // ...then the full set is fetched once more automatically (~8 s) and the call re-scored.
  await expect(page.getByTestId("live-landmarks-ready")).toHaveAttribute("data-count", String(KOTHRUD_LMS.length), { timeout: 20_000 });
  expect(geo.landmarkCalls).toBe(2);
  await expect(page.getByTestId("confidence-value")).toHaveText("50%");
  await expect(page.getByTestId("transcript-turn")).toHaveCount(1);
});

test("live: an ambiguous spoken place shows 'Which place?' and the turn is replayed after the choice", async ({ page }) => {
  await fakeSpeech(page, ["पापा गिर गए हैं, रामपुर में, मंदिर के पीछे वाला घर"]);
  await mockGeo(page);
  await openLive(page);

  await page.getByTestId("mic-button").click();
  const chooser = page.getByTestId("live-chooser");
  await expect(chooser).toBeVisible({ timeout: 15_000 });
  const choices = page.getByTestId("live-choice");
  await expect(choices).toHaveCount(3);
  await expect(choices.nth(0)).toContainText("Vaishali, Bihar");
  await expect(page.getByTestId("transcript-turn")).toHaveCount(1);
  await expect(page.getByTestId("live-place-chip")).toHaveCount(0);

  await choices.filter({ hasText: "Vaishali" }).click();
  await expect(page.getByTestId("live-place-chip")).toContainText("Rampur");
  // Only 3 mapped landmarks: honest note; the single temple resolves at once -> 50%.
  await expect(page.getByTestId("live-sparse")).toContainText("Few mapped landmarks here");
  await expect(page.getByTestId("confidence-value")).toHaveText("50%", { timeout: 15_000 });
  await expect(page.getByTestId("clue-resolved")).toContainText("Hanuman Mandir");
});

test("live: no match for the spoken place -> toast and the search box is prefilled", async ({ page }) => {
  await fakeSpeech(page, ["पापा गिर गए हैं, झुमरीतलैया में, मंदिर के पास"]);
  const geo = await mockGeo(page);
  await openLive(page);

  await page.getByTestId("mic-button").click();
  await expect(page.getByTestId("toast").filter({ hasText: "झुमरीतलैया" })).toBeVisible({ timeout: 15_000 });
  const box = page.getByTestId("live-search");
  await expect(box).toHaveValue("झुमरीतलैया");
  await expect(box).toBeFocused();
  expect(geo.searches[0]).toBe("झुमरीतलैया");
  await expect(page.getByTestId("transcript-turn")).toHaveCount(1);
  await expect(page.getByTestId("live-place-chip")).toHaveCount(0);
});

test("live: manual place search still works as a fallback", async ({ page }) => {
  const geo = await mockGeo(page);
  await openLive(page);

  await page.getByTestId("live-search").fill("Kothrud");
  await expect(page.getByTestId("live-result").first()).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("live-result").first().click();
  await expect(page.getByTestId("live-place-chip")).toContainText("(set by you)");
  await expect(page.getByTestId("live-landmarks-ready")).toBeVisible({ timeout: 10_000 });
  expect(geo.landmarkCalls).toBe(1);
  await expect(page.getByTestId("confidence-value")).toHaveText("20%");

  await page.getByTestId("caller-speech").fill("Maruti mandir ke paas wala ghar");
  await page.getByTestId("caller-speech").press("Enter");
  await expect(page.getByTestId("confidence-value")).toHaveText("50%", { timeout: 15_000 });

  // "change" re-opens the search; Cancel keeps the place.
  await page.getByTestId("live-place-change").click();
  await expect(page.getByTestId("live-search")).toHaveValue("Kothrud");
  await page.getByTestId("live-search-close").click();
  await expect(page.getByTestId("live-place-chip")).toContainText("Kothrud");
});

test("live: Reset call keeps the place, New place starts a clean live call", async ({ page }) => {
  await mockGeo(page);
  await openLive(page);
  await page.getByTestId("live-search").fill("Kothrud");
  await page.getByTestId("live-result").first().click();
  await expect(page.getByTestId("live-landmarks-ready")).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("caller-speech").fill("Maruti mandir ke paas wala ghar");
  await page.getByTestId("caller-speech").press("Enter");
  await expect(page.getByTestId("confidence-value")).toHaveText("50%", { timeout: 15_000 });

  // Reset call (R): transcript cleared, place kept, still on the call.
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("r");
  await expect(page.getByTestId("transcript-turn")).toHaveCount(0);
  await expect(page.getByTestId("live-place-chip")).toContainText("Kothrud");
  await expect(page.getByTestId("confidence-value")).toHaveText("20%");
  await expect(page.getByTestId("incoming-call")).toHaveCount(0);

  await page.getByTestId("caller-speech").fill("Maruti mandir ke paas");
  await page.getByTestId("caller-speech").press("Enter");
  await expect(page.getByTestId("transcript-turn")).toHaveCount(1, { timeout: 15_000 });

  // New place: everything cleared, back to "Where is the patient?".
  await page.getByTestId("live-new-place").click();
  await expect(page.getByTestId("live-place-chip")).toHaveCount(0);
  await expect(page.getByTestId("live-place-pending")).toBeVisible();
  await expect(page.getByTestId("transcript-turn")).toHaveCount(0);
  await expect(page.getByTestId("confidence-value")).toHaveText("0%");
  await expect(page.getByTestId("live-where")).toBeVisible();
  await expect(page.getByTestId("live-search")).toHaveValue("");
  await expect(page.getByTestId("mic-button")).toBeEnabled();
});

/**
 * Real internet (OSM Nominatim + Overpass via the running server), skipped by
 * default: E2E_LIVE_NET=1 npm run e2e -- -g "real internet". These are the live
 * practice lines (CALL_SCRIPTS.md "Live mode", apps/web/src/practice.ts).
 */
const NET_SETS = [
  { lang: "hi", place: "Kothrud", lines: ["मेरे पापा गिर गए हैं, कोथरूड में, मारुति मंदिर के पास वाला घर", "मंदिर के पीछे, नीला गेट वाला घर", "हां, सही है"] },
  { lang: "ta", place: "Mannargudi", lines: ["அம்மா விழுந்துட்டாங்க, மன்னார்குடி, திருவாரூர் மாவட்டம், பஸ் ஸ்டாண்ட் பக்கத்துல வீடு", "பஸ் ஸ்டாண்ட் பின்னால, பச்சை கதவு வீடு", "ஆமா, சரி"] },
  { lang: "ml", place: "Kudappanakunnu", lines: ["എന്റെ അമ്മ വീണു, കുടപ്പനക്കുന്നിൽ, ദേവി ക്ഷേത്രത്തിന്റെ അടുത്തുള്ള വീട്", "ക്ഷേത്രത്തിന്റെ എതിരെ, മഞ്ഞ മതിലുള്ള വീട്", "അതെ, ശരിയാണ്"] },
  { lang: "en", place: "Kothrud", lines: ["My father collapsed in Kothrud, Pune, behind Maruti Mandir", "The house with the blue gate", "Yes, correct"] },
];

for (const set of NET_SETS) {
  test(`live real internet (${set.lang}): ${set.place} -> auto-select, landmarks, re-score, confirm`, async ({ page }, testInfo) => {
    test.skip(!process.env.E2E_LIVE_NET, "set E2E_LIVE_NET=1 to run against real OpenStreetMap");
    test.setTimeout(180_000);
    await fakeSpeech(page, set.lines);
    await openLive(page);
    await page.getByTestId("live-lang").selectOption(set.lang);
    await page.getByTestId("mic-button").click();
    await expect(page.getByTestId("live-place-chip")).toContainText(set.place, { timeout: 60_000 });
    await page.screenshot({ path: testInfo.outputPath(`live-net-${set.lang}-1-place.png`) });
    await expect(page.getByTestId("live-landmarks-ready")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("confidence-value")).toHaveText("50%", { timeout: 60_000 });
    await page.screenshot({ path: testInfo.outputPath(`live-net-${set.lang}-2-landmarks.png`) });
    await page.getByTestId("mic-button").click();
    await expect(page.getByTestId("confidence-value")).toHaveText("80%", { timeout: 60_000 });
    await page.getByTestId("mic-button").click();
    await expect(page.getByTestId("caller-confirmed")).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: testInfo.outputPath(`live-net-${set.lang}-3-confirmed.png`) });
  });
}
