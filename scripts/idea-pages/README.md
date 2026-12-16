# Idea pages: the Mac listener and go-live

A brief from "Start a project" becomes a private client link
`/<locale>/idea/<token>`:

1. **Brief saved** (website): the lead and its `idea_pages` row are written,
   the owner gets the usual "New project brief" email, and the client gets an
   email with the link. The thank-you screen shows the link too.
2. **Questions** (Mac, Opus, about 1 minute): up to 10 questions written for the
   brief. If they are not there after 2 minutes, the page shows a standard set.
3. **Answers** (client, on the site).
4. **Concept page** (Mac, about 10 minutes): Opus plans, Sonnet writes the page,
   the code check runs (`lib/idea/check.ts`), Sonnet fixes, Opus reviews.
5. **Published**: the same link now shows the page in a sealed frame with
   "Ask for a quote", WhatsApp and email. The client and the owner get an email.

The website does all the thinking (prompts, checks, storage, emails). The
listener only runs Claude: `scripts/idea-pages/listener.mjs`, every 60 seconds
from launchd. Claude runs with **no tools, no MCP servers and no settings**, in
an empty temporary folder, with a minimal environment: it only returns text.

## Queues, photos, the fast lane and the quote pack (migration 0119)

- Two lanes in each run: questions (checked every 10 s while pages build, so a
  new client never waits) and `IDEA_CONCEPT_SLOTS` (default 2) pages at once.
- The brief's photos (JPEG, PNG, WebP, GIF, HEIC; not PDFs) go to the
  questions, plan and page steps as images; `sips` shrinks them to 1568 px.
  They are deleted from the Mac when the job ends.
- A failed step retries once, then the page waits 15 minutes in the queue
  (`retry_at`); after 3 attempts it fails and the owner is emailed.
- Fast lane: Dashboard → any lead's Idea page → "Charge 10 QAR for an immediate
  page". On: free pages wait 24 hours after the answers; the client may send
  10 QAR by Fawran with the page's reference (ID-XXXXXX) and press "I have sent
  10 QAR"; you get an email, check Fawran, press "Payment received", and the
  page is built at once. Off (events): every page is built at once.
- Quote pack: after a page is published, Opus writes an internal sheet (store
  parts by sku priced from the store, buy-elsewhere, made parts, hours, risks,
  WhatsApp questions). It shows on the lead and is emailed to the owner only.

## Switches (in `.env.local` of the live site)

| Variable | Default | Meaning |
| --- | --- | --- |
| `IDEA_AUTO_SEND` | `true` | `false`: pages are built but wait for "Send to client" on the lead |
| `IDEA_DAILY_LIMIT` | `20` | free concept pages per 24 hours (paid ones always run); above it they wait and the owner gets one email |

Spam rule: 3 or more briefs from the same phone or email in 24 hours get no page.

## Go-live (in this order)

1. Log Claude Code in on this Mac, once (opens the browser):

       claude auth login

2. Run `supabase/migrations/0118_idea_pages.sql` in the Supabase SQL editor
   (safe to re-run). Check: `select public.idea_by_token('nope');` returns null.
3. Merge the branch to `main` and deploy: `live-scripts/update-live.command`.
4. Start the listener:

       mkdir -p ~/Projects/gestaltung-company-webpage/logs/idea-listener
       cp ~/Projects/gestaltung-company-webpage/gestaltung-live/scripts/idea-pages/com.gestaltung.idea-listener.plist ~/Library/LaunchAgents/
       launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.gestaltung.idea-listener.plist

5. Send one test brief with your own email and watch:
   `tail -f ~/Projects/gestaltung-company-webpage/logs/idea-listener/$(date +%F).log`

Stop it: `launchctl bootout gui/$(id -u)/com.gestaltung.idea-listener`.
Each job's Claude replies are kept in `idea-pages/work/<id>/` for checking.
