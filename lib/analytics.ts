// GA4 funnel events (P1-08 / WF-10). Client-safe and consent-gated.
//
// `track()` does nothing unless ALL of these hold on this very call:
//   - the visitor's stored cookie choice is "accepted" (read from localStorage
//     and the first-party cookie each time, so an Accept pressed a minute ago
//     counts without a reload; the cost is two string reads);
//   - window.gtag exists (components/cookie-notice.tsx defines it only after an
//     Accept and only when a GA ID is configured, so with no ID nothing fires).
// It never throws: a blocked storage, a throwing gtag or a server render all
// end in a silent no-op. Parameters are limited to small scalars (short
// strings, finite numbers, booleans); everything else is dropped, so no object,
// array or personal free text can reach Google by accident.
//
// Events are the funnel from "chose a path" to "order placed". `order_delivered`
// happens in an admin server action, never in a visitor's browser, so it has no
// client event (the admin Funnel card counts it from part_orders instead).
//
// The three shop events use Google's own names and parameters (`add_to_cart`,
// `begin_checkout`, `purchase` with `value` + `currency`), because those are
// the only names GA4's sales reports and its `purchase` key event read. They
// replaced `checkout_started` / `order_placed` on 2026-12-05; nothing on the
// site read the old names (the admin Funnel card counts orders from the
// database), and GA4 had received none of them.

import { CONSENT_COOKIE, CONSENT_STORAGE_KEY, readCookie, resolveConsent } from "@/lib/analytics/consent";

export type AnalyticsEvents = {
  path_chosen: { path: "shop" | "make" | "plan" | "order" | "prices" };
  project_created: { method: "chat" | "form" | "drawing" | "quote" };
  bom_generated: { lines: number };
  circuit_generated: { cost: "credit" | "blocked" };
  cad_generated: Record<string, never>;
  // `value` (QAR, unit price x quantity) only where the price is known at the
  // call site; a kit or class row carries none.
  add_to_cart: { sku: string; qty: number; value?: number; currency?: Currency };
  begin_checkout: { value: number; currency: Currency; item_count: number };
  // Sent through trackPurchase() only, which keeps it to one per order.
  purchase: { transaction_id: string; value: number; currency: Currency; payment_type: string };
  phone_captured: { where: "bom" | "save-link" | "quote" | "order" };
  pricing_viewed: { plan?: string };
  // P3-06 kit attach rate: a whole BOM added as one project kit, and an
  // upsell product added from the BOM ("Also useful") or a product page
  // ("Frequently bought together" / "You may also need").
  kit_added: { lines: number; total_qar: number };
  upsell_added: { sku: string; where: "bom" | "product" };
  // 3g school classes. Nothing here identifies a student: a team is counted,
  // never named, and a class is counted without its join code.
  class_created: Record<string, never>;
  team_joined: Record<string, never>;
  class_parts_ordered: { teams: number; lines: number; total_qar: number };
  school_invoice_requested: { teams: number; total_qar: number };
  // Chat plugin: a client opened the handoff link from their own AI chat, and
  // the project landed in their account. `chat_source` is "plugin" when the
  // browser does not know which chat it came from. It must never be named
  // `source`: gtag.js reads that name as the visit's traffic source (see
  // RESERVED_PARAMS), which filed these visits under source "plugin", no medium.
  handoff_opened: Record<string, never>;
  handoff_claimed: { chat_source: "claude" | "chatgpt" | "other" | "plugin" };
  // Core Web Vitals measured in a real visitor's browser (components/web-vitals.tsx).
  // `value` is whole milliseconds, except CLS which is the ratio x1000 so GA4
  // can chart it as an integer. `rating` is the browser's own good/poor band.
  web_vitals: { metric: WebVitalMetric; value: number; rating: "good" | "needs-improvement" | "poor" };
};

/** The Core Web Vitals we report. Others the browser emits are ignored. */
export type WebVitalMetric = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";

export type AnalyticsEvent = keyof AnalyticsEvents;

/** The shop sells in one currency. */
export type Currency = "QAR";
export const CURRENCY: Currency = "QAR";

/**
 * Names a custom event must never carry: gtag.js treats them as where the
 * visit came from, not as event data, so one event can re-file a whole visit.
 * `items` is Google's product array; a scalar under that name is malformed.
 * cleanParams drops them at run time and the type below fails the build if an
 * event in the map declares one.
 */
export const RESERVED_PARAMS = ["source", "medium", "campaign", "term", "content", "items"] as const;
type ReservedParam = (typeof RESERVED_PARAMS)[number];
type ReservedInUse = { [E in AnalyticsEvent]: Extract<keyof AnalyticsEvents[E], ReservedParam> }[AnalyticsEvent];
// A compile error here means an event above declares a reserved parameter name.
export const NO_RESERVED_PARAMS: [ReservedInUse] extends [never] ? true : never = true;

type Scalar = string | number | boolean;

const MAX_STRING = 100;
const MAX_PARAMS = 10;

/**
 * Keep only small scalars: strings (cut to 100 chars), finite numbers,
 * booleans. Reserved traffic-source names are dropped whatever their value.
 */
export function cleanParams(params: unknown): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  if (!params || typeof params !== "object" || Array.isArray(params)) return out;
  let n = 0;
  for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
    if (n >= MAX_PARAMS) break;
    if ((RESERVED_PARAMS as readonly string[]).includes(key)) continue;
    if (typeof value === "string") out[key] = value.slice(0, MAX_STRING);
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "boolean") out[key] = value;
    else continue;
    n++;
  }
  return out;
}

/** True when the visitor pressed Accept (read fresh from both stores). */
export function consentAccepted(): boolean {
  try {
    if (typeof window === "undefined") return false;
    let local: string | null = null;
    try {
      local = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    } catch {
      // Storage blocked: the cookie may still be there.
    }
    const cookie = typeof document === "undefined" ? null : readCookie(document.cookie, CONSENT_COOKIE);
    return resolveConsent({ local, cookie }, Date.now()) === "accepted";
  } catch {
    return false;
  }
}

type GtagWindow = Window & { gtag?: (...args: unknown[]) => void };

// Events sent after Accept but before the tag exists. The cookie notice sets
// the tag up in an effect, and for a signed-in account only once the role
// arrived (staff tagging), so an event fired as a page mounts (hand-off opened,
// pricing viewed, a purchase on the confirmation page) used to find no gtag and
// was silently lost. They wait here and flushPending() sends them right after
// the tag's `config`, which also keeps the page view first.
const MAX_PENDING = 20;
let pending: { event: string; params: Record<string, Scalar> }[] = [];

/**
 * Send one funnel event to GA4. A no-op before Accept and on any error. With
 * consent but no tag yet, the event waits for flushPending(). Returns true
 * when the event was handed to gtag or is waiting for it.
 */
export function track<E extends AnalyticsEvent>(event: E, params?: AnalyticsEvents[E]): boolean {
  try {
    if (!consentAccepted()) return false;
    const clean = cleanParams(params);
    const gtag = (window as GtagWindow).gtag;
    if (typeof gtag !== "function") {
      if (pending.length >= MAX_PENDING) return false;
      pending.push({ event, params: clean });
      return true;
    }
    gtag("event", event, clean);
    return true;
  } catch {
    // Analytics must never break the page.
    return false;
  }
}

/**
 * Send what waited for the tag. Called by the cookie notice right after it
 * defined gtag and pushed `config`. Consent is read again: a visitor who
 * declined in the meantime sends nothing, and the queue is emptied either way.
 */
export function flushPending(): void {
  const waiting = pending;
  pending = [];
  try {
    if (!waiting.length || !consentAccepted()) return;
    const gtag = (window as GtagWindow).gtag;
    if (typeof gtag !== "function") return;
    for (const { event, params } of waiting) gtag("event", event, params);
  } catch {
    // Analytics must never break the page.
  }
}

/** Where the ids of orders already reported are remembered (this browser only). */
export const PURCHASES_SENT_KEY = "gestaltung:ga-purchases";
const MAX_REMEMBERED = 20;

function sentPurchases(): string[] {
  try {
    const raw = window.localStorage.getItem(PURCHASES_SENT_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Report one placed order as GA4's `purchase`, at most once per order in this
 * browser. Checkout calls it when the order is placed and the confirmation
 * page calls it again on every load: the second call covers a visitor who
 * pressed Accept only on that page, and the remembered order id is what stops
 * a reload from counting the order twice. The id is remembered only when the
 * event was sent or is waiting for the tag, and when the browser refuses to
 * remember it nothing is sent (a missed sale in the report is better than a
 * doubled one).
 */
export function trackPurchase(order: { orderId: string; total: number; paymentMethod?: string | null }): boolean {
  try {
    if (!order.orderId || !Number.isFinite(order.total)) return false;
    if (!consentAccepted()) return false;
    const sent = sentPurchases();
    if (sent.includes(order.orderId)) return false;
    // Write first: if storage is blocked this throws and nothing is sent.
    window.localStorage.setItem(PURCHASES_SENT_KEY, JSON.stringify([...sent, order.orderId].slice(-MAX_REMEMBERED)));
    const ok = track("purchase", {
      transaction_id: order.orderId,
      value: order.total,
      currency: CURRENCY,
      payment_type: order.paymentMethod || "unknown",
    });
    if (!ok) window.localStorage.setItem(PURCHASES_SENT_KEY, JSON.stringify(sent));
    return ok;
  } catch {
    return false;
  }
}

/**
 * GA4 ends a visit after 30 minutes without a hit. The browser reports some
 * Web Vitals (CLS, INP, LCP) only when the tab is hidden or closed, which for
 * a tab left open can be hours after its last page view. That lone hit opened
 * a NEW visit with no page view in it: landing page "(not set)", 0 seconds on
 * site (14 of 79 visits in the 2026-12-05 review). A vital that arrives this
 * long after the page was shown is dropped instead. 25 minutes leaves a margin
 * under Google's 30.
 */
export const VITALS_MAX_AGE_MS = 25 * 60 * 1000;

/** True when a vital measured `sincePageShownMs` after the page view may still be sent. */
export function vitalIsFresh(sincePageShownMs: number): boolean {
  return Number.isFinite(sincePageShownMs) && sincePageShownMs >= 0 && sincePageShownMs <= VITALS_MAX_AGE_MS;
}
