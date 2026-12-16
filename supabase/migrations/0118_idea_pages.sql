-- ============================================================================
-- 0118 — Automatic idea pages for a project brief (Dec 2026)
--
-- WHY: a brief alone gave the client nothing back. Now every "Start a project"
-- brief (inquiries, source project_brief) gets one idea_pages row and a private
-- link /<locale>/idea/<token>:
--   questions_pending  -> the Mac listener (Claude) writes up to 10 questions
--   questions_ready    -> the client answers them on the site
--   answers_in         -> the listener builds the concept page (one HTML file)
--   generating         -> claimed by the listener
--   ready              -> page stored; `visible` says whether the client sees it
--   failed / off / skipped (spam or no brief text)
-- The website writes the row (service role) when the brief is saved; the
-- listener talks only to /api/cron/idea-pages (CRON_SECRET), which uses the
-- service role. The client reaches exactly one row through the SECURITY
-- DEFINER functions below, which return only what the page shows.
--
-- Security model, as 0117: the token is the authorisation (two v4 UUIDs, 244
-- random bits, never listed). The table is super_admin only through PostgREST
-- (the dashboard card); anon has no table grants at all.
--
-- 1. public.idea_pages                    one per lead.
-- 2. idea_by_token(token)                 anon: the page state, no html.
-- 3. idea_html_by_token(token)            anon: the html, only when visible.
-- 4. idea_submit_answers(t, q, a)         anon: once.
-- 5. idea_request_quote(token)            anon: stamps quote_requested_at once.
--
-- BEFORE IT RUNS: a brief still saves and emails the owner exactly as before;
-- the idea row insert fails quietly (logged) and the thank-you screen shows the
-- old "example concept" link. /idea/<token> answers 404.
-- RUN AFTER 0117 (needs 0001 is_super_admin(), 0002 inquiries). Safe to re-run.
--
-- DRY RUN (read-only):   select to_regclass('public.idea_pages');
-- AFTER (check):         select public.idea_by_token('nope');   -- null
--
-- Rollback:
--   drop function if exists public.idea_request_quote(text);
--   drop function if exists public.idea_submit_answers(text, jsonb, jsonb);
--   drop function if exists public.idea_html_by_token(text);
--   drop function if exists public.idea_by_token(text);
--   drop table if exists public.idea_pages;
-- ============================================================================

create table if not exists public.idea_pages (
  id                 uuid primary key default gen_random_uuid(),
  inquiry_id         uuid not null references public.inquiries (id) on delete cascade,
  token              text not null unique
                       default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
                       check (token ~ '^[A-Za-z0-9_-]{32,128}$'),
  locale             text not null default 'en' check (locale in ('en', 'ar')),
  status             text not null default 'questions_pending'
                       check (status in ('questions_pending', 'questions_ready', 'answers_in', 'generating',
                                         'ready', 'failed', 'off', 'skipped')),
  -- [{en, ar, options_en: [], options_ar: []}], 1-10, written by the listener (or the fallback set).
  questions          jsonb check (questions is null or (jsonb_typeof(questions) = 'array'
                                  and jsonb_array_length(questions) between 1 and 10
                                  and pg_column_size(questions) <= 32768)),
  -- One string per question, in question order.
  answers            jsonb check (answers is null or (jsonb_typeof(answers) = 'array' and pg_column_size(answers) <= 16384)),
  answered_at        timestamptz,
  title_en           text not null default '' check (char_length(title_en) <= 120),
  title_ar           text not null default '' check (char_length(title_ar) <= 120),
  summary_en         text not null default '' check (char_length(summary_en) <= 400),
  summary_ar         text not null default '' check (char_length(summary_ar) <= 400),
  -- The generated concept page: one self-contained file, checked by lib/idea/check.ts before it is stored.
  html               text check (html is null or octet_length(html) <= 3145728),
  -- The client sees the page only when true (IDEA_AUTO_SEND, or the owner's "Send to client").
  visible            boolean not null default false,
  error              text check (error is null or char_length(error) <= 2000),
  attempts           integer not null default 0 check (attempts >= 0),
  claimed_at         timestamptz,
  questions_at       timestamptz,
  generated_at       timestamptz,
  sent_at            timestamptz,
  quote_requested_at timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create unique index if not exists idea_pages_inquiry_idx on public.idea_pages (inquiry_id);
create index if not exists idea_pages_queue_idx on public.idea_pages (status, created_at);

comment on table public.idea_pages is
  'Automatic idea page for a brief (0118): questions, answers and the generated concept page, read by the client at /idea/<token> through idea_by_token(). super_admin only through PostgREST.';

create or replace function public.idea_pages_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists idea_pages_touch on public.idea_pages;
create trigger idea_pages_touch before update on public.idea_pages
  for each row execute function public.idea_pages_touch();

-- ── RLS and grants ───────────────────────────────────────────────────────────
alter table public.idea_pages enable row level security;

revoke all on table public.idea_pages from public, anon, authenticated;
grant all on table public.idea_pages to service_role;
grant select, update on table public.idea_pages to authenticated; -- RLS: super_admin only

drop policy if exists idea_pages_admin_select on public.idea_pages;
create policy idea_pages_admin_select on public.idea_pages
  for select to authenticated using (public.is_super_admin());
drop policy if exists idea_pages_admin_update on public.idea_pages;
create policy idea_pages_admin_update on public.idea_pages
  for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

-- ── 2. the page state ────────────────────────────────────────────────────────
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
           'visible', visible and status = 'ready' and html is not null,
           'quote_requested', quote_requested_at is not null,
           'age_seconds', floor(extract(epoch from now() - created_at))::integer
         )
    from public.idea_pages
   where p_token ~ '^[A-Za-z0-9_-]{32,128}$' and token = p_token and status not in ('off', 'skipped');
$$;

revoke all on function public.idea_by_token(text) from public;
grant execute on function public.idea_by_token(text) to anon, authenticated, service_role;

-- ── 3. the page itself ───────────────────────────────────────────────────────
create or replace function public.idea_html_by_token(p_token text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select html from public.idea_pages
   where p_token ~ '^[A-Za-z0-9_-]{32,128}$' and token = p_token
     and status = 'ready' and visible and html is not null;
$$;

revoke all on function public.idea_html_by_token(text) from public;
grant execute on function public.idea_html_by_token(text) to anon, authenticated, service_role;

-- ── 4. the client's answers, once ────────────────────────────────────────────
-- questions_ready: p_questions is ignored, the stored questions count.
-- questions_pending for 2+ minutes (the Mac has not written them): the page
-- shows the standard set and sends it as p_questions, so no one waits.
create or replace function public.idea_submit_answers(p_token text, p_questions jsonb, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.idea_pages%rowtype;
  v_questions jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_token');
  end if;

  select * into v_row from public.idea_pages where token = p_token for update;
  if not found or v_row.status in ('off', 'skipped') then
    return jsonb_build_object('ok', false, 'reason', 'bad_token');
  end if;
  if v_row.answered_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already');
  end if;

  if v_row.status = 'questions_ready' then
    v_questions := v_row.questions;
  elsif v_row.status = 'questions_pending' and v_row.created_at < now() - interval '2 minutes' then
    v_questions := p_questions;
  else
    return jsonb_build_object('ok', false, 'reason', 'not_open');
  end if;

  if v_questions is null or jsonb_typeof(v_questions) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;
  if jsonb_array_length(v_questions) not between 1 and 10 or pg_column_size(v_questions) > 32768 then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;
  if jsonb_array_length(p_answers) <> jsonb_array_length(v_questions)
     or exists (select 1 from jsonb_array_elements(p_answers) a where jsonb_typeof(a) <> 'string') then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;
  if exists (select 1 from jsonb_array_elements_text(p_answers) a where char_length(a) > 600)
     or not exists (select 1 from jsonb_array_elements_text(p_answers) a where btrim(a) <> '') then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;

  update public.idea_pages
     set questions = v_questions, answers = p_answers, answered_at = now(),
         status = 'answers_in', error = null
   where id = v_row.id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.idea_submit_answers(text, jsonb, jsonb) from public;
grant execute on function public.idea_submit_answers(text, jsonb, jsonb) to anon, authenticated, service_role;

-- ── 5. "Ask for a quote", once ───────────────────────────────────────────────
create or replace function public.idea_request_quote(p_token text)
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
  select * into v_row from public.idea_pages
   where token = p_token and status = 'ready' and visible
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'bad_token');
  end if;
  if v_row.quote_requested_at is not null then
    return jsonb_build_object('ok', true, 'first', false);
  end if;
  update public.idea_pages set quote_requested_at = now() where id = v_row.id;
  return jsonb_build_object('ok', true, 'first', true, 'inquiry_id', v_row.inquiry_id, 'title_en', v_row.title_en);
end;
$$;

revoke all on function public.idea_request_quote(text) from public;
grant execute on function public.idea_request_quote(text) to anon, authenticated, service_role;
