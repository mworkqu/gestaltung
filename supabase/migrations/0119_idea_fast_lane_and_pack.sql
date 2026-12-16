-- ============================================================================
-- 0119 — Idea pages: the 10 QAR fast lane, retries and the quote pack (Dec 2026)
--
-- WHY:
--   * Fast lane: with the switch on (store_settings key 'idea_payment',
--     {"enabled": true}) a free concept page is built 24 hours after the
--     client's answers; a client who sends 10 QAR by Fawran and is approved by
--     the owner (paid_at) is built at once. Switch off (an event) = everyone at
--     once. The listener's queue reads the switch in lib/idea/server.ts.
--   * Retry: a Claude step that fails on a time limit or the plan's usage
--     limit puts the page back in the queue after retry_at, up to 3 attempts.
--   * Quote pack: after a page is published, Opus writes an internal sheet for
--     the owner (parts from the store with QAR prices, build hours, risks,
--     questions to ask). Never shown to the client: idea_by_token does not
--     return it; the table stays super_admin only.
--
-- 1. idea_pages: pay_ref, pay_claimed_at, paid_at, retry_at, pack, pack_at.
-- 2. idea_by_token: adds pay_ref, pay_claimed, paid, answered_at.
-- 3. idea_claim_payment(token): anon, the client's "I have sent it", once.
--
-- RUN AFTER 0118. Safe to re-run. Additive: before it runs the site keeps
-- working as 0118 (the new fields are read defensively).
--
-- Rollback:
--   drop function if exists public.idea_claim_payment(text);
--   (re-run 0118's idea_by_token)
--   alter table public.idea_pages drop column if exists pay_ref, drop column if exists pay_claimed_at,
--     drop column if exists paid_at, drop column if exists retry_at, drop column if exists pack, drop column if exists pack_at;
-- ============================================================================

alter table public.idea_pages
  add column if not exists pay_ref        text not null
                             default ('ID-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)))
                             check (pay_ref ~ '^ID-[A-Z0-9]{6}$'),
  add column if not exists pay_claimed_at timestamptz,
  add column if not exists paid_at        timestamptz,
  add column if not exists retry_at       timestamptz,
  add column if not exists pack           jsonb check (pack is null or (jsonb_typeof(pack) = 'object' and pg_column_size(pack) <= 65536)),
  add column if not exists pack_at        timestamptz;

create index if not exists idea_pages_paid_idx on public.idea_pages (paid_at) where paid_at is not null;

-- ── 2. the page state, now with the payment fields ───────────────────────────
create or replace function public.idea_by_token(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'status', status,
           'locale', locale,
           'title_en', title_en,
           'title_ar', title_ar,
           'questions', questions,
           'answered', answered_at is not null,
           'answered_at', answered_at,
           'visible', visible and status = 'ready' and html is not null,
           'quote_requested', quote_requested_at is not null,
           'age_seconds', floor(extract(epoch from now() - created_at))::integer,
           'pay_ref', pay_ref,
           'pay_claimed', pay_claimed_at is not null,
           'paid', paid_at is not null
         )
    from public.idea_pages
   where p_token ~ '^[A-Za-z0-9_-]{32,128}$' and token = p_token and status not in ('off', 'skipped');
$$;

revoke all on function public.idea_by_token(text) from public;
grant execute on function public.idea_by_token(text) to anon, authenticated, service_role;

-- ── 3. "I have sent the 10 QAR", once, while the page waits ──────────────────
create or replace function public.idea_claim_payment(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.idea_pages%rowtype;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_token');
  end if;
  select * into v_row from public.idea_pages where token = p_token for update;
  if not found or v_row.status <> 'answers_in' or v_row.paid_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'not_open');
  end if;
  if v_row.pay_claimed_at is not null then
    return jsonb_build_object('ok', true, 'first', false);
  end if;
  update public.idea_pages set pay_claimed_at = now() where id = v_row.id;
  return jsonb_build_object('ok', true, 'first', true, 'inquiry_id', v_row.inquiry_id, 'pay_ref', v_row.pay_ref);
end;
$$;

revoke all on function public.idea_claim_payment(text) from public;
grant execute on function public.idea_claim_payment(text) to anon, authenticated, service_role;
