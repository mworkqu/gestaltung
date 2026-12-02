import { describe, expect, it } from "vitest";

import { FEEDBACK_QUESTIONS, feedbackSchema, toGoogleFields } from "@/lib/feedback/form";
import { sendFeedback } from "@/lib/feedback/server";

const valid = {
  name: " Sara ",
  product: "Desk lamp",
  service: "both",
  designQuality: "very",
  printQuality: "mostly",
  match: "full",
  onTime: "good",
  communication: "improve",
  recommend: "yes",
  rating: 5,
  notes: "",
};

describe("feedback survey", () => {
  it("has unique keys and entry ids", () => {
    expect(new Set(FEEDBACK_QUESTIONS.map((q) => q.key)).size).toBe(FEEDBACK_QUESTIONS.length);
    expect(new Set(FEEDBACK_QUESTIONS.map((q) => q.entry)).size).toBe(FEEDBACK_QUESTIONS.length);
  });

  it("sends Google its own Arabic option text and skips empty optional answers", () => {
    const fields = toGoogleFields(feedbackSchema.parse(valid));
    expect(fields.get("entry.521099296")).toBe("Sara");
    expect(fields.get("entry.137222935")).toBe("Desk lamp");
    expect(fields.get("entry.1008250725")).toBe("تصميم وطباعة معًا.");
    expect(fields.get("entry.1759183794")).toBe("نعم");
    expect(fields.get("entry.507686520")).toBe("5");
    expect(fields.has("entry.1788674881")).toBe(false);
    // every required question is present
    for (const q of FEEDBACK_QUESTIONS) {
      if (q.required) expect(fields.get(`entry.${q.entry}`)).toBeTruthy();
    }
  });

  it("rejects a missing required answer, an unknown option and a rating out of range", () => {
    expect(feedbackSchema.safeParse({ ...valid, product: "  " }).success).toBe(false);
    expect(feedbackSchema.safeParse({ ...valid, service: "تصميم" }).success).toBe(false);
    expect(feedbackSchema.safeParse({ ...valid, rating: 6 }).success).toBe(false);
    const missing: Record<string, unknown> = { ...valid };
    delete missing.recommend;
    expect(feedbackSchema.safeParse(missing).success).toBe(false);
  });

  it("reports delivery only on Google's 200", async () => {
    const answers = feedbackSchema.parse(valid);
    const calls: { url: string; init: RequestInit }[] = [];
    const reply = (status: number) =>
      (async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(null, { status });
      }) as typeof fetch;

    expect(await sendFeedback(answers, reply(200))).toEqual({ ok: true });
    expect(calls[0]!.url).toMatch(/^https:\/\/docs\.google\.com\/forms\/d\/e\/[\w-]+\/formResponse$/);
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.init.redirect).toBe("manual");
    expect(await sendFeedback(answers, reply(400))).toEqual({ ok: false, error: "not_delivered" });
    expect(await sendFeedback(answers, reply(302))).toEqual({ ok: false, error: "not_delivered" });
    const broken = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    expect(await sendFeedback(answers, broken)).toEqual({ ok: false, error: "not_delivered" });
  });
});
