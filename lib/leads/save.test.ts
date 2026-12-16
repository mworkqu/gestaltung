import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QuoteCalc } from "@/lib/studio/request-summary";

import { parseLead } from "./parse";
import { createLead, leadDelivered, type LeadDeps, type LeadEmail } from "./save";

const PHONE = "+974 5512 3456";
const USER = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";
const ORIGIN = "https://example.test";

const LEAD_ID = "33333333-3333-4333-8333-333333333333";

type Insert = { client: string; table: string; row: Record<string, unknown>; selected?: string };

/** A recording stand-in for the Supabase client: projects reads + inquiries inserts. */
function fakeClient(label: string, log: Insert[], opts: { projectName?: string | null; userId?: string | null; insertError?: { message: string } | null } = {}) {
  const { projectName = "Rover", userId = USER, insertError = null } = opts;
  return {
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: projectName === null ? null : { name: projectName }, error: null }) }),
      }),
      insert: (row: Record<string, unknown>) => {
        log.push({ client: label, table, row });
        const result = { error: insertError };
        // Awaitable on its own (anon insert), or chained .select("id").single() (project_brief, 0118).
        return Object.assign(Promise.resolve(result), {
          select: (cols: string) => {
            log[log.length - 1].selected = cols;
            return { single: async () => ({ data: insertError ? null : { id: LEAD_ID }, error: insertError }) };
          },
        });
      },
    }),
  } as unknown as SupabaseClient;
}

function setup(over: Partial<LeadDeps> & { user?: Parameters<typeof fakeClient>[2]; svc?: Parameters<typeof fakeClient>[2] | null } = {}) {
  const inserts: Insert[] = [];
  const emails: LeadEmail[] = [];
  const calcCalls: unknown[][] = [];
  const calc = { total: 1 } as unknown as QuoteCalc;
  const deps: LeadDeps = {
    userClient: async () => fakeClient("user", inserts, over.user),
    serviceClient: () => (over.svc === null ? null : fakeClient("service", inserts, over.svc)),
    canSave: true,
    sendEmail: async (m) => {
      emails.push(m);
      return true;
    },
    ownerEmail: "owner@example.test",
    buildQuoteCalc: async (_db, id, link) => {
      calcCalls.push([id, link]);
      return calc;
    },
    isMissingQuoteColumn: (e) => /quote_calc/.test(e?.message ?? ""),
    origin: ORIGIN,
    ...over,
  };
  return { deps, inserts, emails, calcCalls, calc };
}

function lead(body: Record<string, unknown>) {
  const r = parseLead({ name: "Sara", phone: PHONE, ...body });
  if (!r.ok) throw new Error(r.code);
  return r.lead;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("createLead - plain leads", () => {
  it("saves once with the RLS client, then emails the owner with the right subject", async () => {
    const t = setup();
    const r = await createLead(t.deps, lead({ source: "contact_form", kind: "partner", email: "s@x.qa", message: "Hi", locale: "ar" }));
    expect(r).toEqual({ saved: true, emailed: true });
    expect(t.inserts).toEqual([
      { client: "user", table: "inquiries", row: { name: "Sara", phone: "+97455123456", email: "s@x.qa", message: "Partnership: Hi", locale: "ar", status: "new" } },
    ]);
    expect(t.emails).toHaveLength(1);
    expect(t.emails[0]).toMatchObject({
      to: ["owner@example.test"],
      replyTo: "s@x.qa",
      subject: "New contact message — Sara (partnership)",
    });
    expect(t.emails[0].html).toContain("Sara");
  });

  it("replyTo falls back to the owner when the visitor gave no email", async () => {
    const t = setup();
    await createLead(t.deps, lead({ source: "store_callback" }));
    expect(t.emails[0].replyTo).toBe("owner@example.test");
    expect(t.emails[0].subject).toBe("New store callback request — Sara");
  });

  it("does not insert when Supabase is not configured but still emails", async () => {
    const t = setup({ canSave: false });
    expect(await createLead(t.deps, lead({ source: "store_callback" }))).toEqual({ saved: false, emailed: true });
    expect(t.inserts).toEqual([]);
  });

  it("insert error -> saved false; email still lands; neither -> not delivered", async () => {
    const t = setup({ user: { insertError: { message: "boom" } } });
    const r = await createLead(t.deps, lead({ source: "store_callback" }));
    expect(r).toEqual({ saved: false, emailed: true });
    expect(leadDelivered(r)).toBe(true);

    const n = setup({ user: { insertError: { message: "boom" } }, sendEmail: async () => false });
    const none = await createLead(n.deps, lead({ source: "store_callback" }));
    expect(none).toEqual({ saved: false, emailed: false });
    expect(leadDelivered(none)).toBe(false);
  });

  it("a throwing email sender or client is swallowed as false", async () => {
    const t = setup({
      sendEmail: async () => {
        throw new Error("smtp");
      },
      userClient: async () => {
        throw new Error("no cookies");
      },
    });
    expect(await createLead(t.deps, lead({ source: "store_callback" }))).toEqual({ saved: false, emailed: false });
  });
});

describe("createLead - bom_quote", () => {
  it("builds the message from the items, the project name (RLS read) and the note", async () => {
    const t = setup();
    await createLead(
      t.deps,
      lead({ source: "bom_quote", projectId: PROJECT, note: "urgent", items: [{ function: "LED", spec: "red", quantity: 3 }, { function: "Servo" }] }),
    );
    const msg = t.inserts[0].row.message as string;
    expect(msg).toBe(
      [
        "Quote request for 2 unstocked items.",
        `Project: Rover — ${ORIGIN}/en/projects/${PROJECT}`,
        "- LED — red × 3\n- Servo × 1",
        "Note:\nurgent",
      ].join("\n\n"),
    );
    expect(t.emails[0].subject).toBe("Quote request — Sara · 2 unstocked items");
  });

  it("an unreadable project keeps the link only", async () => {
    const t = setup({ user: { projectName: null } });
    await createLead(t.deps, lead({ source: "bom_quote", projectId: PROJECT, items: [{ function: "LED" }] }));
    expect(t.inserts[0].row.message).toContain("Project: (name not readable)");
    expect(t.emails[0].subject).toBe("Quote request — Sara · 1 unstocked item");
  });
});

describe("createLead - studio_quote", () => {
  const body = { source: "studio_quote", projectId: PROJECT, designName: "Arm", items: [{ function: "Base" }, { function: "Link" }] };

  it("computes the calculation server-side and writes it with the service client", async () => {
    const t = setup();
    const r = await createLead(t.deps, lead(body));
    expect(r.saved).toBe(true);
    expect(t.calcCalls).toEqual([[PROJECT, `${ORIGIN}/en/projects/${PROJECT}/studio`]]);
    expect(t.inserts).toHaveLength(1);
    expect(t.inserts[0]).toMatchObject({ client: "service", row: { project_id: PROJECT, quote_calc: t.calc, status: "new" } });
    expect(t.inserts[0].row.message).toBe(
      [`Design Studio: Arm — ${ORIGIN}/en/projects/${PROJECT}/studio`, `Project: Rover — ${ORIGIN}/en/projects/${PROJECT}/studio`, "- Base\n- Link"].join("\n\n"),
    );
    expect(t.emails[0].subject).toBe("Design Studio — get it made — Sara");
  });

  it("falls back to the plain RLS insert when 0073 is missing, losing only the calculation", async () => {
    const t = setup({ svc: { insertError: { message: 'column "quote_calc" does not exist' } } });
    const r = await createLead(t.deps, lead(body));
    expect(r.saved).toBe(true);
    expect(t.inserts.map((i) => i.client)).toEqual(["service", "user"]);
    expect(t.inserts[1].row).not.toHaveProperty("quote_calc");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("logs a service insert failure that is not the missing-column case", async () => {
    const t = setup({ svc: { insertError: { message: "rls" } } });
    await createLead(t.deps, lead(body));
    expect(console.error).toHaveBeenCalled();
    expect(t.inserts.map((i) => i.client)).toEqual(["service", "user"]);
  });

  it("without the service key the plain lead is saved", async () => {
    const t = setup({ svc: null });
    await createLead(t.deps, lead(body));
    expect(t.inserts.map((i) => i.client)).toEqual(["user"]);
  });

  it("an unreadable project gets no calculation (so no service write)", async () => {
    const t = setup({ user: { projectName: null } });
    await createLead(t.deps, lead(body));
    expect(t.calcCalls).toEqual([]);
    expect(t.inserts.map((i) => i.client)).toEqual(["user"]);
  });

  it("lists only the caller's own STL files", async () => {
    const own = `cad-files/${USER}/${PROJECT}/print/1/a.stl`;
    const foreign = `cad-files/33333333-3333-4333-8333-333333333333/${PROJECT}/print/1/b.stl`;
    const t = setup();
    await createLead(t.deps, lead({ ...body, files: [own, foreign] }));
    const msg = t.inserts[0].row.message as string;
    expect(msg).toContain(`Files:\n- ${own}`);
    expect(msg).not.toContain(foreign);
  });
});

describe("createLead - print_request", () => {
  it("summarises parts, grams, materials and files, and mentions the attachments in the e-mail", async () => {
    const own = `cad-files/${USER}/${PROJECT}/print/1/a.stl`;
    const t = setup();
    await createLead(
      t.deps,
      lead({
        source: "print_request",
        projectId: PROJECT,
        designName: "Arm",
        files: [own],
        items: [
          { function: "Base", spec: "PLA · 12 g" },
          { function: "Link", spec: "PETG · 8.4 g" },
        ],
      }),
    );
    const link = `${ORIGIN}/en/projects/${PROJECT}/studio?step=print`;
    const msg = t.inserts[0].row.message as string;
    expect(msg.split("\n\n")).toEqual([
      `Print request: Arm — ${link} — 2 parts, ≈ 20 g, materials PLA, PETG`,
      `Project: Rover — ${link}`,
      "- Base — PLA · 12 g\n- Link — PETG · 8.4 g",
      `Files:\n- ${own}`,
    ]);
    expect(t.inserts[0].client).toBe("user");
    expect(t.emails[0].subject).toBe("Print request — Sara · 2 parts");
    expect(t.emails[0].text).toContain("1 STL file attached");
  });

  it("says so when no files were uploaded, and prefers the posted gram total", async () => {
    const t = setup();
    await createLead(t.deps, lead({ source: "print_request", totalGrams: 99.6, items: [{ function: "Base", spec: "PLA · 12 g" }] }));
    const msg = t.inserts[0].row.message as string;
    expect(msg).toContain("1 part, ≈ 100 g, materials PLA");
    expect(msg).toContain("Files: none uploaded");
    expect(t.emails[0].text).not.toContain("STL file");
  });
});

describe("project_request", () => {
  const A = "aaaaaaaa-1111-4111-8111-111111111111";
  const B = "bbbbbbbb-1111-4111-8111-111111111111";
  const body = {
    source: "project_request",
    name: "Sara",
    phone: PHONE,
    message: "A smart plant pot.",
    files: [
      { path: `${A}/sketch.pdf`, name: "sketch.pdf", size: 2048 },
      { path: `${B}/huge.zip`, name: "huge.zip", size: 1000 },
    ],
  };

  it("stores the paths and the idea, and names the files in the owner email", async () => {
    const { deps, inserts, emails } = setup({ svc: null });
    const parsed = parseLead(body);
    if (!parsed.ok) throw new Error("parse failed");
    const result = await createLead(deps, parsed.lead);
    expect(result).toEqual({ saved: true, emailed: true });
    expect(inserts[0].row.message).toBe(
      `Project request: 2 files attached\nFiles:\n- quote-uploads/${A}/sketch.pdf\n- quote-uploads/${B}/huge.zip\n\nNotes:\nA smart plant pot.`,
    );
    expect(emails[0].subject).toBe("New project request — Sara · 2 files");
    expect(emails[0].text).toContain("sketch.pdf (2 KB)");
    expect(emails[0].text).toContain("A smart plant pot.");
  });

  it("drops a file that storage says is over 5 MB or missing, and removes the oversize one", async () => {
    const removed: string[][] = [];
    const { deps, inserts, emails } = setup();
    const storage = {
      from: () => ({
        list: async (folder: string) => ({
          data: folder === A ? [{ name: "sketch.pdf", metadata: { size: 4096 } }] : [{ name: "huge.zip", metadata: { size: 6 * 1024 * 1024 } }],
          error: null,
        }),
        remove: async (paths: string[]) => {
          removed.push(paths);
          return { error: null };
        },
      }),
    };
    const parsed = parseLead({ ...body, files: [...body.files, { path: `${A}/ghost.pdf`, name: "ghost.pdf", size: 10 }] });
    if (!parsed.ok) throw new Error("parse failed");
    await createLead({ ...deps, serviceClient: () => ({ storage }) as never }, parsed.lead);
    expect(inserts[0].row.message).toBe(
      `Project request: 1 file attached\nFiles:\n- quote-uploads/${A}/sketch.pdf\n\nNotes:\nA smart plant pot.`,
    );
    expect(removed).toEqual([[`${B}/huge.zip`]]);
    expect(emails[0].subject).toBe("New project request — Sara · 1 file");
    expect(emails[0].text).toContain("sketch.pdf (4 KB)");
  });

  it("sends a request with no files", async () => {
    const { deps, inserts, emails } = setup();
    const parsed = parseLead({ ...body, files: [] });
    if (!parsed.ok) throw new Error("parse failed");
    await createLead(deps, parsed.lead);
    expect(inserts[0].row.message).toBe("Project request: no files attached\n\nNotes:\nA smart plant pot.");
    expect(emails[0].subject).toBe("New project request — Sara");
  });
});

describe("createLead - project_brief idea page (0118)", () => {
  const brief = { source: "project_brief", brief: { problem: "A door light for visitors." }, email: "s@x.qa", locale: "ar" };

  it("inserts through the service client with select id and calls createIdea", async () => {
    const calls: unknown[] = [];
    const t = setup({
      createIdea: async (i) => {
        calls.push(i);
        return "tok123";
      },
    });
    const r = await createLead(t.deps, lead(brief));
    expect(r).toEqual({ saved: true, emailed: true, ideaToken: "tok123" });
    expect(t.inserts).toHaveLength(1);
    expect(t.inserts[0]).toMatchObject({ client: "service", table: "inquiries", selected: "id" });
    expect(calls).toEqual([{ leadId: LEAD_ID, name: "Sara", phone: "+97455123456", email: "s@x.qa", locale: "ar", origin: ORIGIN }]);
  });

  it("createIdea throwing does not break saved or emailed", async () => {
    const t = setup({
      createIdea: async () => {
        throw new Error("boom");
      },
    });
    expect(await createLead(t.deps, lead(brief))).toEqual({ saved: true, emailed: true, ideaToken: null });
    expect(t.emails).toHaveLength(1);
  });

  it("without a service client it falls back to the anon insert and makes no idea page", async () => {
    let called = false;
    const t = setup({
      svc: null,
      createIdea: async () => {
        called = true;
        return "x";
      },
    });
    const r = await createLead(t.deps, lead(brief));
    expect(r).toEqual({ saved: true, emailed: true, ideaToken: null });
    expect(t.inserts[0].client).toBe("user");
    expect(called).toBe(false);
  });

  it("non-brief leads never call createIdea and have no ideaToken key", async () => {
    let called = false;
    const t = setup({
      createIdea: async () => {
        called = true;
        return "x";
      },
    });
    const r = await createLead(t.deps, lead({ source: "store_callback" }));
    expect(called).toBe(false);
    expect(r).toEqual({ saved: true, emailed: true });
    expect("ideaToken" in r).toBe(false);
  });
});
