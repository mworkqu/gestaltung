// Migration 0117 (the paid project report): applied twice in PGlite. Covers the
// seeded settings and that the internal expectations stay hidden, the 'report'
// payment kind and who may open one, the report price against an order, and
// the estimate table with the engineer's confirmation. Never touches Supabase.
import { beforeAll, describe, expect, it } from "vitest";

import { SUPABASE_BASE_STUB, migrationFunction, pgliteDb } from "./pglite";

const OWNER = "eeeeeeee-0000-0000-0000-000000000001";
const USER = "eeeeeeee-0000-0000-0000-000000000002";
const OTHER = "eeeeeeee-0000-0000-0000-000000000003";
const PROJECT = "eeeeeeee-1111-0000-0000-000000000001";
const OTHER_PROJECT = "eeeeeeee-1111-0000-0000-000000000002";

// The parts of 0011 / 0025 / 0089 / 0105 this migration builds on.
const STUB = `
${SUPABASE_BASE_STUB}
create table public.projects (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users (id));
create table public.part_orders (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles (id) on delete set null,
  total_qar numeric(10, 2) not null default 0,
  created_at timestamptz not null default now()
);
create table public.store_settings (key text primary key, value jsonb not null);
alter table public.store_settings enable row level security;
grant select on public.store_settings to anon, authenticated;
create policy store_settings_select on public.store_settings for select to anon, authenticated using (true);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('tokens', 'pass', 'service')),
  product text not null,
  amount_qar numeric(10, 2) not null check (amount_qar > 0),
  tokens integer not null default 0,
  days integer,
  cap integer,
  reference_code text not null unique,
  status text not null default 'awaiting_proof',
  approved_at timestamptz,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.payments enable row level security;
revoke insert, update, delete on public.payments from anon, authenticated;
grant select on public.payments to authenticated;
create policy payments_select on public.payments for select to authenticated using (user_id = auth.uid() or public.is_super_admin());

${migrationFunction("0089_payments_maker_pass.sql", "payment_create")}

insert into auth.users (id) values ('${OWNER}'), ('${USER}'), ('${OTHER}');
insert into public.profiles (id, role) values ('${OWNER}', 'super_admin'), ('${USER}', 'client'), ('${OTHER}', 'client');
insert into public.projects (id, user_id) values ('${PROJECT}', '${USER}'), ('${OTHER_PROJECT}', '${OTHER}');
`;

type Credit = { ok: boolean; reason?: string | null; credit_qar?: number; already?: boolean };

describe("0117 project report", () => {
  const { db, rows, as, fails, applyTwice } = pgliteDb();

  const create = (user: string, project: string, amount: number) =>
    as("service", () =>
      rows<{ id: string; kind: string; product: string; amount_qar: string; meta: { project_id: string; size?: string } }>(
        "select * from public.payment_create_report($1, $2, $3, $4::jsonb)",
        [user, project, amount, JSON.stringify({ size: "build" })],
      ),
    );
  const createFails = (user: string, project: string, amount: number) =>
    as("service", () => fails("select public.payment_create_report($1, $2, $3, '{}'::jsonb)", [user, project, amount]));
  const credit = (who: string, payment: string, order: string) =>
    as(who, async () => (await rows<{ r: Credit }>("select public.apply_report_credit($1, $2) r", [payment, order]))[0]!.r);
  const order = async (profile: string, total: number, at = "now()") =>
    (await rows<{ id: string }>(`insert into public.part_orders (profile_id, total_qar, created_at) values ($1, $2, ${at}) returning id`, [profile, total]))[0]!.id;

  beforeAll(async () => {
    await db.exec(STUB);
    await applyTwice("0117_project_report.sql");
  });

  it("seeds the prices once and keeps the owner's edits on a re-run", async () => {
    const [row] = await rows<{ value: { report_qar: Record<string, number>; engineer_hour_qar: number } }>(
      "select value from public.store_settings where key = 'evaluation'",
    );
    expect(row!.value.report_qar).toEqual({ spark: 10, build: 25, lab: 50, launch: 50 });
    expect(row!.value.engineer_hour_qar).toBe(250);

    await db.exec(`update public.store_settings set value = jsonb_set(value, '{engineer_hour_qar}', '300') where key = 'evaluation'`);
    await applyTwice("0117_project_report.sql");
    const [again] = await rows<{ v: number }>("select (value ->> 'engineer_hour_qar')::int v from public.store_settings where key = 'evaluation'");
    expect(again!.v).toBe(300);
  });

  it("hides the internal expectations from customers, not from the owner", async () => {
    const keys = (who: string | null) => as(who, async () => (await rows<{ key: string }>("select key from public.store_settings order by key")).map((r) => r.key));
    expect(await keys(null)).toEqual(["evaluation"]);
    expect(await keys(USER)).toEqual(["evaluation"]);
    expect(await keys(OWNER)).toEqual(["evaluation", "evaluation_internal"]);
  });

  it("opens a report payment only through the service role", async () => {
    const call = "select public.payment_create_report($1, $2, 25, '{}'::jsonb)";
    expect(await as(USER, () => fails(call, [USER, PROJECT]))).toMatch(/permission denied/);
    expect(await as(null, () => fails(call, [USER, PROJECT]))).toMatch(/permission denied/);

    const [row] = await create(USER, PROJECT, 25);
    expect(row!.kind).toBe("report");
    expect(row!.product).toBe(`report:${PROJECT}`);
    expect(Number(row!.amount_qar)).toBe(25);
    expect(row!.meta).toMatchObject({ project_id: PROJECT, size: "build" });
  });

  it("refuses a price under QAR 10 and someone else's project", async () => {
    expect(await createFails(USER, PROJECT, 9)).toMatch(/bad_amount/);
    expect(await createFails(USER, OTHER_PROJECT, 25)).toMatch(/not_found/);
  });

  it("keeps one open payment per project and refuses a second paid report", async () => {
    const [second] = await create(USER, PROJECT, 25);
    const open = await rows<{ status: string }>(
      "select status from public.payments where product = $1 order by created_at, status",
      [`report:${PROJECT}`],
    );
    expect(open.filter((r) => r.status === "awaiting_proof")).toHaveLength(1);
    expect(open.some((r) => r.status === "cancelled")).toBe(true);

    await db.query("update public.payments set status = 'approved', approved_at = now() where id = $1", [second!.id]);
    expect(await createFails(USER, PROJECT, 25)).toMatch(/already_paid/);
  });

  it("lets a customer read only their own payment", async () => {
    const count = (who: string) => as(who, async () => (await rows("select id from public.payments where kind = 'report'")).length);
    expect(await count(USER)).toBeGreaterThan(0);
    expect(await count(OTHER)).toBe(0);
  });

  it("takes the report price off one order, by the owner, inside the rules", async () => {
    const [paid] = await rows<{ id: string }>("select id from public.payments where kind = 'report' and status = 'approved'");
    const [unpaid] = await create(OTHER, OTHER_PROJECT, 50);
    const good = await order(USER, 400);
    const small = await order(USER, 20);
    const late = await order(USER, 400, "now() + interval '31 days'");
    const before = await order(USER, 400, "now() - interval '1 day'");
    const foreign = await order(OTHER, 400);

    expect(await credit(USER, paid!.id, good)).toMatchObject({ ok: false, reason: "forbidden" });
    expect(await credit(OWNER, unpaid!.id, foreign)).toMatchObject({ ok: false, reason: "not_paid" });
    expect(await credit(OWNER, paid!.id, foreign)).toMatchObject({ ok: false, reason: "other_customer" });
    expect(await credit(OWNER, paid!.id, small)).toMatchObject({ ok: false, reason: "order_too_small" });
    expect(await credit(OWNER, paid!.id, late)).toMatchObject({ ok: false, reason: "out_of_window" });
    expect(await credit(OWNER, paid!.id, before)).toMatchObject({ ok: false, reason: "out_of_window" });

    expect(await credit(OWNER, paid!.id, good)).toMatchObject({ ok: true, credit_qar: 25 });
    // Once per report: the same order again is a no-op, another order is refused.
    expect(await credit(OWNER, paid!.id, good)).toMatchObject({ ok: true, already: true });
    const another = await order(USER, 900);
    expect(await credit(OWNER, paid!.id, another)).toMatchObject({ ok: false, reason: "already_used" });
    // No order total moved.
    const [o] = await rows<{ total_qar: string }>("select total_qar from public.part_orders where id = $1", [good]);
    expect(Number(o!.total_qar)).toBe(400);
  });

  it("stores estimates for the service role and lets only the owner confirm one", async () => {
    const insert =
      "insert into public.price_estimates (kind, project_id, label, basis, estimate_qar) values ('print_case', $1, 'Printed case', '{\"grams\": 120}', 184) returning id";
    expect(await as(USER, () => fails(insert, [PROJECT]))).toMatch(/permission denied/);
    const [est] = await as("service", () => rows<{ id: string }>(insert, [PROJECT]));
    // One line per project, kind and label.
    expect(await as("service", () => fails(insert, [PROJECT]))).toMatch(/duplicate key/);

    expect(await as(USER, async () => (await rows("select id from public.price_estimates")).length)).toBe(0);
    expect(await as(OWNER, async () => (await rows("select id from public.price_estimates")).length)).toBe(1);

    const confirm = (who: string, qar: number) =>
      as(who, async () => (await rows<{ r: { ok: boolean; reason?: string } }>("select public.confirm_price_estimate($1, $2) r", [est!.id, qar]))[0]!.r);
    expect(await confirm(USER, 200)).toMatchObject({ ok: false, reason: "forbidden" });
    expect(await confirm(OWNER, 0)).toMatchObject({ ok: false, reason: "bad_amount" });
    expect(await confirm(OWNER, 210)).toMatchObject({ ok: true });
    const [row] = await rows<{ confirmed_qar: string; confirmed_by: string }>("select confirmed_qar, confirmed_by from public.price_estimates where id = $1", [est!.id]);
    expect(Number(row!.confirmed_qar)).toBe(210);
    expect(row!.confirmed_by).toBe(OWNER);
  });
});
