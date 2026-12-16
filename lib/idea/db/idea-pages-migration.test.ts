// Migration 0118 (idea pages): applied TWICE in PGlite on a stub of inquiries.
// Covers RLS, the token readers, answers once, the quote request. Never touches Supabase.
import { beforeAll, describe, expect, it } from "vitest";

import { SUPABASE_BASE_STUB, pgliteDb } from "@/lib/db-test/pglite";

const CLIENT = "aaaaaaaa-0000-0000-0000-000000000001";
const ADMIN = "dddddddd-0000-0000-0000-000000000004";
const L = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-1111-1111-111111111111`;

const STUB = `
${SUPABASE_BASE_STUB}
create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text not null, message text not null
);
alter table public.inquiries enable row level security;
insert into auth.users (id) values ('${CLIENT}'), ('${ADMIN}');
insert into public.profiles (id, role) values ('${CLIENT}', 'client'), ('${ADMIN}', 'super_admin');
`;

type J = Record<string, unknown>;
const QS = [{ en: "Colour?", ar: "اللون؟" }, { en: "Logo?", ar: "شعار؟" }];

describe("0118 idea pages", () => {
  const { db, rows, as, fails, applyTwice } = pgliteDb();
  const rpc = (who: string | null | "service", sql: string, params: unknown[] = []) =>
    as(who, async () => (await rows<{ r: J | string | null }>(sql, params))[0]!.r);

  const tokens: Record<number, string> = {};

  /** A row inserted as service_role; returns its token. */
  async function mk(n: number, cols = "", vals = "") {
    await db.exec(`insert into public.inquiries (id, name, phone, message) values ('${L(n)}', 'L${n}', '1', 'hi') on conflict do nothing`);
    return as("service", async () => {
      const r = await rows<{ token: string }>(
        `insert into public.idea_pages (inquiry_id${cols}) values ('${L(n)}'${vals}) returning token`,
      );
      tokens[n] = r[0]!.token;
      return r[0]!.token;
    });
  }

  beforeAll(async () => {
    await db.exec(STUB);
    await applyTwice("0118_idea_pages.sql");
  }, 60_000);

  it("anon cannot select; a client sees nothing; super_admin can select and update", async () => {
    const t = await mk(1);
    await as(null, async () => {
      expect(await fails("select * from public.idea_pages")).toMatch(/permission denied/);
    });
    await as(CLIENT, async () => {
      expect(await rows("select id from public.idea_pages")).toHaveLength(0);
    });
    await as(ADMIN, async () => {
      expect(await rows("select id from public.idea_pages where token = $1", [t])).toHaveLength(1);
      await db.query("update public.idea_pages set visible = true where token = $1", [t]);
      expect((await rows<{ visible: boolean }>("select visible from public.idea_pages where token = $1", [t]))[0]!.visible).toBe(true);
    });
  });

  it("service insert gets a long url-safe default token", () => {
    expect(tokens[1]).toMatch(/^[A-Za-z0-9_-]{32,128}$/);
  });

  it("idea_by_token: state without html; null for unknown / off / skipped", async () => {
    const s = (await rpc(null, "select public.idea_by_token($1) r", [tokens[1]])) as J;
    expect(s.status).toBe("questions_pending");
    expect(s).not.toHaveProperty("html");
    expect(s.visible).toBe(false);
    expect(await rpc(null, "select public.idea_by_token($1) r", ["nope"])).toBeNull();
    const off = await mk(2, ", status", ", 'off'");
    const skipped = await mk(3, ", status", ", 'skipped'");
    expect(await rpc(null, "select public.idea_by_token($1) r", [off])).toBeNull();
    expect(await rpc(null, "select public.idea_by_token($1) r", [skipped])).toBeNull();
  });

  it("idea_html_by_token: only when ready AND visible", async () => {
    const t = await mk(4, ", html, status", ", '<p>hi</p>', 'generating'");
    const get = () => rpc(null, "select public.idea_html_by_token($1) r", [t]);
    expect(await get()).toBeNull();
    await db.query("update public.idea_pages set status = 'ready' where token = $1", [t]);
    expect(await get()).toBeNull(); // ready but not visible
    await db.query("update public.idea_pages set visible = true where token = $1", [t]);
    expect(await get()).toBe("<p>hi</p>");
    expect(((await rpc(null, "select public.idea_by_token($1) r", [t])) as J).visible).toBe(true);
  });

  it("idea_submit_answers: not_open while pending and young", async () => {
    const t = await mk(5);
    const r = await rpc(null, "select public.idea_submit_answers($1, $2::jsonb, $3::jsonb) r", [t, JSON.stringify(QS), '["a","b"]']);
    expect(r).toEqual({ ok: false, reason: "not_open" });
  });

  it("accepts p_questions when pending and older than 2 minutes; second time 'already'", async () => {
    const t = tokens[5]!;
    await db.query("update public.idea_pages set created_at = now() - interval '3 minutes' where token = $1", [t]);
    const send = (a: unknown, q: unknown = QS) => rpc(null, "select public.idea_submit_answers($1, $2::jsonb, $3::jsonb) r", [t, JSON.stringify(q), JSON.stringify(a)]);
    expect(await send(["only one"])).toEqual({ ok: false, reason: "bad_answers" });
    expect(await send(["", " "])).toEqual({ ok: false, reason: "bad_answers" });
    expect(await send(["a", "b"], [])).toEqual({ ok: false, reason: "bad_answers" });
    expect(await send(["Blue", ""])).toEqual({ ok: true });
    expect(await send(["Red", "Yes"])).toEqual({ ok: false, reason: "already" });
    const row = (await rows<{ status: string; answers: unknown; answered_at: string | null }>("select status, answers, answered_at from public.idea_pages where token = $1", [t]))[0]!;
    expect(row.status).toBe("answers_in");
    expect(row.answers).toEqual(["Blue", ""]);
    expect(row.answered_at).not.toBeNull();
  });

  it("uses the stored questions when questions_ready and enforces the length", async () => {
    const t = await mk(6, ", status, questions", `, 'questions_ready', '${JSON.stringify(QS)}'::jsonb`);
    const send = (a: unknown) => rpc(null, "select public.idea_submit_answers($1, null, $2::jsonb) r", [t, JSON.stringify(a)]);
    expect(await send(["a"])).toEqual({ ok: false, reason: "bad_answers" });
    expect(await send(["a", "b"])).toEqual({ ok: true });
    expect(await rpc(null, "select public.idea_submit_answers($1, null, '[\"a\",\"b\"]'::jsonb) r", ["bad-token-bad-token-bad-token-bad"])).toEqual({ ok: false, reason: "bad_token" });
  });

  it("idea_request_quote: first true, then false; refused when not visible", async () => {
    const hidden = await mk(7, ", html, status", ", '<p>x</p>', 'ready'");
    expect(await rpc(null, "select public.idea_request_quote($1) r", [hidden])).toEqual({ ok: false, reason: "bad_token" });
    await db.query("update public.idea_pages set visible = true, title_en = 'Robot' where token = $1", [hidden]);
    expect(await rpc(null, "select public.idea_request_quote($1) r", [hidden])).toEqual({ ok: true, first: true, inquiry_id: L(7), title_en: "Robot" });
    expect(await rpc(null, "select public.idea_request_quote($1) r", [hidden])).toEqual({ ok: true, first: false });
  });
});
