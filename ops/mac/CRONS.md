# The 6 crons in vercel.json — the Mac Mini **worker** runs them

**Do not install launchd agents for these. The worker already runs them.**

Vercel ran these for us and injected the `Authorization: Bearer $CRON_SECRET`
header itself. When we left Vercel it looked as though nothing called them. That
was wrong, and this file said so for a day.

The `gestaltung-worker-1` container has been running all eight jobs on its own
node-cron schedules, in Asia/Qatar, **since 2026-11-18** — two weeks before
anyone wrote this down. Its startup log lists them:

| Job | Worker schedule (Qatar) |
|---|---|
| `supplier-refresh` | 05:00 daily |
| `voltaat-sync` | 06:00 daily |
| `delivery-promises` | 07:00 daily |
| `notifications` | 07:30 daily |
| `anonymous-cleanup` | 08:00 Sundays |
| `youtube-retire` | 10:00 daily |
| `cc-payments-expire` | hourly |
| `cc-weekly-progress` | 09:00 Sundays |

Each scheduled run first reads `store_settings.worker`; it is `{"enabled": true}`,
so they run. Runs are `noOverlap` and carry a dedupe window, so the worker will
not run a job on top of itself.

    docker logs gestaltung-worker-1 | grep '"msg":"scheduled"'   # what it scheduled
    docker logs --since 24h gestaltung-worker-1 | grep '"job start"'

## The launchd agents added on 2026-12-01, and removed on 2026-12-02

Believing the documentation ("the worker is built but OFF, migration 0111 not
run"), five launchd agents were added for `supplier-refresh`,
`delivery-promises`, `notifications`, `anonymous-cleanup` and `youtube-retire`.
They duplicated the worker exactly. On 2026-12-01 four jobs demonstrably ran
twice, a minute apart:

| Job | Worker | launchd |
|---|---|---|
| `supplier-refresh` | 05:00 | 05:01 — **both did real work**: 9 Mouser + 25 DigiKey requests on the second pass |
| `delivery-promises` | 07:00 | 07:00 — both `checked:0`, so no customer was emailed twice. Luck, not design |
| `notifications` | 07:30 | 07:30 — outbox-backed, so the repeat was harmless |
| `youtube-retire` | 10:00 | 10:00 — both `stopped:"setup"`, nothing configured |

`supplier-refresh` has a 20 h guard and it did **not** save us: the two runs
started a minute apart, so the first had not yet written its `ok` row when the
second checked. The quota was spent twice. `delivery-promises` has no guard at
all — the first day an open order's lead time changes, that customer would have
received two emails.

The five agents were booted out and their plists moved to
`logs/removed-*.plist.bak` on 2026-12-02. **`cron-job.sh` and
`7-start-crons.command` are kept in this folder but are not installed**: they are
the fallback if the worker is ever retired, not something to run beside it.

## Still scheduled on this Mac, and both are duplicates

`launchctl list | grep com.gestaltung.cron` still shows two agents that were not
added by that session and were left alone deliberately:

- **`com.gestaltung.cron.voltaat`** (hourly, minute :20–:39, since 2026-11-24).
  The worker also runs `voltaat-sync`, daily at 06:00. Both have been hitting
  Voltaat since 24 November. This is a better explanation of the 429 refusals
  recorded below than the one written at the time. Removing the agent would drop
  Voltaat to one pass a day, which is a behaviour change, so it needs a decision
  rather than a quiet deletion.
- **`com.gestaltung.cron.supplier`** — origin unknown; it is not `supplier-refresh`
  and nothing in this repository creates it. Worth identifying before it is
  trusted or removed.

Note also that the deployed worker is an **older build**: it schedules
`voltaat-sync` daily at 06:00, while `lib/cron/jobs.ts` on the branch now says
hourly at :23. Whatever the worker is running was built on or before
2026-11-29. Rebuild it before relying on any recent change to a job.

Schedules below are as written in vercel.json (UTC). Qatar is UTC+3, so a launchd
`StartCalendarInterval` hour = UTC hour + 3.

| # | Path | vercel.json (UTC) | Qatar time | What it does | Writes DB | Outside calls | Second-run guard |
|---|------|------|------|------|------|------|------|
| 1 | `/api/cron/supplier-refresh` | `0 2 * * *` | 05:00 daily | Refreshes Mouser + DigiKey prices and stock (max 25 parts per supplier per run), then clears the storefront cache for what changed | yes — `supplier_sync_runs`, `supplier_offers` | yes — Mouser (~1000 calls/day cap) and DigiKey | **yes, 20 h** — skips if an `ok` run started in the last 20 h |
| 2 | `/api/cron/voltaat-sync` | (not on Vercel) | hourly, minute :20–:39 | One batch of the Voltaat price and stock sync: **one request** (robots.txt, then one catalogue page per batch). A day's pass is ~8 requests over ~8 hours; clears only the changed storefront tags | yes — `supplier_sync_runs`, `supplier_offers`, `store_settings.voltaat_sync_pass` | yes — the Voltaat site, one request per call | **yes** — skips with no request when the day's pass is done, under 40 min since the last batch, or while waiting out a refusal (45 min → 24 h); also obeys the `voltaat_sync.enabled` switch |
| 3 | `/api/cron/delivery-promises` | `0 4 * * *` | 07:00 daily | Re-dates open orders whose lead time changed, emails the affected customers, then emails you a summary | yes — orders | Resend (email) | none |
| 4 | `/api/cron/notifications` | `30 4 * * *` | 07:30 daily | Drains the `notification_outbox` table and sends the queued emails | yes — outbox rows | Resend (email) | none, but the outbox status makes a repeat harmless |
| 5 | `/api/cron/anonymous-cleanup` | `0 5 * * 0` | 08:00 Sundays | Deletes stale anonymous accounts, emails you only if it deleted any | yes — deletes users | Resend (email) | none; controlled by `enabled` / `dry_run` settings (seeded as dry run) |
| 6 | `/api/cron/youtube-retire` | `0 7 * * *` | 10:00 daily | Deletes outdated videos from YouTube and removes the site links, then clears the whole storefront cache | yes — retire log, links | YouTube Data API (quota) | none |

Two more cron routes exist in the code but are deliberately **not** in vercel.json
(`cc-payments-expire`, hourly, and `cc-weekly-progress`, Sundays). They were driven
by the separate worker service, not by Vercel, so they are out of scope here.

## Two of these are on sufferance

Both were switched on because the owner asked for all five, not because they earn
their slot. Turn either off with `launchctl bootout` above; nothing else depends
on them.

**#6 youtube-retire** clears the entire storefront cache on every run, so the first
visitor after 10:00 waits for a cold page. Worth running only if videos are actually
being retired.

**#1 supplier-refresh** spends Mouser's daily API quota (~1000 calls/day cap) whether
or not prices moved. Its 20 h guard makes a repeated firing harmless, but the quota
is gone either way.

`RESEND_API_KEY` **is** in `.env.local` as of 2026-12-01, so #3, #4 and #5 can send.
Before it was set they would have done their database work and failed to send
silently — check it is still there before trusting an email job.

## The one hand-fired run, 2026-12-01

`notifications` was fired by hand through `cron-job.sh` to prove that script's
wiring: `HTTP 200`, and
`{"claimed":0,"sent":0,"failed":0,"skipped":0,"meetings":{"tomorrow":0,...}}` —
nothing was queued, so nothing was sent. The outbox was checked for queued rows
first, since firing it blind could have sent a backlog at once.

That run proved `cron-job.sh` works. It did **not** prove the jobs needed
scheduling, which is the thing that should have been checked first: the worker
had been running `notifications` at 07:30 every day since 2026-11-18. The right
check was `docker ps`, not a test firing.

## Voltaat sync since 2026-11-24

Scheduled on this Mac by `5-start-voltaat-cron.command` (launchd, hourly). It was
refused with 429 on 23 and 24 Nov because it made a second request 5 seconds after
the first; Voltaat's store allows roughly one request a minute from us. It now makes
one request per hourly batch. Log: `logs/cron-voltaat.log` — one line per firing,
most of them `"status":"skipped"` once the day's pass is finished.
