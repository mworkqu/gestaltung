-- ============================================================================
-- Gestaltung — 0117: the paid project report (owner, 2026-11-30)
-- ============================================================================
-- Run AFTER 0092 (payments.meta, payment_apply_internal with services) and
-- 0105 (the store_settings read policy this file re-creates). Safe to re-run.
-- Drops nothing and deletes nothing: no table, no row, no balance.
--
-- WHAT IT ADDS
-- 1. store_settings 'evaluation' — the report price per project size, the
--    circuit-only report price, the engineer's hour and the number of days an
--    order may follow a report and still have its price taken off. Inserted
--    only when missing, so the owner's edits survive a re-run. PUBLIC: the
--    site shows these prices.
-- 2. store_settings 'evaluation_internal' — what the owner expects a whole
--    project of each size to come to. NEVER shown to a customer, so the
--    store_settings read policy is re-created with this key added to the
--    hidden list (same list as 0105, plus this one).
-- 3. payments.kind accepts 'report'. An approved 'report' payment IS the
--    entitlement: the report page opens when one exists for the project.
--    payment_apply_internal (0092) grants nothing for this kind and is not
--    touched; a revoked payment simply stops being 'approved'.
-- 4. payment_create_report(user, project, amount, meta, is_test) — service
--    role only. The server computed the amount from the project's size; this
--    function still refuses anything below QAR 10, a project the user does
--    not own, and a project whose report is already paid.
-- 5. payments.credit_order_id + apply_report_credit(payment, order) — the
--    owner records that a report's price came off one order. Same shape as
--    0113's apply_meeting_credit: super admin only, an approved report only,
--    once per report, the order must belong to the same customer, be placed
--    inside the window after the report was paid, and be worth at least the
--    report's price. It changes NO order total; the owner deducts it on the
--    invoice.
-- 6. price_estimates + confirm_price_estimate(id, qar) — every number the
--    site marks "estimate" is stored here, and the engineer's confirmed price
--    is stored next to it. Code (lib/evaluation/learn.ts) compares the two
--    and corrects the next estimate of the same kind. No model sets a price.
--
-- BEFORE IT RUNS
-- The site keeps working: the report prices come from the defaults in code,
-- "Pay for the report" answers "paying is being set up" with the WhatsApp
-- link, no report opens (no 'report' payment can exist), and estimates are
-- shown uncorrected and not stored.
--
-- Rollback:
--   drop function if exists public.confirm_price_estimate(uuid, numeric);
--   drop table if exists public.price_estimates;
--   drop function if exists public.apply_report_credit(uuid, uuid);
--   drop function if exists public.payment_create_report(uuid, uuid, numeric, jsonb, boolean);
--   alter table public.payments drop column if exists credit_order_id;
--   -- only when no 'report' row is left:
--   alter table public.payments drop constraint if exists payments_kind_check;
--   alter table public.payments add constraint payments_kind_check check (kind in ('tokens', 'pass', 'service'));
--   delete from public.store_settings where key in ('evaluation', 'evaluation_internal');
--   (and re-run section 3 of 0105 for the store_settings_select policy)
-- ============================================================================

-- ── 1 + 2. settings ─────────────────────────────────────────────────────────
insert into public.store_settings (key, value)
values ('evaluation', jsonb_build_object(
  'report_qar', jsonb_build_object('spark', 10, 'build', 25, 'lab', 50, 'launch', 50),
  'circuit_report_qar', 10,
  'engineer_hour_qar', 250,
  'order_credit_days', 30))
on conflict (key) do nothing;

insert into public.store_settings (key, value)
values ('evaluation_internal', jsonb_build_object(
  'expected_qar', jsonb_build_object(
    'spark', jsonb_build_object('min', 500, 'max', 1000),
    'build', jsonb_build_object('min', 1000, 'max', 5000),
    'lab', jsonb_build_object('min', 5000, 'max', 10000),
    'launch', jsonb_build_object('min', 10000, 'max', null))))
on conflict (key) do nothing;

-- 0105's policy, with 'evaluation_internal' added to the hidden keys.
drop policy if exists store_settings_select on public.store_settings;
create policy store_settings_select on public.store_settings
  for select to anon, authenticated
  using (
    public.is_super_admin()
    or not (
      key in ('price_experiment', 'margin_floor_pct', 'commission_floor_pct', 'fx_to_qar',
              'anonymous_cleanup', 'backup_search', 'ai_limits', 'restock_weights',
              'voltaat_sync', 'fix_on_request', 'evaluation_internal')
      or key like 'csv\_mapping:%'
    )
  );

-- ── 3. payments: the 'report' kind ──────────────────────────────────────────
alter table public.payments add column if not exists meta jsonb;
alter table public.payments drop constraint if exists payments_kind_check;
alter table public.payments
  add constraint payments_kind_check check (kind in ('tokens', 'pass', 'service', 'report'));

alter table public.payments
  add column if not exists credit_order_id uuid references public.part_orders (id) on delete set null;

create index if not exists payments_report_project_idx
  on public.payments ((meta ->> 'project_id'))
  where kind = 'report';

-- ── 4. payment_create_report ────────────────────────────────────────────────
create or replace function public.payment_create_report(
  p_user uuid, p_project uuid, p_amount numeric, p_meta jsonb, p_is_test boolean default false
) returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.payments;
begin
  if p_amount is null or p_amount < 10 then raise exception 'bad_amount'; end if;
  if not exists (select 1 from public.projects where id = p_project and user_id = p_user) then
    raise exception 'not_found';
  end if;
  if exists (select 1 from public.payments
              where kind = 'report' and status = 'approved' and meta ->> 'project_id' = p_project::text) then
    raise exception 'already_paid';
  end if;
  -- payment_create (0089) cancels an older unpaid row for the same product.
  v_row := public.payment_create(p_user, 'report', 'report:' || p_project::text, p_amount, 0, null, null, p_is_test);
  update public.payments
     set meta = coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('project_id', p_project)
   where id = v_row.id
   returning * into v_row;
  return v_row;
end $$;

revoke all on function public.payment_create_report(uuid, uuid, numeric, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.payment_create_report(uuid, uuid, numeric, jsonb, boolean) to service_role;

comment on function public.payment_create_report(uuid, uuid, numeric, jsonb, boolean) is
  'Opens a Fawran payment for one project''s report (0117). Service role only; the server computed the amount. Refuses below QAR 10, a project the user does not own, and an already paid report.';

-- ── 5. the report price against one order ───────────────────────────────────
create or replace function public.apply_report_credit(p_payment uuid, p_order uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay   public.payments;
  v_order public.part_orders;
  v_days  integer;
begin
  if not public.is_super_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_pay from public.payments where id = p_payment and kind = 'report' for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_pay.status <> 'approved' then
    return jsonb_build_object('ok', false, 'reason', 'not_paid');
  end if;
  if v_pay.credit_order_id is not null then
    return jsonb_build_object(
      'ok', v_pay.credit_order_id = p_order,
      'reason', case when v_pay.credit_order_id = p_order then null else 'already_used' end,
      'already', true
    );
  end if;

  select * into v_order from public.part_orders where id = p_order;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_order');
  end if;
  if v_order.profile_id is distinct from v_pay.user_id then
    return jsonb_build_object('ok', false, 'reason', 'other_customer');
  end if;

  v_days := coalesce(
    (select nullif(value ->> 'order_credit_days', '')::integer from public.store_settings where key = 'evaluation'),
    30);
  if v_order.created_at < coalesce(v_pay.approved_at, v_pay.created_at)
     or v_order.created_at > coalesce(v_pay.approved_at, v_pay.created_at) + make_interval(days => v_days) then
    return jsonb_build_object('ok', false, 'reason', 'out_of_window');
  end if;
  -- Never against a smaller order.
  if v_order.total_qar < v_pay.amount_qar then
    return jsonb_build_object('ok', false, 'reason', 'order_too_small');
  end if;

  update public.payments set credit_order_id = p_order, updated_at = now() where id = p_payment;

  return jsonb_build_object('ok', true, 'credit_qar', v_pay.amount_qar, 'order_id', p_order);
end $$;

revoke all on function public.apply_report_credit(uuid, uuid) from public, anon;
grant execute on function public.apply_report_credit(uuid, uuid) to authenticated, service_role;

comment on function public.apply_report_credit(uuid, uuid) is
  'Records a paid report''s price against one order (0117): super admin only, once per report, same customer, order placed within evaluation.order_credit_days after the report was paid and worth at least the report price. Changes no order total.';

-- ── 6. estimates and the engineer''s confirmed prices ───────────────────────
create table if not exists public.price_estimates (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('print_case', 'cnc', 'laser', 'sourced_part', 'assembly', 'other')),
  project_id    uuid references public.projects (id) on delete set null,
  label         text not null check (char_length(label) between 1 and 200),
  -- What the estimate was computed from (grams, part count, the rule used).
  basis         jsonb not null default '{}'::jsonb,
  estimate_qar  numeric(10, 2) not null check (estimate_qar > 0),
  confirmed_qar numeric(10, 2) check (confirmed_qar is null or confirmed_qar > 0),
  confirmed_by  uuid references auth.users (id) on delete set null,
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- One estimate per project line: the first estimate shown is the one kept.
create unique index if not exists price_estimates_line_idx
  on public.price_estimates (project_id, kind, label);
create index if not exists price_estimates_kind_idx
  on public.price_estimates (kind, confirmed_at desc) where confirmed_qar is not null;

comment on table public.price_estimates is
  'Every price the site marked as an estimate, with the engineer''s confirmed price next to it (0117). service_role writes estimates; super_admin reads and confirms. Code compares the two per kind to correct later estimates.';

alter table public.price_estimates enable row level security;
revoke all on table public.price_estimates from public, anon, authenticated;
grant all on table public.price_estimates to service_role;
grant select on table public.price_estimates to authenticated; -- RLS: super_admin only

drop policy if exists price_estimates_admin_select on public.price_estimates;
create policy price_estimates_admin_select on public.price_estimates
  for select to authenticated using (public.is_super_admin());

create or replace function public.confirm_price_estimate(p_id uuid, p_qar numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_qar is null or p_qar <= 0 or p_qar > 1000000 then
    return jsonb_build_object('ok', false, 'reason', 'bad_amount');
  end if;
  update public.price_estimates
     set confirmed_qar = round(p_qar, 2), confirmed_by = auth.uid(), confirmed_at = now(), updated_at = now()
   where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.confirm_price_estimate(uuid, numeric) from public, anon;
grant execute on function public.confirm_price_estimate(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';
