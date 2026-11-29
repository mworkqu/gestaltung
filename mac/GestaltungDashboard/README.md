# Gestaltung Dashboard — Mac app

Everything about gestaltung360.com in one window: the ideas people submitted,
what they wrote and answered, what the system produced, whether it went well,
and the health of the Mac that serves the site.

- **Build:** `./make-app.sh` (add `--install` to copy it to /Applications)
- **Needs:** macOS 14+, the Swift toolchain that comes with Xcode

## Where it gets its data

Nothing is configured by hand and no secret is stored in the app. At launch it
finds the site folder (`~/Projects/gestaltung-company-webpage`) and reads
`gestaltung-live/.env.local` for the Supabase address and service key. If the
site lives elsewhere, start it with `GESTALTUNG_BASE=/path/to/folder`, or:

```bash
defaults write com.gestaltung.dashboard baseDir -string /path/to/gestaltung-company-webpage
```

It then reads two things:

- **The database** (Supabase, read-only — every query is a GET)
- **This Mac** — the `server.mjs` process, the Cloudflare tunnel, the launchd
  jobs, the health-check log, the git commit being served, the build time, the
  log files, the TLS certificate and a live request to the public URL

## The tabs

| Tab | What it answers |
|---|---|
| Overview | Is the site up, how many ideas, how many need a look |
| Ideas | Per idea: what they wrote, what they answered, the checks, the designs, the AI steps, the full timeline, and a plain-language verdict |
| People | Who signed up, what they submitted, their enquiries and quotes |
| Activity | Ideas, AI calls, events and enquiries per day |
| Problems | Failed AI steps and CAD runs, plus error lines from the site and tunnel logs |
| Hosting | Processes, uptime history, certificate, commit, disk, and the log tails |

## Two honest limits

- **"Is it good?" is computed here, not stored.** It is a rule over the data —
  failed checks, AI errors, how long an idea has sat still, whether a build
  route was chosen. The exact rule is printed in the app next to every verdict,
  and the numbers it was derived from are always shown beside it.
- **Activity is not web traffic.** These are counts from the site's own
  database. Pageviews and visitors live in Google Analytics and Cloudflare,
  which need their own credentials; nothing here pretends to be a visitor count.

## The business side

A second group in the sidebar, **Business**, reached from the "Run the company"
button on Overview. It loads only when first opened — it pulls a few thousand
catalogue and supply rows the website screens never need.

| Screen | Reads | Answers |
|---|---|---|
| Company | everything below | what is worth acting on today |
| Money | `part_orders`, `inquiries`, `credits_ledger`, `payments`, `parts` | what was ordered, quoted, owed, and how the catalogue is priced |
| Inventory | `parts`, `own_stock`, `restock_receipts` | what is on the shelf and what is not counted |
| Suppliers | `suppliers`, `supplier_offers` | who covers the catalogue, how fresh their prices are |
| Demand | `demand_signals`, `sourcing_gaps` | what customers asked for and did not get |

### What it will not tell you

Three of the relevant tables are empty, and the app says so on screen rather
than showing a zero that looks like a measurement:

- `payments` — no payment has ever been recorded, so **revenue banked is unknown**.
  The order and quote figures are what customers were charged or offered.
- `own_stock` — no stock has been counted, so quantities on hand are unknown.
- `restock_receipts` — no deliveries recorded.

There are no tables at all for expenses, payroll, tax or a general ledger.
Real double-entry accounting would need new tables in the website's database;
this app reads what the site already records and does not invent the rest.

### The only writes this app makes

`Supabase` remains GET-only. Everything that can change data lives in
`SupabaseWrite.swift`, which is three methods long:

1. **Set a stock count** — upserts one row in `own_stock`. Absolute, not a delta.
2. **Record a delivery** — inserts one row in `restock_receipts`. It does not
   move stock on its own; that is offered as a separate, ticked choice.
3. **Change an order's status** — patches one row in `part_orders`, after
   asking the database whether that step is allowed.

Each one targets a single named row, is confirmed in a sheet that shows the
before and after values, and is appended to
`~/Library/Logs/Gestaltung Dashboard/writes.log` both before and after the
attempt — so there is a record on this Mac of every change made from here.

### Why the order-status write is the careful one

Changing `part_orders.status` sets off three things the database does by
itself (migrations 0053 and 0042):

- `part_orders_status_history` appends to `order_status_history`. So this app
  must **not** write that row too, or the customer's timeline shows the step
  twice. The note is attached to the row the trigger made.
- `part_orders_notify_status` queues an email to the customer.
- `part_orders_grant_credits` grants 3 wiring + 1 CAD credit the first time an
  order reaches `delivered`.

Changing the status back does not undo any of it. So before writing, the app
calls `order_status_transition_ok(from, to)` — the database's own rule, asked
rather than copied into Swift — and refuses anything it rejects: `delivered`
and `cancelled` are final, and the stages otherwise only move forward.

The site's admin RPC `set_order_status` enforces the same rule, but it checks
`is_super_admin()` against `auth.uid()`, which is null for the service-role
key this app uses, so it answers *not allowed*. Hence the check here and the
update sent directly. Moving both behind one database function would be the
better end state and needs a migration in the website repo.

### What has actually been run against the live database

- Set a stock count — yes. 7, then 7 again (stayed 7, so it is absolute),
  then 3, on `GR-025 Push Button Switch`, unpublished so the
  `parts.in_own_stock` flag it flips could not reach the storefront. The row
  was deleted afterwards; `own_stock` is empty again.
- Record a delivery — yes. One receipt of 5 against that same part and
  supplier `voltaat`, confirmed not to touch `own_stock` or
  `demand_signals.served_at`, then deleted.
- Change an order's status — **the guard only.** Every order in the database
  is `delivered` or `cancelled`, both final, so there is no order a legal
  transition could be tested on. The refusals were verified to write nothing:
  statuses unchanged, and `order_status_history`, `notification_outbox` and
  `credits_ledger` all still at their previous counts. The successful path
  will first run the day a real order is moved along.
