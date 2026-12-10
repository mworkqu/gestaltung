import type { Page } from "@playwright/test";

import { expect, expectLocale, expectNoHorizontalOverflow, LOCALES, test } from "./fixtures";

// Home (redesign, Dec 2026; read-only): the hero shows a still picture of the
// demo robot first and swaps in the live 3D model once the page is idle (also
// with reduced motion: the model is the content, only its own motion stops);
// How it works has four numbered steps; What we make has four picture cards;
// the header carries the four paths and one "Start a project" button; the
// store page search box still suggests products.

async function gotoHome(page: Page, locale: string) {
  await page.goto(`/${locale}`);
  await expect(page.getByTestId("robot-stage")).toHaveCount(1);
}

for (const locale of LOCALES) {
  test.describe(`home [${locale}]`, () => {
    test("hero: picture first, then the live 3D robot; two calls to action", async ({ page }) => {
      await gotoHome(page, locale);
      await expectLocale(page, locale);
      const stage = page.getByTestId("robot-stage");
      const poster = stage.locator("img");
      await expect(poster).toHaveAttribute("fetchpriority", "high");
      await expect(poster).toHaveAttribute("src", /\/redesign\/robot\.webp$/);
      await expect(stage).toHaveAttribute("data-live", "1", { timeout: 30_000 });
      const main = page.locator("main");
      await expect(main.locator(`a[href="/${locale}/projects/new"]`).first()).toBeVisible();
      await expect(main.locator(`a[href="/${locale}/design"]`).first()).toBeVisible();
      await expect(page.locator("h1")).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
    });

    test("how it works has four steps and what we make has four picture cards", async ({ page }) => {
      await gotoHome(page, locale);
      await expect(page.locator('section[aria-labelledby="how-heading"] ol > li')).toHaveCount(4);
      const cards = page.locator('section[aria-labelledby="make-heading"] ul > li');
      await expect(cards).toHaveCount(4);
      await expect(cards.locator("img")).toHaveCount(4);
      await expect(page.locator("main").locator(`a[href="/${locale}/store"]`)).toHaveCount(1);
    });

    test("header: four paths, the language switch, and no registration bar or balance pill", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await gotoHome(page, locale);
      const header = page.locator("header").first();
      for (const href of ["/projects/new", "/design", "/store", "/pricing"]) {
        await expect(header.locator(`nav a[href="/${locale}${href}"]`)).toHaveCount(1);
      }
      await expect(header.getByRole("button", { name: locale === "ar" ? "English" : "العربية" })).toBeVisible();
      await expect(header).not.toContainText("236988");
      await expect(header).not.toContainText(/AI:|unlimited/i);
    });

    test("store page search box shows the same dropdown", async ({ page }) => {
      await page.goto(`/${locale}/store`);
      const input = page.locator("#store-search");
      await input.click();
      await input.pressSequentially("dc motor", { delay: 30 });
      await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible({ timeout: 15_000 });
      await expect(input).toHaveAttribute("role", "combobox");
      await expectNoHorizontalOverflow(page);
    });
  });
}
