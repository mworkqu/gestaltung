import { describe, expect, it } from "vitest";

import { supabaseCookieOptions, supabaseCookieOptionsForHost } from "@/lib/supabase/cookie-options";

describe("supabaseCookieOptions (WEB-04)", () => {
  it("marks the auth cookies Secure in production", () => {
    expect(supabaseCookieOptions("production")).toEqual({ secure: true });
  });

  it("leaves them non-Secure in development and tests (http://localhost)", () => {
    expect(supabaseCookieOptions("development")).toEqual({ secure: false });
    expect(supabaseCookieOptions("test")).toEqual({ secure: false });
    expect(supabaseCookieOptions(undefined)).toEqual({ secure: false });
  });

  it("does not override the library defaults for sameSite, path, httpOnly or maxAge", () => {
    const o = supabaseCookieOptions("production");
    for (const k of ["sameSite", "path", "httpOnly", "maxAge", "name", "domain"]) expect(o).not.toHaveProperty(k);
  });

  it("reads NODE_ENV from process.env by default", () => {
    expect(supabaseCookieOptions().secure).toBe(process.env.NODE_ENV === "production");
  });
});

describe("supabaseCookieOptionsForHost (one site per job)", () => {
  it("leaves the public site's cookie exactly as it was", () => {
    expect(supabaseCookieOptionsForHost("gestaltung360.com", "production")).toEqual({ secure: true });
    expect(supabaseCookieOptionsForHost(null, "production")).toEqual({ secure: true });
    expect(supabaseCookieOptionsForHost("localhost:3000", "development")).toEqual({ secure: false });
  });

  it("gives both staff addresses one shared cookie on the parent domain", () => {
    const shared = { secure: true, name: "sb-staff-auth-token", domain: ".gestaltung360.com" };
    expect(supabaseCookieOptionsForHost("dashboard.gestaltung360.com", "production")).toEqual(shared);
    expect(supabaseCookieOptionsForHost("inventory.gestaltung360.com", "production")).toEqual(shared);
  });

  it("keeps the staff cookie host-only on a local development host", () => {
    expect(supabaseCookieOptionsForHost("dashboard.localhost:3100", "development")).toEqual({
      secure: false,
      name: "sb-staff-auth-token",
    });
  });
});
