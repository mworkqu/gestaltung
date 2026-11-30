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
