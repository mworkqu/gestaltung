# Full evaluation, round 1: the free front door (2026-11-30)

Branch `simplify/full-evaluation`, cut from `origin/main` 78e4111. Nothing is merged, pushed or deployed. No migration was written or run: round 1 needs none.

Owner decisions: `docs/DECISIONS.md` ("Idea to product", 2026-11-30).

## What round 1 adds

| Piece | Where |
|---|---|
| Report prices, sizes, the QAR 10 floor | `lib/evaluation/settings.ts`, `sizes.ts` (reads `store_settings.evaluation`; the row does not exist yet, so the defaults apply) |
| Router: words + file names -> one of four paths | `lib/intake/route.ts` |
| What the door learned, stored in `projects.spec.intake` | `lib/intake/intake.ts` |
| The idea summary (no part names, no part prices) | `lib/intake/summary.ts` |
| Owner report text and the next action | `lib/intake/owner-report.ts` |
| Unlock with a WhatsApp number, one lead per project | `lib/intake/server.ts`, `POST /api/projects/summary-unlock` |
| Lead source `idea_summary` (kind "quote" in the dashboard) | `lib/leads/sources.ts`, `parse.ts`, `save.ts`, `lib/admin/lead-kind.ts` |
| Front door UI | `components/intake/intake-door.tsx` on `/projects/new` (replaces `new-project-chat.tsx`) |
| Summary page, contact gate, report offer | `app/[locale]/projects/[id]/summary`, `/report`, `components/intake/*` |
| "See my idea summary" under the idea card | `components/studio/steps/IdeaStep.tsx` |
| Fixture pages and tests | `app/[locale]/e2e-fixtures/intake`, `/idea-summary`, `e2e/intake.spec.ts` |

## Not in round 1

- Paying for the report and the report itself (`/projects/[id]/report` shows the price and says paying is not set up yet).
- The cost ladder, the estimate engine, the AI provider switch, the Launch path, a dashboard editor for `store_settings.evaluation`.
- Removing credits, tokens, the Maker Pass and the plans from the old pages. The Studio steps after the idea still charge the old way.
- "Make my file" sends a project request to the engineer; it does not price a print at once yet.
- The idea summary needs a WhatsApp number; e-mail alone is not enough because `inquiries.phone` is NOT NULL.

# Round 2: the paid report (2026-12-01)

Same branch. Migration `0117_project_report.sql` is written and **NOT RUN** (see `docs/MIGRATIONS.md`).

| Piece | Where |
|---|---|
| Cost ladder (pure) | `lib/evaluation/ladder.ts` |
| Estimate engine (pure) | `lib/evaluation/learn.ts` |
| Paid? / open payment / create payment / report data / owner notice | `lib/evaluation/report-server.ts`, `lib/evaluation/paid.ts` |
| Pay route | `POST /api/billing/report` (then the existing `/api/billing/proof`) |
| Pay step and the report page | `components/intake/report-pay.tsx`, `full-report.tsx`, `app/[locale]/projects/[id]/report` |
| Paid report covers the circuit | `lib/credits/server.ts`, `lib/credits/client/use-credits.ts` |
| Owner report on payment (lead source `report_paid`) | `lib/intake/owner-report.ts`, `app/api/billing/proof/route.ts` |
| Report price against an order | `components/admin/report-credit.tsx` on the admin order page |
| Estimates and confirmed prices | `components/admin/estimates-panel.tsx` on `/dashboard/payments` |
| Hidden expected totals | `store_settings.evaluation_internal`, read with the service key (`lib/intake/server.ts`, `lib/leads/save.ts`) |

## Not in round 2

- Card payment (the owner's provider is not ready).
- The case step for a paid report: it still follows the old rules inside `cad_begin`.
- The idea chat still asks for the old upfront amount on a larger build, before the summary. Round 3.
- Estimates for CNC, laser and parts the store does not sell: no stored rule or price exists to compute them from. The engine and the table accept those kinds once a rule exists.
- The owner's cost and margin next to each ladder line in the owner report.
- An owner notice when a payment is approved by hand in the dashboard (only the automatic approval sends it).

# Round 3: the old words leave the customer screens (2026-12-01)

Same branch. No migration in this round.

- `IDEA_CHARGING` (`lib/studio/tiers.ts`) is off: the idea chat asks for nothing at any size. The rules stay and are tested with the switch on.
- More 3D designs after the included set need the paid report (`402 report_needed`).
- Studio: no balance line, no approval dialog, plain button labels; the blocked note points at the report (wiring) or WhatsApp (case design).
- Header balance chip removed; `/tokens` redirects to `/pricing` (page code kept).
- `/pricing` rewritten: four project sizes, the steps after the report, services, questions. Home block is now "idea, summary, report".
- Checkout and order discount lines renamed; the three credit e-mails are never sent (`RETIRED_KINDS`); the first-circuit e-mail says nothing about balances.
- Guard: `lib/i18n/customer-words.test.ts` fails when a banned word returns to a customer message.

## Waiting for the owner

- Schools, class packs, Institutions and Partners pages still sell credit packs (`WAITING` in the guard test).
- The case design is still gated by the old rules in the database; a customer without a balance is told to message us.
- Balances people already hold still work silently; nothing was deleted.
- The engineer's STEP file request (priced in tokens) is now admin-only.

# Round 4: the AI provider switch (2026-12-01)

- `lib/prototyping/providers/model-router.ts`: `AI_PROVIDERS` is an ordered list (`ollama`, `gemini`, `claude`). Default `gemini`, so nothing changes until the owner sets it. A busy, down or rate-limited provider is skipped.
- `ollama-client.ts`: the model on the owner's Mac (default `gemma4:12b`), one request at a time; a second request goes to the next provider. Verified with one real call.
- `claude-client.ts`: the paid slot (Anthropic SDK, structured outputs, default `claude-opus-5-5`). Reached only when `claude` is in `AI_PROVIDERS` **and** `ANTHROPIC_API_KEY` is set.
- `validatedCall` records which provider answered. Gemini's daily guard now only removes Gemini from the list.
- Not routed yet: the brief analysis (`/api/analyse`) and voice transcription keep their own providers.

# Round 5: circuit-only report, Launch note, instant print estimate (2026-12-01)

- **Circuit-only report**: the ladder has two steps (parts, wiring and testing) and no case; the offer page drops the look and the case; price `circuit_report_qar` (already used by the summary). `/pricing` names it.
- **Launch**: a project to be sold shows what the engineer costs after the report (the hourly rate from the settings) on the offer and in the report. No new flow: the engineer is reached as before.
- **"Make my file"**: an attached STL gets a 3D-print estimate at once (`lib/intake/stl-volume.ts`, `print-estimate.ts`): the owner's print rule on the weight of the model printed solid in PLA, shown as "up to", confirmed by the engineer. The lead to the owner carries the figure shown. CNC, laser, STEP and DXF files get no number.

## Still open after round 5

- Schools, class packs, Institutions and Partners pages (credit packs): the owner decides what replaces them.
- Card payment.
- CNC and laser estimate rules (none stored), and estimates for parts the store does not sell.
- The owner's cost and margin per ladder line in the owner report.
- Simpler admin pages for credits, tokens and plans (kept as they are).
- The brief analysis and voice transcription are not behind the provider switch.

## Round 6 — the owner's ten answers (2026-12-02)

The owner answered the final report point by point. What changed:

- **Credits are gone from the school and partner pages; everything is pay as you go.**
  `/schools` shows two lines instead of the Team pack and Class pack: the idea and parts
  list cost nothing, and a team's full report costs the same as anyone's (the lowest to
  the highest report price in the settings). `/schools/classes` and the class page no
  longer show a balance or "Buy credits"; they offer "Ask for one invoice" on WhatsApp.
  A teacher who already paid for a pack sees one neutral line with what is left. The
  wording guard's WAITING list is now empty.
  **How a class is opened today (by hand):** the teacher pays the invoice, the owner adds
  the matching balance to the teacher in the dashboard, and the teams pass the wiring and
  case steps silently. A "teacher pays one team's report on the site" button is not built.
- **Starting prices:** CNC from QAR 400, laser from QAR 300 (`cnc_start_qar`,
  `laser_start_qar` in the `evaluation` setting, code defaults, editable in the payments
  page form). Shown on the "Get a part made" screen and on `/pricing`, always worded as a
  starting price the engineer confirms. No migration: the keys are read with defaults.
- **Voice notes behind the switch.** With `ollama` in `AI_PROVIDERS`, a note that arrives
  as WAV is turned into text on the Mac first; the browser converts notes up to about two
  minutes (`lib/prototyping/wav.ts`). Busy, down, unreadable or silent: it goes on to Groq
  as before. Tested by hand with one English and one Arabic recording.
- **Brief analysis behind the switch.** `/api/analyse` now goes through `callModel`, and
  the usage log records who really answered.
- **Claude is allowed, with a brake** (`lib/ai/claude-budget.ts`). A pot in USD
  (`CLAUDE_BUDGET_USD`, default 20). Under half: Claude answers where `AI_PROVIDERS` lists
  it. From half: last resort only, at most `CLAUDE_CAREFUL_DAILY` (10) calls a day. Used
  up, or the spend cannot be read: off. The pot counts only this site's own log; CAD
  Champions uses the same key and is not counted.
- **Customers are told who may read their text.** The consent line, the Trust page, Terms
  section 11 and the Privacy provider list now name our own computer, Google Gemini,
  Anthropic Claude and Groq.
- **Estimates reach the owner.** `/api/internal/daily-report` now carries the estimates
  not yet priced (`estimates.waiting`) and the AI switch with Claude's pot (`ai`), so the
  morning report can list them; the owner prices them in Dashboard → Payments → Estimates.
- **Legal wording applied** (the owner: "you wrote all legal pages"): Terms 3(d), new 13A,
  section 11, Privacy providers; regenerated with `scripts/split-legal-draft.mjs`.
  Section 13 (credits earned from orders) is untouched: that is the order reward, which
  still exists as "Your discount". Report refunds are still not written down.
- Kept as they are, by the owner's word: Opus as the Claude model, the QAR 150 meeting.
