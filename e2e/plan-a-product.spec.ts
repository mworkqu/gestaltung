import { expect, expectLocale, expectNoHorizontalOverflow, LOCALES, msg, test } from "./fixtures";

// Path 1 (read-only): home -> "Plan a product" -> /projects/new, the front door
// (components/intake/intake-door.tsx). We go as far as "what we understood" and
// STOP: confirming a full product would mint an anonymous session and insert a
// project on the production database. The write guard (fixtures.ts) fails the
// test if anything tries. The rest of the door is covered by intake.spec.ts on
// its fixture page, which has no database behind it.
const IDEA = "a soil moisture sensor that waters my plants";

for (const locale of LOCALES) {
  test.describe(`plan a product [${locale}]`, () => {
    test("home CTA opens the front door; it says what it understood before anything is saved", async ({ page }) => {
      await page.goto(`/${locale}`);
      await expectLocale(page, locale);

      const cta = page.locator(`main a[href="/${locale}/projects/new"]`).first();
      await expect(cta).toBeVisible();
      await cta.click();
      await page.waitForURL(`**/${locale}/projects/new`);
      await expectLocale(page, locale);

      const input = page.getByRole("textbox");
      const next = page.getByRole("button", { name: msg(locale, "Intake", "continue"), exact: true });
      await expect(input).toBeVisible();
      // Nothing typed, nothing attached: disabled.
      await expect(next).toBeDisabled();

      // Wait for hydration: the controlled input only keeps text once React is attached.
      await expect(async () => {
        await input.fill(IDEA);
        await expect(input).toHaveValue(IDEA, { timeout: 1000 });
        await expect(next).toBeEnabled({ timeout: 1000 });
      }).toPass({ timeout: 15_000 });

      await next.click();
      const confirm = page.getByTestId("intake-confirm");
      await expect(confirm).toHaveAttribute("data-path", "product");
      await expect(confirm.getByText(msg(locale, "Intake", "say_product"))).toBeVisible();

      // STOP: "Yes" is never clicked. Still on /projects/new.
      expect(new URL(page.url()).pathname).toBe(`/${locale}/projects/new`);
      await expectNoHorizontalOverflow(page);
    });
  });
}
