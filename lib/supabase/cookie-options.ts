import type { CookieOptionsWithName } from "@supabase/ssr";

import { STAFF_COOKIE_NAME, siteOfHost, staffCookieDomain } from "../hosts/site";

// Cookie attributes for the Supabase auth cookies (audit WEB-04). Every
// Supabase client (browser, server, middleware) must pass the SAME options,
// otherwise the chunked sb-*-auth-token cookies get diverging attributes.
//
// Only `secure` is set: in production the cookies never travel over plain
// HTTP. path "/", sameSite "lax" and the 400-day maxAge stay the library
// defaults. httpOnly cannot be turned on: the browser client reads the session
// from document.cookie.
//
// The default reads process.env.NODE_ENV literally so Next inlines it into the
// browser bundle too (a bare process.env object is empty in the browser).
export function supabaseCookieOptions(nodeEnv: string | undefined = process.env.NODE_ENV): CookieOptionsWithName {
  return { secure: nodeEnv === "production" };
}

/**
 * The options for the site a request is on (lib/hosts/site.ts). The public site
 * gets exactly supabaseCookieOptions(): its host-only cookie is unchanged. The
 * two staff addresses share one session, kept in a cookie of its own name on
 * the parent domain, so signing in on the dashboard also opens inventory.
 */
export function supabaseCookieOptionsForHost(
  host: string | null | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): CookieOptionsWithName {
  const base = supabaseCookieOptions(nodeEnv);
  if (siteOfHost(host) === "main") return base;
  const domain = staffCookieDomain(host);
  return { ...base, name: STAFF_COOKIE_NAME, ...(domain ? { domain } : {}) };
}
