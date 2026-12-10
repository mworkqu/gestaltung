import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, expectLocale, expectNoHorizontalOverflow, LOCALES, test } from "./fixtures";

// /pricing (redesign, Dec 2026): a table of project types with typical ranges
// (only when SHOW_PRICE_RANGES is on), four rule cards and one "Get my quote"
// button. Texts come from messages/redesign/<locale>/prices.json; the ranges
// from lib/redesign/flags.ts, read as text so the spec follows the switch.
const flags = readFileSync(path.join(process.cwd(), "lib/redesign/flags.ts"), "utf8");
const SHOW_RANGES = /SHOW_PRICE_RANGES\s*=\s*true/.test(flags);

function prices(locale: string): Record<string, string> {
  return JSON.parse(readFileSync(path.join(process.cwd(), "messages/redesign", locale, "prices.json"), "utf8"));
}

const TYPES = ["decorative", "functional", "mechanism", "smart", "exhibition", "software", "large"] as const;

for (const locale of LOCALES) {
  test(`pricing shows the table, four rules and one quote button [${locale}]`, async ({ page }) => {
    const m = prices(locale);
    await page.goto(`/${locale}/pricing`);
    await expectLocale(page, locale);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(m.title);
    await expect(page.getByText(m[SHOW_RANGES ? "subRanges" : "subNoRanges"], { exact: true })).toBeVisible();

    // Seven project types.
    for (const id of TYPES) await expect(page.getByText(m[id], { exact: true })).toBeVisible();

    // Four rules.
    for (const n of [1, 2, 3, 4]) await expect(page.getByRole("heading", { name: m[`rule${n}Title`] })).toBeVisible();

    // Prices: a QAR range per row when the switch is on, none at all when off.
    const priced = page.getByText(/\d[\d,]*\s–\s\d[\d,]*/);
    if (SHOW_RANGES) {
      await expect(priced).toHaveCount(TYPES.length);
    } else {
      await expect(priced).toHaveCount(0);
      await expect(page.getByText(m.colPrice, { exact: true })).toHaveCount(0);
    }

    // One primary action, to the project brief.
    const cta = page.getByRole("link", { name: m.cta });
    await expect(cta).toHaveCount(1);
    await expect(cta).toHaveAttribute("href", `/${locale}/projects/new`);

    // No credit or plan wording any more.
    await expect(page.locator("main").getByText(/credit|token|رصيد|رموز/i)).toHaveCount(0);

    await expectNoHorizontalOverflow(page);
  });
}
