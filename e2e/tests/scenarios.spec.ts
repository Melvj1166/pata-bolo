import { test, expect, type Page } from "@playwright/test";

const SCENARIOS = [
  { id: "A", residence: "A_house", anchor: "A_hanuman" },
  { id: "B", residence: "B_house", anchor: null },
  { id: "C", residence: "C_house", anchor: null },
] as const;

test.beforeEach(async ({ request }) => {
  const res = await request.delete("/api/memory");
  expect(res.ok()).toBeTruthy();
});

/** Open a console and answer the incoming call. */
async function answerCall(page: Page, id: string) {
  await page.goto(`/console/${id}`);
  await expect(page.getByTestId("incoming-call")).toBeVisible();
  await page.getByTestId("answer-call").click();
  await expect(page.getByTestId("confidence-value")).toBeVisible();
  await expect(page.getByTestId("mic-button")).toBeVisible();
}

for (const s of SCENARIOS) {
  test(`scenario ${s.id}: N x4 -> 95%, dispatch, driver view, memory`, async ({ page }) => {
    await answerCall(page, s.id);
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    for (let i = 0; i < 4; i++) await page.keyboard.press("n");

    await expect(page.getByTestId("confidence-value")).toContainText("95", { timeout: 60_000 });
    await expect(page.getByTestId("readback-card")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("caller-confirmed")).toBeVisible();

    const dispatch = page.getByTestId("dispatch-button");
    await expect(dispatch).toBeEnabled();
    await dispatch.click();
    await expect(page.getByTestId("dispatched-banner")).toBeVisible();

    await page.getByTestId("open-driver").click();
    await expect(page.getByTestId("driver-directions")).toBeVisible();

    await page.goto("/memory");
    const rows = page.getByTestId("memory-row");
    await expect(rows.first()).toBeVisible();
    await expect(page.locator(`[data-testid=memory-row][data-landmark="${s.residence}"]`)).toHaveCount(1);
    if (s.anchor) await expect(page.locator(`[data-testid=memory-row][data-landmark="${s.anchor}"]`)).toHaveCount(1);
    else expect(await rows.count()).toBeGreaterThanOrEqual(2);
  });
}

test("incoming call: N answers and plays the first line", async ({ page }) => {
  await page.goto("/console/A");
  await expect(page.getByTestId("caller-line")).toBeVisible();
  await expect(page.getByTestId("incoming-gps")).toContainText("Hyderabad");
  await page.keyboard.press("n");
  await expect(page.getByTestId("confidence-value")).toContainText("35", { timeout: 30_000 });
  await expect(page.getByTestId("call-timer")).not.toHaveText("00:00", { timeout: 5_000 });
});

test("empty submit shows toast", async ({ page }) => {
  await answerCall(page, "A");
  await page.getByTestId("caller-speech").click();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("toast")).toBeVisible();
  await expect(page.getByTestId("transcript-turn")).toHaveCount(0);
});

test("dispatch disabled below 80%", async ({ page }) => {
  await answerCall(page, "A");
  await expect(page.getByTestId("dispatch-button")).toBeDisabled();
});

test("practice script drawer highlights the next line", async ({ page }) => {
  await answerCall(page, "B");
  await page.keyboard.press("p");
  const drawer = page.getByTestId("practice-drawer");
  await expect(drawer).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId("practice-line")).toHaveCount(4);
  await expect(page.getByTestId("practice-variant")).toHaveCount(2);
  await expect(page.locator("[data-testid=practice-line][data-next=true]")).toHaveAttribute("data-index", "0");
  await page.keyboard.press("n");
  await expect(page.getByTestId("transcript-turn")).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator("[data-testid=practice-line][data-next=true]")).toHaveAttribute("data-index", "1");
  await page.keyboard.press("p");
  await expect(drawer).toHaveAttribute("data-open", "false");
});

test("demo tools popover holds play-next, native toggle and reset", async ({ page }) => {
  await answerCall(page, "C");
  await page.getByTestId("demo-tools-button").click();
  await expect(page.getByTestId("demo-tools-menu")).toBeVisible();
  await page.getByTestId("toggle-native").check();
  await page.getByTestId("play-next").click();
  await expect(page.getByTestId("transcript-turn").first()).toContainText("എന്റെ", { timeout: 30_000 });
  await page.getByTestId("demo-tools-button").click();
  await page.getByTestId("reset-call").click();
  await expect(page.getByTestId("incoming-call")).toBeVisible();
});

test("voice path: mocked SpeechRecognition shows live captions and submits turns", async ({ page }) => {
  await page.addInitScript(() => {
    const lines = [
      "पापा गिर गए हैं रामपुर में मंदिर के पीछे वाला घर",
      "हनुमान मंदिर स्कूल के पास",
      "हां राइस मिल के आगे नीला गेट",
      "हां सही है",
    ];
    const w = window as unknown as Record<string, unknown>;
    const starts: string[] = [];
    w.__voiceStarts = starts;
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
        starts.push(this.lang);
        const line = lines[n++] ?? "";
        const words = line.split(" ");
        const first = words.slice(0, Math.ceil(words.length / 2)).join(" ");
        // Interim words, then the final result; the app ends the turn after ~1.5 s of silence.
        this.timers.push(setTimeout(() => this.onresult?.({ resultIndex: 0, results: [result(first, false)] }), 250));
        this.timers.push(setTimeout(() => this.onresult?.({ resultIndex: 0, results: [result(line, true)] }), 700));
      }
      stop() {
        this.timers.forEach(clearTimeout);
        setTimeout(() => this.end(), 50);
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
  });

  await answerCall(page, "A");
  const mic = page.getByTestId("mic-button");
  const confidence = page.getByTestId("confidence-value");
  const expected = ["35", "65", "95"];
  for (let i = 0; i < 3; i++) {
    await expect(mic).toHaveAttribute("data-state", "idle");
    await page.keyboard.press("Space");
    await expect(mic).toHaveAttribute("data-state", "listening");
    await expect(page.getByTestId("voice-interim")).toContainText("Hearing…");
    if (i === 0) await expect(page.getByTestId("voice-interim")).toContainText("पापा गिर गए");
    await expect(confidence).toContainText(expected[i], { timeout: 10_000 });
    await expect(page.getByTestId("transcript-turn")).toHaveCount(i + 1);
  }
  // The yes-turn confirms the readback; this time tap the mic instead of Space.
  await expect(mic).toHaveAttribute("data-state", "idle");
  await mic.click();
  await expect(page.getByTestId("caller-confirmed")).toBeVisible({ timeout: 10_000 });
  await expect(confidence).toContainText("95");
  expect(await page.evaluate(() => (window as unknown as { __voiceStarts: string[] }).__voiceStarts)).toEqual([
    "hi-IN",
    "hi-IN",
    "hi-IN",
    "hi-IN",
  ]);
  await expect(page.getByTestId("dispatch-button")).toBeEnabled();
});

test("voice unsupported: clear note, typing still works", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.SpeechRecognition;
    delete w.webkitSpeechRecognition;
  });
  await answerCall(page, "A");
  await expect(page.getByTestId("voice-unsupported")).toContainText("Voice needs Chrome/Edge; use typing");
  await page.getByTestId("caller-speech").fill("Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("confidence-value")).toContainText("35", { timeout: 10_000 });
});

test("village not heard: amber chip lets the call-taker set the village", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.SpeechRecognition;
    delete w.webkitSpeechRecognition;
  });
  await answerCall(page, "A");
  await page.getByTestId("caller-speech").fill("mandir ke peeche wala ghar");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("confidence-value")).toContainText("15", { timeout: 40_000 });
  await expect(page.getByTestId("clue-village")).toHaveCount(0);
  await page.getByTestId("village-fix-chip").click();
  await page.getByTestId("village-fix-option").click();
  await expect(page.getByTestId("confidence-value")).toContainText("35");
  await expect(page.getByTestId("clue-village")).toBeVisible();
  await expect(page.getByTestId("village-fix-chip")).toHaveCount(0);
});

test("voice diagnostics: sound heard but no words shows a hint, never a silent blank", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    // Recogniser opens the mic and hears sound but never returns a result or ends (Chrome hi-IN/ta-IN behaviour).
    class SilentRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onaudiostart: (() => void) | null = null;
      onsoundstart: (() => void) | null = null;
      timers: ReturnType<typeof setTimeout>[] = [];
      start() {
        this.timers.push(setTimeout(() => this.onaudiostart?.(), 150));
        this.timers.push(setTimeout(() => this.onsoundstart?.(), 400));
      }
      stop() {
        this.timers.forEach(clearTimeout);
        setTimeout(() => this.onend?.(), 50);
      }
      abort() {
        this.timers.forEach(clearTimeout);
      }
    }
    w.SpeechRecognition = SilentRecognition;
    w.webkitSpeechRecognition = SilentRecognition;
  });

  await answerCall(page, "A");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("mic-button")).toHaveAttribute("data-state", "listening");
  await expect(page.getByTestId("voice-level")).toBeVisible();
  await expect(page.getByTestId("voice-diag")).toBeVisible();
  await expect(page.getByTestId("diag-mic")).toHaveAttribute("data-on", "true");
  await expect(page.getByTestId("diag-sound")).toHaveAttribute("data-on", "true");
  await expect(page.getByTestId("diag-words")).toHaveAttribute("data-on", "false");
  await expect(page.getByTestId("voice-hint")).toContainText("returned nothing", { timeout: 10_000 });
  await expect(page.getByTestId("voice-hint")).toContainText("English (India)");
  await expect(page.getByTestId("toast").filter({ hasText: "returned nothing" })).toBeVisible();
  await page.getByTestId("voice-dock").screenshot({ path: testInfo.outputPath("voice-dock-listening.png") });
});

test("voice retry: empty continuous session retries once with continuous=false; language override persists", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const starts: { lang: string; continuous: boolean }[] = [];
    w.__voiceStarts = starts;
    const result = (text: string, isFinal: boolean) => Object.assign([{ transcript: text }], { isFinal });
    class FlakyRecognition {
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
        starts.push({ lang: this.lang, continuous: this.continuous });
        if (this.continuous) {
          // Ends on its own with no result and no error.
          this.timers.push(setTimeout(() => this.end(), 600));
        } else {
          this.timers.push(
            setTimeout(() => this.onresult?.({ resultIndex: 0, results: [result("Papa gir gaye hain Rampur mein mandir ke peeche wala ghar", true)] }), 300),
          );
        }
      }
      stop() {
        this.timers.forEach(clearTimeout);
        setTimeout(() => this.end(), 50);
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
    w.SpeechRecognition = FlakyRecognition;
    w.webkitSpeechRecognition = FlakyRecognition;
  });

  await answerCall(page, "A");
  await page.getByTestId("recog-lang").selectOption("en-IN");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("transcript-turn")).toHaveCount(1, { timeout: 10_000 });
  await expect(page.getByTestId("confidence-value")).toContainText("35");
  await expect(page.getByTestId("voice-hint")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __voiceStarts: unknown[] }).__voiceStarts)).toEqual([
    { lang: "en-IN", continuous: true },
    { lang: "en-IN", continuous: false },
  ]);

  await page.reload();
  await page.getByTestId("answer-call").click();
  await expect(page.getByTestId("recog-lang")).toHaveValue("en-IN");
});

test("voice test panel: raw 6 s session prints the event log", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const result = (text: string, isFinal: boolean) => Object.assign([{ transcript: text }], { isFinal });
    class LogRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onaudiostart: (() => void) | null = null;
      onsoundstart: (() => void) | null = null;
      onspeechstart: (() => void) | null = null;
      start() {
        setTimeout(() => this.onaudiostart?.(), 100);
        setTimeout(() => this.onsoundstart?.(), 200);
        setTimeout(() => this.onspeechstart?.(), 300);
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [result("namaste", true)] }), 500);
      }
      stop() {
        setTimeout(() => this.onend?.(), 50);
      }
      abort() {}
    }
    w.SpeechRecognition = LogRecognition;
    w.webkitSpeechRecognition = LogRecognition;
  });
  await answerCall(page, "A");
  await page.getByTestId("demo-tools-button").click();
  await page.getByTestId("voice-test-open").click();
  const panel = page.getByTestId("voice-test-panel");
  await expect(panel).toBeVisible();
  const log = page.getByTestId("voice-test-log");
  await expect(log).toContainText("audiostart");
  await expect(log).toContainText("speechstart");
  await expect(log).toContainText('final: "namaste"');
  await expect(panel).toHaveAttribute("data-running", "false", { timeout: 10_000 });
  await expect(log).toContainText("transcript: namaste");
  await page.getByTestId("voice-test-close").click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId("voice-test-link")).toBeVisible();
});
