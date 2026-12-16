import { describe, expect, it } from "vitest";

import { ideaLinkEmail, ideaReadyEmail, ownerIdeaEmail } from "./emails";

const URL_ = "https://example.test/en/idea/abc";

describe("idea emails", () => {
  it("link email: English and Arabic subjects", () => {
    const en = ideaLinkEmail({ locale: "en", name: "Sara", url: URL_ });
    expect(en.subject).toMatch(/project page/i);
    expect(en.html).toContain(URL_);
    const ar = ideaLinkEmail({ locale: "ar", name: "سارة", url: URL_ });
    expect(ar.subject).toMatch(/[؀-ۿ]/);
    expect(ar.text).toContain(URL_);
  });
  it("ready email subject has the title", () => {
    const m = ideaReadyEmail({ locale: "en", title: "Door light", summary: "A light.", url: URL_ });
    expect(m.subject).toContain("Door light");
    expect(ideaReadyEmail({ locale: "ar", title: "ضوء", summary: "x", url: URL_ }).subject).toContain("ضوء");
  });
  it("owner email links to the lead", () => {
    const m = ownerIdeaEmail({ event: { kind: "quote" }, name: "Sara", title: "Door light", pageUrl: URL_, leadId: "lead-123" });
    expect(m.html).toContain("/dashboard/leads/lead-123");
    expect(m.subject).toContain("Sara");
    const held = ownerIdeaEmail({ event: { kind: "held", reason: "doubts" }, name: "Sara", title: "", pageUrl: null, leadId: null });
    expect(held.text).toContain("doubts");
  });
});
