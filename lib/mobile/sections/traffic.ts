// "Traffic" — who reaches the site, which pages they open, and what the server
// answered.
//
// WHERE THE DATA COMES FROM. GA4 is consent-gated and lives in Google's
// dashboard, so it can say nothing about a visitor who declined cookies and
// nothing at all to this app. Since the site is served by our own Node process
// on the Mac, that process writes one line per request instead
// (services/access-log.mjs): no IP, no query string, no account — a path, a
// status, how long it took, the country Cloudflare reported, the referrer's
// host, and a visitor key that is a hash of IP + user agent with a salt that
// changes every day. The salt rotation is the point: two visits on different
// days cannot be tied to the same person, so "visitors" is only ever a
// same-day count.
//
// WHAT COUNTS AS A PAGE VIEW (changed 2026-12). The site's router loads pages
// in the background before anyone clicks them, and the old log could not tell
// those from clicks: on 2026-12-01, 563 of 1,001 page requests came within two
// seconds of the same visitor's previous one. And a click on a page loaded that
// way sends no request at all. So a request is the wrong thing to count. The
// browser now reports each page that is really shown (`o`, see
// services/access-log.mjs), and from the first such line onward a page view IS
// that report and nothing else. Before it, the old rule still applies, and
// every figure that includes those days says so: they are upper limits.
//
// Pure: parsed entries in, one Section out.

import {
  breakdown,
  daily,
  delta,
  int,
  lastDays,
  pct,
  tally,
  toneUp,
  type Section,
  type Table,
} from "@/lib/mobile/report";

/** One request, as a line of the access log. Short keys keep the file small. */
export type AccessEntry = {
  /** Unix ms. */
  t: number;
  /** Path only, no query string. */
  p: string;
  /** HTTP status. */
  s: number;
  /** Duration in ms. */
  d: number;
  /** Day-salted hash of IP + user agent. Empty when it could not be built. */
  v: string;
  /** 1 when the user agent looks like a crawler. */
  b: 0 | 1;
  /** Two-letter country from Cloudflare, or "" when absent. */
  c: string;
  /** Referrer host, or "" for a direct visit. */
  r: string;
  /** 1 = a background load by the router: nobody saw the page. Absent on lines before 2026-12. */
  f?: 1;
  /** 1 = an in-app move (the router asked for a page's data after a click). */
  n?: 1;
  /** 1 = the browser reported this page as really shown. `p` is the page. */
  o?: 1;
};

export type TrafficInput = {
  entries: AccessEntry[];
  windowDays: number;
  /** Days the log actually covers, for an honest "since" note. */
  daysOnFile: number;
  /**
   * Ids of the projects the database says were created inside the window.
   * With it, "Project started" counts those and nothing else; without it the
   * log has to guess (see newProjectVisits).
   */
  projectsCreated?: string[];
  now?: number;
};

/** A page's path, not an asset or an API call. */
function isPagePath(p: string): boolean {
  if (p.startsWith("/_next/") || p.startsWith("/api/")) return false;
  if (/\.(?:png|jpe?g|webp|avif|svg|ico|css|js|map|woff2?|ttf|txt|xml|json|pdf)$/i.test(p)) return false;
  return true;
}

/**
 * A person's request for a page — the OLD meaning of a page view. It cannot
 * tell a click from a background load unless the line carries `f`, which lines
 * before 2026-12 never do.
 */
export function isPageView(entry: AccessEntry): boolean {
  return !entry.b && !entry.o && isPagePath(entry.p);
}

/** A page a person really had on screen: the browser's own report. */
function isRealOpen(entry: AccessEntry): boolean {
  return entry.o === 1 && !entry.b && isPagePath(entry.p);
}

/**
 * The page views to count, and the moment from which they are exact.
 * From the first real-open report onward only reports count (a background load
 * is never one, and a click answered from memory still is). Before it, the old
 * rule: every page request, minus the ones marked as background loads.
 */
export function countedViews(entries: AccessEntry[]): { views: AccessEntry[]; exactFrom: number | null; automated: number } {
  let exactFrom: number | null = null;
  for (const e of entries) if (e.o === 1 && (exactFrom === null || e.t < exactFrom)) exactFrom = e.t;
  // The very first report follows its own page load by a moment; without this
  // margin that one load would be counted under the old rule and again as the
  // report.
  const cut = exactFrom === null ? null : exactFrom - CHANGEOVER_MARGIN_MS;
  const counted = entries.filter((e) => (cut !== null && e.t >= cut ? isRealOpen(e) : isPageView(e) && !e.f));
  const robots = automatedVisits(counted);
  const views = robots.size ? counted.filter((e) => !robots.has(visitKey(e))) : counted;
  return { views, exactFrom, automated: robots.size };
}

const CHANGEOVER_MARGIN_MS = 10_000;

/** One visitor on one day: the only span a visitor key means anything over. */
function visitKey(e: AccessEntry): string {
  return `${new Date(e.t).toISOString().slice(0, 10)}|${e.v}`;
}

// A robot that runs a real browser reports its pages as shown, like a person.
// What gives it away is the pace: in the log since 2026-12 some keys open about
// 20 pages one second apart, in the same order every time (/design, /sign-in,
// /projects/new, the cart, home, the legal pages…). Nobody reads a page in
// under a second and a half, ten times running. Only real-open reports are
// judged: on a day counted the old way, a person's background loads arrive just
// as fast and would be mistaken for a robot.
export const ROBOT_MIN_PAGES = 10;
export const ROBOT_MEDIAN_GAP_MS = 1500;

/** The visits (visitKey) whose real page opens came at a robot's pace. */
export function automatedVisits(views: AccessEntry[]): Set<string> {
  const times = new Map<string, number[]>();
  for (const e of views) {
    if (e.o !== 1 || !e.v) continue;
    const key = visitKey(e);
    const list = times.get(key) ?? [];
    list.push(e.t);
    times.set(key, list);
  }
  const out = new Set<string>();
  for (const [key, list] of times) {
    if (list.length < ROBOT_MIN_PAGES) continue;
    const sorted = [...list].sort((a, b) => a - b);
    const gaps = sorted.slice(1).map((t, i) => t - sorted[i]).sort((a, b) => a - b);
    if (gaps[Math.floor(gaps.length / 2)] < ROBOT_MEDIAN_GAP_MS) out.add(key);
  }
  return out;
}

// The other give-away is sheer volume. On 2026-12-05 one key asked for 886
// pages in four minutes without ever reporting one as shown, so the rule above
// never saw it and its requests were counted as a person's. More than
// FAST_MAX_PAGES page requests inside FAST_WINDOW_MS is the same limit the
// server now enforces (services/rate-limit.mjs); here it also covers the days
// before the limit existed and the requests made before the limit tripped.
export const FAST_MAX_PAGES = 60;
export const FAST_WINDOW_MS = 60_000;

/** The entries, with every line of a too-fast visit marked as a crawler's. */
export function flagFastVisits(entries: AccessEntry[]): AccessEntry[] {
  const times = new Map<string, number[]>();
  for (const e of entries) {
    if (!e.v || e.o || e.f || !isPagePath(e.p)) continue;
    const key = visitKey(e);
    const list = times.get(key) ?? [];
    list.push(e.t);
    times.set(key, list);
  }
  const fast = new Set<string>();
  for (const [key, list] of times) {
    if (list.length <= FAST_MAX_PAGES) continue;
    const sorted = [...list].sort((a, b) => a - b);
    for (let i = FAST_MAX_PAGES; i < sorted.length; i += 1) {
      if (sorted[i] - sorted[i - FAST_MAX_PAGES] < FAST_WINDOW_MS) {
        fast.add(key);
        break;
      }
    }
  }
  if (!fast.size) return entries;
  return entries.map((e) => (e.v && !e.b && fast.has(visitKey(e)) ? { ...e, b: 1 as const } : e));
}

// Crawlers that spread over many addresses ask for one page per address, so
// neither rule above can see them (measured 5-10 Dec 2026). Two shapes, both
// judged over one visitor's whole day:
//  - bare pages: the visit is only page requests (one, or a few through the
//    day), with no outside referrer, no picture, script or style, and no
//    report that a page was shown. A browser always asks for more than the
//    page. (10 Dec 21:00: 193 such visits from about 70 countries, all
//    product pages. Since 12 Dec most of them send our own address as the
//    referrer, which the first version of this rule let through.)
//  - a ghost open: a browser that runs scripts, so it reports one product page
//    shown, but the server never sent that page and nobody clicked to it: only
//    the background loads every visit makes, or nothing at all. (9 Dec 10:37:
//    20 US visits; the Singapore runs of 5-8 Dec, which are a lone "shown"
//    report each and slipped through until 13 Dec.)
// On 5-10 Dec these removed 661 visits and none of the 40 real Qatar visitors.
const PRODUCT_PAGE = /^\/(?:en|ar)\/store\/(?!cart$|checkout$|search$|collections$)[^/]+$/;
const OWN_HOST = /(?:^|\.)gestaltung360\.com$/i;

/** The entries, with every line of a lone-page or ghost-open visit marked as a crawler's. */
export function flagGhostVisits(entries: AccessEntry[]): AccessEntry[] {
  const byVisit = new Map<string, AccessEntry[]>();
  for (const e of entries) {
    if (!e.v) continue;
    const key = visitKey(e);
    const list = byVisit.get(key) ?? [];
    list.push(e);
    byVisit.set(key, list);
  }
  // Only days the browser reported shown pages on: before that a person's
  // visit could look exactly like a lone page.
  const reporting = new Set<string>();
  for (const e of entries) if (e.o === 1) reporting.add(new Date(e.t).toISOString().slice(0, 10));
  const ghosts = new Set<string>();
  for (const [key, list] of byVisit) {
    if (!reporting.has(key.slice(0, 10)) || list.some((e) => e.b === 1)) continue;
    // Only a robot reads the robots file.
    if (list.some((e) => e.p === "/robots.txt")) {
      ghosts.add(key);
      continue;
    }
    // Bare pages: every line of the day is a page the server sent, with no
    // referrer or only our own (crawlers fake that one; 12 Dec: 54 of 61).
    if (list.every((e) => !e.o && !e.f && !e.n && isPagePath(e.p) && (!e.r || OWN_HOST.test(e.r)))) {
      ghosts.add(key);
      continue;
    }
    const opens = list.filter((e) => e.o === 1);
    const sent = list.some((e) => !e.o && !e.f && isPagePath(e.p));
    const clicked = list.some((e) => e.n === 1);
    if (opens.length === 1 && PRODUCT_PAGE.test(opens[0].p) && !sent && !clicked) ghosts.add(key);
  }
  if (!ghosts.size) return entries;
  return entries.map((e) => (e.v && !e.b && ghosts.has(visitKey(e)) ? { ...e, b: 1 as const } : e));
}

// A robot fleet that runs real browsers looks, one visit at a time, exactly
// like a person who read one page and left: the page is sent, the pictures
// load, the page is reported shown. What gives it away is that several of them
// arrive together, each straight onto a DIFFERENT page, with no referrer and
// no click (12 Dec 2026, 01:10-01:13 Qatar time: /en, /en/pricing, /en/about,
// /en/terms and a case study from five new visitors, 5 of that day's 7).
// People who arrive together come from one shared link, so they land on the
// same page: a landing page two of them share is never counted.
export const BURST_MIN_VISITS = 3;
export const BURST_WINDOW_MS = 180_000;
const BURST_MAX_OPENS = 2;

/** The entries, with every line of a burst visit marked as a crawler's. */
export function flagBurstVisits(entries: AccessEntry[]): AccessEntry[] {
  const byVisit = new Map<string, AccessEntry[]>();
  for (const e of entries) {
    if (!e.v) continue;
    const key = visitKey(e);
    const list = byVisit.get(key) ?? [];
    list.push(e);
    byVisit.set(key, list);
  }
  // A candidate: one or two pages shown, nothing clicked, nobody sent them.
  const candidates: { key: string; at: number; landing: string }[] = [];
  for (const [key, list] of byVisit) {
    if (list.some((e) => e.b === 1 || e.n === 1 || (e.r && !OWN_HOST.test(e.r)))) continue;
    const opens = list.filter((e) => e.o === 1 && isPagePath(e.p)).sort((a, b) => a.t - b.t);
    if (!opens.length || opens.length > BURST_MAX_OPENS) continue;
    let at = Infinity;
    for (const e of list) if (e.t < at) at = e.t;
    candidates.push({ key, at, landing: opens[0].p });
  }
  candidates.sort((a, b) => a.at - b.at);
  const burst = new Set<string>();
  for (let i = 0; i < candidates.length; i += 1) {
    const group = [];
    for (let j = i; j < candidates.length && candidates[j].at - candidates[i].at <= BURST_WINDOW_MS; j += 1) group.push(candidates[j]);
    const seen = new Map<string, number>();
    for (const c of group) seen.set(c.landing, (seen.get(c.landing) ?? 0) + 1);
    const alone = group.filter((c) => seen.get(c.landing) === 1);
    if (alone.length >= BURST_MIN_VISITS) for (const c of alone) burst.add(c.key);
  }
  if (!burst.size) return entries;
  return entries.map((e) => (e.v && !e.b && burst.has(visitKey(e)) ? { ...e, b: 1 as const } : e));
}

/** How one day's page views were arrived at, in the owner's words. */
export const MEASURED = {
  exact: "real page opens",
  mixed: "real page opens for part of the day; the rest includes background loading",
  lower: "background loading left out, clicks on pages already loaded not counted (a lower limit)",
  upper: "includes background loading (an upper limit)",
} as const;

function measuredHow(day: AccessEntry[], dayViews: AccessEntry[]): string {
  const opens = dayViews.some((e) => e.o === 1);
  const old = dayViews.some((e) => e.o !== 1);
  if (opens) return old ? MEASURED.mixed : MEASURED.exact;
  return day.some((e) => e.f === 1) ? MEASURED.lower : MEASURED.upper;
}

/**
 * The words that go with every figure built from page views: whether the whole
 * window is real page opens, and if not, from which day they are.
 */
function howMeasured(exactFrom: number | null, inexact: number) {
  const exactSince = exactFrom === null ? null : new Date(exactFrom).toISOString().slice(0, 10);
  const exact = exactFrom !== null && inexact === 0;
  const caveat = exact ? MEASURED.exact : exactSince ? `days before ${exactSince} include background loading` : MEASURED.upper;
  const titled = (title: string) => (exact ? title : `${title} (includes background loading)`);
  return { exactSince, caveat, titled };
}

const NOT_MEASURED = "not measured";

// Where people stop: each step is a page, and a visit reaches a step when the
// browser reported that page shown. `after` = only when an earlier step came
// first in the same visit; `of` = which step the share is taken of.
const LOCALE = "^/(?:en|ar)";
const FUNNEL: { step: string; match: RegExp | null; of?: string; after?: string; why?: string }[] = [
  { step: "Home", match: new RegExp(`${LOCALE}/?$`) },
  { step: "Store", match: new RegExp(`${LOCALE}/store(?:/search|/collections/[^/]+)?$`) },
  { step: "Product", match: new RegExp(`${LOCALE}/store/(?!cart$|checkout$|search$|collections$)[^/]+$`) },
  { step: "Cart", match: new RegExp(`${LOCALE}/store/cart$`) },
  { step: "Checkout", match: new RegExp(`${LOCALE}/store/checkout$`), of: "Cart" },
  { step: "Order placed", match: new RegExp(`${LOCALE}/store/checkout/success$`), of: "Checkout" },
  { step: "\"Plan my project\"", match: new RegExp(`${LOCALE}/projects/new$`) },
  // Most projects are not started from "Plan my project": "Add to project" on a
  // product page creates one where the visitor stands (2026-12-06), and the
  // project page is often never opened. So this step also counts a visit whose
  // requests show a project id the log had never seen (newProjectVisits), and
  // it is not a share of "Plan my project".
  { step: "Project started", match: new RegExp(`${LOCALE}/projects/(?!new(?:/|$))[^/]+`), after: "\"Plan my project\"" },
  // "Build this for me" (/order) is not a step any more: since 2026-12 it
  // redirects to "Plan my project", so its row could only ever say 0.
];

/**
 * How many visits reached each step, from real page opens only. With no real
 * opens to count, every row says "not measured" rather than a number that
 * would include background loading.
 */
const PROJECT_ID = new RegExp(`${LOCALE}/projects/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:/|$)`, "i");
// A project id first seen this soon after the log window starts may be an old
// project the log simply had not shown yet, so it is not called new.
export const NEW_PROJECT_SETTLE_MS = 86_400_000;

const STAFF_PAGE = new RegExp(`${LOCALE}/dashboard/.+`);

/**
 * The visits (day|visitor) that started a project: the first request of the
 * window that names a project id belongs to the visit that created it. When a
 * project is made, its page link is rendered and loaded at once (a background
 * load, f), even if the visitor never opens it. Robots (b) are left out, and
 * so are staff (a visit that opens a dashboard page): their project list
 * loads the links of old projects, and on 8 Dec 2026 four of those were
 * counted as started that day.
 *
 * `created` = the ids the database says were created in the window. Given,
 * only those count. Not given, the log guesses: a project that already existed
 * would have shown up earlier in the window.
 */
export function newProjectVisits(requests: AccessEntry[], created?: string[]): Set<string> {
  const out = new Set<string>();
  if (!requests.length) return out;
  let start = Infinity;
  for (const e of requests) if (e.t < start) start = e.t;
  const isNew = created ? new Set(created.map((id) => id.toLowerCase())) : null;
  const staff = new Set<string>();
  for (const e of requests) if (e.v && STAFF_PAGE.test(e.p)) staff.add(visitKey(e));
  const first = new Map<string, AccessEntry>();
  for (const e of [...requests].sort((a, b) => a.t - b.t)) {
    const m = PROJECT_ID.exec(e.p);
    if (!m) continue;
    const id = m[1].toLowerCase();
    if (!first.has(id)) first.set(id, e);
  }
  for (const [id, e] of first) {
    if (e.b === 1 || !e.v || e.s >= 400 || staff.has(visitKey(e))) continue;
    if (isNew ? !isNew.has(id) : e.t - start < NEW_PROJECT_SETTLE_MS) continue;
    out.add(visitKey(e));
  }
  return out;
}

export function whereTheyStop(opens: AccessEntry[], requests: AccessEntry[] = [], created?: string[]): Table {
  const visits = new Map<string, AccessEntry[]>();
  for (const e of opens) {
    if (!e.v) continue;
    const key = `${new Date(e.t).toISOString().slice(0, 10)}|${e.v}`;
    const list = visits.get(key) ?? [];
    list.push(e);
    visits.set(key, list);
  }
  const firstAt = (list: AccessEntry[], re: RegExp): number | null => {
    let at: number | null = null;
    for (const e of list) if (re.test(e.p) && (at === null || e.t < at)) at = e.t;
    return at;
  };
  const reached = new Map<string, number>();
  const started = newProjectVisits(requests, created);
  const counted = new Set<string>();
  for (const row of FUNNEL) {
    if (!row.match) continue;
    const before = row.after ? FUNNEL.find((f) => f.step === row.after)?.match : null;
    let n = 0;
    for (const [key, list] of visits) {
      const at = firstAt(list, row.match);
      if (at === null) continue;
      if (before) {
        const earlier = firstAt(list, before);
        if (earlier === null || earlier > at) continue;
      }
      n += 1;
      counted.add(`${row.step}|${key}`);
    }
    if (row.step === "Project started") {
      for (const key of started) if (!counted.has(`${row.step}|${key}`)) n += 1;
    }
    reached.set(row.step, n);
  }
  const measured = opens.length > 0;
  return {
    title: "Where people stop",
    columns: ["Step", "Visits", "Of the step before"],
    rows: FUNNEL.map((row) => {
      const n = reached.get(row.step);
      if (!measured || n === undefined) return [row.step, NOT_MEASURED, row.why && measured ? row.why : "—"];
      const whole = row.of ? reached.get(row.of) : undefined;
      return [row.step, int(n), whole ? pct(n, whole) : "—"];
    }),
    align: ["l", "r", "r"],
  };
}

// Anything on the public internet is swept all day by scanners asking for files
// a careless server would hand over: /.env, /.git/config, /wp-admin/install.php,
// /terraform.tfstate. Each one is a 404, which is the right answer, and none of
// them is a broken link. Counted together with real missing pages they bury
// them — on the first full day of this log, about 370 of 390.
const PROBE_PATTERNS: RegExp[] = [
  // A hidden file or folder anywhere in the path. /.well-known/ is a real,
  // standard location, so it is not one.
  /\/\.(?!well-known\/)/,
  // A repository under any name (/www.git/config), and the repo's own notes.
  /\.git(?:\/|$)/i,
  /\.md$/i,
  // File types this site never serves outside /_next/: server scripts, config,
  // dumps, archives, and loose scripts or data files.
  /\.(?:php\d?|aspx?|jspx?|cgi|env|sql|bak|old|save|swp|zip|tar|t?gz|rar|7z|ya?ml|toml|ini|conf|config|log|lock|tfstate|tfvars|properties|py|rb|sh|json|js|css|map|webmanifest)$/i,
  // Other products' admin and debug pages.
  /(?:^|\/)(?:wp-[a-z]+|wordpress|phpmyadmin|pma|adminer|cgi-bin|actuator|graphql|telescope|_ignition|swagger[^/]*|vendor|node_modules|storage\/logs|debug|server-status|theme|static\/sspanel|reconx-[0-9a-f]+|phpinfo|info|_profiler|_environment|__\w+__)(?:\/|$)/i,
  // API guesses that are not ours: every real endpoint here is /api/<area>/…
  /^\/api\/(?:env|config|v\d+)(?:\/|$)/i,
  // A bare /_next, and the health pages of other frameworks.
  /^\/_next\/?$/,
  /^(?:\/[a-z]{2})?\/health\/?$/i,
];

/** A request for a file or page only a scanner would ask this site for. */
export function isProbe(path: string): boolean {
  return PROBE_PATTERNS.some((re) => re.test(path));
}

export function parseAccessLog(text: string): AccessEntry[] {
  const out: AccessEntry[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const raw = JSON.parse(trimmed) as Partial<AccessEntry>;
      if (typeof raw.t !== "number" || typeof raw.p !== "string") continue;
      out.push({
        t: raw.t,
        p: raw.p,
        s: typeof raw.s === "number" ? raw.s : 0,
        d: typeof raw.d === "number" ? raw.d : 0,
        v: typeof raw.v === "string" ? raw.v : "",
        b: raw.b === 1 ? 1 : 0,
        c: typeof raw.c === "string" ? raw.c : "",
        r: typeof raw.r === "string" ? raw.r : "",
        // Absent on every line written before 2026-12, which is how an old
        // line is recognised: it reads exactly as it always did.
        ...(raw.o === 1 ? { o: 1 as const } : raw.f === 1 ? { f: 1 as const } : raw.n === 1 ? { n: 1 as const } : {}),
      });
    } catch {
      // A half-written last line is normal: the server appends as it serves.
    }
  }
  return out;
}

export function buildTraffic(input: TrafficInput): Section {
  const now = input.now ?? Date.now();
  const days = input.windowDays;
  const from = now - days * 86_400_000;
  const half = now - (days / 2) * 86_400_000;

  const inWindow = flagBurstVisits(flagGhostVisits(flagFastVisits(input.entries.filter((e) => e.t >= from))));
  // A "page shown" report is not a request the server answered: it is kept out
  // of everything about answers, errors, speed and crawlers.
  const all = inWindow.filter((e) => !e.o);
  const { views, exactFrom, automated } = countedViews(inWindow);
  const opens = views.filter((e) => e.o === 1);
  const inexact = views.length - opens.length;
  // Pages the server actually sent to a person: what speed is measured on.
  const served = all.filter((e) => isPageView(e) && !e.f);
  const { exactSince, caveat, titled } = howMeasured(exactFrom, inexact);
  const bots = all.filter((e) => e.b === 1);

  // Unique visitors can only be counted inside a day (the hash salt changes at
  // midnight), so the headline is the sum of per-day uniques.
  const perDay = new Map<string, Set<string>>();
  for (const e of views) {
    if (!e.v) continue;
    const key = new Date(e.t).toISOString().slice(0, 10);
    const set = perDay.get(key) ?? new Set<string>();
    set.add(e.v);
    perDay.set(key, set);
  }
  const visitorDays = [...perDay.values()].reduce((s, set) => s + set.size, 0);

  // Second half against first half of the window, so the delta means something
  // even on a log that only started a few days ago.
  const recentViews = views.filter((e) => e.t >= half).length;
  const earlierViews = views.filter((e) => e.t < half).length;

  const errors = all.filter((e) => e.s >= 500);
  // A missing page is only worth reading about when a person or a link of ours
  // could have asked for it; scanner probes are counted, then set aside.
  const missing = all.filter((e) => e.s === 404);
  const probes = missing.filter((e) => isProbe(e.p));
  const notFound = missing.filter((e) => !isProbe(e.p));
  const slow = served.filter((e) => e.d > 1000);

  const durations = served.map((e) => e.d).filter((d) => d > 0).sort((a, b) => a - b);
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : null;

  // One visit = one visitor key on one day; the first page they opened is the
  // landing page, and a key with a single view bounced.
  const byVisitor = new Map<string, AccessEntry[]>();
  for (const e of views) {
    if (!e.v) continue;
    const key = `${new Date(e.t).toISOString().slice(0, 10)}|${e.v}`;
    const list = byVisitor.get(key) ?? [];
    list.push(e);
    byVisitor.set(key, list);
  }
  const visits = [...byVisitor.values()];
  const bounced = visits.filter((list) => list.length === 1).length;
  const landing = tally(
    visits.map((list) => [...list].sort((a, b) => a.t - b.t)[0]),
    (e) => e.p,
  ).slice(0, 12);
  const exits = tally(
    visits.map((list) => [...list].sort((a, b) => b.t - a.t)[0]),
    (e) => e.p,
  ).slice(0, 12);

  const tiles = [
    {
      label: "Page views",
      value: int(views.length),
      delta: delta(recentViews, earlierViews),
      tone: toneUp(recentViews, earlierViews),
      hint: `last ${Math.min(days, input.daysOnFile)} days on file; ${caveat}`,
    },
    { label: "Visitors", value: int(visitorDays), hint: `counted fresh each day; ${caveat}` },
    { label: "Visits", value: int(visits.length), hint: "one visitor, one day" },
    {
      label: "Pages a visit",
      value: visits.length ? (Math.round((views.length / visits.length) * 10) / 10).toFixed(1) : "—",
      hint: caveat,
    },
    {
      label: "Left after one page",
      value: visits.length ? pct(bounced, visits.length) : "—",
      tone: visits.length && bounced / visits.length > 0.7 ? ("warn" as const) : ("flat" as const),
      hint: caveat,
    },
    { label: "Crawlers", value: int(bots.length), hint: "requests, not people" },
    {
      label: "Server errors",
      value: int(errors.length),
      tone: errors.length ? ("bad" as const) : ("good" as const),
      hint: "status 500 and up",
    },
    {
      label: "Not found",
      value: int(notFound.length),
      tone: notFound.length > views.length * 0.05 ? ("warn" as const) : ("flat" as const),
      hint: probes.length ? `${int(probes.length)} scanner probes left out` : "status 404",
    },
    {
      label: "Median page time",
      value: median === null ? "—" : `${median} ms`,
      hint: `${int(slow.length)} over a second`,
    },
  ];

  // One row per day that has anything, newest first, saying how it was counted.
  const dayOf = (e: AccessEntry) => new Date(e.t).toISOString().slice(0, 10);
  const howCounted: Table = {
    title: "How each day was counted",
    columns: ["Day", "Page views", "Visitors", "Counted as"],
    rows: lastDays(days, now)
      .reverse()
      .map((key) => {
        const dayAll = inWindow.filter((e) => dayOf(e) === key);
        const dayViews = views.filter((e) => dayOf(e) === key);
        return { key, dayAll, dayViews };
      })
      .filter((d) => d.dayAll.length)
      .map((d) => [d.key, int(d.dayViews.length), int(perDay.get(d.key)?.size ?? 0), measuredHow(d.dayAll, d.dayViews)]),
    align: ["l", "r", "r", "l"],
    empty: "Nothing in the log yet.",
  };

  const tables: Table[] = [
    whereTheyStop(opens, all, input.projectsCreated),
    howCounted,
    {
      title: "Most opened pages",
      columns: ["Route", "Views", "Visitors"],
      rows: tally(views, (e) => e.p)
        .slice(0, 20)
        .map(([path, n]) => [path, int(n), int(new Set(views.filter((e) => e.p === path).map((e) => e.v)).size)]),
      align: ["l", "r", "r"],
      empty: "Nothing in the log yet.",
    },
    {
      title: titled("Where they arrive"),
      columns: ["Landing page", "Visits"],
      rows: landing.map(([path, n]) => [path, int(n)]),
      align: ["l", "r"],
      empty: "Nothing in the log yet.",
    },
    {
      title: titled("Where they leave"),
      columns: ["Last page", "Visits"],
      rows: exits.map(([path, n]) => [path, int(n)]),
      align: ["l", "r"],
      empty: "Nothing in the log yet.",
    },
    {
      title: "Who sent them",
      columns: ["Referrer", "Views"],
      // The referrer travels with the page the server sent, not with the
      // browser's "page shown" report (which is sent without one).
      rows: tally(served, (e) => e.r || "direct")
        .slice(0, 12)
        .map(([host, n]) => [host, int(n)]),
      align: ["l", "r"],
      empty: "No referrers recorded.",
    },
    breakdown("Countries", tally(views, (e) => e.c || "unknown").slice(0, 12), ["Country", "Views"]),
    breakdown("Answers", tally(all, (e) => String(e.s)), ["Status", "Requests"]),
    {
      title: "Slowest routes",
      columns: ["Route", "Median ms", "Views"],
      rows: medianByRoute(served).slice(0, 12).map((r) => [r.path, int(r.median), int(r.count)]),
      align: ["l", "r", "r"],
      empty: "Nothing in the log yet.",
    },
    {
      title: "Broken links asked for",
      columns: ["Route", "Times"],
      rows: tally(notFound, (e) => e.p).slice(0, 12).map(([path, n]) => [path, int(n)]),
      align: ["l", "r"],
      empty: "No 404s.",
    },
  ];

  const notes = trafficNotes({
    requests: all.length,
    daysOnFile: input.daysOnFile,
    days,
    errors: errors.length,
    notFound: notFound.length,
    probes: probes.length,
    slow: slow.length,
    bots: bots.length,
    visits: visits.length,
    bounced,
    exactSince,
    inexact,
    automated,
  });

  return {
    key: "traffic",
    title: "Traffic",
    symbol: "chart.line.uptrend.xyaxis",
    blurb: "Who reaches the site, which pages they open, what the server answered.",
    tiles,
    series: [
      { title: titled("Page views a day"), kind: "bar", points: daily(views.map((e) => ({ at: new Date(e.t).toISOString() })), days, now) },
      {
        title: titled("Visitors a day"),
        kind: "line",
        points: lastDays(days, now).map((key) => ({ x: key, y: perDay.get(key)?.size ?? 0 })),
      },
      { title: "Errors a day", kind: "bar", points: daily(all.filter((e) => e.s >= 500).map((e) => ({ at: new Date(e.t).toISOString() })), days, now) },
    ],
    tables,
    notes,
  };
}

function medianByRoute(views: AccessEntry[]): { path: string; median: number; count: number }[] {
  const groups = new Map<string, number[]>();
  for (const e of views) {
    if (!e.d) continue;
    const list = groups.get(e.p) ?? [];
    list.push(e.d);
    groups.set(e.p, list);
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length >= 3)
    .map(([path, list]) => {
      const sorted = [...list].sort((a, b) => a - b);
      return { path, median: Math.round(sorted[Math.floor(sorted.length / 2)]), count: list.length };
    })
    .sort((a, b) => b.median - a.median);
}

/** What stands out, in plain words. Split out to keep buildTraffic simple. */
function trafficNotes(n: {
  requests: number;
  daysOnFile: number;
  days: number;
  errors: number;
  notFound: number;
  probes: number;
  slow: number;
  bots: number;
  visits: number;
  bounced: number;
  exactSince: string | null;
  inexact: number;
  automated: number;
}): string[] {
  if (!n.requests) return ["The access log is empty. It starts filling the moment the site serves its next request."];
  const notes: string[] = [];
  if (n.daysOnFile < n.days) notes.push(`The log covers ${n.daysOnFile} day${n.daysOnFile === 1 ? "" : "s"} so far, not the full ${n.days}.`);
  if (n.exactSince === null)
    notes.push(
      "Page views, visitors, pages a visit and \"left after one page\" include pages the site loaded in the background before anyone clicked. Read them as upper limits, not exact counts.",
    );
  else if (n.inexact)
    notes.push(
      `Real page opens are counted from ${n.exactSince}. The days before it include background loading, so they are upper limits and cannot be compared with the days after.`,
    );
  if (n.automated)
    notes.push(
      `${n.automated} visit${n.automated === 1 ? "" : "s"} opened ${ROBOT_MIN_PAGES} or more pages at under ${ROBOT_MEDIAN_GAP_MS / 1000} seconds a page. ${n.automated === 1 ? "It looks" : "They look"} automated and ${n.automated === 1 ? "is" : "are"} left out of page views and visitors.`,
    );
  if (n.errors) notes.push(`${n.errors} request${n.errors === 1 ? "" : "s"} ended in a server error.`);
  if (n.notFound) notes.push(`${n.notFound} request${n.notFound === 1 ? "" : "s"} hit a page that does not exist.`);
  if (n.probes)
    notes.push(
      `${n.probes} more ${n.probes === 1 ? "was a scanner" : "were scanners"} looking for files such as /.env. All were refused, and none is a broken link.`,
    );
  if (n.slow) notes.push(`${n.slow} page view${n.slow === 1 ? "" : "s"} took over a second to answer.`);
  if (n.bots > n.requests / 2) notes.push("More than half of all requests were crawlers, not people.");
  if (n.visits && n.bounced / n.visits > 0.7) notes.push(`${pct(n.bounced, n.visits)} of visits were a single page.`);
  if (!notes.length) notes.push("Traffic looks healthy: nothing failing, nothing slow.");
  return notes;
}
