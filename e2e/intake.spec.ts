import { expect, expectLocale, expectNoHorizontalOverflow, LOCALES, msg, test } from "./fixtures";

// The front door and the idea summary on their fixture pages
// (app/[locale]/e2e-fixtures/intake and /idea-summary): the real components
// with no database behind them, so every path can be walked to its end.

// Words a customer must never meet again (owner, 2026-11-30).
const BANNED = /\b(credits?|tokens?|tiers?|plans?|sessions?|regenerat\w*)\b/i;

for (const locale of LOCALES) {
  test.describe(`front door [${locale}]`, () => {
    const open = async (page: import("@playwright/test").Page, text: string) => {
      await page.goto(`/${locale}/e2e-fixtures/intake`);
      await expectLocale(page, locale);
      const input = page.getByRole("textbox");
      const next = page.getByRole("button", { name: msg(locale, "Intake", "continue"), exact: true });
      await expect(async () => {
        await input.fill(text);
        await expect(next).toBeEnabled({ timeout: 1000 });
      }).toPass({ timeout: 15_000 });
      return next;
    };
    const yes = (page: import("@playwright/test").Page) =>
      page.getByRole("button", { name: msg(locale, "Intake", "yes"), exact: true });

    test("a question about a part goes to the store", async ({ page }) => {
      await (await open(page, "Do you have an ESP32 in stock?")).click();
      await expect(page.getByTestId("intake-confirm")).toHaveAttribute("data-path", "parts");
      await yes(page).click();
      await expect(page.getByTestId("intake-outcome")).toContainText('"path":"parts"');
    });

    test("a design file means making, and asks only for a name and a number", async ({ page }) => {
      const next = await open(page, "20 pieces please");
      await page.locator('input[type="file"]').setInputFiles({ name: "bracket.stl", mimeType: "model/stl", buffer: Buffer.from("solid a\nendsolid a\n") });
      await expect(page.getByText("bracket.stl")).toBeVisible();
      await next.click();
      await expect(page.getByTestId("intake-confirm")).toHaveAttribute("data-path", "make");
      await yes(page).click();
      const form = page.getByTestId("intake-make");
      await expect(form).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await form.locator("#intake-name").fill("Test Visitor");
      await form.locator('input[type="tel"]').last().fill("33664265");
      await form.getByRole("button", { name: msg(locale, "Intake", "makeSend"), exact: true }).click();
      await expect(page.getByTestId("intake-outcome")).toContainText('"path":"make","files":1');
    });

    test("an idea is a full product; the visitor can correct us; selling it is asked once", async ({ page }) => {
      await (await open(page, "a small device that waters my plants")).click();
      const confirm = page.getByTestId("intake-confirm");
      await expect(confirm).toHaveAttribute("data-path", "product");

      // "No, something else" offers the other three, and picking one comes back to confirm it.
      await page.getByRole("button", { name: msg(locale, "Intake", "no"), exact: true }).click();
      await expect(page.getByTestId("intake-pick").getByRole("button")).toHaveCount(4); // back + three paths
      await page.getByRole("button", { name: msg(locale, "Intake", "back"), exact: true }).click();

      await yes(page).click();
      const sell = page.getByTestId("intake-sell");
      await expect(sell).toBeVisible();
      const sellYes = sell.getByRole("button", { name: msg(locale, "Intake", "sellYes"), exact: true });
      // The AI consent comes first.
      await expect(sellYes).toBeDisabled();
      await sell.getByRole("checkbox").check();
      await sellYes.click();
      await expect(page.getByTestId("intake-outcome")).toContainText('"path":"product","forSale":true');
      await expectNoHorizontalOverflow(page);
    });
  });

  test.describe(`idea summary [${locale}]`, () => {
    const price = (n: number) => (locale === "ar" ? `${n} ر.ق` : `QAR ${n}`);

    test("a small build is Spark at QAR 10, with no part names and none of the old words", async ({ page }) => {
      await page.goto(`/${locale}/e2e-fixtures/idea-summary`);
      await expectLocale(page, locale);
      const view = page.getByTestId("idea-summary");
      await expect(view).toHaveAttribute("data-size", "spark");
      await expect(page.getByTestId("idea-size")).toHaveText(msg(locale, "IdeaSummary", "size_spark"));
      await expect(page.getByTestId("report-offer")).toContainText(price(10));
      const text = await page.locator("main").innerText();
      expect(text).not.toMatch(BANNED);
      expect(text).not.toContain("Arduino");
      expect(text).not.toContain("Soil moisture sensor");
      await expectNoHorizontalOverflow(page);
    });

    test("the size sets the price: a larger build is Build, a product to sell is Launch", async ({ page }) => {
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?big=1`);
      await expect(page.getByTestId("idea-summary")).toHaveAttribute("data-size", "build");
      await expect(page.getByTestId("report-offer")).toContainText(price(25));
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?sell=1`);
      await expect(page.getByTestId("idea-summary")).toHaveAttribute("data-size", "launch");
      await expect(page.getByTestId("report-offer")).toContainText(price(50));
    });

    test("the report offer names the price before anything is charged", async ({ page }) => {
      await page.goto(`/${locale}/e2e-fixtures/idea-summary`);
      await page.getByTestId("report-offer").getByRole("link").click();
      const offer = page.getByTestId("report-offer-page");
      await expect(offer).toBeVisible();
      await expect(page.getByTestId("report-price")).toHaveText(price(10));
      await expect(page.getByTestId("report-pay-not-ready")).toBeVisible();
      expect(await page.locator("main").innerText()).not.toMatch(BANNED);
      await expectNoHorizontalOverflow(page);
    });

    test("the summary asks for a WhatsApp number first", async ({ page }) => {
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?view=gate`);
      const gate = page.getByTestId("summary-gate");
      await expect(gate).toBeVisible();
      await expect(gate.getByRole("button", { name: msg(locale, "IdeaSummary", "gateCta"), exact: true })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    });
  });
}
