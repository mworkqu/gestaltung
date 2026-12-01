# Migrations

Run log, rules for new migrations, and the next free number. Files are in `supabase/migrations/` (92 files in this worktree). Run status is copied from the pre-audit `CLAUDE.md` (`docs/history/CLAUDE-2026-10-full.md`, "Pending migrations" and the stage log) and from the SQL file headers. Most of it has never been checked against the live database; the exceptions are marked with a probe and a date, and 0107-0116 were all probed on 2026-12-02.

**Next free number: 0119.**

## Rules for a new migration

1. Never edit an applied migration. Write a new file.
2. Number it from the next free number upward. Before committing, re-run `ls supabase/migrations`: a parallel session can take your number.
3. Make it idempotent (safe to re-run; `on conflict do nothing` for seeds, so owner edits survive).
4. Put a rollback note in the header (every file from 0088 on has a `Rollback:` section, 0100-0105 included).
5. Add a PGlite test. Pattern: `lib/schools/db/schools-migration.test.ts`.
6. List it in this file, with its run status.
7. Say in the header what happens before it runs (the app should degrade, not break) and which earlier file it must follow.
8. Tell the owner the file name and the order to run in. Run only when the owner says so, in numeric order.
9. Check Supabase -> Table Editor to see which tables exist before running a pending file.

## Consolidation 2026-11 — all run (probed live 2026-12-02)

Written on branch `consolidation-2026-11` (Phase 1, "delete what is dead"). **Nothing in this table is pending any more** — see the 2026-12-02 probe below. Every file is idempotent, carries a rollback block in its header and has a PGlite test. Since 2026-11-26 Claude may press Run in the SQL editor under the rules in `CLAUDE.md`; the older line here saying Claude never runs a migration was from before that decision.

> **Status 2026-11-10 (owner ran some of these early, before the app commit was live):**
> - **0107: run, then REVERTED the same day.** Running it early made the live middleware serve the v1 pages
>   (`/en/v2` answered 404). The owner re-inserted the row (`site_v2 = {"enabled": true}`); the live site was
>   re-checked (`/en/v2` 308). 0107 must be run AGAIN after this branch is merged and deployed.
> - **0108: NOT RUN** (probe: `to_regclass('public.inventory_items')` still answers). Run after the deploy.
> - **0109: RUN** (probe: `public.jobs` is null). No live code read the jobs tables.
> - **0110: RUN** (probe: `public.project_claims` is null). No live code read it.
> - The owner also states (2026-11-10) that 0076 and 0087 are run; no probe was made for those two.
>
> Still to run after the merge and deploy, in this order: 0107, then 0108.

> **Probed live 2026-12-02 (Claude, read-only queries in the owner's Supabase SQL editor).**
> Three of the four files still listed as pending were already in the database. Only 0116 was genuinely
> missing, and it is now run. **Everything through 0116 is run; nothing is pending.**
>
> - **0107 — RUN.** `select count(*) from public.store_settings where key = 'site_v2'` answers **0**. The row
>   the owner re-inserted on 2026-11-10 is gone again, so the flag is retired as the file intends. Not
>   re-run (the rule is never to re-run an applied migration, and the delete would be a no-op anyway).
> - **0108 — RUN.** `to_regclass('public.inventory_items')` and `to_regclass('public.job_bom')` are both
>   null, and `to_regprocedure('public.inventory_default_tenant()')` is null too — that is the file's full
>   effect, so it ran rather than the tables disappearing some other way. `public.tenants`,
>   `current_user_tenant_id()` and `client_inventory_items` are all still present, exactly as the file's
>   "KEPT on purpose" list requires. Not re-run. The earlier note here ("probe: `to_regclass` still
>   answers") was true when written and is now out of date.
> - **0111 — RUN, and the switch is ON.** The `worker` row exists, but its value is **`{"enabled": true}`**,
>   not the `{"enabled": false}` this file seeds. Whoever created the row also switched the worker on. The
>   file is `on conflict do nothing`, so re-running it would **not** turn it off; it was not re-run. See the
>   warning below.
> - **0116 — RUN 2026-12-02**, by Claude in the owner's SQL editor. The editor's contents were sha256-checked
>   against `supabase/migrations/0116_order_status_one_enforcement_point.sql` before running (`847dd2b0…dc5530`,
>   exact match). Result: "Success. No rows returned".
>
> Probes of the neighbouring files at the same time, which correct the status table at the foot of this
> document: `public.jobs` and `public.project_claims` are both absent (0109, 0110 run, as the 2026-11-10
> note said); `plugin_handoffs`, `meeting_bookings` and `plugin_add_to_cart(jsonb)` are all present
> (0112, 0113/0114, 0115 run).
>
> **Warning — the worker switch is on, and the documentation says it is off.** `CLAUDE.md` and
> `docs/WORKER.md` both describe the Mac Mini worker as built but OFF, with 0111 unrun. The database
> disagrees on both counts. This matters because the row decides where the scheduled jobs run: when it is
> true, each cron route forwards to the worker if the worker is healthy and falls back to the in-process
> path if it is not. The five launchd cron agents added on 2026-12-01 (`ops/mac/CRONS.md`) call those same
> routes, and the one test firing of `notifications` answered 200 — so the fallback works — but nobody
> decided that the switch should be on. Settle it before trusting either source: either turn it off with
> the update statement in the 0111 header, or correct the documentation.

| Run order | File | Notes |
|---|---|---|
| 1 | 0107_drop_site_v2_setting.sql | **RUN** (probed 2026-12-02: 0 rows with that key; not re-run). Deletes the `store_settings` row `site_v2` (the retired v1/v2 flag, O1). Nothing reads it after the app commit. Test: `lib/db-test/consolidation-site-v2.test.ts`. |
| 2 | 0108_drop_tenant_inventory.sql | **RUN** (probed 2026-12-02: both tables and `inventory_default_tenant()` are gone, the kept objects are all present; not re-run). Drops `inventory_items` and `job_bom` (workshop/tenant inventory, O3) and `inventory_default_tenant()`. Keeps `tenants`, `profiles.tenant_id`, `current_user_tenant_id()` and `client_inventory_items`. **Production row counts were not checked: export `inventory_items` (and `job_bom` if it still exists) first if it holds anything you want.** Test: `lib/db-test/consolidation-legacy-drops.test.ts`. |
| 3 | 0109_drop_jobs_remnants.sql | NOT RUN. Drops whatever is left of the jobs pipeline (O4): `jobs`, `job_files`, `job_events`, `job_bom`, `job_variations` and their helper functions incl. `can_access_job`, `can_read_cad_object` and `current_user_role()`, each only when nothing refers to it. A no-op where 0013 already ran (its run status is unrecorded). Stops without changing anything if an old 0006 cad-files policy still calls a jobs helper. The live `cad-files` policies (0018 / 0045) are untouched. **Production row counts were not checked: if a jobs table still exists, export it first.** Test: `lib/db-test/consolidation-legacy-drops.test.ts`. |
| 4 | 0110_drop_project_claims.sql | NOT RUN. Drops `project_claims` (O5; retired by 0022, no reader in code or in any function). `owns_project()` and `project_parts` / `project_schematics` are untouched. **Production row counts were not checked: export `project_claims` first if its old claim rows matter.** Test: `lib/db-test/consolidation-project-claims.test.ts`. |
| 5 | 0111_worker_switch.sql | **RUN, and the switch is ON** — probed 2026-12-02: the row exists with value `{"enabled": true}`, not the `false` this file seeds. Not re-run; `on conflict do nothing` would not have changed it. See the warning above. (Phase 3A, Mac Mini worker). Inserts `store_settings.worker = {"enabled": false}` only when the row is missing; never overwrites it. A missing row already means "disabled", so the app behaves the same before and after; order relative to 0107/0108 does not matter. Switching on is a separate, later step (docs/WORKER.md). Test: `lib/db-test/consolidation-worker-switch.test.ts`. |
| 6 | 0112_plugin_handoffs.sql | RUN 2026-11-18 (by Claude in the owner's Supabase SQL editor, owner approved; probe: `claim_plugin_handoff` answers `sign_in` to anon). Chat plugin. Creates `plugin_handoffs` (service_role writes, super_admin reads; only the sha256 of the token is stored), `claim_plugin_handoff(token)` (a signed-in caller gets one project from the hand-off, idempotent, links the inquiry, answers `project_limit` at the 3-project cap), `plugin_handoff_set_phone(token, phone)` and the service-only `plugin_rate_hit(key, limit)` counter on `ai_rate_limits`. Run after 0111. Until it runs the code degrades: the MCP `send_project` tool answers "not set up yet" and the hand-off page shows a not-ready error. Test: `lib/db-test/plugin-handoffs-migration.test.ts`. |
| 7 | 0113_meetings.sql | **RUN 2026-11-26** (pasted by the owner into his Supabase SQL editor, run by Claude; the editor's contents were sha256-checked against this repo's file first — 9f4a3220…e39e — and the result was "Success. No rows returned"). Probe, same session: `to_regclass('public.meeting_bookings')` is not null, all **8** functions present, `store_settings.meetings` holds price_qar 150 and timezone Asia/Qatar, `meeting_free_slots()` returns 12, `meeting_bookings` is empty. The live site's MCP `list_meeting_slots` returns the same 12. Chat plugin Phase 2 (paid engineer meetings). Seeds `store_settings.meetings` (`on conflict do nothing`, so owner edits survive), creates `meeting_bookings` (service_role writes through the RPC, super_admin reads/updates; only the sha256 of the manage token is stored) with a **partial unique index on `starts_at` where status not in ('cancelled','no_show')** — one live meeting per slot, a cancelled slot can be rebooked. RPCs: `meeting_settings()`, `meeting_slot_on_grid(ts)`, `meeting_free_slots(from, days)` (anon, start times only, never a name), `book_meeting(...)` (service_role; re-checks weekday/time/holiday/horizon, the notice window, the mode and a 2-future-per-phone cap; raises `bad_slot` / `too_soon` / `slot_taken` / `too_many`), `cancel_meeting(token)` and `move_meeting(token, ts)` (anon, token-checked, return jsonb so the page can render a reason), `set_meeting_status(id, status, note)` (super admin, forward only) and `apply_meeting_credit(meeting, order)` (super admin, paid meetings only, once per meeting, inside `order_credit_days`). Run after 0112. Until it runs the code degrades: the MCP tools `list_meeting_slots` / `book_meeting` answer "not set up yet", the website booking card shows "no free times", the manage page shows a not-found card, the dashboard page says to run 0113 and the nav badge and funnel rows are hidden. Changes no order total (`create_part_order` untouched). Tests: `lib/db-test/meetings-migration.test.ts` and `lib/db-test/meetings-parity.test.ts` (the SQL and `lib/meetings` must agree). |
| 8 | 0114_meeting_chat_source.sql | **RUN 2026-11-26** (pasted by the owner, run by Claude after a sha256 check — e66904b5…2af9; the dashboard's "destructive operations" warning was its one `drop function` of 0113's 12-argument `book_meeting`, no table and no row). Probe: the live MCP `book_meeting` with an off-grid time now answers "That is not one of our meeting times" instead of "not set up yet". Chat plugin Phase 4c (ChatGPT). Adds `meeting_bookings.chat_source` ('claude' | 'chatgpt' | 'other', nullable — null means the booking came from the website) and replaces `book_meeting` with a 13-argument version that takes `p_chat_source`, dropping 0113's 12-argument signature so PostgREST has no overload to choose between. An unknown chat name is stored as null rather than refused, so a new host can never fail a booking. Run after 0113. **Required, not optional** (corrected 2026-11-26): `bookMeeting` in `lib/meetings/server.ts` always sends `p_chat_source`, so with only 0113 applied PostgREST matches no overload, answers PGRST202, and every booking degrades to "not set up yet" — confirmed against the live site after 0113 ran. Until 0114 runs, booking does not work at all; reading slots does, because the grid is computed in JS. Test: `lib/db-test/meeting-chat-source-migration.test.ts`. |
| 9 | 0115_plugin_cart.sql | **RUN 2026-11-26** (pasted by the owner, run by Claude after a sha256 check — 164a085a…6f53; no warning, it creates one function and nothing else). Probe: the function exists, and the live MCP `add_parts_to_cart` answers `insufficient_scope` ("Connect your Gestaltung360 account to use its cart") instead of "not set up yet" — the write path itself cannot be exercised until the owner switches the Supabase OAuth server on. Chat plugin Phase 4b (the cart tool). Adds one function, `plugin_add_to_cart(p_lines jsonb)` -> jsonb: `authenticated` only (anon and `public` are revoked), security definer, and the caller IS the user — `auth.uid()` comes from their own OAuth access token, so the row is written for them and nobody else. It writes every line in **one statement** (the P5-02 / F-006 rule: never a line-at-a-time loop), topping up a product already in the cart through the 0025 unique index rather than duplicating it, lifting a quantity to the product's `min_order_qty`, capping a call at 20 products and a line at 999, and returning the SKUs it could not add in `skipped` instead of dropping them silently. Only a published, unmerged, deliverable product can be added. It never raises: a refusal is `{ok:false, reason:'sign_in'|'guest'|'bad_lines'}`. Creates and changes nothing else — no table, no column, no row — and does not touch `create_part_order` or any total. Run after 0114 (order does not actually matter; it depends on nothing in 0113/0114). Until it runs, the MCP tool `add_parts_to_cart` answers "the cart is being set up and is not available yet" and nothing else changes. Test: `lib/db-test/plugin-cart-migration.test.ts`. |
| 10 | 0116_order_status_one_enforcement_point.sql | **RUN 2026-12-02** (Claude, owner's SQL editor, sha256-checked against the repo file first; probe: all three functions exist and are SECURITY DEFINER, `set_order_status_internal` has EXECUTE for none of anon / authenticated / service_role, `set_order_status_service` for service_role only). Gives an order-status change ONE enforcement point instead of two. No table, trigger or data changes: three functions only. `set_order_status_internal(uuid, text, text)` holds 0053's rule (status validation, row lock, `same_status`, `order_status_transition_ok`, the transaction-local `app.order_status_note`, the UPDATE) and is revoked from public, anon, authenticated **and service_role** — only the two SECURITY DEFINER wrappers reach it. `set_order_status(uuid, text, text)` keeps its `is_super_admin()` check and its `authenticated` grant: unchanged behaviour, same `{from, to}` result and the same error strings, so the website path does not change. New `set_order_status_service(uuid, text, text)` is granted to `service_role` and nothing else — the entry point for the owner's Mac dashboard, which until now re-implemented the rule in Swift because `set_order_status` answers `not allowed` to a service-role caller (`is_super_admin()` reads `auth.uid()`, which is null there). Authorised by the grant list alone; the service-role key already bypasses RLS and could UPDATE `part_orders` directly, so nothing new is handed out (same shape as 0053's `record_order_rating`). It is an enforcement point both callers CAN use, not one they MUST: a direct UPDATE still skips it, which 0053 kept on purpose. Renumbered from 0113 on merge (main had taken 0113-0115). Run after 0112; order relative to 0107/0108/0111 does not matter. Until it runs the app behaves exactly as today and the Mac dashboard keeps its own Swift guard. Test: `lib/db-test/order-status-enforcement.test.ts`. |
| 11 | 0117_project_report.sql | **RUN 2026-12-02** (Claude, owner's SQL editor in Chrome, by the Monaco route; the editor was sha256-checked against the repo file first, exact match; result "Success. No rows returned". Probe, same session: `store_settings.evaluation` seeded (10 / 25 / 50 / 50, circuit 10, hour 250, 30 days), the `evaluation_internal` row exists, `price_estimates` exists, `payments.credit_order_id` exists, `payments_kind_check` accepts `report`, the three new functions exist, `payment_apply_internal` has its `report` branch, 0 report payments.) The dashboard's "destructive operations" warning was its `drop policy if exists` and `drop constraint if exists`, both re-created in the same file; no table and no row. The paid project report (round 2 of "idea to product", owner 2026-11-30). Seeds `store_settings.evaluation` (report prices per size, circuit report, engineer hour, order window; `on conflict do nothing`) and `store_settings.evaluation_internal` (the owner's expected total per size), and re-creates the `store_settings_select` policy with `evaluation_internal` added to 0105's hidden keys. `payments.kind` accepts `'report'`; adds `payments.credit_order_id`. New `payment_create_report(user, project, amount, meta, is_test)` (service role only; refuses under QAR 10, a project the user does not own, an already paid report). New `apply_report_credit(payment, order)` (super admin; once per report, same customer, order inside `order_credit_days` after the payment and worth at least the report price; **changes no order total**, like 0113's meeting credit). New table `price_estimates` + `confirm_price_estimate(id, qar)` for the estimate engine (service role writes, super admin reads and confirms). Drops and deletes nothing. Run after 0092 and 0105; order relative to 0107-0116 does not matter. Until it runs: report prices come from the code defaults, "Pay for the report" answers "paying is not set up yet" with the WhatsApp link, no report page opens, estimates are shown uncorrected and not stored, and the internal expected totals are only the code defaults. Test: `lib/db-test/project-report-migration.test.ts`. |
| 12 | 0118_report_includes_case.sql | **RUN 2026-12-02** (Claude, owner's SQL editor in Chrome, by the Monaco route; the editor was sha256-checked against the repo file first, exact match; result "Success. No rows returned". Run after 0117. Probe (shared with 0117): `store_settings.evaluation` seeded (10 / 25 / 50 / 50, circuit 10, hour 250, 30 days), the `evaluation_internal` row exists, `price_estimates` exists, `payments.credit_order_id` exists, `payments_kind_check` accepts `report`, the three new functions exist, `payment_apply_internal` has its `report` branch, 0 report payments.) One function, create-or-replace: `payment_apply_internal` is 0092's body plus one branch. When a payment of kind `report` is approved, the project it was paid for gets 3 case-design versions (`projects.cad_regens_remaining` raised to 3, never lowered), so the existing `credit_can_use` rule answers `included` and no credit is taken. Creates, changes and deletes no table, column or row when run; touches no balance. A revoked report payment does not take the versions back. Run after 0117. Until it runs, a paid report still opens and covers the wiring, and the case step tells a customer without a balance to message us (the owner opens it by hand). Rollback: re-run the `payment_apply_internal` section of 0092. Test: `lib/db-test/report-includes-case-migration.test.ts`. |

## Was pending — all run as of 2026-10-26

> **2026-10-26 — everything through 0106 has been run.** 0103 and 0104 went in before the
> app was deployed; 0100, 0101, 0102, 0105 and 0106 after it, in that order. Each row below
> says how it was confirmed. Where it says "probe", that is a read-only check through
> PostgREST with the PUBLIC key: a revoked function answers `42501` where it used to answer,
> a missing one answers `PGRST202`. 0101 and 0104 cannot be seen that way and rest on the
> owner's run.

| File | Notes |
|---|---|
| 0098_commission_floor.sql | RUN ✔ (confirmed by probe 2026-10-26: `commission_floor_pct` present). `store_settings.commission_floor_pct` (default 8); `refresh_part_sourcing` replaced so a mirror part is judged against the commission floor and a markup part against `margin_floor_pct` (15). Run after 0095. Until it runs every Voltaat product stays flagged "below margin" (911 of them). **Must run before 0103.** |
| 0100_studio_private.sql | RUN ✔ 2026-10-26 (probe: `project_studio_private` exists, anon denied) (audit DB-01). `project_studio_private` (service_role only); back-fill and removal of `studio.productPrivate`; guard trigger on `projects.studio`; `studio_product_save()`; strips private models from old `engineering_jobs.snapshot`. Run after 0099 and after the matching app commit is deployed. Afterwards every Studio product route needs `SUPABASE_SERVICE_ROLE_KEY` (503 without it). |
| 0101_ai_usage_server_only.sql | RUN ✔ 2026-10-26 (owner; not distinguishable from outside — both overloads are invisible to the public key) (audit DB-02). Revokes both `log_ai_usage` overloads from anon/authenticated; adds service-only `log_ai_usage_server` with per-row clamps; revokes `ai_usage_totals` from anon. |
| 0102_credits_server_spend.sql | RUN ✔ 2026-10-26 (probe: `spend_credit` went from callable to `42501`) (audit DB-04 / DB-06). Service-only `spend_credit_for` and `cad_set_code_for`; `spend_credit` and `cad_set_code` revoked from sessions. |
| 0103_guards_and_grants.sql | RUN ✔ 2026-10-26 (probe: `offer_landed_cost_qar` went from `HTTP 200` to `42501` for anon) (audit DB-07 to DB-22, API-02). Job refunds per token kind, guest-claim fix, order caps, revokes, admin-only columns, inquiry limits and more. Needs 0098 first. |
| 0104_quote_upload_path.sql | RUN ✔ 2026-10-26 (owner; a storage policy cannot be proven from outside without writing). The quote-uploads insert policy requires `<uuid>/<name>`. |
| 0106_idea_charge_telemetry.sql | RUN ✔ 2026-10-26 (probe: `admin_idea_charge_summary` went from `PGRST202 not found` to `42501`). Ideation-charge telemetry (owner, 2026-10-25): `idea_charge_telemetry` (estimated vs charged vs the provider tokens and USD that turn really consumed, plus `stage` 'quoted'/'charged' so declined checkpoints are countable; super-admin read only), `idea_charge_claim()` / `idea_charge_fill()` (the project's own owner writes its rows; the unique `(project_id, idea_key)` is the replay guard for a "different product" charge and keeps a repeated quote to one row) and `admin_idea_charge_summary(days)`. Run after 0105; safe to re-run. Nothing in the money path changes — until it runs the Studio charges the same and only records nothing. Test: `lib/studio/db/idea-telemetry-migration.test.ts`. |
| 0105_parts_cost_private.sql | RUN ✔ 2026-10-26 (probe: cost columns now `42501` while `sku`/`name`/`unit_price` stay readable). Column-level SELECT on `parts` without the cost columns, `parts_admin` view, internal `store_settings` keys hidden. Needs the matching app commit deployed first; after it, place one small test order and open Dashboard -> Store once. |

0100-0105 were added by the 2026-10 audit branch (`docs/audit/FINAL_REPORT.md` section 5 has the check queries). Run order: 0098, then 0100-0106, in numeric order.

### Listed as pending in `CLAUDE.md`, no run mark recorded

The pre-audit file listed these under "run in order if not already done" with no RUN mark. They are old and later files build on them, so they are probably applied, but the file never says so. Confirm in Supabase before relying on them.

| File | Notes |
|---|---|
| 0024_project_diagnostics.sql | `analysis_runs` + `project_events` + event triggers (after 0023). Until it runs, the export's raw responses and event log are empty. |
| 0026_electronics_feature.sql | Lets `ai_usage` / `analysis_runs` record the `electronics` feature (after 0025). The owner ran an early 0025 without it; until 0026 runs, electronics-builder calls work but are not metered or recorded. |
| 0027_bought_units_are_owned.sql | `create_part_order` also sets `project_items.qty_from_inventory`, so bought units stop showing as "to buy" (after 0026). |

### Header says NOT RUN YET (not recorded in the pre-audit `CLAUDE.md`)

| File | Notes |
|---|---|
| 0076_social_sign_in_profiles.sql | Header (2026-10-11): "NOT RUN YET. Run AFTER 0075. Safe to re-run." The app works before it runs. See `docs/SOCIAL_SIGN_IN.md`. |
| 0094_fx_rate_372.sql | Header: "Run any time after 0028. Safe to re-run. NOT RUN YET (the owner runs it)." USD to QAR 3.72. |
| 0095_supplier_rank.sql | Header: "Run AFTER 0028 (and after 0069). Safe to re-run. NOT RUN YET (written by Claude; the owner runs it)." Supplier running order. |

## Run log (oldest first)

RUN dates are the owner's, as recorded in the pre-audit `CLAUDE.md`. "No record" means the old file does not say whether or when it was run. Descriptions for 0008 and 0013-0019 come from the file names only.

| File | What it does | Status |
|---|---|---|
| 0001_auth_roles_rls | Auth, roles, multi-tenant RLS | RUN (stage 4, "migrations 0001-0003 run") |
| 0002_inquiries | `inquiries` table (anon insert) | RUN (stage 4) |
| 0003_profiles_phone | `profiles.phone` | RUN (stage 4) |
| 0004_inventory_items | Tenant `inventory_items` | RUN 2026-06-05 |
| 0005_jobs | `cad-files` private bucket, jobs | No record (old file: "needs 0005 run") |
| 0006_job_workflow | Job status workflow | No record |
| 0007_internal_jobs | Workshop internal jobs, BOM | No record |
| 0008_job_variations | Job variations | No record |
| 0009_security_hardening | Self-promotion fix, job guards | RUN 2026-06-10 |
| 0010_job_upsells | Job upsell columns | No record |
| 0011_parts_store | `parts`, `part_orders`, `part_order_items`, `create_part_order` | No record |
| 0012_quote_uploads | Private `quote-uploads` bucket (needs `SUPABASE_SERVICE_ROLE_KEY`) | No record |
| 0013_drop_jobs | Drops the jobs tables | No record (not mentioned) |
| 0014_harden_guest_orders | Guest order hardening | No record (not mentioned) |
| 0015_projects | Projects | No record (not mentioned) |
| 0016_cart_items | Cart | No record (not mentioned) |
| 0017_client_inventory | Client inventory | No record (not mentioned) |
| 0018_project_files | Project files | No record (not mentioned) |
| 0019_project_item_allocation | Project item allocation | No record (not mentioned) |
| 0020_prototyping | Prototyping tables, `projects.brief/stage/stages` | No record (listed pending, no mark) |
| 0021_prototyping_disciplines | `projects.disciplines` | RUN 2026-09-21 |
| 0022_prototyping_spec_and_sources | `projects.spec`, `project_parts` source columns | RUN (confirmed 2026-09-22) |
| 0023_bom_netlist_drawings_usage | BOM, netlist, part dimensions, `ai_usage` + RPCs | RUN (confirmed 2026-09-22) |
| 0024_project_diagnostics | `analysis_runs`, `project_events` | Pending list, no mark (see above) |
| 0025_electronics_attributes_kits | Build route, part attributes, kits | RUN 2026-09-22 |
| 0026_electronics_feature | `electronics` feature | Pending list, no mark (see above) |
| 0027_bought_units_are_owned | `qty_from_inventory` on order | Pending list, no mark (see above) |
| 0028_suppliers_and_offers | Suppliers, offers, derived sourcing | No record |
| 0029_intake_demand_delivery | Images bucket, demand signals, shipping tiers, `create_part_order` v3 | No record |
| 0030_merge_duplicate_parts | Merges duplicate products | RUN (owner ran 0030-0035 by 2026-09-27) |
| 0031_is_test_flag | `is_test` flag | RUN (by 2026-09-27) |
| 0032_on_request_checkout | On-request items at the listed price | RUN (by 2026-09-27) |
| 0033_order_links_and_delete_fix | Fixes the 0024 trigger that broke project delete | RUN (by 2026-09-27) |
| 0034_checkout_quantity_fix | `create_part_order` v5; one-time repair (never drop its log table) | RUN (by 2026-09-27) |
| 0035_delete_project | `delete_project()` | RUN (by 2026-09-27) |
| 0036_voltaat_sync | `supplier_sync_runs`, `voltaat_sync` switch | No record |
| 0037_restock | Restock weights, receipts, `restock_summary()` | No record |
| 0038_ai_pricing | `ai_pricing` setting, `project_ai_charges()` | No record |
| 0039_payment_method | `part_orders.payment_method` | RUN 2026-09-29 |
| 0040_firmware | `projects.firmware`, `firmware` feature | RUN 2026-09-29 |
| 0041_datasheets_and_backups | `parts.datasheet_url/specs/backup_for` | RUN 2026-09-29 |
| 0042_ai_credits | `credits_ledger`, project limit, credit RPCs (also turn ON "Confirm email" in Supabase Auth) | RUN 2026-10-02 |
| 0043_cad_generations | `cad_generations` + RPCs | RUN 2026-10-08 |
| 0044_shipping_flat_free_threshold | QAR 50 all tiers, free threshold QAR 300, `create_part_order` v6 | RUN 2026-10-08 |
| 0045_project_recovery_link | Project link by email (D6) | RUN 2026-10-08 |
| 0046_notification_outbox | Credit/milestone email outbox | RUN 2026-10-08 |
| 0047_parts_arabic_details | `specs_ar`, `details_ar_at` | RUN 2026-10-08 |
| 0048_store_categories | `parts.store_category` (nine values) | RUN 2026-10-08 |
| 0049_videos_bucket | Public `videos` bucket | RUN 2026-10-08 |
| 0050_one_ai_price | `ai_pricing` per call QAR 20, charging off | RUN 2026-10-09 |
| 0051_pricing_settings | `pricing_plans`, `service_prices` seeds | RUN 2026-10-09 |
| 0052_no_free_circuit | Every circuit costs 1 wiring credit | RUN 2026-10-09 |
| 0053_order_status_history | Order statuses, history, credits `earned_at` | RUN 2026-10-09 |
| 0054_working_days | Holidays, working-day functions, `order_delivery_quote` v3 | RUN 2026-10-09 |
| 0055_turnstile_and_cleanup | Turnstile switch, anonymous cleanup | RUN 2026-10-09 |
| 0056_phase3 | `site_v2` flag, `occasions` | RUN 2026-10-09 |
| 0057_co_purchased | `co_purchased()` | RUN 2026-10-09 |
| 0058_reviews | `reviews` and RPCs | RUN 2026-10-09 |
| 0059_youtube | `store_settings.youtube` seed | RUN 2026-10-10 |
| 0060_price_experiment | Price experiment (off) | RUN 2026-10-09 |
| 0061_price_funnel_fix | `price_cohort_funnel()` fix | RUN 2026-10-10 |
| 0062_edm_price_drawing_uploads | `edm_from` 350; `project-images` limit 20 MB | RUN 2026-10-10 |
| 0064_normalise_phones | Phones stored as +974XXXXXXXX | RUN 2026-10-10 |
| 0066_qatar_holidays | Qatar public holidays merged into `holidays.dates` | RUN 2026-10-10 |
| 0067_cad_engine | `cad_engine` switch seeded as `browser` | RUN 2026-10-10 |
| 0068_design_studio | `projects.studio`, `studio_version`, `studio` feature | RUN 2026-10-10 |
| 0069_own_stock | `own_stock`, `parts.in_own_stock` | RUN 2026-10-11 |
| 0070_studio_parts | `studio_parts`, `studio-models` bucket | RUN 2026-10-11 |
| 0071_claim_guest_work | `claim_guest_work()` | RUN 2026-10-11 |
| 0072_integrations | `integrations` (YouTube), service_role only | RUN 2026-10-11 |
| 0073_quote_calculation | Inquiry quote columns, `project_quote()`, `studio_quote_rule` | RUN 2026-10-11 |
| 0074_edu_credits | Edu-email credit grants | RUN 2026-10-11 |
| 0075_edu_credits_two_wiring | Edu grant: wiring +2, cad +1 | RUN 2026-10-11 |
| 0076_social_sign_in_profiles | Social sign-in profiles | Header: NOT RUN YET |
| 0088_ideation_tokens | Third credit kind `idea` (header: after 0087) | No record in the audit-base history file; the main checkout `CLAUDE.md` says 0088-0093 RUN (owner, 2026-10-23) |
| 0089_payments_maker_pass | Payments, Maker Pass (owner, 2026-10-18) | No record |
| 0090_cad_cost_rewards | CAD session cost per tier, rewards | No record |
| 0091_engineering_jobs | Engineering jobs queue | No record |
| 0092_engineer_services | Paid engineer services | No record |
| 0093_function_search_path | Pins `search_path` on three functions | No record |
| 0094_fx_rate_372 | USD = 3.72 QAR | RUN (probe 2026-10-26: `fx_to_qar` holds USD 3.72) |
| 0095_supplier_rank | Supplier running order | RUN (probe 2026-10-26: `suppliers.rank` exists) |
| 0096_school_classes | School classes, class teams, class pricing seed | RUN 2026-10-21 |
| 0097_class_order | `part_orders.class_id`, `create_part_order` v5 with `p_class_id` | RUN 2026-10-21; still to confirm: one test order through checkout (this file replaced `create_part_order`) |
| 0098_commission_floor | Commission floor | RUN (probe 2026-10-26: the key is present) |
| 0099_analysis_request_hash | Remembers which request each analysis answered | RUN (probe 2026-10-26: `analysis_runs.request_hash` exists) |
| 0100 to 0105 | Audit migrations | RUN 2026-10-26 (see above; 0103 and 0104 before the deploy, the rest after) |
| 0106_idea_charge_telemetry | Ideation charges: quoted vs charged vs actual, admin read only | RUN 2026-10-26 |
| 0107_drop_site_v2_setting | Deletes the retired `site_v2` flag row | RUN (probe 2026-12-02: 0 rows) |
| 0108_drop_tenant_inventory | Drops `inventory_items`, `job_bom`, `inventory_default_tenant()` | RUN (probe 2026-12-02: all three absent) |
| 0109_drop_jobs_remnants | Drops what is left of the jobs pipeline (tables + helpers) | RUN (probe 2026-12-02: `public.jobs` absent) |
| 0110_drop_project_claims | Drops the retired `project_claims` table | RUN (probe 2026-12-02: `public.project_claims` absent) |

## Gaps in the numbering

0063, 0065 and 0077-0087 are not in this worktree. The main checkout `CLAUDE.md` says 0077-0086 (CAD Champions, `cc_*` tables, branch `cad-champions`) were RUN by the owner on 2026-10-15; they are not on this branch, so they are not logged above. The 0088 header refers to a "0087 (cad-champions)" that is not here, and the pre-audit file says 0096 and 0097 were taken by other branches ("Numbered 0098 because review-analyse-guard took 0096 and main took 0096 + 0097"). Before using a number, check `ls supabase/migrations` on `origin/main` and open branches.

## Where more detail lives

- Full old per-migration text (what each did, what breaks until it runs): `docs/history/CLAUDE-2026-10-full.md`, section "PENDING MIGRATIONS".
- Check queries for 0098-0105: `docs/audit/FINAL_REPORT.md` section 5.
- Test data written by demos: `docs/TEST_DATA_CLEANUP.md`.
