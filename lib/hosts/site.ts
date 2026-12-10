// One site per job (owner, 9 Dec 2026). One codebase, three addresses:
//
//   gestaltung360.com            clients and visitors (public pages, shop, account)
//   dashboard.gestaltung360.com  staff: leads, quotes, customers, orders, settings
//   inventory.gestaltung360.com  staff: stock, restock, suppliers, shop items
//
// The address decides which part of the app a request may reach. Paths are NOT
// renamed: a staff page keeps its /{locale}/dashboard/... path on its own host,
// so the ~330 existing links and redirects keep working. This file is pure (no
// next/*, no env) so the middleware, the Supabase clients and the tests share it.

export type SiteKind = "main" | "dashboard" | "inventory";

const STAFF_LABELS = { dashboard: "dashboard.", inventory: "inventory." } as const;
const LOCALES = ["en", "ar"] as const;

function hostname(host: string | null | undefined): string {
  return (host ?? "").trim().toLowerCase();
}

/** Which site a Host header names. Anything that is not a staff address is the public site. */
export function siteOfHost(host: string | null | undefined): SiteKind {
  const h = hostname(host);
  if (h.startsWith(STAFF_LABELS.dashboard)) return "dashboard";
  if (h.startsWith(STAFF_LABELS.inventory)) return "inventory";
  return "main";
}

/** The public site's host (port kept) for any of the three: "dashboard.x.com:3000" -> "x.com:3000". */
export function mainHost(host: string | null | undefined): string {
  const h = hostname(host);
  const site = siteOfHost(h);
  return site === "main" ? h : h.slice(STAFF_LABELS[site].length);
}

/** The host of `site`, given the host of the current request. */
export function hostOfSite(site: SiteKind, currentHost: string | null | undefined): string {
  const base = mainHost(currentHost);
  return site === "main" ? base : `${STAFF_LABELS[site]}${base}`;
}

function isLocalHost(host: string): boolean {
  const name = host.replace(/:\d+$/, "");
  return name === "localhost" || name.endsWith(".localhost") || name.endsWith(".test") || /^[\d.]+$/.test(name) || name.startsWith("[");
}

/** Absolute origin of `site`. Local development hosts are plain http; everything else is https. */
export function originOfSite(site: SiteKind, currentHost: string | null | undefined): string {
  const host = hostOfSite(site, currentHost);
  return `${isLocalHost(host) ? "http" : "https"}://${host}`;
}

// ── Staff sign-in cookie ────────────────────────────────────────────────────
// The two staff addresses share one sign-in. A cookie cannot be limited to two
// sibling subdomains, so it is set on the parent domain under its OWN name.
// The public site keeps its unchanged host-only cookie and never reads this
// one, so no customer or guest session is touched by the split.

/** Storage/cookie name of the staff session. Starts with "sb-" and holds "-auth-token" like the default. */
export const STAFF_COOKIE_NAME = "sb-staff-auth-token";

/**
 * Parent domain for the staff cookie (".gestaltung360.com"), or undefined on a
 * local development host, where browsers refuse a Domain attribute: there the
 * cookie stays host-only and each staff address signs in by itself.
 */
export function staffCookieDomain(host: string | null | undefined): string | undefined {
  const base = mainHost(host);
  if (!base || isLocalHost(base)) return undefined;
  return `.${base.replace(/:\d+$/, "")}`;
}

// ── Which path belongs to which site ────────────────────────────────────────

export type PathArea =
  /** /dashboard exactly: staff home on the staff host, the customer's account page on the public site. */
  | "home"
  | "dashboard"
  | "inventory"
  /** Sign-in and password pages: needed on every site. */
  | "auth"
  | "public";

const AUTH_PATHS = ["/sign-in", "/forgot-password", "/reset-password", "/confirm-email"] as const;

// Under /dashboard/store everything is stock and catalogue work EXCEPT these,
// which are order handling, marketing and content, so they stay on the dashboard.
const STORE_ON_DASHBOARD = ["orders", "discounts", "occasions", "schools", "youtube"] as const;

/** Splits "/ar/dashboard/x" into { locale: "ar", bare: "/dashboard/x" }; no prefix gives locale null. */
export function splitLocale(pathname: string): { locale: (typeof LOCALES)[number] | null; bare: string } {
  const locale = LOCALES.find((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`)) ?? null;
  const rest = locale ? pathname.slice(locale.length + 1) : pathname;
  return { locale, bare: rest.replace(/\/+$/, "") || "/" };
}

function under(bare: string, prefix: string): boolean {
  return bare === prefix || bare.startsWith(`${prefix}/`);
}

export function areaOfPath(bare: string): PathArea {
  if (bare === "/dashboard") return "home";
  if (under(bare, "/dashboard/store")) {
    const first = bare.split("/")[3] ?? "";
    return (STORE_ON_DASHBOARD as readonly string[]).includes(first) ? "dashboard" : "inventory";
  }
  if (under(bare, "/dashboard")) return "dashboard";
  if (AUTH_PATHS.some((p) => under(bare, p))) return "auth";
  return "public";
}

export type HostDecision =
  | { kind: "pass" }
  /** Answer 404: the page exists, but not on this address. */
  | { kind: "notFound" }
  /** Go to `path` (locale prefix kept) on `site`, which may be the current one. */
  | { kind: "redirect"; site: SiteKind; path: string };

const STAFF_HOME: Record<Exclude<SiteKind, "main">, string> = {
  dashboard: "/dashboard",
  inventory: "/dashboard/store",
};

/**
 * What a request for `pathname` on `site` gets.
 *
 * Public site: staff pages do not exist (404). /dashboard itself stays, it is
 * the customer's account page (the page sends a staff member on to the staff
 * address). Staff sites: only their own pages and the sign-in pages; the other
 * staff site's pages and all public pages redirect to where they live, so every
 * existing link still lands in the right place.
 */
export function hostRoute(site: SiteKind, pathname: string): HostDecision {
  const { locale, bare } = splitLocale(pathname);
  const withLocale = (p: string) => (locale ? `/${locale}${p}` : p);
  const area = areaOfPath(bare);

  if (site === "main") {
    return area === "dashboard" || area === "inventory" ? { kind: "notFound" } : { kind: "pass" };
  }

  if (bare === "/") return { kind: "redirect", site, path: withLocale(STAFF_HOME[site]) };
  if (area === "auth") return { kind: "pass" };
  if (area === "public") return { kind: "redirect", site: "main", path: pathname };

  if (site === "dashboard") {
    return area === "inventory" ? { kind: "redirect", site: "inventory", path: pathname } : { kind: "pass" };
  }
  // inventory
  return area === "inventory" ? { kind: "pass" } : { kind: "redirect", site: "dashboard", path: pathname };
}
