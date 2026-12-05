// Self-hosting entry point (Mac mini behind a Cloudflare Tunnel). Replaces
// `next start -H 127.0.0.1 -p 3000`; only needed while we self-host — nothing
// on Vercel uses this file.
//
// WHY. Next builds the absolute URL of every request once, in
// next-server.js `attachRequestMeta()`:
//
//   const initUrl = this.fetchHostname && this.port
//     ? `${protocol}://${this.fetchHostname}:${this.port}${req.url}`
//     : this.nextConfig.experimental.trustHostHeader
//       ? `https://${req.headers.host || "localhost"}${req.url}`
//       : req.url;
//
// and the URL middleware sees the same way (next-server.js, runMiddleware:
// `${initProtocol}://${this.fetchHostname || "localhost"}:${this.port}...`).
// That origin is what `request.url` / `request.nextUrl.origin` carry, and it
// feeds middleware.ts, the Supabase auth callback and the YouTube
// `redirect_uri` we hand to Google.
//
// `next start -H 127.0.0.1 -p 3000` therefore makes every one of those read
// http://localhost:3000: start-server passes the bind address straight through
// as the NextServer `hostname`, and `fetchHostname` is derived from it.
// `experimental.trustHostHeader` does NOT help in a self-hosted server: the
// render server is created with `hostname: opts.hostname || "localhost"`
// (next/dist/server/lib/render-server.js) and `port: this.options.port || 3000`
// (next/dist/server/next.js), so `fetchHostname && this.port` is always true
// and the first branch always wins. Verified on 15.5.28 — the flag is also not
// in this version's config schema and only warns.
//
// SO: bind the socket ourselves (loopback only — the tunnel is the only way in,
// and that must not change) and tell Next the PUBLIC origin instead of the bind
// address. fetchHostname/port then describe where visitors actually are, which
// is what every URL Next builds should say. The `Host` header is still read
// where it has to be: the www -> apex redirect in next.config.mjs matches on the
// real Host header (resolve-routes reads it directly), so www keeps 308ing.
//
// x-forwarded-proto is pinned to the SITE_ORIGIN scheme because that protocol
// is what decides http/https in the two snippets above; the tunnel terminates
// TLS, so the public scheme is https no matter what reaches this socket. With
// scheme and port agreeing (https + 443) WHATWG URL drops the port, so the
// origin comes out as exactly https://gestaltung360.com.
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import next from "next";

// Where to listen: loopback only. SITE_HOST is an escape hatch, not an invite
// to bind 0.0.0.0 — nothing but cloudflared should be able to reach this.
const HOST = process.env.SITE_HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 3000);

// The origin visitors use. Must match lib/seo.ts SITE_URL.
const SITE_ORIGIN = new URL(process.env.SITE_ORIGIN ?? "https://gestaltung360.com");
const PUBLIC_PROTO = SITE_ORIGIN.protocol === "https:" ? "https" : "http";
const PUBLIC_PORT = Number(SITE_ORIGIN.port || (PUBLIC_PROTO === "https" ? 443 : 80));

// First-party access log (services/access-log.mjs): one line per request, no
// IP and no query string, so the dashboard can report traffic without GA4.
// Optional on purpose — if the module or the folder is missing, the site serves
// exactly as it did before and nothing is recorded. The default folder is the
// same one SITE_ACCESS_LOG_DIR names for the Next process that READS the log.
const ACCESS_LOG_DIR =
  process.env.SITE_ACCESS_LOG_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "logs", "access");
let accessLog = { record() {}, close: async () => {} };
let requestKind = () => undefined;
try {
  const mod = await import("./services/access-log.mjs");
  accessLog = mod.createAccessLog({ dir: ACCESS_LOG_DIR });
  if (typeof mod.requestKind === "function") requestKind = mod.requestKind;
} catch {
  // No access-log module in this build: serve without recording.
}

// Speed limit for visitors that open pages faster than a person can
// (services/rate-limit.mjs). Optional like the access log: without the module
// the site serves everyone, exactly as before.
let rateLimit = { check: () => ({ limited: false, robot: false, retryAfter: 0 }) };
try {
  const mod = await import("./services/rate-limit.mjs");
  if (process.env.SITE_RATE_LIMIT !== "off") rateLimit = mod.createRateLimit();
} catch {
  // No rate-limit module in this build: serve without a limit.
}

// Next's own default for `next start` (there: --keepAliveTimeout).
const KEEP_ALIVE_TIMEOUT = 5000;

const app = next({
  dev: false,
  dir: dirname(fileURLToPath(import.meta.url)),
  // NOT the bind address: the public origin Next should build request URLs from.
  hostname: SITE_ORIGIN.hostname,
  port: PUBLIC_PORT,
});

// The arrivals AI (lib/mobile/arrivals-ai-server.ts) runs on this same Mac and
// takes a lot of its memory, so it only works while nobody is using the site.
// This is how it knows: the time of the last request that was a person (or the
// owner's dashboard) rather than the staff app's own calls or a crawler.
const CRAWLER = /bot|crawl|spider|slurp|monitor|uptime|headless|preview|curl|wget/i;
function isSiteUse(req) {
  if ((req.url ?? "").startsWith("/api/mobile/")) return false;
  return !CRAWLER.test(req.headers["user-agent"] ?? "bot");
}

async function main() {
  await app.prepare();
  const handler = app.getRequestHandler();

  const server = createServer((req, res) => {
    req.headers["x-forwarded-proto"] = PUBLIC_PROTO;
    // "close" fires once the response is done either way, so a dropped
    // connection is recorded with the status it got.
    const startedAt = Date.now();
    if (isSiteUse(req)) globalThis.__gestaltungLastSiteUse = startedAt;
    // Read now, not at "close": Next removes the router's headers from
    // req.headers while it works, and they are what tells a background load
    // from a real click.
    const kind = requestKind(req.headers);
    // Only cloudflared sets cf-connecting-ip, so a request without it is this
    // Mac talking to itself (health check, warm-up) and is never limited.
    const rawUrl = req.url ?? "/";
    const q = rawUrl.indexOf("?");
    // A browser with a session cookie (signed in, or a guest who started a
    // project) is a person using the site, and a classroom shares one address:
    // neither is limited. Scrapers do not carry the cookie.
    const hasSession = /(?:^|;\s*)sb-[^=]*-auth-token/.test(String(req.headers["cookie"] ?? ""));
    const pace = rateLimit.check({
      address: hasSession ? "" : String(req.headers["cf-connecting-ip"] ?? "").trim(),
      path: q === -1 ? rawUrl : rawUrl.slice(0, q),
      background: kind?.f === 1,
    });
    res.on("close", () => accessLog.record(req, res, startedAt, kind, pace.robot));
    if (pace.limited) {
      res.writeHead(429, {
        "content-type": "text/plain; charset=utf-8",
        "retry-after": String(pace.retryAfter),
        "cache-control": "no-store",
      });
      res.end("Too many pages too quickly. Please wait a few minutes and try again.\n");
      return;
    }
    return handler(req, res);
  });
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT;

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, HOST, () => {
      server.off("error", reject);
      resolve();
    });
  });

  // From here on a socket-level error must not take the process down: launchd
  // would restart us and every in-flight request would be dropped with it.
  server.on("error", (err) => console.error("[server] http error", err));

  console.error(
    `[server] ready on http://${HOST}:${PORT} serving ${SITE_ORIGIN.origin}` +
      (accessLog.enabled ? ` (access log in ${ACCESS_LOG_DIR})` : " (no access log)"),
  );

  const shutdown = (signal) => {
    console.error(`[server] ${signal} received, closing`);
    server.close(() => {
      accessLog.close().finally(() => process.exit(0));
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

// Exit non-zero so launchd's KeepAlive restarts us.
main().catch((err) => {
  console.error("[server] failed to start", err);
  process.exit(1);
});
