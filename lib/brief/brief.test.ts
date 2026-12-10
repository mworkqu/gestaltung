import { describe, expect, it } from "vitest";

import { leadKind } from "@/lib/admin/lead-kind";
import { parseLeadMessage } from "@/lib/admin/lead-parse";
import { parseLead } from "@/lib/leads/parse";
import { BRIEF_MAX_FILE_BYTES } from "@/lib/leads/project-files";

import { EMPTY_UNDERSTANDING, LIMITS, briefLeadText, cleanAnswers, cleanUnderstanding } from "./brief";

const raw = {
  problem: "  Cold rooms are checked by hand. ",
  why: "Stock spoils.",
  users: ["staff", "staff", "hackers", 4],
  places: ["indoor"],
  stage: "idea",
  purposes: ["pilot", "nope"],
  timing: "deadline",
  deadline: "2027-02-01",
  qty: 3,
  budget: "3,000 to 6,000",
  links: "https://example.com/photo",
  company: "Acme",
};

describe("cleanAnswers", () => {
  it("trims, drops unknown options and duplicates, stringifies numbers", () => {
    const a = cleanAnswers(raw);
    expect(a.problem).toBe("Cold rooms are checked by hand.");
    expect(a.users).toEqual(["staff"]);
    expect(a.purposes).toEqual(["pilot"]);
    expect(a.qty).toBe("3");
    expect(a.success).toBe("");
  });

  it("caps text and drops the date unless the timing is a deadline", () => {
    const a = cleanAnswers({ problem: "x".repeat(5000), timing: "weeks", deadline: "2027-01-01", stage: "bogus" });
    expect(a.problem).toHaveLength(LIMITS.problem);
    expect(a.deadline).toBe("");
    expect(a.stage).toBe("");
  });

  it("survives junk", () => {
    expect(cleanAnswers(null).problem).toBe("");
    expect(cleanAnswers([1, 2]).users).toEqual([]);
  });
});

describe("cleanUnderstanding", () => {
  it("keeps the own flag only on a non-empty line", () => {
    const u = cleanUnderstanding({ problem: { text: " Hand checks.\n", own: true }, success: { text: "", own: true }, who_where: "x" });
    expect(u.problem).toEqual({ text: "Hand checks.", own: true });
    expect(u.success).toEqual({ text: "", own: false });
    expect(u.who_where).toEqual({ text: "", own: false });
  });
});

describe("briefLeadText", () => {
  it("is empty without a problem", () => {
    expect(briefLeadText(cleanAnswers({}), EMPTY_UNDERSTANDING, "en")).toBe("");
  });

  it("puts every question in English with the answer under it, then the summary", () => {
    const u = cleanUnderstanding({ problem: { text: "Your stock spoils unseen.", own: true }, who_where: { text: "Staff, indoors." } });
    const text = briefLeadText(cleanAnswers(raw), u, "ar");
    expect(text).toContain("Written in Arabic.");
    expect(text).toContain("What problem are you trying to solve?\nCold rooms are checked by hand.");
    expect(text).toContain("When it works, what happens?\n(not answered)");
    expect(text).toContain("Main users: Staff or operators");
    expect(text).toContain("Stage: Just an idea");
    expect(text).toContain("Timing: Hard deadline (2027-02-01)");
    expect(text).toContain("Budget range (QAR): 3,000 to 6,000");
    expect(text).toContain("Company or organisation: Acme");
    expect(text).toContain("The problem: Your stock spoils unseen. [client's own wording]");
    expect(text).toContain("Who and where: Staff, indoors.");
    expect(text).not.toContain("Success looks like:");
  });

  it("fits the inquiries.message limit at every cap", () => {
    const big = Object.fromEntries(Object.entries(LIMITS).map(([k, n]) => [k, "w".repeat(n)]));
    const u = cleanUnderstanding(
      Object.fromEntries(["problem", "who_where", "success"].map((f) => [f, { text: "u".repeat(999), own: true }])),
    );
    const text = briefLeadText(cleanAnswers({ ...big, users: ["public", "staff", "visitors", "investors"], timing: "deadline" }), u, "en");
    // Header line plus five file paths are added in front by createLead.
    expect(text.length + 1000).toBeLessThan(8000);
  });
});

describe("project_brief leads", () => {
  const base = { source: "project_brief", name: "Sara", phone: "+974 5512 3456", locale: "en", brief: raw };
  const file = (size: number) => ({ path: "0b6e3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/sketch.pdf", name: "sketch.pdf", size });

  it("renders the brief on the server and needs the problem", () => {
    const r = parseLead(base);
    expect(r.ok && r.lead.isBrief && r.lead.isProject).toBe(true);
    expect(r.ok && r.lead.message.startsWith("PROJECT BRIEF")).toBe(true);
    expect(parseLead({ ...base, brief: { ...raw, problem: " " } })).toMatchObject({ ok: false, code: "missing_fields" });
  });

  it("ignores a free-text message from the browser", () => {
    const r = parseLead({ ...base, message: "spoofed" });
    expect(r.ok && r.lead.message).not.toContain("spoofed");
  });

  it("takes files up to 20 MB", () => {
    expect(parseLead({ ...base, files: [file(BRIEF_MAX_FILE_BYTES)] })).toMatchObject({ ok: true, lead: { attachments: [{ size: BRIEF_MAX_FILE_BYTES }] } });
    const r = parseLead({ ...base, files: [file(BRIEF_MAX_FILE_BYTES + 1)] });
    expect(r.ok && r.lead.attachments).toEqual([]);
  });

  it("keeps project_request at 5 MB", () => {
    const r = parseLead({ ...base, source: "project_request", message: "Idea", files: [file(6 * 1024 * 1024)] });
    expect(r.ok && r.lead.attachments).toEqual([]);
  });

  it("is read back by the admin card as a project request with the brief as notes", () => {
    const r = parseLead(base);
    const message = `Project request: project brief, no files attached\n\nNotes:\n${r.ok ? r.lead.message : ""}`;
    expect(leadKind(message)).toBe("quote");
    const parsed = parseLeadMessage(message);
    expect(parsed.notes).toContain("https://example.com/photo");
    expect(parsed.notes).toContain("WHAT WE UNDERSTOOD");
  });
});
