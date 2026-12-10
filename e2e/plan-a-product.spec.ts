import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, expectLocale, expectNoHorizontalOverflow, LOCALES, test } from "./fixtures";

// Path 1 (read-only): home -> "Start a project" -> /projects/new, the
// problem-first project brief (components/brief). We walk the steps but never
// press "Send my brief" (that posts a lead). "What we understood" calls
// POST /api/brief-understand: it is answered here by page.route, so no AI call
// is made and the write guard (fixtures.ts) never sees it.
const PROBLEM = "Our staff check cold-room temperatures by hand and find spoiled stock too late.";

type Brief = Record<string, string>;
const brief = (locale: string): Brief =>
  JSON.parse(readFileSync(path.resolve(__dirname, "..", "messages", "redesign", locale, "brief.json"), "utf8")) as Brief;

for (const locale of LOCALES) {
  test.describe(`plan a product [${locale}]`, () => {
    const b = brief(locale);

    test("home CTA opens the brief; the problem is required; Next and Back move one step", async ({ page }) => {
      await page.route("**/api/brief-understand", (route) =>
        route.fulfill({ json: { available: false, reason: "unavailable" } }),
      );
      await page.goto(`/${locale}`);
      await expectLocale(page, locale);

      const cta = page.locator(`main a[href="/${locale}/projects/new"]`).first();
      await expect(cta).toBeVisible();
      await cta.click();
      await page.waitForURL(`**/${locale}/projects/new`);
      await expectLocale(page, locale);

      // Step 1: the problem question, one primary Next.
      await expect(page.getByRole("heading", { level: 1, name: b.s1Title })).toBeVisible();
      const next = page.getByRole("button", { name: b.next, exact: true });
      await expect(next).toBeVisible();

      // Wait for hydration, then Next without a problem shows the error and stays.
      const problem = page.getByLabel(b.problemLabel, { exact: true });
      await expect(async () => {
        await problem.fill(PROBLEM);
        await expect(problem).toHaveValue(PROBLEM, { timeout: 1000 });
      }).toPass({ timeout: 15_000 });
      await problem.fill("");
      await next.click();
      await expect(page.locator("#brief-error")).toHaveText(b.errorProblem);
      await expect(page.getByRole("heading", { level: 1, name: b.s1Title })).toBeVisible();

      // With the problem: step 2, focus on its heading.
      await problem.fill(PROBLEM);
      await next.click();
      const s2 = page.getByRole("heading", { level: 1, name: b.s2Title });
      await expect(s2).toBeVisible();
      await expect(s2).toBeFocused();

      // A multi-select chip toggles.
      const chip = page.getByRole("button", { name: b.user_staff });
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");

      // AI unavailable: the static note instead of a summary.
      await expect(page.getByText(b.aiOffline)).toBeVisible();

      // Back keeps the answer.
      await page.getByRole("button", { name: b.back, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: b.s1Title })).toBeVisible();
      await expect(problem).toHaveValue(PROBLEM);

      expect(new URL(page.url()).pathname).toBe(`/${locale}/projects/new`);
      await expectNoHorizontalOverflow(page);
    });

    test("What we understood shows the summary and lets the client edit a line", async ({ page }) => {
      await page.route("**/api/brief-understand", (route) =>
        route.fulfill({
          json: {
            available: true,
            understanding: {
              problem: "Cold rooms are checked by hand.",
              who_where: "",
              success: "",
              ask: "How many cold rooms are there?",
            },
          },
        }),
      );
      await page.goto(`/${locale}/projects/new`);
      const problem = page.getByLabel(b.problemLabel, { exact: true });
      await expect(async () => {
        await problem.fill(PROBLEM);
        await expect(problem).toHaveValue(PROBLEM, { timeout: 1000 });
      }).toPass({ timeout: 15_000 });
      await page.getByRole("button", { name: b.next, exact: true }).click();

      const panel = page.getByRole("complementary", { name: b.aiTitle });
      await expect(panel.getByText("Cold rooms are checked by hand.")).toBeVisible();
      await expect(panel.getByText("How many cold rooms are there?")).toBeVisible();

      await panel.getByRole("button", { name: b.aiEdit.replace("{field}", b.aiProblem) }).click();
      await panel.getByRole("textbox").fill("We check every room by hand twice a day.");
      await panel.getByRole("button", { name: b.aiSave }).click();
      await expect(panel.getByText("We check every room by hand twice a day.")).toBeVisible();
      await expect(panel.getByText(b.aiOwn)).toBeVisible();
    });

    test("/projects/new has no horizontal overflow at 375 px", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`/${locale}/projects/new`);
      await expectLocale(page, locale);
      await expect(page.getByRole("heading", { level: 1, name: b.s1Title })).toBeVisible();
      await expect(page.getByText(b.stepOf.replace("{n}", "1").replace("{total}", "7"), { exact: false })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    });

    test("/order lands on the brief", async ({ page }) => {
      await page.goto(`/${locale}/order`);
      await page.waitForURL(`**/${locale}/projects/new`);
      await expect(page.getByRole("heading", { level: 1, name: b.s1Title })).toBeVisible();
    });
  });
}
