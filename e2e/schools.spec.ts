import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, expectLocale, expectNoHorizontalOverflow, LOCALES, test } from "./fixtures";

// /schools (the teacher's entry point; redesign, Dec 2026). Read-only: no form
// is opened or submitted, only the CTA hrefs are checked. Texts come from
// messages/redesign/<locale>/education.json.
function edu(locale: string): Record<string, string> {
  return JSON.parse(readFileSync(path.join(process.cwd(), "messages/redesign", locale, "education.json"), "utf8"));
}

for (const locale of LOCALES) {
  test(`schools renders, links to the class page and fits the screen [${locale}]`, async ({ page }) => {
    const m = edu(locale);
    const response = await page.goto(`/${locale}/schools`);
    expect(response?.status()).toBe(200);
    await expectLocale(page, locale);

    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toBeVisible();
    await expect(h1).toHaveText(m.title);

    // Three numbered steps.
    for (const n of [1, 2, 3]) await expect(page.getByRole("heading", { name: m[`step${n}Title`] })).toBeVisible();

    // No unconfirmed price placeholder, no credit wording.
    await expect(page.locator("main").getByText(/CONFIRM|تأكيد السعر|credit|رصيد/i)).toHaveCount(0);
    await expect(page.getByText(m.priceNote)).toBeVisible();

    // "Create a class" goes to the (signed-in) class page.
    await expect(page.getByRole("link", { name: m.ctaCreate })).toHaveAttribute("href", `/${locale}/schools/classes`);

    // "Talk to us" goes to the contact form with the school kind.
    await expect(page.getByRole("link", { name: m.ctaTalk })).toHaveAttribute(
      "href",
      new RegExp(`/${locale}/contact\\?.*kind=school`),
    );

    await expectNoHorizontalOverflow(page);
  });
}
