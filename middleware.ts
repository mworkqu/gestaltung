import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";

import { routing } from "./i18n/routing";
import { updateSession } from "./lib/supabase/middleware";
import { hasSupabaseAuthCookie } from "./lib/supabase/auth-cookie";
import { ccRoute, type CcRouteDecision } from "./lib/cad-champions/cc-routing";
import { ccSignInHref, isCcIndexable, isCcProtected } from "./lib/cad-champions/auth/paths";
import { CC_LOCALE_COOKIE, parseCcPath } from "./lib/cad-champions/routes";
import { applyCcSecurityHeaders } from "./lib/cad-champions/security-headers";
import { hostRoute, originOfSite, siteOfHost, splitLocale, type HostDecision, type SiteKind } from "./lib/hosts/site";

// "/" or any path without a locale prefix: the full next-intl routing, which
// reads the NEXT_LOCALE cookie (and Accept-Language) to pick the locale and
// redirects (a redirect is never cached as a page anyway).
const handleRootRouting = createMiddleware(routing);
const LOCALE_PREFIX = new RegExp(`^/(${routing.locales.join("|")})(/|$)`);
// Every locale-prefixed page: the locale is in the URL, so the middleware never
// writes NEXT_LOCALE (Phase G: keeps public responses free of Set-Cookie, i.e.
// cacheable). The language switcher still remembers the choice: next-intl's
// client navigation (i18n/navigation.ts, routing.localeCookie on) writes the
// cookie in the browser when the visitor switches.
const handleI18nRouting = createMiddleware({ ...routing, localeCookie: false });

// ── CAD Champions (Prompt 1) ────────────────────────────────────────────────
// Handles ONLY /cad-champions… and the internal /{en|ar}/cad-champions… form
// (lib/cad-champions/cc-routing.ts decides); every other path returns "none"
// and runs through the site code below exactly as before. next-intl never sees
// a CC path (it would redirect /cad-champions to /en/cad-champions).
// noindex on every CC response except the public pages isCcIndexable() lists
// (landing, help, policies).
const CC_ROBOTS = "noindex, nofollow";

async function handleCc(request: NextRequest, cc: Exclude<CcRouteDecision, { kind: "none" }>): Promise<NextResponse> {
  const rest = parseCcPath(request.nextUrl.pathname)?.rest ?? "/";
  if (cc.kind === "redirect") {
    const res = NextResponse.redirect(new URL(cc.to, request.url), cc.status);
    res.headers.set("X-Robots-Tag", CC_ROBOTS);
    applyCcSecurityHeaders(res.headers);
    // 307 depends on the visitor's cc_locale cookie: never cache it.
    if (cc.status === 307) res.headers.set("Cache-Control", "private, no-store");
    return res;
  }
  // Prompt 2 Step F: a protected CC page (lib/cad-champions/auth/paths.ts)
  // without any Supabase auth cookie goes straight to sign-in, returning here
  // afterwards. Only a fast pre-check: the page itself verifies the session and
  // the role server-side (requireCcUser / requireCcStaff).
  if (isCcProtected(rest) && !hasSupabaseAuthCookie(request.cookies.getAll().map((c) => c.name))) {
    const target = ccSignInHref(cc.locale, request.nextUrl.pathname + request.nextUrl.search);
    const res = NextResponse.redirect(new URL(target, request.url), 307);
    res.headers.set("X-Robots-Tag", CC_ROBOTS);
    applyCcSecurityHeaders(res.headers);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }

  // Public /cad-champions/{locale}/rest -> internal /{locale}/cad-champions/rest,
  // with next-intl's locale header (X-NEXT-INTL-LOCALE), then the usual
  // Supabase session refresh on that response.
  const headers = new Headers(request.headers);
  headers.set("X-NEXT-INTL-LOCALE", cc.locale);
  const res = NextResponse.rewrite(new URL(cc.to, request.url), { request: { headers } });
  if (!isCcIndexable(rest)) res.headers.set("X-Robots-Tag", CC_ROBOTS);
  // Prompt 12 Step A: CC-only security headers (lib/cad-champions/security-headers.ts);
  // only the public shared-result page may be framed.
  applyCcSecurityHeaders(res.headers, rest);
  return updateSession(request, res);
}

// ── One site per job (lib/hosts/site.ts) ────────────────────────────────────
// The Host header says which of the three sites this is. request.url cannot:
// server.mjs pins Next to the public origin, so it always reads as the apex.
// Staff pages answer 404 on the public site; a staff address serves only its
// own pages and sends everything else to where it lives.
const STAFF_ROBOTS = "noindex, nofollow";

// nextUrl has already percent-encoded quotes and angle brackets; this covers the rest.
const htmlAttr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function handleHost(
  request: NextRequest,
  site: SiteKind,
  host: string | null,
  decision: Exclude<HostDecision, { kind: "pass" }>,
): NextResponse {
  const { pathname, search } = request.nextUrl;
  if (decision.kind === "redirect") {
    const target = `${originOfSite(decision.site, host)}${decision.path}${search}`;
    // A staff address sending someone to the public site cannot use a redirect:
    // Next rewrites a Location on its own origin (the public one, server.mjs)
    // into a relative path, which would land back on the staff address and loop.
    // A Refresh header carries the full address untouched; the link is the
    // fallback for a client that ignores it.
    const toPublic = decision.site === "main" && site !== "main";
    const res = toPublic
      ? new NextResponse(`<!doctype html><meta charset="utf-8"><title>Gestaltung360</title><a href="${htmlAttr(target)}">Gestaltung360</a>`, {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8", Refresh: `0; url=${target}` },
        })
      : NextResponse.redirect(target, 307);
    res.headers.set("Cache-Control", "private, no-store");
    if (site !== "main") res.headers.set("X-Robots-Tag", STAFF_ROBOTS);
    return res;
  }
  // 404 through the locale catch-all (app/[locale]/[...rest]), so the visitor
  // gets the branded not-found page and a real 404 status.
  const locale = splitLocale(pathname).locale ?? routing.defaultLocale;
  const headers = new Headers(request.headers);
  headers.set("X-NEXT-INTL-LOCALE", locale);
  return NextResponse.rewrite(new URL(`/${locale}/not-on-this-site`, request.url), { request: { headers } });
}

export default async function middleware(request: NextRequest) {
  // -1) Which site is this, and may it serve this path at all?
  const host = request.headers.get("host");
  const site = siteOfHost(host);
  const decision = hostRoute(site, request.nextUrl.pathname);
  // The public site hides its staff pages only once the staff addresses exist
  // (DNS + tunnel) and STAFF_SITES=on is set; until then it serves them as it
  // always has, so switching the code on can never lock the staff out.
  const enforce = site !== "main" || process.env.STAFF_SITES === "on";
  if (decision.kind !== "pass" && enforce) return handleHost(request, site, host, decision);

  // 0) CAD Champions: its own branch, before anything of the site runs.
  const cc = ccRoute(
    request.nextUrl.pathname,
    request.nextUrl.search,
    request.cookies.get(CC_LOCALE_COOKIE)?.value,
  );
  if (cc.kind !== "none") return handleCc(request, cc);

  // 1) Run next-intl first so /[locale] routing + the EN/AR switcher decide the
  //    response (redirects, rewrites) exactly as before.
  const isLocalePrefixed = LOCALE_PREFIX.test(request.nextUrl.pathname);
  const intl = isLocalePrefixed ? handleI18nRouting(request) : handleRootRouting(request);

  // 2) Refresh the Supabase session (only when the request has an auth cookie),
  //    writing rotated auth cookies onto that same response. Order matters:
  //    intl owns the response, auth augments it.
  const res = await updateSession(request, intl);
  // Staff addresses are never indexed.
  if (site !== "main") res.headers.set("X-Robots-Tag", STAFF_ROBOTS);
  return res;
}

export const config = {
  // Skipped: api, Next internals, anything with a dot (files such as
  // /favicon.ico, /icon.svg, /manifest.webmanifest, /robots.txt) and the
  // generated metadata routes that have no extension (/apple-icon, /icon): those
  // must not be locale-redirected to /en/apple-icon.
  matcher: ["/((?!api|_next|_vercel|icon$|icon/|apple-icon$|apple-icon/|.*\\..*).*)"],
};
