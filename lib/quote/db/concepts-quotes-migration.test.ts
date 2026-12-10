// Migration 0117 (concepts and line-item quotes): applied TWICE in PGlite on a
// minimal stub of inquiries (+ the 0073 quote columns and guard). Covers RLS
// (no anon / client access, super_admin full), the guard triggers, the token
// readers, answers once, the atomic per-year number, send -> final_quote_qar,
// accept once / expired, and that the SQL total matches lib/quote/totals.ts.
// Never touches Supabase.
import { beforeAll, describe, expect, it } from "vitest";

import { SUPABASE_BASE_STUB, pgliteDb } from "@/lib/db-test/pglite";

import { formatQuoteNumber, quoteTotal } from "../totals";

const CLIENT = "aaaaaaaa-0000-0000-0000-000000000001";
const ADMIN = "dddddddd-0000-0000-0000-000000000004";
const LEAD = "11111111-1111-1111-1111-111111111111";
const LEAD2 = "22222222-2222-2222-2222-222222222222";

const STUB = `
${SUPABASE_BASE_STUB}
create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text not null, message text not null,
  locale text not null default 'en',
  final_quote_qar numeric(10, 2), quote_note text, quoted_at timestamptz, quoted_by uuid
);
alter table public.inquiries enable row level security;
-- 0073 guard, reduced: anon/authenticated cannot move final_quote_qar by hand here.
create function public.inquiries_guard_quote() returns trigger language plpgsql set search_path = '' as $f$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  new.final_quote_qar := old.final_quote_qar;
  return new;
end $f$;
create trigger inquiries_guard_quote before update on public.inquiries for each row execute function public.inquiries_guard_quote();
insert into auth.users (id) values ('${CLIENT}'), ('${ADMIN}');
insert into public.profiles (id, role) values ('${CLIENT}', 'client'), ('${ADMIN}', 'super_admin');
insert into public.inquiries (id, name, phone, message) values
  ('${LEAD}', 'Lead', '+97400000000', 'hi'), ('${LEAD2}', 'Lead 2', '+97400000001', 'hi');
`;

const CONTENT = JSON.stringify({ questions: [{ en: "Colour?", ar: "اللون؟" }, { en: "Logo?", ar: "شعار؟" }] });
const LINES = [
  { item_en: "Design", item_ar: "التصميم", qty: 1, unit_qar: 1200 },
  { item_en: "Parts", item_ar: "القطع", qty: 3, unit_qar: 0.335 },
];

type J = Record<string, unknown>;

describe("0117 concepts and quotes", () => {
  const { db, rows, as, fails, applyTwice } = pgliteDb();
  const rpc = (who: string | null | "service", sql: string, params: unknown[] = []) =>
    as(who, async () => (await rows<{ r: J | null }>(sql, params))[0]!.r);

  let conceptToken = "";
  let quoteId = "";
  let quoteToken = "";

  beforeAll(async () => {
    await db.exec(STUB);
    await applyTwice("0117_concepts_and_quotes.sql");
  }, 60_000);

  it("anon and a client cannot touch either table", async () => {
    await as(null, async () => {
      expect(await fails("select * from public.project_concepts")).toMatch(/permission denied/);
      expect(await fails("select * from public.project_quotes")).toMatch(/permission denied/);
      expect(await fails("select * from public.project_quote_counters")).toMatch(/permission denied/);
    });
    await as(CLIENT, async () => {
      expect(await rows("select id from public.project_concepts")).toHaveLength(0);
      expect(await fails(`insert into public.project_concepts (inquiry_id) values ('${LEAD}')`)).toMatch(/row-level security/);
      expect(await fails("select * from public.project_quote_counters")).toMatch(/permission denied/);
    });
  });

  it("super_admin creates a concept; the token and answers are not theirs to set", async () => {
    await as(ADMIN, async () => {
      await db.query(
        `insert into public.project_concepts (inquiry_id, title_en, title_ar, content, status, token, answers)
         values ($1, 'Robot', 'روبوت', $2::jsonb, 'draft', 'chosen-token-chosen-token-chosen-token', '["x"]')`,
        [LEAD, CONTENT],
      );
      const r = await rows<{ token: string; answers: unknown; created_by: string }>("select token, answers, created_by from public.project_concepts");
      expect(r[0]!.token).toMatch(/^[0-9a-f]{64}$/);
      expect(r[0]!.answers).toBeNull();
      expect(r[0]!.created_by).toBe(ADMIN);
      conceptToken = r[0]!.token;
      // Updating cannot swap the token either.
      await db.query("update public.project_concepts set token = 'x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x'");
      expect((await rows<{ token: string }>("select token from public.project_concepts"))[0]!.token).toBe(conceptToken);
    });
  });

  it("a draft concept is invisible by token; published shows client fields only", async () => {
    expect(await rpc(null, "select public.concept_by_token($1) r", [conceptToken])).toBeNull();
    await as(ADMIN, () => db.query("update public.project_concepts set status = 'published'"));
    const c = await rpc(null, "select public.concept_by_token($1) r", [conceptToken]);
    expect(Object.keys(c!).sort()).toEqual(["answered_at", "answers", "content", "title_ar", "title_en"]);
    expect(c!.title_en).toBe("Robot");
    expect(await rpc(null, "select public.concept_by_token($1) r", ["nope"])).toBeNull();
    const published = await as(ADMIN, () => rows<{ published_at: string | null }>("select published_at from public.project_concepts"));
    expect(published[0]!.published_at).not.toBeNull();
  });

  it("answers: validated, saved once", async () => {
    const send = (answers: unknown) => rpc(null, "select public.concept_submit_answers($1, $2::jsonb) r", [conceptToken, JSON.stringify(answers)]);
    expect(await send(["only one"])).toEqual({ ok: false, reason: "bad_answers" });
    expect(await send(["", "  "])).toEqual({ ok: false, reason: "bad_answers" });
    expect(await send([1, 2])).toEqual({ ok: false, reason: "bad_answers" });
    expect(await send({ a: 1 })).toEqual({ ok: false, reason: "bad_answers" });
    expect(await rpc(null, "select public.concept_submit_answers($1, $2::jsonb) r", ["bad-token-bad-token-bad-token-bad", '["a","b"]'])).toEqual({
      ok: false,
      reason: "bad_token",
    });
    expect(await send(["Blue", ""])).toEqual({ ok: true, inquiry_id: LEAD, title_en: "Robot" });
    expect(await send(["Red", "Yes"])).toEqual({ ok: false, reason: "already" });
    const c = await rpc(null, "select public.concept_by_token($1) r", [conceptToken]);
    expect(c!.answers).toEqual(["Blue", ""]);
    expect(c!.answered_at).not.toBeNull();
    // The admin cannot overwrite the client's answers.
    await as(ADMIN, () => db.query(`update public.project_concepts set answers = '["forged","x"]'`));
    expect((await rpc(null, "select public.concept_by_token($1) r", [conceptToken]))!.answers).toEqual(["Blue", ""]);
  });

  it("a quote never sent is invisible by token and cannot be accepted", async () => {
    await as(ADMIN, async () => {
      const r = await rows<{ id: string; token: string; status: string; number: string | null }>(
        `insert into public.project_quotes (inquiry_id, title_en, title_ar, lines, delivery_en, delivery_ar, status, number)
         values ($1, 'Robot', 'روبوت', $2::jsonb, 'about 3 weeks', '3 أسابيع', 'accepted', 'GS360-Q-2026-9999')
         returning id, token, status, number`,
        [LEAD, JSON.stringify(LINES)],
      );
      // The guard keeps a fresh insert a numberless draft whatever was sent.
      expect(r[0]).toMatchObject({ status: "draft", number: null });
      quoteId = r[0]!.id;
      quoteToken = r[0]!.token;
    });
    expect(await rpc(null, "select public.quote_by_token($1) r", [quoteToken])).toBeNull();
    expect(await rpc(null, "select public.quote_accept($1, 'Client') r", [quoteToken])).toEqual({ ok: false, reason: "bad_token" });
  });

  it("only super_admin can send", async () => {
    await as(CLIENT, async () => {
      expect(await fails("select public.send_project_quote($1)", [quoteId])).toMatch(/not allowed/);
    });
    await as(null, async () => {
      expect(await fails("select public.send_project_quote($1)", [quoteId])).toMatch(/permission denied/);
    });
  });

  it("send: numbers GS360-Q-<year>-0001, valid 14 days, total onto the lead", async () => {
    const year = (await rows<{ y: number }>("select extract(year from (now() at time zone 'Asia/Qatar'))::int y"))[0]!.y;
    const r = await rpc(ADMIN, "select public.send_project_quote($1) r", [quoteId]);
    const total = quoteTotal(LINES);
    expect(r).toEqual({ ok: true, number: formatQuoteNumber(year, 1), total });
    const q = await as(ADMIN, () =>
      rows<{ status: string; days: number }>(
        "select status, round(extract(epoch from (valid_until - sent_at)) / 86400)::int days from public.project_quotes where id = $1",
        [quoteId],
      ),
    );
    expect(q[0]).toEqual({ status: "sent", days: 14 });
    const lead = await rows<{ final_quote_qar: string; quoted_by: string }>("select final_quote_qar, quoted_by from public.inquiries where id = $1", [LEAD]);
    expect(Number(lead[0]!.final_quote_qar)).toBe(total);
    expect(lead[0]!.quoted_by).toBe(ADMIN);
    // Sending again keeps the number.
    expect(await rpc(ADMIN, "select public.send_project_quote($1) r", [quoteId])).toMatchObject({ number: formatQuoteNumber(year, 1) });
  });

  it("the SQL total equals lib/quote/totals.ts", async () => {
    const r = await rows<{ t: string }>("select public.project_quote_total($1::jsonb) t", [JSON.stringify(LINES)]);
    expect(Number(r[0]!.t)).toBe(quoteTotal(LINES));
    const junk = await rows<{ t: string }>(`select public.project_quote_total('[{"qty":"x"}, 5]'::jsonb) t`);
    expect(Number(junk[0]!.t)).toBe(0);
  });

  it("the next quote of the year takes the next number", async () => {
    const id = await as(ADMIN, async () => {
      const r = await rows<{ id: string }>(
        `insert into public.project_quotes (inquiry_id, title_en, title_ar, lines, delivery_en, delivery_ar)
         values ($1, 'B', 'ب', $2::jsonb, '1 week', 'أسبوع') returning id`,
        [LEAD2, JSON.stringify(LINES)],
      );
      return r[0]!.id;
    });
    const r = await rpc(ADMIN, "select public.send_project_quote($1) r", [id]);
    expect(String(r!.number)).toMatch(/-0002$/);
  });

  it("send refuses bad lines and a missing delivery time", async () => {
    const id = await as(ADMIN, async () => {
      await db.query("delete from public.project_quotes where inquiry_id = $1", [LEAD2]);
      const r = await rows<{ id: string }>(
        `insert into public.project_quotes (inquiry_id, lines, delivery_en, delivery_ar) values ($1, '[{"item_en":"A","item_ar":"","qty":1,"unit_qar":5}]', 'x', 'y') returning id`,
        [LEAD2],
      );
      return r[0]!.id;
    });
    expect(await rpc(ADMIN, "select public.send_project_quote($1) r", [id])).toEqual({ ok: false, reason: "bad_lines" });
    await as(ADMIN, () => db.query(`update public.project_quotes set lines = '[{"item_en":"A","item_ar":"ب","qty":1.5,"unit_qar":5}]' where id = $1`, [id]));
    expect(await rpc(ADMIN, "select public.send_project_quote($1) r", [id])).toEqual({ ok: false, reason: "bad_lines" });
    await as(ADMIN, () =>
      db.query(`update public.project_quotes set lines = '[{"item_en":"A","item_ar":"ب","qty":1,"unit_qar":5}]', delivery_ar = ' ' where id = $1`, [id]),
    );
    expect(await rpc(ADMIN, "select public.send_project_quote($1) r", [id])).toEqual({ ok: false, reason: "no_delivery" });
  });

  it("the client reads the sent quote; editing it takes it back to draft", async () => {
    const q = await rpc(null, "select public.quote_by_token($1) r", [quoteToken]);
    expect(q).toMatchObject({ status: "sent", expired: false, title_en: "Robot" });
    expect(Number(q!.total)).toBe(quoteTotal(LINES));
    expect(q!).not.toHaveProperty("inquiry_id");

    await as(ADMIN, () => db.query("update public.project_quotes set delivery_en = 'about 4 weeks' where id = $1", [quoteId]));
    const d = await rpc(null, "select public.quote_by_token($1) r", [quoteToken]);
    expect(d).toMatchObject({ status: "draft", lines: [], total: 0 });
    expect(await rpc(null, "select public.quote_accept($1, 'Client') r", [quoteToken])).toEqual({ ok: false, reason: "not_sent" });
    await rpc(ADMIN, "select public.send_project_quote($1) r", [quoteId]);
  });

  it("the admin cannot fake acceptance, validity or the number", async () => {
    await as(ADMIN, () =>
      db.query(
        "update public.project_quotes set status = 'accepted', accepted_name = 'Me', accepted_at = now(), number = 'GS360-Q-2026-5555', valid_until = now() + interval '1 year' where id = $1",
        [quoteId],
      ),
    );
    const r = await as(ADMIN, () =>
      rows<{ status: string; accepted_name: string | null; number: string; days: number }>(
        "select status, accepted_name, number, round(extract(epoch from (valid_until - now())) / 86400)::int days from public.project_quotes where id = $1",
        [quoteId],
      ),
    );
    expect(r[0]).toMatchObject({ status: "sent", accepted_name: null, days: 14 });
    expect(r[0]!.number).not.toBe("GS360-Q-2026-5555");
  });

  it("accept: needs a name, works once, then the quote is locked", async () => {
    expect(await rpc(null, "select public.quote_accept($1, ' a ') r", [quoteToken])).toEqual({ ok: false, reason: "bad_name" });
    const ok = await rpc(null, "select public.quote_accept($1, '  Sara Ali ') r", [quoteToken]);
    expect(ok).toMatchObject({ ok: true, inquiry_id: LEAD, title_en: "Robot" });
    expect(Number(ok!.total)).toBe(quoteTotal(LINES));
    expect(await rpc(null, "select public.quote_accept($1, 'Someone Else') r", [quoteToken])).toEqual({ ok: false, reason: "already" });
    const q = await rpc(null, "select public.quote_by_token($1) r", [quoteToken]);
    expect(q).toMatchObject({ status: "accepted", accepted_name: "Sara Ali" });
    await as(ADMIN, async () => {
      expect(await fails("update public.project_quotes set delivery_en = 'later' where id = $1", [quoteId])).toMatch(/quote_accepted/);
    });
    expect(await rpc(ADMIN, "select public.send_project_quote($1) r", [quoteId])).toEqual({ ok: false, reason: "accepted" });
  });

  it("an expired quote cannot be accepted", async () => {
    const id = await as(ADMIN, async () => {
      await db.query("delete from public.project_quotes where inquiry_id = $1", [LEAD2]);
      const r = await rows<{ id: string; token: string }>(
        `insert into public.project_quotes (inquiry_id, title_en, title_ar, lines, delivery_en, delivery_ar)
         values ($1, 'B', 'ب', $2::jsonb, '1 week', 'أسبوع') returning id, token`,
        [LEAD2, JSON.stringify(LINES)],
      );
      return r[0]!;
    });
    await rpc(ADMIN, "select public.send_project_quote($1) r", [id.id]);
    // Age it as the database owner (outside the guard), like time passing.
    await db.query("update public.project_quotes set valid_until = now() - interval '1 minute' where id = $1", [id.id]);
    expect(await rpc(null, "select public.quote_by_token($1) r", [id.token])).toMatchObject({ status: "sent", expired: true });
    expect(await rpc(null, "select public.quote_accept($1, 'Client') r", [id.token])).toEqual({ ok: false, reason: "expired" });
  });

  it("deleting a lead removes its concept and quote", async () => {
    await db.query("delete from public.inquiries where id = $1", [LEAD]);
    expect(await rows("select 1 from public.project_concepts where inquiry_id = $1", [LEAD])).toHaveLength(0);
    expect(await rows("select 1 from public.project_quotes where inquiry_id = $1", [LEAD])).toHaveLength(0);
  });
});
