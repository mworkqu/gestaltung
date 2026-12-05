// First-party access log for the self-hosted site (Mac mini behind the
// Cloudflare Tunnel). Imported by server.mjs; plain JavaScript because that
// file is run by node directly, with no build step.
//
// WHY AT ALL. GA4 is the only traffic measurement the site has, and it is
// consent-gated and lives in Google's dashboard: a visitor who declines
// cookies is invisible, and nothing of it can reach our own dashboard. Every
// request already passes through this process, so one line per request here is
// complete by construction and costs a string append.
//
// WHAT IS WRITTEN. Path (query string dropped), status, duration, the country
// Cloudflare reported, the referrer's HOST only, a crawler flag, and a visitor
// key. Nothing else: no IP address, no query string, no cookie, no account id,
// no user agent text.
//
// THREE ONE-LETTER MARKS, each written only when it is 1 (so a line from before
// 2026-12 simply has none of them and still reads):
//   f  a background load. The site's own router fetches the pages a visitor
//      MIGHT click next (measured 2026-12-02: opening the home page and
//      touching nothing sent 8 such requests). Nobody saw those pages.
//   n  an in-app move: the visitor clicked a link and the router asked for the
//      page's data instead of a whole document.
//   o  a page was really shown. Some real clicks send NO page request, because
//      the page was already loaded in the background, so the browser tells us
//      with one tiny POST to /api/open/<the page's path> (components/
//      page-opened.tsx). It is written here as a line whose path is the page,
//      not the signal. It carries what every other line carries and nothing
//      more: no cookie is sent with it, it has no query string and no body.
//
// THE VISITOR KEY is sha256(ip + user-agent + salt) cut to 12 characters, where
// the salt is random and replaced every day. Within one day the same browser
// gets the same key, so pages-per-visit can be counted; across days the keys
// are unrelatable, because the salt that made yesterday's is gone. That is a
// deliberate ceiling on what this file can ever be used for: it cannot follow
// one person over time, even by us, even later.
//
// FAILURE. Logging must never affect serving: every call is wrapped, a write
// error is counted and dropped, and a full disk or a missing directory just
// turns logging off.

import { createHash, randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

/** Keep this many days of log files; older ones are deleted. */
const KEEP_DAYS = 45;
/** Flush at most this often, so a busy minute is one write, not a thousand. */
const FLUSH_MS = 2000;
/** Hard cap on the buffer, in case of a burst between flushes. */
const MAX_BUFFER = 2000;

const BOT = /bot|crawl|spider|slurp|bingpreview|headless|curl|wget|python-requests|facebookexternalhit|preview|monitor|pingdom|uptime|lighthouse|gpt|claude|anthropic|perplexity|ccbot/i;

/** The path prefix of the "page opened" signal; the rest of the path is the page. */
export const OPEN_PREFIX = "/api/open";

/**
 * What kind of request this is, from the headers the browser sent.
 * MUST be called when the request arrives: Next deletes `rsc` and
 * `next-router-prefetch` from `req.headers` while it handles the request, so by
 * the time the response closes they are gone (measured 2026-12-02 on 15.5.28).
 */
export function requestKind(headers = {}) {
  const purpose = `${headers["purpose"] ?? ""} ${headers["sec-purpose"] ?? ""} ${headers["x-purpose"] ?? ""} ${headers["x-moz"] ?? ""}`;
  const background =
    headers["next-router-prefetch"] !== undefined ||
    headers["next-router-segment-prefetch"] !== undefined ||
    headers["x-middleware-prefetch"] !== undefined ||
    /prefetch|prerender|preview/i.test(purpose);
  return { f: background ? 1 : 0, n: !background && headers["rsc"] !== undefined ? 1 : 0 };
}

/**
 * "A page was shown": only when the route accepted the signal (204), so a
 * malformed or cross-site one is an ordinary line and counts nothing.
 */
function isAcceptedOpen(req, res, path) {
  return req.method === "POST" && path.startsWith(`${OPEN_PREFIX}/`) && res.statusCode === 204;
}

/** At most one mark per line, and none at all on an ordinary page load. */
function mark(entry, opened, kind) {
  if (opened) entry.o = 1;
  else if (kind.f) entry.f = 1;
  else if (kind.n) entry.n = 1;
}

/** `2026-11-23` in Asia/Qatar, so a log day is a day in the shop's own clock. */
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Qatar",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function createAccessLog(options = {}) {
  const dir = options.dir ?? process.env.SITE_ACCESS_LOG_DIR ?? "";
  const disabled = !dir || process.env.SITE_ACCESS_LOG === "off";

  let stream = null;
  let streamDay = "";
  let salt = randomBytes(16).toString("hex");
  let saltDay = "";
  let buffer = [];
  let timer = null;
  let dropped = 0;

  if (!disabled) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      return { record: () => {}, close: async () => {}, enabled: false };
    }
  }

  function today() {
    return dayFormat.format(new Date());
  }

  function visitorKey(ip, agent, day) {
    if (day !== saltDay) {
      // A new day: a new salt, and yesterday's is gone for good.
      salt = randomBytes(16).toString("hex");
      saltDay = day;
    }
    if (!ip && !agent) return "";
    return createHash("sha256").update(`${ip}\n${agent}\n${salt}`).digest("hex").slice(0, 12);
  }

  function openFor(day) {
    if (stream && streamDay === day) return stream;
    if (stream) stream.end();
    stream = createWriteStream(join(dir, `access-${day}.log`), { flags: "a" });
    stream.on("error", () => {
      dropped += 1;
      stream = null;
      streamDay = "";
    });
    streamDay = day;
    prune(day);
    return stream;
  }

  function prune(day) {
    try {
      const cutoff = new Date(`${day}T00:00:00Z`).getTime() - KEEP_DAYS * 86_400_000;
      for (const name of readdirSync(dir)) {
        const m = /^access-(\d{4}-\d{2}-\d{2})\.log$/.exec(name);
        if (!m) continue;
        if (new Date(`${m[1]}T00:00:00Z`).getTime() < cutoff) unlinkSync(join(dir, name));
      }
    } catch {
      // Pruning is housekeeping; a failure must not stop logging.
    }
  }

  function flush() {
    timer = null;
    if (!buffer.length) return;
    const lines = buffer.join("");
    buffer = [];
    try {
      const out = openFor(today());
      if (out) out.write(lines);
    } catch {
      dropped += 1;
    }
  }

  function schedule() {
    if (timer || disabled) return;
    timer = setTimeout(flush, FLUSH_MS);
    // Never hold the process open for a log flush.
    if (typeof timer.unref === "function") timer.unref();
  }

  /**
   * Call once per finished request.
   * `req` and `res` are the plain node objects; `startedAt` is a Date.now().
   * `kind` is requestKind(req.headers) taken when the request ARRIVED; without
   * it the headers are read now, which misses what Next has removed since.
   * `robot` is true when the speed limit (services/rate-limit.mjs) caught this
   * visitor: the line is then marked as a crawler's whatever its user agent says.
   */
  function record(req, res, startedAt, kind, robot = false) {
    if (disabled) return;
    try {
      const rawUrl = req.url ?? "/";
      const q = rawUrl.indexOf("?");
      // The query string can carry a search term, an email in a callback or a
      // token: it is cut here and never written.
      let path = (q === -1 ? rawUrl : rawUrl.slice(0, q)).slice(0, 200);

      const headers = req.headers ?? {};
      const agent = String(headers["user-agent"] ?? "");
      const ip = String(headers["cf-connecting-ip"] ?? headers["x-forwarded-for"] ?? "").split(",")[0].trim();
      const country = String(headers["cf-ipcountry"] ?? "").slice(0, 2).toUpperCase();

      let referrerHost = "";
      const referrer = String(headers["referer"] ?? headers["referrer"] ?? "");
      if (referrer) {
        try {
          referrerHost = new URL(referrer).host.slice(0, 80);
        } catch {
          referrerHost = "";
        }
      }

      const opened = isAcceptedOpen(req, res, path);
      if (opened) path = path.slice(OPEN_PREFIX.length);

      const day = today();
      const entry = {
        t: Date.now(),
        p: path,
        s: res.statusCode ?? 0,
        d: Math.max(0, Date.now() - startedAt),
        v: visitorKey(ip, agent, day),
        b: robot || BOT.test(agent) || !agent ? 1 : 0,
        c: country === "XX" ? "" : country,
        r: referrerHost,
      };
      mark(entry, opened, kind ?? requestKind(headers));

      if (buffer.length >= MAX_BUFFER) {
        dropped += 1;
        return;
      }
      buffer.push(`${JSON.stringify(entry)}\n`);
      schedule();
    } catch {
      dropped += 1;
    }
  }

  async function close() {
    if (timer) clearTimeout(timer);
    flush();
    await new Promise((resolve) => {
      if (!stream) return resolve();
      stream.end(resolve);
    });
  }

  return {
    record,
    close,
    enabled: !disabled,
    get droppedCount() {
      return dropped;
    },
  };
}
