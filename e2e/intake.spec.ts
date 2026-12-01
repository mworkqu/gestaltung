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

    test("an STL file gets its 3D print estimate at once; a file we cannot measure gets none", async ({ page }) => {
      // A closed 100 x 100 x 10 mm box, binary STL: 124 g of PLA -> 100 + 0.7 x 124 = 186.8 -> QAR 190.
      const p = (i: number) => [i & 1 ? 100 : 0, i & 2 ? 100 : 0, i & 4 ? 10 : 0];
      const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
      const tris = quads.flatMap(([a, b, c, d]) => [[p(a!), p(b!), p(c!)], [p(a!), p(c!), p(d!)]]);
      const stl = Buffer.alloc(84 + tris.length * 50);
      stl.writeUInt32LE(tris.length, 80);
      tris.forEach((t, i) => t.flat().forEach((n, k) => stl.writeFloatLE(n, 84 + i * 50 + 12 + k * 4)));

      const next = await open(page, "one piece please");
      await page.locator('input[type="file"]').setInputFiles({ name: "plate.stl", mimeType: "model/stl", buffer: stl });
      await next.click();
      await yes(page).click();
      await expect(page.getByTestId("intake-print-estimate")).toContainText("190");
      await expect(page.getByTestId("intake-print-estimate")).toContainText("124");
      // The starting prices for the other two methods sit under it.
      await expect(page.getByTestId("intake-make-start")).toContainText("400");
      await expect(page.getByTestId("intake-make-start")).toContainText("300");
      await expectNoHorizontalOverflow(page);

      const again = await open(page, "one piece please");
      await page.locator('input[type="file"]').setInputFiles({ name: "broken.stl", mimeType: "model/stl", buffer: Buffer.from("solid a\nendsolid a\n") });
      await again.click();
      await yes(page).click();
      await expect(page.getByTestId("intake-make")).toBeVisible();
      await expect(page.getByTestId("intake-print-estimate")).toHaveCount(0);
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

  test.describe(`paid report [${locale}]`, () => {
    const pay = `/${locale}/e2e-fixtures/idea-summary?view=pay`;
    const payButton = (page: import("@playwright/test").Page) => page.getByTestId("report-pay");
    const answer = (page: import("@playwright/test").Page, status: number, body: unknown) =>
      page.route("**/api/billing/report", (route) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }));
    // The button works only once the page is interactive.
    const press = async (page: import("@playwright/test").Page, result: string) => {
      await expect(async () => {
        await payButton(page).click({ timeout: 1000 });
        await expect(page.getByTestId(result)).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 15_000 });
    };

    test("paying opens the Fawran step with the amount and the code", async ({ page }) => {
      await answer(page, 200, { payment: { id: "00000000-0000-4000-8000-000000000009", reference_code: "GT-ABC234", amount_qar: 10, product: "report" } });
      await page.goto(pay);
      await press(page, "report-pay-open");
      const box = page.getByTestId("fawran-checkout");
      await expect(box).toContainText("GT-ABC234");
      await expect(box).toContainText("10");
      expect(await page.locator("main").innerText()).not.toMatch(BANNED);
      await expectNoHorizontalOverflow(page);
    });

    test("before paying is set up it says so and offers WhatsApp", async ({ page }) => {
      await answer(page, 503, { error: "not_configured" });
      await page.goto(pay);
      await press(page, "report-pay-not-ready");
      await expect(payButton(page)).toHaveCount(0);
    });

    test("a guest is asked to sign in; a sent screenshot waits for the check", async ({ page }) => {
      await page.goto(`${pay}&guest=1`);
      await expect(page.getByTestId("report-pay-sign-in").getByRole("link")).toHaveAttribute("href", `/${locale}/sign-in`);
      await page.goto(`${pay}&waiting=1`);
      await expect(page.getByTestId("report-pay-waiting")).toBeVisible();
      await expect(payButton(page)).toHaveCount(0);
    });

    test("the report prices each step from the store and the rules", async ({ page }) => {
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?view=report&state=full`);
      await expect(page.getByTestId("full-report-page")).toBeVisible();
      // 95 + 18.5 + 22 + 15 + 2 x 2 = 154.5; case 100 + 0.7 x 120 = 184 -> 185; wired 180.
      await expect(page.getByTestId("report-parts-total")).toContainText("154.5");
      await expect(page.getByTestId("rung-case")).toHaveAttribute("data-state", "estimate");
      await expect(page.getByTestId("rung-case")).toContainText("185");
      await expect(page.getByTestId("rung-case-total")).toContainText("339.5");
      await expect(page.getByTestId("rung-wired-total")).toContainText("519.5");
      await expect(page.getByTestId("rung-engineer")).toContainText("250");
      expect(await page.locator("main").innerText()).not.toMatch(BANNED);
      await expectNoHorizontalOverflow(page);
    });

    test("a circuit-only request gets the smaller report with no case step", async ({ page }) => {
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?view=offer&circuit=1&big=1`);
      // A larger build would be 25; a circuit-only report is 10.
      await expect(page.getByTestId("report-price")).toHaveText(locale === "ar" ? "10 ر.ق" : "QAR 10");
      await expect(page.getByTestId("report-offer-page")).not.toContainText(msg(locale, "IdeaSummary", "offerIncludes_case"));
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?view=report&state=full&circuit=1`);
      await expect(page.getByTestId("rung-case")).toHaveCount(0);
      // 154.5 parts + 180 wiring.
      await expect(page.getByTestId("rung-wired-total")).toContainText("334.5");
    });

    test("a product to be sold is told what the engineer costs", async ({ page }) => {
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?view=offer&sell=1`);
      await expect(page.getByTestId("launch-note")).toContainText("250");
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?view=offer`);
      await expect(page.getByTestId("launch-note")).toHaveCount(0);
    });

    test("a step with no data shows no number", async ({ page }) => {
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?view=report&state=parts`);
      await expect(page.getByTestId("rung-parts")).toHaveAttribute("data-state", "firm");
      for (const id of ["case", "wired"]) {
        await expect(page.getByTestId(`rung-${id}`)).toHaveAttribute("data-state", "pending");
        await expect(page.getByTestId(`rung-${id}`)).toContainText(msg(locale, "IdeaSummary", "rungPending"));
        await expect(page.getByTestId(`rung-${id}-total`)).toHaveText(msg(locale, "IdeaSummary", "rungNoTotal"));
      }
      await page.goto(`/${locale}/e2e-fixtures/idea-summary?view=report&state=empty`);
      await expect(page.getByTestId("report-parts")).toContainText(msg(locale, "IdeaSummary", "partsEmpty"));
      await expect(page.getByTestId("rung-parts")).toHaveAttribute("data-state", "pending");
      await expectNoHorizontalOverflow(page);
    });
  });
}
