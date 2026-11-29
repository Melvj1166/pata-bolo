import { test, expect } from "@playwright/test";

const SCENARIOS = [
  { id: "A", residence: "A_house", anchor: "A_hanuman" },
  { id: "B", residence: "B_house", anchor: null },
  { id: "C", residence: "C_house", anchor: null },
] as const;

test.beforeEach(async ({ request }) => {
  const res = await request.delete("/api/memory");
  expect(res.ok()).toBeTruthy();
});

for (const s of SCENARIOS) {
  test(`scenario ${s.id}: N x4 -> 95%, dispatch, driver view, memory`, async ({ page }) => {
    await page.goto(`/console/${s.id}`);
    await expect(page.getByTestId("confidence-value")).toBeVisible();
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

test("empty submit shows toast", async ({ page }) => {
  await page.goto("/console/A");
  await page.getByTestId("caller-speech").click();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("toast")).toBeVisible();
  await expect(page.getByTestId("transcript-turn")).toHaveCount(0);
});

test("dispatch disabled below 80%", async ({ page }) => {
  await page.goto("/console/A");
  await expect(page.getByTestId("dispatch-button")).toBeDisabled();
});
