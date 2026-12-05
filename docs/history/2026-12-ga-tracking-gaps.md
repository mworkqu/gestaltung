# Google Analytics tracking gaps (2026-12-05, branch `fix/ga-tracking-gaps`)

A review of the Analytics property (7 Nov to 4 Dec 2026, 23 visitors, 79 visits) found four problems only the site code could fix.

| | Problem seen in Analytics | What the code did | What it does now |
|---|---|---|---|
| A | `purchase` key event: 0 in 28 days, revenue 0 | Sent its own names `checkout_started` / `order_placed`, which no sales report reads | Sends Google's `begin_checkout` and `purchase` (`transaction_id`, `value`, `currency: "QAR"`); `add_to_cart` carries `value` + `currency` where the price is known. `trackPurchase()` sends one `purchase` per order and remembers the order id in localStorage, so the confirmation page can call it again safely |
| B | Dashboard pages among the most viewed | Staff were counted as customers | A `super_admin` browser configures the tag with `traffic_type: "internal"` (`lib/analytics/staff.ts`, `components/analytics/use-traffic-kind.ts`, `gaConfig` in `lib/analytics/consent.ts`). The tag waits for the role before its first hit |
| C | 22 of 79 visits "Unassigned", source `plugin`, no medium | `handoff_claimed` sent a parameter named `source: "plugin"`; plugin links carried no UTM values | The parameter is `chat_source`; `cleanParams` drops `source` / `medium` / `campaign` / `term` / `content` / `items` and the event map fails to compile if one is declared. Every link the plugin returns carries `utm_source` (claude / chatgpt / plugin) and `utm_medium=ai-assistant` (`lib/plugin/link-utm.ts`) |
| D | 14 visits with landing page "(not set)", 0 s | Web Vitals reported when a long-open tab was hidden opened a new visit with no page view | A vital that arrives more than 25 minutes after the page was shown is dropped (`vitalIsFresh`) |

Also found and fixed: an event fired as a page first loads (hand-off opened, pricing viewed) found no tag yet and was lost. Such events now wait and are sent right after the tag's `config` (`flushPending`).

Nothing on the site read the old event names (the admin Funnel card counts orders from the database), so they were renamed rather than sent twice.

Not proven: Google does not document that an event parameter named `source` changes a visit's source, and gtag.js sends it as an ordinary parameter (`ep.source`). The cause of C rests on the match with the data (the literal value `plugin` existed nowhere else). Watch whether "plugin / (not set)" visits stop.

Owner, after this is live: switch the "Internal Traffic" data filter from Testing to Active once a staff visit shows `traffic_type=internal`; nothing needs marking as a key event (`purchase` already is); add `accounts.google.com` to the unwanted referrals list.
