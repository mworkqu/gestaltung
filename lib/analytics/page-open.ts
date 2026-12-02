// The "page opened" signal: how the site learns that a page was really shown.
//
// WHY. The router loads pages in the background before anyone clicks them, and
// a click on a page loaded that way sends no request at all. So the server's
// own log both over-counts (background loads) and under-counts (silent clicks).
// The browser therefore says "this page is on screen" with one small POST, and
// the server writes it to the same access log (services/access-log.mjs, `o`).
//
// WHAT IT CARRIES. The page's path, in the URL of the POST. Nothing else: no
// cookie (credentials are omitted), no query string, no body, no referrer, no
// id of any kind. The log line gets the same day-salted visitor key every other
// line gets, which cannot be tied to a person or followed across days.
//
// Pure: no React, no next/*, so the route and the component share one rule.

/** Must equal OPEN_PREFIX in services/access-log.mjs (a test checks it). */
export const OPEN_SIGNAL_PREFIX = "/api/open";

/**
 * Who the signal is sent for.
 *  - "off": nobody. The log then keeps its old meaning.
 *  - "consent": only visitors who pressed Accept on the cookie notice.
 *  - "all": every visitor.
 * "all" is the owner's decision (2026-12-02), made together with the sentence
 * he added to the privacy page that day: "Our own server keeps an anonymous
 * count of the pages that are opened. It uses no cookie, stores no IP address,
 * and cannot identify you." Do not widen what the signal carries without
 * changing that sentence first. NEXT_PUBLIC_PAGE_OPEN_SIGNAL overrides the
 * mode for a local test.
 */
export type OpenSignalMode = "off" | "consent" | "all";
const DEFAULT_OPEN_SIGNAL_MODE: OpenSignalMode = "all";

export function openSignalMode(raw: string | undefined = process.env.NEXT_PUBLIC_PAGE_OPEN_SIGNAL): OpenSignalMode {
  return raw === "all" || raw === "consent" || raw === "off" ? raw : DEFAULT_OPEN_SIGNAL_MODE;
}

const MAX_PATH = 200;
// A page path as the browser shows it: slash-separated, no query, no fragment.
const PAGE_PATH = /^\/[A-Za-z0-9._~%!$&'()*+,;=:@/-]*$/;

/** The path of a page that may be reported, or null. Never an API route or a file. */
export function reportablePath(pathname: string | null | undefined): string | null {
  if (!pathname || pathname.length > MAX_PATH || !PAGE_PATH.test(pathname)) return null;
  if (pathname.includes("//") || pathname.includes("/../") || pathname.endsWith("/..")) return null;
  if (pathname.startsWith("/api/") || pathname.startsWith("/_next/")) return null;
  return pathname;
}

/** Where the browser POSTs to say `pathname` is on screen, or null when it should not. */
export function openSignalUrl(pathname: string | null | undefined): string | null {
  const path = reportablePath(pathname);
  return path ? `${OPEN_SIGNAL_PREFIX}${path}` : null;
}

/**
 * Should the server accept this signal? `segments` are the route's catch-all
 * params. A request another site made the browser send is refused: browsers
 * label those with `sec-fetch-site`, and ours is always "same-origin".
 */
export function acceptOpenSignal(segments: readonly string[], secFetchSite: string | null): boolean {
  if (secFetchSite && secFetchSite !== "same-origin") return false;
  return reportablePath(`/${segments.map((s) => encodeURIComponent(s)).join("/")}`) !== null;
}
