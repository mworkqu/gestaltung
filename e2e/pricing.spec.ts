import { expect, expectLocale, expectNoHorizontalOverflow, LOCALES, msg, test } from "./fixtures";

// /pricing (2026-12-01): the four project sizes with the price of the full
// report, then the steps after it. The prices are the defaults in
// lib/evaluation/settings.ts; an owner edit of store_settings.evaluation
// changes them.
const SIZES = ["spark", "build", "lab", "launch"] as const;
const REPORT_QAR = { spark: 10, build: 25, lab: 50, launch: 50 } as const;

// Words a customer must never meet again (owner, 2026-11-30).
const BANNED = /\b(credits?|tokens?|tiers?|plans?|sessions?|regenerat\w*)\b/i;

for (const locale of LOCALES) {
  test(`pricing shows the four project sizes and the steps after the report [${locale}]`, async ({ page }) => {
    await page.goto(`/${locale}/pricing`);
    await expectLocale(page, locale);

    for (const id of SIZES) {
      const card = page.getByTestId(`pricing-size-${id}`);
      await expect(card.locator("h3")).toHaveText(msg(locale, "IdeaSummary", `size_${id}`));
      await expect(card).toContainText(String(REPORT_QAR[id]));
    }
    // Sizes are listed smallest first.
    const names = await page.getByTestId("pricing-sizes").locator("h3").allTextContents();
    expect(names.map((n) => n.trim())).toEqual(SIZES.map((id) => msg(locale, "IdeaSummary", `size_${id}`)));

    for (const id of ["parts", "case", "make", "wired", "engineer"]) await expect(page.getByTestId(`pricing-step-${id}`)).toBeVisible();
    await expect(page.getByTestId("pricing-step-engineer")).toContainText("250");
    // The owner's two starting prices (2026-12-02): CNC 400, laser 300.
    await expect(page.getByTestId("pricing-step-make")).toContainText("400");
    await expect(page.getByTestId("pricing-step-make")).toContainText("300");

    if (locale === "en") expect(await page.locator("main").innerText()).not.toMatch(BANNED);
    await expectNoHorizontalOverflow(page);
  });

  test(`the old buy page now lands on pricing [${locale}]`, async ({ page }) => {
    await page.goto(`/${locale}/tokens`);
    await expect(page).toHaveURL(new RegExp(`/${locale}/pricing$`));
  });

  test(`the home page explains the price without the old words [${locale}]`, async ({ page }) => {
    await page.goto(`/${locale}`);
    const flow = page.getByTestId("home-idea-flow");
    await expect(flow).toContainText(msg(locale, "SiteV2", "flowStep3Title"));
    await expect(flow).toContainText("10");
    if (locale === "en") expect(await flow.innerText()).not.toMatch(BANNED);
  });
}
