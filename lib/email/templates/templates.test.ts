import { describe, expect, it } from "vitest";

import { escapeHtml } from "@/lib/email";
import { NOTIFICATION_KINDS, renderNotification, samplePayload, type NotificationKind, type NotificationLinks } from "./index";
import { formatDate } from "./layout";

const links: NotificationLinks = {
  siteUrl: "https://gestaltung360.com",
  projectsUrl: "https://gestaltung360.com/en/projects",
  storeUrl: "https://gestaltung360.com/en/store",
  projectUrl: "https://gestaltung360.com/en/projects/abc-123",
  unsubscribeUrl: "https://gestaltung360.com/api/notifications/unsubscribe?token=tok123",
  whatsappUrl: "https://wa.me/97433664265",
};
const LOCALES = ["en", "ar"] as const;
const ORDER = "1a2b3c4d-0000-4000-8000-000000000001";
const EVIL = "<script>alert(1)</script>";

const payloads: Record<NotificationKind, Record<string, unknown>> = {
  credits_order_delivered: { ref: "r1", order_short: "A1B2C3D4", circuit_credits: 3, cad_credits: 1 },
  credits_admin_grant: { ref: "r2", amount: 5, credit_kind: "wiring", note: "Bank transfer 100 QAR" },
  first_project: { ref: "r3", project_id: "p1", project_name: "Plant monitor" },
  first_circuit: { ref: "r4", project_id: "p1", project_name: "Plant monitor", circuit_balance: 2, cad_balance: 1 },
  discount_ready: { ref: "r5", amount_qar: 20, valid_until: "2026-11-02T10:00:00Z" },
  order_confirmed: { ref: ORDER, order_id: ORDER, order_short: "1a2b3c4d", status: "confirmed", total_qar: 53.5 },
  order_paid: { ref: ORDER, order_id: ORDER, order_short: "1a2b3c4d", status: "paid", total_qar: 53.5 },
  order_sourcing: { ref: ORDER, order_id: ORDER, order_short: "1a2b3c4d", status: "sourcing" },
  order_shipped: { ref: ORDER, order_id: ORDER, order_short: "1a2b3c4d", status: "shipped", note: "Driver calls before noon" },
  order_delivered: { ref: ORDER, order_id: ORDER, order_short: "1a2b3c4d", status: "delivered" },
  order_cancelled: { ref: ORDER, order_id: ORDER, order_short: "1a2b3c4d", status: "cancelled" },
  engineering_job_ready: { ref: "r6", job_kind: "step_model", project_id: "p1", project_name: "Plant monitor" },
};

describe.each(NOTIFICATION_KINDS)("%s", (kind) => {
  describe.each(LOCALES)("%s", (locale) => {
    const out = renderNotification(kind, { locale, payload: payloads[kind], links });

    it("has a subject, text and html", () => {
      expect(out.subject.trim().length).toBeGreaterThan(0);
      expect(out.text.length).toBeGreaterThan(50);
      expect(out.html).toContain("<div");
      expect(out.subject).not.toMatch(/[\r\n]/);
    });

    it("carries the unsubscribe link in html and text", () => {
      expect(out.html).toContain(escapeHtml(links.unsubscribeUrl));
      expect(out.text).toContain(links.unsubscribeUrl);
      expect(out.text).toContain(locale === "ar" ? "إلغاء الاشتراك في هذه الرسائل" : "Unsubscribe from these emails");
    });

    it("has the brand strip, WhatsApp number and no bank details", () => {
      expect(out.html).toContain("236988");
      expect(out.text).toContain("236988");
      expect(out.html).toContain("+974 3366 4265");
      expect(out.text).toContain("+974 3366 4265");
      if (locale === "en") expect(out.html).toContain("Gestaltung for Trading and Services W.L.L · C.R. 236988");
      for (const s of [out.html, out.text]) {
        expect(s).not.toMatch(/IBAN/i);
        expect(s).not.toContain("QA94");
      }
    });

    it("sets lang/dir on the wrapper", () => {
      expect(out.html).toContain(`lang="${locale}"`);
      if (locale === "ar") expect(out.html).toContain('dir="rtl"');
      else expect(out.html).toContain('dir="ltr"');
    });

    it("does not throw on an empty payload", () => {
      const empty = renderNotification(kind, { locale, payload: {}, links: { ...links, projectUrl: undefined } });
      expect(empty.subject.trim().length).toBeGreaterThan(0);
      expect(empty.html).not.toContain("undefined");
      expect(empty.html).not.toContain("NaN");
      expect(empty.text).not.toContain("undefined");
      expect(empty.text).not.toContain("NaN");
    });

    it("does not throw on junk payload values", () => {
      const junk = renderNotification(kind, {
        locale,
        payload: { order_short: {}, circuit_credits: "abc", cad_credits: null, amount: [], note: 5, project_name: 42, amount_qar: "x", valid_until: "nonsense", circuit_balance: "z" },
        links,
      });
      expect(junk.html).not.toContain("NaN");
      expect(junk.text).not.toContain("NaN");
    });
  });
});

describe("credits_order_delivered", () => {
  it("EN: thank-you with the order number", () => {
    const o = renderNotification("credits_order_delivered", { locale: "en", payload: payloads.credits_order_delivered, links });
    expect(o.subject).toBe("Thank you for your order #A1B2C3D4");
    expect(o.text).toContain("Your order #A1B2C3D4 has been delivered.");
    expect(o.text).toContain("You can keep designing your next project any time.");
    expect(o.html).toContain("#A1B2C3D4");
    expect(o.text).toContain(links.projectsUrl);
  });

  it("EN: no order number", () => {
    const o = renderNotification("credits_order_delivered", { locale: "en", payload: {}, links });
    expect(o.subject).toBe("Thank you for your order");
    expect(o.text).toContain("Your order has been delivered.");
  });

  it("AR: order number and thank-you", () => {
    const o = renderNotification("credits_order_delivered", { locale: "ar", payload: payloads.credits_order_delivered, links });
    expect(o.subject).toBe("شكرًا لطلبك رقم A1B2C3D4");
    expect(o.text).toContain("تم تسليم طلبك رقم A1B2C3D4.");
  });
});

describe("credits_admin_grant", () => {
  it("EN: positive amount with a note", () => {
    const o = renderNotification("credits_admin_grant", { locale: "en", payload: payloads.credits_admin_grant, links });
    expect(o.subject).toBe("Your account has been updated");
    expect(o.text).toContain("We have updated your account: Bank transfer 100 QAR");
    expect(o.text).toContain("You can continue designing your projects on Gestaltung360 now.");
  });

  it("EN: negative amount", () => {
    const o = renderNotification("credits_admin_grant", { locale: "en", payload: { amount: -2, note: "Correction" }, links });
    expect(o.subject).toBe("Your account has been adjusted");
    expect(o.text).toContain("We have adjusted your account: Correction");
    expect(o.text).toContain("If you have a question about it, message us on WhatsApp.");
  });

  it("EN: omits the colon when the note is empty", () => {
    const o = renderNotification("credits_admin_grant", { locale: "en", payload: { amount: 1, note: "  " }, links });
    expect(o.text).toContain("We have updated your account.");
    expect(o.text).not.toContain("account:");
  });

  it("AR: amount and note", () => {
    const o = renderNotification("credits_admin_grant", { locale: "ar", payload: payloads.credits_admin_grant, links });
    expect(o.subject).toBe("تم تحديث حسابك");
    expect(o.text).toContain("حدّثنا حسابك: Bank transfer 100 QAR");
    const neg = renderNotification("credits_admin_grant", { locale: "ar", payload: { amount: -1 }, links });
    expect(neg.subject).toBe("تم تعديل حسابك");
    expect(neg.text).toContain("أجرينا تعديلًا على حسابك.");
  });

  it("escapes a malicious note", () => {
    for (const locale of LOCALES) {
      const o = renderNotification("credits_admin_grant", { locale, payload: { amount: 2, credit_kind: "cad", note: EVIL }, links });
      expect(o.html).not.toContain("<script>");
      expect(o.html).toContain("&lt;script&gt;");
    }
  });
});

describe("first_project", () => {
  it("shows the project name and links to the project", () => {
    const en = renderNotification("first_project", { locale: "en", payload: payloads.first_project, links });
    expect(en.text).toContain("Welcome — your project is saved.");
    expect(en.html).toContain("Plant monitor");
    expect(en.html).toContain(`href="${links.projectUrl}"`);
    const ar = renderNotification("first_project", { locale: "ar", payload: payloads.first_project, links });
    expect(ar.html).toContain("Plant monitor");
  });

  it("falls back to the projects list without a project link", () => {
    const o = renderNotification("first_project", { locale: "en", payload: payloads.first_project, links: { ...links, projectUrl: undefined } });
    expect(o.html).toContain(`href="${links.projectsUrl}"`);
  });

  it("escapes a malicious project name", () => {
    for (const locale of LOCALES) {
      const o = renderNotification("first_project", { locale, payload: { project_name: EVIL }, links });
      expect(o.html).not.toContain("<script>");
      expect(o.html).toContain("&lt;script&gt;");
    }
  });
});

describe("first_circuit", () => {
  it("says the circuit is drawn and points to the project, with no balances", () => {
    const en = renderNotification("first_circuit", { locale: "en", payload: payloads.first_circuit, links });
    expect(en.text).toContain("Your first circuit is ready.");
    expect(en.text).toContain("The circuit for “Plant monitor” is drawn.");
    expect(en.text).toContain("Open your project to see the wiring and the parts list.");
    expect(en.text).not.toContain("Circuit credits:");
    const ar = renderNotification("first_circuit", { locale: "ar", payload: payloads.first_circuit, links });
    expect(ar.text).toContain("تم رسم دائرة مشروعك «Plant monitor».");
    expect(ar.text).toContain("افتح مشروعك لترى التوصيلات وقائمة القطع.");
  });

  it("falls back to a nameless sentence", () => {
    const o = renderNotification("first_circuit", { locale: "en", payload: { project_name: "" }, links });
    expect(o.text).toContain("Your circuit is drawn.");
  });

  it("escapes a malicious project name", () => {
    const o = renderNotification("first_circuit", { locale: "en", payload: { project_name: EVIL }, links });
    expect(o.html).not.toContain("<script>");
  });
});

describe("discount_ready", () => {
  it("EN: QAR 20 and the date", () => {
    const o = renderNotification("discount_ready", { locale: "en", payload: payloads.discount_ready, links });
    expect(o.text).toContain("You have QAR 20 off your next order, valid until 2 November 2026.");
    expect(o.html).toContain(`href="${links.storeUrl}"`);
  });

  it("AR: 20 ر.ق and the date", () => {
    const o = renderNotification("discount_ready", { locale: "ar", payload: payloads.discount_ready, links });
    expect(o.text).toContain("20 ر.ق");
    expect(o.text).toContain("2");
    expect(o.text).toContain("2026");
  });

  it("defaults to QAR 20 and drops the date when missing", () => {
    const o = renderNotification("discount_ready", { locale: "en", payload: {}, links });
    expect(o.text).toContain("You have QAR 20 off your next order.");
    expect(o.text).not.toContain("valid until");
  });

  it("uses the amount from the payload", () => {
    const o = renderNotification("discount_ready", { locale: "en", payload: { amount_qar: 40, valid_until: "2026-11-02" }, links });
    expect(o.text).toContain("QAR 40 off");
  });
});

describe("samplePayload", () => {
  it("renders every kind in both locales", () => {
    for (const kind of NOTIFICATION_KINDS) {
      for (const locale of LOCALES) {
        const o = renderNotification(kind, { locale, payload: samplePayload(kind), links });
        expect(o.subject.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("helpers", () => {
  it("formatDate: Qatar time, Latin digits, null on junk", () => {
    expect(formatDate("2026-11-02T10:00:00Z", "en")).toBe("2 November 2026");
    expect(formatDate("2026-11-02T10:00:00Z", "ar")).toMatch(/^2 .+ 2026$/);
    expect(formatDate("nope", "en")).toBeNull();
    expect(formatDate(undefined, "en")).toBeNull();
  });
});

describe("order status emails", () => {
  const ORDER_KINDS = ["order_confirmed", "order_paid", "order_sourcing", "order_shipped", "order_delivered", "order_cancelled"] as const;
  const RATE = [1, 2, 3, 4, 5].map((n) => `https://gestaltung360.com/api/orders/rate?order=${ORDER}&score=${n}&l=en&t=tok${n}`);
  const orderLinks: NotificationLinks = {
    ...links,
    unsubscribeUrl: "",
    orderUrl: `https://gestaltung360.com/en/orders/${ORDER}`,
    ratingUrls: RATE,
  };

  it.each(ORDER_KINDS)("%s: order number, order link, no unsubscribe", (kind) => {
    for (const locale of LOCALES) {
      const o = renderNotification(kind, { locale, payload: payloads[kind], links: orderLinks });
      expect(o.subject).toContain("1a2b3c4d");
      expect(o.html).toContain(`href="${orderLinks.orderUrl}"`);
      expect(o.text).toContain(orderLinks.orderUrl!);
      expect(o.text).not.toContain(locale === "ar" ? "إلغاء الاشتراك" : "Unsubscribe");
      expect(o.html).not.toContain("/api/notifications/unsubscribe");
      expect(o.text).toContain(locale === "ar" ? "لأنك طلبت من" : "because you placed an order");
    }
  });

  it("EN wording per status", () => {
    const sub = (k: (typeof ORDER_KINDS)[number]) => renderNotification(k, { locale: "en", payload: payloads[k], links: orderLinks }).subject;
    expect(sub("order_confirmed")).toBe("Order #1a2b3c4d received");
    expect(sub("order_paid")).toBe("Payment received for order #1a2b3c4d");
    expect(sub("order_sourcing")).toBe("We are preparing order #1a2b3c4d");
    expect(sub("order_shipped")).toBe("Order #1a2b3c4d is on its way");
    expect(sub("order_delivered")).toBe("Order #1a2b3c4d delivered");
    expect(sub("order_cancelled")).toBe("Order #1a2b3c4d cancelled");
  });

  it("AR wording", () => {
    const o = renderNotification("order_shipped", { locale: "ar", payload: payloads.order_shipped, links: orderLinks });
    expect(o.subject).toBe("طلبك رقم 1a2b3c4d في الطريق إليك");
    expect(o.html).toContain('dir="rtl"');
  });

  it("shows the admin note, escaped", () => {
    const o = renderNotification("order_shipped", { locale: "en", payload: payloads.order_shipped, links: orderLinks });
    expect(o.text).toContain("Note from us: Driver calls before noon");
    const evil = renderNotification("order_shipped", { locale: "en", payload: { ...payloads.order_shipped, note: EVIL }, links: orderLinks });
    expect(evil.html).not.toContain(EVIL);
    expect(evil.html).toContain(escapeHtml(EVIL));
  });

  it("total only on confirmed and paid", () => {
    expect(renderNotification("order_confirmed", { locale: "en", payload: payloads.order_confirmed, links: orderLinks }).text).toContain("Order total: QAR 53.50");
    expect(renderNotification("order_paid", { locale: "ar", payload: payloads.order_paid, links: orderLinks }).text).toContain("53.50 ر.ق");
    expect(renderNotification("order_shipped", { locale: "en", payload: { ...payloads.order_shipped, total_qar: 10 }, links: orderLinks }).text).not.toContain("Order total");
  });

  it("delivered: one-tap rating row with five links, in order", () => {
    const o = renderNotification("order_delivered", { locale: "en", payload: payloads.order_delivered, links: orderLinks });
    expect(o.text).toContain("How did we do?");
    RATE.forEach((url, i) => {
      expect(o.text).toContain(`${i + 1}: ${url}`);
      expect(o.html).toContain(`href="${escapeHtml(url)}"`);
    });
    expect(o.html.indexOf(escapeHtml(RATE[0]))).toBeLessThan(o.html.indexOf(escapeHtml(RATE[4])));
  });

  it("no rating row on other statuses, or without five links", () => {
    expect(renderNotification("order_shipped", { locale: "en", payload: payloads.order_shipped, links: orderLinks }).text).not.toContain("How did we do?");
    const noRate = renderNotification("order_delivered", { locale: "en", payload: payloads.order_delivered, links: { ...orderLinks, ratingUrls: undefined } });
    expect(noRate.text).not.toContain("How did we do?");
  });

  it("keeps the unsubscribe link when one is given (preview / old callers)", () => {
    const o = renderNotification("order_paid", { locale: "en", payload: payloads.order_paid, links });
    expect(o.text).toContain(links.unsubscribeUrl);
  });

  it("falls back to /orders without an order link, and strips junk from the reference", () => {
    const o = renderNotification("order_cancelled", {
      locale: "en",
      payload: { order_short: "<b>1a2b3c4d9999</b>" },
      links: { ...orderLinks, orderUrl: undefined },
    });
    expect(o.text).toContain("https://gestaltung360.com/en/orders");
    expect(o.subject).toBe("Order #b1a2b3c4 cancelled");
  });
});

describe("discount_ready dated from the earn day", () => {
  it("mentions the earn date and uses valid_until", () => {
    const o = renderNotification("discount_ready", {
      locale: "en",
      payload: { amount_qar: 20, earned_at: "2026-10-01", valid_until: "2026-10-31" },
      links,
    });
    expect(o.text).toContain("valid until 31 October 2026");
    expect(o.text).toContain("from 1 October 2026");
  });

  it("derives valid_until from earned_at + 30 days when missing", () => {
    const o = renderNotification("discount_ready", { locale: "en", payload: { earned_at: "2026-10-01T09:00:00Z" }, links });
    expect(o.text).toContain("valid until 31 October 2026");
  });
});

describe("no credit wording anywhere a customer can read it", () => {
  // URLs are links, not copy (the unsubscribe link carries ?token=), so they are stripped first.
  const BANNED = [/credit/i, /token/i, /رصيد/, /أرصدة/];
  const orderLinks: NotificationLinks = {
    ...links,
    orderUrl: `https://gestaltung360.com/en/orders/${ORDER}`,
  };
  const noUrls = (text: string) => text.replace(/https?:\/\/\S+/g, "");
  const strip = (html: string) => html.replace(/<title>[\s\S]*?<\/title>/, "").replace(/<[^>]+>/g, " ");

  it.each(NOTIFICATION_KINDS)("%s (EN and AR)", (kind) => {
    const full = { ...samplePayload(kind), ...payloads[kind], earned_at: "2026-10-01", valid_until: "2026-10-31" };
    for (const locale of LOCALES) {
      for (const payload of [full, {}]) {
        const o = renderNotification(kind, { locale, payload, links: orderLinks });
        for (const s of [o.subject, noUrls(o.text), strip(o.html)]) {
          for (const re of BANNED) expect(s).not.toMatch(re);
        }
      }
    }
  });
});
