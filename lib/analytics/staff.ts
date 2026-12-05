// Who counts as staff for Analytics (review 2026-12-05).
//
// A handful of staff browsing the dashboard and the store looked like the
// site's busiest customers. Their hits are now tagged `traffic_type: internal`
// (lib/analytics/consent.ts gaConfig), which the property's "Internal Traffic"
// filter matches. Pure rules only; components/analytics/use-traffic-kind.ts
// does the reading.

/** unknown = not decided yet: the tag must wait, or its first page_view goes out untagged. */
export type TrafficKind = "unknown" | "internal" | "external";

/** Every staff account has the super_admin role (owner decision); nobody else is staff. */
export function isStaffRole(role: unknown): boolean {
  return role === "super_admin";
}

/**
 * The visitor's kind from what the browser knows.
 * - auth not read yet: unknown.
 * - nobody, or a guest (anonymous) session: external, with no lookup at all.
 * - a signed-in account: unknown until its role arrived (`role === undefined`),
 *   then internal for staff and external for everyone else. A failed lookup
 *   arrives as `null` and counts as external: a customer must never lose
 *   their analytics, or be tagged as staff, over a network error.
 */
export function trafficKind(input: {
  authReady: boolean;
  user: { id: string; is_anonymous?: boolean } | null;
  role: string | null | undefined;
}): TrafficKind {
  if (!input.authReady) return "unknown";
  if (!input.user || input.user.is_anonymous === true) return "external";
  if (input.role === undefined) return "unknown";
  return isStaffRole(input.role) ? "internal" : "external";
}

/** sessionStorage key: the role last read for one account, so later pages do not ask again. */
export const ROLE_CACHE_KEY = "gestaltung:ga-role";

export function serializeRole(userId: string, role: string | null): string {
  return `${userId}:${role ?? ""}`;
}

/** The cached role for THIS account, or undefined (nothing cached, or another account's). */
export function parseCachedRole(raw: string | null | undefined, userId: string): string | null | undefined {
  if (!raw || !userId) return undefined;
  const i = raw.indexOf(":");
  if (i < 0 || raw.slice(0, i) !== userId) return undefined;
  return raw.slice(i + 1) || null;
}
