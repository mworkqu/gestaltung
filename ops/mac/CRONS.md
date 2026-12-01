# The 6 crons in vercel.json — all scheduled on the Mac since 2026-12-01

Vercel ran these for us and injected the `Authorization: Bearer $CRON_SECRET`
header itself. When we left Vercel nothing called them, so for a week **none of
them ran** — which is why meeting reminders never arrived: they ride on the
daily `notifications` job.

All six now run on this Mac under launchd:

| Label | Script | Qatar time |
|---|---|---|
| `com.gestaltung.cron.supplier-refresh` | `cron-job.sh supplier-refresh` | 05:00 daily |
| `com.gestaltung.cron.delivery-promises` | `cron-job.sh delivery-promises` | 07:00 daily |
| `com.gestaltung.cron.notifications` | `cron-job.sh notifications` | 07:30 daily |
| `com.gestaltung.cron.anonymous-cleanup` | `cron-job.sh anonymous-cleanup` | 08:00 Sundays |
| `com.gestaltung.cron.youtube-retire` | `cron-job.sh youtube-retire` | 10:00 daily |
| `com.gestaltung.cron.voltaat` | `cron-voltaat.sh` | hourly, minute :20–:39 |

Install or re-install the five with `7-start-crons.command` (re-running it is
safe). Voltaat keeps its own installer, `5-start-voltaat-cron.command`, because
its schedule and its outside-request budget are its own.

Stop one:

    launchctl bootout gui/$(id -u)/com.gestaltung.cron.<name>

Each job writes one line per firing to `logs/cron-<name>.log`, with the secret
stripped from whatever the route echoes back. `cron-job.sh` calls the local
server on `127.0.0.1:3000`, so a job still runs when the Cloudflare tunnel is
down. A firing missed because the Mac was asleep is skipped, not queued.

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

## First run, 2026-12-01

`notifications` was fired by hand to prove the wiring: `HTTP 200`, and
`{"claimed":0,"sent":0,"failed":0,"skipped":0,"meetings":{"tomorrow":0,...}}` —
nothing was queued, so nothing was sent, and the `meetings` block confirms the
reminders ride on this job. The outbox was checked for queued rows first: firing it
blind could have sent a week's backlog at once.

The other four were deliberately **not** test-fired. `delivery-promises` emails real
customers, `youtube-retire` deletes videos, and running `supplier-refresh` would have
started its 20 h guard and made the next morning's slot skip itself. All five share
`cron-job.sh`, the same secret and the same auth path, so the one green run covers
the wiring for all of them.

## Voltaat sync since 2026-11-24

Scheduled on this Mac by `5-start-voltaat-cron.command` (launchd, hourly). It was
refused with 429 on 23 and 24 Nov because it made a second request 5 seconds after
the first; Voltaat's store allows roughly one request a minute from us. It now makes
one request per hourly batch. Log: `logs/cron-voltaat.log` — one line per firing,
most of them `"status":"skipped"` once the day's pass is finished.
