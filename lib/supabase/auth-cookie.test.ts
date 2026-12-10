import { describe, expect, it } from "vitest";

import { hasSupabaseAuthCookie, supabaseAuthCookieNames } from "./auth-cookie";

describe("hasSupabaseAuthCookie", () => {
  it("sees the session cookie, its chunks and the PKCE verifier", () => {
    expect(hasSupabaseAuthCookie(["sb-jgwuafubtmpaonsznfyw-auth-token"])).toBe(true);
    expect(hasSupabaseAuthCookie(["NEXT_LOCALE", "sb-abc-auth-token.0", "sb-abc-auth-token.1"])).toBe(true);
    expect(hasSupabaseAuthCookie(["sb-abc-auth-token-code-verifier"])).toBe(true);
  });

  it("ignores everything else", () => {
    expect(hasSupabaseAuthCookie([])).toBe(false);
    expect(hasSupabaseAuthCookie(["NEXT_LOCALE", "gestaltung_consent", "_ga", "auth-token"])).toBe(false);
  });
});

describe("one session cookie per site (lib/hosts/site.ts)", () => {
  const staff = ["sb-staff-auth-token.0", "sb-staff-auth-token.1"];
  const customer = ["sb-abc-auth-token"];

  it("the public site ignores the staff cookie", () => {
    expect(hasSupabaseAuthCookie(staff)).toBe(false);
    expect(hasSupabaseAuthCookie([...staff, ...customer])).toBe(true);
    expect(supabaseAuthCookieNames([...staff, ...customer])).toEqual(customer);
  });

  it("a staff address looks only at the staff cookie", () => {
    expect(hasSupabaseAuthCookie(customer, "dashboard")).toBe(false);
    expect(hasSupabaseAuthCookie(staff, "inventory")).toBe(true);
    expect(supabaseAuthCookieNames([...staff, ...customer, "sb-staff-auth-token-code-verifier"], "dashboard")).toEqual([
      ...staff,
      "sb-staff-auth-token-code-verifier",
    ]);
  });
});
