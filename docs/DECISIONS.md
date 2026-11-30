# Owner decisions

D1-D13 (site review, 2026-10-03), then later decisions further down.

Owner site review, 2026-10-03. Source prompt: `docs/history/prompts/STAGE_SITE_REVIEW_FIXES_PROMPT.md`. One commit per phase (A-I). Copied from the pre-audit `CLAUDE.md` (`docs/history/CLAUDE-2026-10-full.md`, "Site review decisions"). These are in force unless the owner says otherwise.

| # | Topic | Decision |
|---|---|---|
| D1 | Shipping | QAR 50 for every tier, handling 0. Free delivery over QAR 300 goods subtotal on **Standard only**; Express is never free (Economy also stays QAR 50). |
| D2 | Handling fee | Removed (0, line hidden when 0). |
| D3 | Checkout total | The checkout total is binding. Cart line: "This is your final price. We confirm your order on WhatsApp." |
| D4 | VLT codes | Hide VLT codes from customers (cards, product page, cart). Keep them in the product URL, the order confirmation email and admin pages. |
| D5 | Guests | Guests on /dashboard and /inventory are redirected to /projects. |
| D6 | Projects | Projects stay in this browser; optional email on /projects/new; when given, email the project link to it. |
| D7 | Cookies and analytics | Cookie notice (Accept / Decline); GA4 only after Accept; no Google Signals. |
| D8 | Legal pages | Legal pages come from `LEGAL_PAGES_DRAFT.md` exactly as written (EN + AR, four routes: /delivery-returns, /warranty, /terms, /privacy). Keep "Last updated". Skip the header note. Do not soften wording. |
| D9 | Products | Keep all published products. |
| D10 | WhatsApp | Publish WhatsApp +974 3366 4265 on Contact, footer, checkout, 404. |
| D11 | About page | Founded 2026; Prusa MK4 3D printer, CNC machining, laser cutting, electronics prototyping; no photo for now. |
| D12 | Address and hours | Address: Rafal Tower, Lusail, Qatar. Hours not given, so omit them. |
| D13 | Categories | Category consolidation: show the mapping table and wait for approval. |

## Related items from the same review

- **B7:** do NOT publish "1 free revision; you own the files". /design/drawing gets one line "See what the price includes" -> /warranty.
- **Phase A:** migration 0044 sets shipping outright, makes email required server-side for bank transfer, rejects 0-total orders, adds the free-delivery threshold.
- **Phase I:** the 30-day expiry of the QAR 20 redemption runs from the day the credit is earned.

## Build levels, ideation tokens, engineering (owner, 2026-10-18 and 2026-10-23)

Recovered 2026-11-10 from an uncommitted note in the old `cad-champions` checkout; main had no record of it.
Migrations 0088-0093 are RUN (owner confirmed 2026-10-23).

- **Levels** (`lib/studio/tiers.ts` is the one config): Explorers (1 controller, up to 3 sensors, up to 2 movers,
  tokens x1, default model), Makers (up to 6 sensors, up to 4 movers, x2, stronger model `TIER_MODEL_MAKER`, deep
  electronics check every turn), Engineers (anything bigger, x3, `TIER_MODEL_ENGINEER`). LEDs, buzzers and screens
  do not count. Today the level is computed from the build size (`tierOf(spec)`); `idea_sessions.tier` stores it.
- **Ideation tokens** (0088, kind `idea`): 5 welcome tokens per account, a new idea costs 1 x level, every 5th edit
  turn 1 x level, first 3D redesign free then 1 x level. `idea:<project>` spends are not redeemable at checkout.
- **Billing** (0089, `lib/billing/*`): token packs never expire; optional Maker Pass (30 days, one-month rollover
  cap); Fawran screenshot goes to the `payment-proofs` bucket, a vision check auto-approves or sends it to
  `/dashboard/payments`. Admin costs at `/dashboard/ai-costs`.
- **CAD by complexity** (0090): simple 1 / standard 2 / complex 3 CAD credits. Rewards: delivered order gives 2
  idea tokens, completed print gives 1 CAD credit (`store_settings.rewards`).
- **Engineering** (0091-0092, `lib/engineering/*`): our engineers deliver a full editable STEP of the whole
  project by hand (not the cloud CadQuery worker), about 10 idea tokens, promised 1-3 working hours. Never name the
  CAD program in copy. Failed or cancelled job returns the tokens. Paid services by Fawran
  (`store_settings.engineer_services`): assembly 100 + 5/component + 2/connection, CAD by engineer 200 + 60/h,
  PCB/Gerber 150 + 5/component.
- **Owner decisions 2026-10-23, NOT BUILT YET** (prompt `docs/history/prompts/STAGE_STUDIO_LEVEL_CHOICE_PROMPT.md`):
  - The user chooses to upgrade. Explorers is the default; Makers and Engineers are an explicit upgrade.
  - Models: Explorers = Gemini, Makers = Claude Sonnet 5.5, Engineers = Claude Opus 5.5 (never Fable), hidden from
    clients, Gemini as fallback.
  - 1 token = QAR 5 (was 2); prices rounded up to whole tokens.
  - Chat edits are always free; the cost is taken upfront per new idea (Explorers no charge, Makers 7 tokens,
    Engineers 14 tokens). Wiring and CAD stay paid at every level.
  - 10x guarantee: each idea gets an AI budget of price / 10; after it, edits continue on Gemini. At least USD 1
    per idea. The price is shown before every paid action.
- School classes (0096/0097) are the kids path; CAD Champions is the competition path. Both are separate from the levels.

## Consolidation stage, 2026-11-10 and 2026-11-11

Owner decisions taken during the 2026-11 consolidation and hosting-split stage. Branch `consolidation-2026-11`; report: `docs/history/2026-11-consolidation.md`. The ids O1-O5 come from the stage prompt (`docs/history/prompts/STAGE_CONSOLIDATION_AND_HOSTING_SPLIT_PROMPT.md`); the audit list that defines O1-O15 is `docs/audit/CODE_QUALITY_AUDIT.md`.

1. **O1-O5, as decided by the stage prompt.**
   - O1: delete the v1 public pages and the `site_v2` flag. The former `/v2` pages are the public pages; `/:locale/v2/*` redirects to them.
   - O2: keep the Engineer view (`/projects/[id]/prototyping`, admin only).
   - O3: drop the workshop/tenant inventory (`inventory_items`); `/inventory` redirects to `/my-inventory`. The customer inventory stays.
   - O4: drop the jobs tables; keep the redirects.
   - O5: drop `project_claims`.
2. **Previews are off.** Vercel builds `main` only. Test locally.
3. **The worker is a Node service in this same repo, on the Mac Mini.** The tunnel is Cloudflare Tunnel (the owner created a Cloudflare account on 2026-11-10; it needs the domain's nameservers on Cloudflare; Tailscale Funnel is the documented fallback). On 2026-11-11 the owner said to skip the Mac Mini step for now. The worker stays off.
4. **Google Cloud Run stays for now.** Retiring it depends on worker Part B. Open question, not answered: keep Cloud Run for good if it costs nothing?
5. **Product library with downloadable 3D models. Not built; it is the next project after this stage.**
   - Files live on Cloudflare R2 (private bucket `gestaltung-models`, created 2026-11-10, free tier, 10 GB, downloads not billed). R2 has no hard spending cap.
   - All access goes through ONE storage module, so the host can change later.
   - A model download costs QAR 1 at the store checkout. This is real money, not a credit.
   - Expected size: about 500 models of about 1.5 MB.
   - Never serve model files through Vercel.
   - Host only models the owner drew or is licensed to share.
   - An R2 API token does not exist yet.
6. **The website stays on Vercel.** The Cloudflare Workers free plan allows 10 ms CPU per request; real use would need the US$5 per month paid plan, which the no-subscription rule forbids. CAD and grading do not move to Cloudflare either (Containers need the paid plan).
7. **Claude API: allowed in principle, nothing built.** It would be the first paid AI service, so ask before adding it. (The 2026-10-23 model-per-level decision above still stands.)

## Idea to product: one front door, project sizes, a paid report (owner, 2026-11-30)

Branch `simplify/full-evaluation`. Map the owner reviewed: https://claude.ai/artifact/DkQTvM9PxHfWHHCQTtxjKc. Stage notes: `docs/history/2026-11-full-evaluation.md`.

- **One front door** (`/projects/new`): the visitor describes the idea and may attach files; the site says in one sentence what it understood and the visitor confirms or corrects it. Four paths: parts only (store), a circuit only, make my file, a full product. Nothing is charged at the door. The router is rules in code (`lib/intake/route.ts`), not a model.
- **Price by project size, never by who the visitor says they are.** Sizes: Spark, Build, Lab, Launch (`lib/evaluation/sizes.ts`), derived from the existing build classifier; a product that will be sold is Launch. The old tier ids stay in the database.
- **Full report prices:** QAR 10 / 25 / 50 / 50, circuit-only report QAR 10, never below QAR 10. The report price comes off an order of the report's parts or of making, within 30 days. Engineer: QAR 250 per hour. All in `store_settings.evaluation` (defaults in `lib/evaluation/settings.ts`).
- **Expected project totals per size are internal** (500-1,000 / 1,000-5,000 / 5,000-10,000 / above 10,000 QAR): owner report only, never shown to a customer.
- **Free idea summary** is a page (`/projects/[id]/summary`), not a PDF. It needs a WhatsApp number first; that creates one lead with the owner report. It holds no part names, no part prices and no wiring, and ends in one button: the full report with its price.
- **Customers never see** the words credit, token, tier, plan, session or regeneration (e2e `intake.spec.ts` checks the new pages).
- **Where automation stops** (CNC, laser, parts the store does not sell, Launch): show an estimate marked as an estimate, the engineer confirms, and code learns from confirmed prices. Not built yet.
- **Payment for the report:** Fawran first; card payment when the owner has it ready (about two weeks). Not built yet.
- **AI cost stays zero:** local model on the Mac first, unpaid tiers as fallback, a Claude slot that is off until the owner adds a key. Not built yet. Say nothing to customers about privacy of ideas either way.
- **Legal text** still describes credits (terms §3(d), §13). The owner approved drafting new wording in `LEGAL_PAGES_DRAFT.md`; not done yet, and it needs his approval of the exact text.
- Supersedes, for customers, the 2026-10 build levels / ideation tokens / Maker Pass / monthly plans above. Those systems are still in the code and on the pages until round 3.

### Round 2 (2026-12-01): the paid report

- **Paying**: Fawran screenshot, checked automatically like every other payment (`payments.kind = 'report'`, migration 0117). Paying needs an account; a guest is asked to sign in. Card payment is a later method on the same payment row.
- **An approved payment is the entitlement.** Nothing is granted and no balance moves; the report page opens while an approved `report` payment exists for the project.
- **A paid report covers that project's circuit**: `canUse("wiring")` allows it and `spend("wiring")` takes nothing (`lib/credits/server.ts`). The case (cad) is not covered yet: its rules run inside `cad_begin`.
- **Cost ladder**: parts (store list prices) -> printed case (print rule) -> wiring and testing (assembly rule) -> engineer per hour. A step without stored data shows no number and says the engineer's quote is to come. Delivery is not on the ladder; it is added at checkout.
- **A part the store does not sell has no estimate**: there is no stored price to compute one from, so it is listed as "we source it, the engineer quotes it".
- **Report price off the order**: recorded by the owner on the order page (`apply_report_credit`), same customer, inside `order_credit_days`, order worth at least the report price, once. It changes no order total, exactly like the meeting credit.
- **Estimate engine**: stores each shown estimate and the engineer's confirmed price (`price_estimates`); from 3 confirmed prices of a kind the median ratio corrects new estimates, never by more than half or double. Arithmetic only.
- **The expected totals per size live in a hidden settings row** (`evaluation_internal`): `store_settings` is readable by anyone, so they could not stay in the public `evaluation` row.

## Notes

- The pre-audit `CLAUDE.md` still said in its permanent notes that the WhatsApp number was not published yet (env var `NEXT_PUBLIC_WHATSAPP_NUMBER`, falling back to /contact; "owner chose not to publish the number publicly until launch"). D10 (above) is the later, dated decision; the current `CLAUDE.md` keeps that permanent note unchanged.
- Other owner rules (no paid subscriptions, no reprint promises, legal wording unchanged) are in `CLAUDE.md` "Hard rules".
