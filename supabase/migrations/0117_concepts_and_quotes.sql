-- ============================================================================
-- 0117 — Engineering concepts and line-item quotes for a lead (redesign, Dec 2026)
--
-- WHY: the new client journey is Brief (1) -> Concept (2) -> Quote (3) -> Build (4).
-- After a brief arrives as a lead (public.inquiries), the engineer writes an
-- engineering concept in English and Arabic, publishes it, and the client opens
-- it at /<locale>/concept/<token>, answers up to 10 questions and asks for the
-- quote. The engineer then writes a quote of 1-8 lines and sends it; the client
-- opens /<locale>/quote/<token> and accepts it once, typing their name.
--
-- 1. public.project_concepts          one per lead. super_admin reads/writes (RLS).
-- 2. public.project_quotes            one per lead. super_admin reads/writes (RLS).
-- 3. public.project_quote_counters    per-year number sequence; no grants at all.
-- 4. project_quote_total(lines)       pure: sum of round(qty * unit_qar, 2).
-- 5. guard triggers                   token / number / answers / acceptance are not
--                                     writable from PostgREST, even by super_admin.
-- 6. concept_by_token(token)          anon + authenticated: ONE published concept,
--                                     client-facing fields only (no lead id, no author).
-- 7. concept_submit_answers(t, a)     anon + authenticated: once; returns jsonb.
-- 8. quote_by_token(token)            anon + authenticated: ONE quote that has been
--                                     sent at least once; lines hidden while redrafted.
-- 9. quote_accept(token, name)        anon + authenticated: once, only while valid.
-- 10. send_project_quote(id)          super_admin: number GS360-Q-<year>-<seq>
--                                     (allocated atomically), status sent, valid
--                                     14 days, and inquiries.final_quote_qar = total
--                                     so the views built on 0073 stay consistent.
--
-- Security model: the token is the authorisation, as on /meetings/<token> (0113)
-- and /handoff/<token> (0112). The tables are NOT readable by anon or ordinary
-- users; a client reaches exactly one row through the SECURITY DEFINER readers
-- above, which return only what the page shows. The token is stored in plain
-- text (not a sha256 like 0112/0113) because the engineer must be able to copy
-- the client link again from the dashboard; the column is only readable by
-- super_admin and service_role. Default token: two v4 UUIDs = 244 random bits.
--
-- Shape note: the token RPCs RETURN jsonb {ok, reason} like cancel_meeting (0113)
-- and claim_plugin_handoff (0112) — a page renders a reason, never a 500.
-- send_project_quote RAISES 'not allowed' for a non-admin (like set_meeting_status).
--
-- inquiries.final_quote_qar: inquiries_guard_quote (0073) only rewrites columns
-- when current_user is anon/authenticated. send_project_quote is SECURITY
-- DEFINER, so it runs as its owner and stamps quoted_at / quoted_by itself.
--
-- BEFORE IT RUNS: /concept/<token> and /quote/<token> answer 404, the two staff
-- cards on a lead say "Run migration 0117 first", and the existing single-total
-- quote form keeps working. /concept/example and /quote/example need no database.
-- RUN AFTER 0116 (needs 0001 is_super_admin(), 0002 inquiries, 0073 the quote
-- columns on inquiries). Safe to re-run.
--
-- DRY RUN (read-only):
--   select to_regclass('public.project_concepts'), to_regclass('public.project_quotes');
--
-- AFTER (check):
--   select proname, prosecdef from pg_proc where proname in ('concept_by_token',
--     'concept_submit_answers', 'quote_by_token', 'quote_accept', 'send_project_quote');
--   select public.concept_by_token('nope');      -- null
--
-- Rollback:
--   drop function if exists public.send_project_quote(uuid);
--   drop function if exists public.quote_accept(text, text);
--   drop function if exists public.quote_by_token(text);
--   drop function if exists public.concept_submit_answers(text, jsonb);
--   drop function if exists public.concept_by_token(text);
--   drop table if exists public.project_quotes;
--   drop table if exists public.project_concepts;
--   drop table if exists public.project_quote_counters;
--   drop function if exists public.project_quotes_guard();
--   drop function if exists public.project_concepts_guard();
--   drop function if exists public.project_quote_total(jsonb);
--   (inquiries.final_quote_qar values written by send_project_quote stay; they
--    are ordinary 0073 quotes.)
-- ============================================================================

-- ── 1. concepts ──────────────────────────────────────────────────────────────
create table if not exists public.project_concepts (
  id           uuid primary key default gen_random_uuid(),
  inquiry_id   uuid not null references public.inquiries (id) on delete cascade,
  token        text not null unique
                 default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
                 check (token ~ '^[A-Za-z0-9_-]{32,128}$'),
  status       text not null default 'draft' check (status in ('draft', 'published')),
  title_en     text not null default '' check (char_length(title_en) <= 120),
  title_ar     text not null default '' check (char_length(title_ar) <= 120),
  -- Bilingual body, validated by lib/concept/schema.ts (zod) before every write.
  content      jsonb not null default '{}'::jsonb
                 check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 65536),
  -- The client's answers, one string per question, in question order.
  answers      jsonb check (answers is null or (jsonb_typeof(answers) = 'array' and pg_column_size(answers) <= 16384)),
  answered_at  timestamptz,
  published_at timestamptz,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index if not exists project_concepts_inquiry_idx on public.project_concepts (inquiry_id);

comment on table public.project_concepts is
  'Engineering concept for a lead (0117): bilingual content written by the engineer, read by the client at /concept/<token> through concept_by_token(). super_admin only through PostgREST.';

-- ── 2. quotes ────────────────────────────────────────────────────────────────
create table if not exists public.project_quote_counters (
  year     integer primary key check (year between 2000 and 9999),
  last_seq integer not null default 0 check (last_seq >= 0)
);

comment on table public.project_quote_counters is
  'Per-year sequence behind project_quotes.number (0117). Written only by send_project_quote().';

create table if not exists public.project_quotes (
  id            uuid primary key default gen_random_uuid(),
  inquiry_id    uuid not null references public.inquiries (id) on delete cascade,
  concept_id    uuid references public.project_concepts (id) on delete set null,
  number        text unique check (number is null or number ~ '^GS360-Q-[0-9]{4}-[0-9]{4,}$'),
  token         text not null unique
                  default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
                  check (token ~ '^[A-Za-z0-9_-]{32,128}$'),
  status        text not null default 'draft' check (status in ('draft', 'sent', 'accepted')),
  title_en      text not null default '' check (char_length(title_en) <= 120),
  title_ar      text not null default '' check (char_length(title_ar) <= 120),
  -- [{item_en, item_ar, qty, unit_qar}], at most 8, validated by lib/quote/schema.ts.
  lines         jsonb not null default '[]'::jsonb
                  check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 8 and pg_column_size(lines) <= 16384),
  delivery_en   text not null default '' check (char_length(delivery_en) <= 80),
  delivery_ar   text not null default '' check (char_length(delivery_ar) <= 80),
  sent_at       timestamptz,
  valid_until   timestamptz,
  accepted_at   timestamptz,
  accepted_name text check (accepted_name is null or char_length(accepted_name) between 2 and 80),
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- A quote that has left the studio always carries its number.
  constraint project_quotes_number_when_sent check (status = 'draft' or number is not null),
  constraint project_quotes_accepted_fields check (status <> 'accepted' or (accepted_at is not null and accepted_name is not null))
);

create unique index if not exists project_quotes_inquiry_idx on public.project_quotes (inquiry_id);

comment on table public.project_quotes is
  'Line-item quote for a lead (0117). Number GS360-Q-<year>-<seq> from send_project_quote(); the client reads it at /quote/<token> through quote_by_token() and accepts once with quote_accept(). super_admin only through PostgREST.';

-- ── RLS and grants ───────────────────────────────────────────────────────────
alter table public.project_concepts enable row level security;
alter table public.project_quotes enable row level security;
alter table public.project_quote_counters enable row level security;

revoke all on table public.project_concepts from public, anon, authenticated;
revoke all on table public.project_quotes from public, anon, authenticated;
revoke all on table public.project_quote_counters from public, anon, authenticated, service_role;
grant all on table public.project_concepts to service_role;
grant all on table public.project_quotes to service_role;
grant select, insert, update, delete on table public.project_concepts to authenticated; -- RLS: super_admin only
grant select, insert, update, delete on table public.project_quotes to authenticated;   -- RLS: super_admin only

drop policy if exists project_concepts_admin_all on public.project_concepts;
create policy project_concepts_admin_all on public.project_concepts
  for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists project_quotes_admin_all on public.project_quotes;
create policy project_quotes_admin_all on public.project_quotes
  for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

-- ── 4. total ─────────────────────────────────────────────────────────────────
-- Same rule as lib/quote/totals.ts quoteTotal(): each line rounded to 2 dp.
create or replace function public.project_quote_total(p_lines jsonb)
returns numeric
language sql
immutable
set search_path = ''
as $$
  -- A line without numeric qty / unit_qar counts as 0 instead of raising.
  select coalesce(sum(
           case when jsonb_typeof(l -> 'qty') = 'number' and jsonb_typeof(l -> 'unit_qar') = 'number'
                then round((l ->> 'qty')::numeric * (l ->> 'unit_qar')::numeric, 2)
                else 0 end), 0)
    from jsonb_array_elements(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end) l
$$;

revoke all on function public.project_quote_total(jsonb) from public;
grant execute on function public.project_quote_total(jsonb) to anon, authenticated, service_role;

-- ── 5. guards ────────────────────────────────────────────────────────────────
-- PostgREST callers (the engineer's dashboard) edit the body only. What the
-- client owns (answers, acceptance) and what the database allocates (token,
-- number, validity) change only inside the SECURITY DEFINER functions below,
-- which run as their owner and so skip these rewrites.
create or replace function public.project_concepts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    new.answers := null;
    new.answered_at := null;
    new.created_by := auth.uid();
    new.published_at := case when new.status = 'published' then now() end;
    return new;
  end if;
  new.token := old.token;
  new.inquiry_id := old.inquiry_id;
  new.answers := old.answers;
  new.answered_at := old.answered_at;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.published_at := case
    when new.status = 'published' and old.status <> 'published' then now()
    when new.status = 'published' then old.published_at
  end;
  return new;
end;
$$;

drop trigger if exists project_concepts_guard on public.project_concepts;
create trigger project_concepts_guard
  before insert or update on public.project_concepts
  for each row execute function public.project_concepts_guard();

create or replace function public.project_quotes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    new.number := null;
    new.status := 'draft';
    new.sent_at := null;
    new.valid_until := null;
    new.accepted_at := null;
    new.accepted_name := null;
    new.created_by := auth.uid();
    return new;
  end if;
  if old.status = 'accepted' then
    raise exception 'quote_accepted';
  end if;
  new.token := old.token;
  new.inquiry_id := old.inquiry_id;
  new.number := old.number;
  new.sent_at := old.sent_at;
  new.valid_until := old.valid_until;
  new.accepted_at := old.accepted_at;
  new.accepted_name := old.accepted_name;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  -- The only status move allowed here: a sent quote back to draft. Changing
  -- what the client agrees to also takes it back to draft, so the client never
  -- sees lines that were not sent (it is sent again with a fresh validity).
  if new.status is distinct from old.status and not (old.status = 'sent' and new.status = 'draft') then
    new.status := old.status;
  end if;
  if old.status = 'sent'
     and (new.lines is distinct from old.lines
          or new.delivery_en is distinct from old.delivery_en
          or new.delivery_ar is distinct from old.delivery_ar
          or new.title_en is distinct from old.title_en
          or new.title_ar is distinct from old.title_ar) then
    new.status := 'draft';
  end if;
  return new;
end;
$$;

drop trigger if exists project_quotes_guard on public.project_quotes;
create trigger project_quotes_guard
  before insert or update on public.project_quotes
  for each row execute function public.project_quotes_guard();

-- ── 6. the client's concept ──────────────────────────────────────────────────
create or replace function public.concept_by_token(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'title_en', c.title_en,
           'title_ar', c.title_ar,
           'content', c.content,
           'answers', c.answers,
           'answered_at', c.answered_at)
    from public.project_concepts c
   where p_token ~ '^[A-Za-z0-9_-]{32,128}$'
     and c.token = p_token
     and c.status = 'published'
$$;

revoke all on function public.concept_by_token(text) from public;
grant execute on function public.concept_by_token(text) to anon, authenticated, service_role;

comment on function public.concept_by_token(text) is
  'One published concept by its token, client-facing fields only (0117). Null when unknown or unpublished.';

-- ── 7. the client's answers ──────────────────────────────────────────────────
create or replace function public.concept_submit_answers(p_token text, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.project_concepts%rowtype;
  v_questions integer;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_token');
  end if;

  select * into v_row from public.project_concepts
   where token = p_token and status = 'published'
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'bad_token');
  end if;
  if v_row.answered_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already');
  end if;

  v_questions := case when jsonb_typeof(v_row.content -> 'questions') = 'array'
                      then jsonb_array_length(v_row.content -> 'questions') else 0 end;
  -- One string per question (1,000 characters at most), at least one not blank.
  -- Nested ifs: SQL does not promise to evaluate an OR chain left to right.
  if v_questions = 0 or p_answers is null or jsonb_typeof(p_answers) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;
  if jsonb_array_length(p_answers) <> v_questions
     or exists (select 1 from jsonb_array_elements(p_answers) a where jsonb_typeof(a) <> 'string') then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;
  if exists (select 1 from jsonb_array_elements_text(p_answers) a where char_length(a) > 1000)
     or not exists (select 1 from jsonb_array_elements_text(p_answers) a where btrim(a) <> '') then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;

  update public.project_concepts
     set answers = p_answers, answered_at = now()
   where id = v_row.id;

  return jsonb_build_object('ok', true, 'inquiry_id', v_row.inquiry_id, 'title_en', v_row.title_en);
end;
$$;

revoke all on function public.concept_submit_answers(text, jsonb) from public;
grant execute on function public.concept_submit_answers(text, jsonb) to anon, authenticated, service_role;

comment on function public.concept_submit_answers(text, jsonb) is
  'The client answers the concept questions once (0117). Returns {ok} or {ok:false, reason: bad_token|already|bad_answers}.';

-- ── 8. the client's quote ────────────────────────────────────────────────────
create or replace function public.quote_by_token(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'number', q.number,
           'status', q.status,
           'title_en', q.title_en,
           'title_ar', q.title_ar,
           -- A sent quote the engineer took back to edit shows no lines until it is sent again.
           'lines', case when q.status = 'draft' then '[]'::jsonb else q.lines end,
           'total', case when q.status = 'draft' then 0 else public.project_quote_total(q.lines) end,
           'delivery_en', q.delivery_en,
           'delivery_ar', q.delivery_ar,
           'sent_at', q.sent_at,
           'valid_until', q.valid_until,
           'expired', q.status = 'sent' and q.valid_until < now(),
           'accepted_at', q.accepted_at,
           'accepted_name', q.accepted_name)
    from public.project_quotes q
   where p_token ~ '^[A-Za-z0-9_-]{32,128}$'
     and q.token = p_token
     and q.number is not null
$$;

revoke all on function public.quote_by_token(text) from public;
grant execute on function public.quote_by_token(text) to anon, authenticated, service_role;

comment on function public.quote_by_token(text) is
  'One quote that has been sent at least once, by its token (0117). Null when unknown or never sent.';

-- ── 9. accept ────────────────────────────────────────────────────────────────
create or replace function public.quote_accept(p_token text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_row  public.project_quotes%rowtype;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_token');
  end if;

  select * into v_row from public.project_quotes
   where token = p_token and number is not null
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'bad_token');
  end if;
  if v_row.status = 'accepted' then
    return jsonb_build_object('ok', false, 'reason', 'already');
  end if;
  if v_row.status <> 'sent' then
    return jsonb_build_object('ok', false, 'reason', 'not_sent');
  end if;
  if v_row.valid_until is null or v_row.valid_until < now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    return jsonb_build_object('ok', false, 'reason', 'bad_name');
  end if;

  update public.project_quotes
     set status = 'accepted', accepted_at = now(), accepted_name = v_name
   where id = v_row.id;

  return jsonb_build_object(
    'ok', true,
    'number', v_row.number,
    'inquiry_id', v_row.inquiry_id,
    'title_en', v_row.title_en,
    'total', public.project_quote_total(v_row.lines));
end;
$$;

revoke all on function public.quote_accept(text, text) from public;
grant execute on function public.quote_accept(text, text) to anon, authenticated, service_role;

comment on function public.quote_accept(text, text) is
  'The client accepts a sent, unexpired quote once, giving their name (0117). Returns {ok, number, total} or {ok:false, reason: bad_token|already|not_sent|expired|bad_name}.';

-- ── 10. send ─────────────────────────────────────────────────────────────────
create or replace function public.send_project_quote(p_quote uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.project_quotes%rowtype;
  v_total  numeric;
  v_year   integer;
  v_seq    integer;
  v_number text;
begin
  if not public.is_super_admin() then
    raise exception 'not allowed';
  end if;

  select * into v_row from public.project_quotes where id = p_quote for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_row.status = 'accepted' then
    return jsonb_build_object('ok', false, 'reason', 'accepted');
  end if;

  -- 1-8 lines, each with both item names, a whole qty 1-9999 and a price 0-1,000,000.
  if jsonb_array_length(v_row.lines) < 1
     or exists (
       select 1 from jsonb_array_elements(v_row.lines) l
        where case
                when jsonb_typeof(l) <> 'object'
                  or jsonb_typeof(l -> 'qty') is distinct from 'number'
                  or jsonb_typeof(l -> 'unit_qar') is distinct from 'number' then true
                else btrim(coalesce(l ->> 'item_en', '')) = ''
                  or btrim(coalesce(l ->> 'item_ar', '')) = ''
                  or (l ->> 'qty')::numeric <> trunc((l ->> 'qty')::numeric)
                  or (l ->> 'qty')::numeric not between 1 and 9999
                  or (l ->> 'unit_qar')::numeric not between 0 and 1000000
              end) then
    return jsonb_build_object('ok', false, 'reason', 'bad_lines');
  end if;
  v_total := public.project_quote_total(v_row.lines);
  if v_total <= 0 or v_total > 1000000 then
    return jsonb_build_object('ok', false, 'reason', 'bad_lines');
  end if;
  if btrim(v_row.delivery_en) = '' or btrim(v_row.delivery_ar) = '' then
    return jsonb_build_object('ok', false, 'reason', 'no_delivery');
  end if;

  v_number := v_row.number;
  if v_number is null then
    v_year := extract(year from (now() at time zone 'Asia/Qatar'))::integer;
    insert into public.project_quote_counters as c (year, last_seq) values (v_year, 1)
      on conflict (year) do update set last_seq = c.last_seq + 1
      returning last_seq into v_seq;
    v_number := 'GS360-Q-' || v_year::text || '-'
                || case when v_seq < 10000 then lpad(v_seq::text, 4, '0') else v_seq::text end;
  end if;

  update public.project_quotes
     set number = v_number,
         status = 'sent',
         sent_at = now(),
         valid_until = now() + interval '14 days'
   where id = v_row.id;

  -- Keep the single-total views (0073: lead list, the client's request page) in step.
  update public.inquiries
     set final_quote_qar = v_total, quoted_at = now(), quoted_by = auth.uid()
   where id = v_row.inquiry_id;

  return jsonb_build_object('ok', true, 'number', v_number, 'total', v_total);
end;
$$;

revoke all on function public.send_project_quote(uuid) from public, anon;
grant execute on function public.send_project_quote(uuid) to authenticated;

comment on function public.send_project_quote(uuid) is
  'super_admin: give the quote its number (once, GS360-Q-<Qatar year>-<seq>), mark it sent, valid for 14 days, and copy the total to inquiries.final_quote_qar (0117).';

do $$
begin
  raise notice '0117 applied: project_concepts, project_quotes, project_quote_counters, guards, concept_by_token(), concept_submit_answers(), quote_by_token(), quote_accept(), send_project_quote()';
end;
$$;
