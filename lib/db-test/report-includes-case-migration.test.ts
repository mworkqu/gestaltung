// Migration 0118: an approved 'report' payment gives ITS project three
// case-design versions, and nothing else changes. Applied twice in PGlite.
// Also checks the body is 0092's plus one branch. Never touches Supabase.
import { beforeAll, describe, expect, it } from "vitest";

import { SUPABASE_BASE_STUB, migrationFunction, pgliteDb } from "./pglite";

const USER = "ffffffff-0000-0000-0000-000000000001";
const OTHER = "ffffffff-0000-0000-0000-000000000002";
const MINE = "ffffffff-1111-0000-0000-000000000001";
const MINE_2 = "ffffffff-1111-0000-0000-000000000002";
const THEIRS = "ffffffff-1111-0000-0000-000000000003";

const STUB = `
${SUPABASE_BASE_STUB}
create table public.projects (
  id uuid primary key, user_id uuid references auth.users (id), cad_regens_remaining integer not null default 0
);
create table public.payments (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null, product text not null default '',
  tokens integer not null default 0, days integer, cap integer, meta jsonb
);
create table public.credits_ledger (id uuid primary key default gen_random_uuid(), user_id uuid, kind text, delta integer, reason text, note text);
create table public.idea_passes (user_id uuid primary key, active_until timestamptz, last_payment_id uuid, started_at timestamptz default now(), updated_at timestamptz default now());
create table public.engineering_jobs (id uuid primary key default gen_random_uuid(), project_id uuid, user_id uuid, kind text, tokens integer, payment_id uuid, eta_at timestamptz, snapshot jsonb, quote jsonb, note text);
create function public.idea_pass_sweep(p_user uuid) returns void language sql as $$ select $$;
create function public.credit_balance_of(p_user uuid, p_kind text) returns integer language sql as $$
  select coalesce(sum(delta), 0)::integer from public.credits_ledger where user_id = p_user and kind = p_kind $$;

insert into auth.users (id) values ('${USER}'), ('${OTHER}');
insert into public.projects (id, user_id, cad_regens_remaining) values ('${MINE}', '${USER}', 0), ('${MINE_2}', '${USER}', 5), ('${THEIRS}', '${OTHER}', 0);
`;

describe("0118 a paid report includes the case design", () => {
  const { db, rows, as, fails, applyTwice } = pgliteDb();

  const pay = async (kind: string, meta: unknown, tokens = 0) =>
    (await rows<{ id: string }>("insert into public.payments (user_id, kind, tokens, meta) values ($1, $2, $3, $4::jsonb) returning id", [USER, kind, tokens, JSON.stringify(meta)]))[0]!.id;
  const apply = (id: string) => db.query("select public.payment_apply_internal($1)", [id]);
  const regens = async (project: string) => (await rows<{ n: number }>("select cad_regens_remaining n from public.projects where id = $1", [project]))[0]!.n;

  beforeAll(async () => {
    await db.exec(STUB);
    await applyTwice("0118_report_includes_case.sql");
  });

  it("gives the paid project three case versions, once, and takes no credit", async () => {
    const id = await pay("report", { project_id: MINE, size: "build" });
    await apply(id);
    expect(await regens(MINE)).toBe(3);
    await apply(id);
    expect(await regens(MINE)).toBe(3);
    expect(await rows("select id from public.credits_ledger")).toEqual([]);
  });

  it("never lowers what a project already has, and never touches another project", async () => {
    await apply(await pay("report", { project_id: MINE_2 }));
    expect(await regens(MINE_2)).toBe(5);
    // A payment that names someone else's project changes nothing.
    await apply(await pay("report", { project_id: THEIRS }));
    expect(await regens(THEIRS)).toBe(0);
    await apply(await pay("report", {}));
    expect(await regens(THEIRS)).toBe(0);
  });

  it("still hands over what the other kinds bought", async () => {
    await apply(await pay("tokens", null, 10));
    expect(await rows<{ delta: number; kind: string }>("select delta, kind from public.credits_ledger")).toEqual([{ delta: 10, kind: "idea" }]);
    await apply(await pay("service", { service: "assembly", project_id: MINE, quote: { days: 3 } }));
    expect(await rows("select kind from public.engineering_jobs")).toEqual([{ kind: "assembly" }]);
  });

  it("cannot be called by a customer or a guest", async () => {
    const id = await pay("report", { project_id: MINE });
    expect(await as(USER, () => fails("select public.payment_apply_internal($1)", [id]))).toMatch(/permission denied/);
    expect(await as(null, () => fails("select public.payment_apply_internal($1)", [id]))).toMatch(/permission denied/);
  });

  it("is 0092's function with one added branch", () => {
    const strip = (sql: string) => sql.replace(/\s+/g, " ");
    const before = strip(migrationFunction("0092_engineer_services.sql", "payment_apply_internal"));
    const after = strip(migrationFunction("0118_report_includes_case.sql", "payment_apply_internal"));
    const i = after.indexOf("elsif p.kind = 'report' then");
    const j = after.indexOf("elsif p.kind = 'service' then");
    expect(i).toBeGreaterThan(0);
    expect(after.slice(0, i) + after.slice(j)).toBe(before);
  });
});
