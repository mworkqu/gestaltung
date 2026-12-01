-- ============================================================================
-- Gestaltung — 0118: a paid project report includes the case design
--                    (owner, 2026-12-01)
-- ============================================================================
-- Run AFTER 0117 (the 'report' payment kind). Safe to re-run: one function,
-- create-or-replace. No table, no column, no row is created, changed or
-- deleted by running it; no balance is touched, ever.
--
-- WHAT IT CHANGES
-- payment_apply_internal(payment) — the function that hands over what an
-- approved payment bought (0089, extended by 0092). The body below is 0092's,
-- unchanged, plus ONE branch: when a payment of kind 'report' is approved,
-- the project it was paid for gets 3 case-design versions
-- (projects.cad_regens_remaining is raised to 3, never lowered). The existing
-- rule in credit_can_use (0096) then answers cost 'included' for that project,
-- so cad_begin lets the case be drawn and spend_credit counts the versions
-- down without taking a credit. 3 is the same number one paid case design has
-- always included (CAD_GENERATIONS in lib/credits/constants.ts).
--
-- Why not grant a credit: a credit belongs to the person and could be spent
-- on another project, and a spent credit comes back as a checkout discount.
-- Raising the project's own included versions does neither.
--
-- A revoked report payment does not take the versions back (the customer may
-- already have used them); the report page itself closes, because it needs an
-- approved payment.
--
-- BEFORE IT RUNS
-- A paid report still opens and still covers the wiring (that rule is in the
-- app). The case step keeps the old rule: without a balance the customer is
-- told to message us, and the owner opens it by hand.
--
-- Rollback: re-run the payment_apply_internal section of
-- 0092_engineer_services.sql (the same function without the 'report' branch).
-- ============================================================================

create or replace function public.payment_apply_internal(p_payment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p     public.payments;
  v_bal integer;
  v_add integer;
  v_kind text;
  v_project uuid;
  v_days integer;
begin
  select * into p from public.payments where id = p_payment for update;
  if p.kind = 'tokens' and p.tokens > 0 then
    insert into public.credits_ledger (user_id, kind, delta, reason, note)
    values (p.user_id, 'idea', p.tokens, 'topup:' || p.id::text, p.product);
  elsif p.kind = 'pass' then
    perform public.idea_pass_sweep(p.user_id);
    insert into public.idea_passes as s (user_id, active_until, last_payment_id)
    values (p.user_id, now() + make_interval(days => coalesce(p.days, 30)), p.id)
    on conflict (user_id) do update
      set active_until = greatest(s.active_until, now()) + make_interval(days => coalesce(p.days, 30)),
          last_payment_id = p.id,
          started_at = case when s.active_until < now() then now() else s.started_at end,
          updated_at = now();
    v_bal := public.credit_balance_of(p.user_id, 'idea_pass');
    v_add := least(p.tokens, greatest(coalesce(p.cap, p.tokens * 2) - v_bal, 0));
    if v_add > 0 then
      insert into public.credits_ledger (user_id, kind, delta, reason, note)
      values (p.user_id, 'idea_pass', v_add, 'pass:' || p.id::text, 'Maker Pass month');
    end if;
  elsif p.kind = 'report' then
    -- 0118: the paid report includes the case design for ITS project. The
    -- project gets case versions with no credit taken (credit_can_use answers
    -- 'included' while cad_regens_remaining > 0). Never lowers what is there.
    update public.projects
       set cad_regens_remaining = greatest(coalesce(cad_regens_remaining, 0), 3)
     where id = nullif(p.meta ->> 'project_id', '')::uuid
       and user_id = p.user_id;
  elsif p.kind = 'service' then
    v_kind := p.meta ->> 'service';
    v_project := nullif(p.meta ->> 'project_id', '')::uuid;
    v_days := coalesce((p.meta -> 'quote' ->> 'days')::integer, 3);
    if v_kind in ('assembly', 'cad_engineer', 'pcb_gerber')
       and not exists (select 1 from public.engineering_jobs where payment_id = p.id) then
      insert into public.engineering_jobs (project_id, user_id, kind, tokens, payment_id, eta_at, snapshot, quote, note)
      values (v_project, p.user_id, v_kind, 0, p.id, now() + make_interval(days => greatest(v_days, 1)),
              p.meta -> 'snapshot', p.meta -> 'quote', nullif(p.meta ->> 'note', ''));
    end if;
  end if;
end $$;

revoke all on function public.payment_apply_internal(uuid) from public, anon, authenticated;
