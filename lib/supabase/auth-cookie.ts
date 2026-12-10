import { STAFF_COOKIE_NAME, type SiteKind } from "../hosts/site";

// The staff addresses keep their session in a cookie of its own name on the
// parent domain (lib/hosts/site.ts), so the browser also sends it to the public
// site. Each site looks only at its own: the public site ignores the staff
// cookie (a staff member browsing it stays an ordinary, cacheable visitor) and
// a staff address looks for nothing else.
function isSessionCookie(name: string, site: SiteKind): boolean {
  const staff = name.startsWith(STAFF_COOKIE_NAME);
  if (site !== "main") return staff;
  return !staff && name.startsWith("sb-") && name.includes("-auth-token");
}

/**
 * Does the request carry a Supabase auth cookie (`sb-<ref>-auth-token`, also
 * chunked as `.0`, `.1`, … and the PKCE `-code-verifier`)? Without one there is
 * no session to refresh, so the middleware skips Supabase entirely.
 */
export function hasSupabaseAuthCookie(names: readonly string[], site: SiteKind = "main"): boolean {
  return names.some((n) => isSessionCookie(n, site));
}

/** The auth-token cookies on a request, chunks included — what to clear when the session is dead. */
export function supabaseAuthCookieNames(names: readonly string[], site: SiteKind = "main"): string[] {
  return names.filter((n) => isSessionCookie(n, site));
}
