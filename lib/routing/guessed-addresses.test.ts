import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { GUESSED_ADDRESSES, guessedAddressRedirects } from "./guessed-addresses.mjs";

const page = (route: string) => `app/[locale]/${route}/page.tsx`;

describe("guessed addresses", () => {
  it("covers the 404s seen in the access log", () => {
    const from = GUESSED_ADDRESSES.map(([f]) => f);
    for (const seen of ["register", "login", "auth/login", "auth/register", "password/reset", "signup", "contact-us"]) {
      expect(from).toContain(seen);
    }
  });

  it.each(GUESSED_ADDRESSES.map(([f, t]) => [f, t]))("/%s lands on the real page /%s", (from, to) => {
    expect(existsSync(page(to))).toBe(true);
    // A redirect must never hide a page we really have.
    expect(existsSync(page(from))).toBe(false);
  });

  it("redirects both locales permanently and keeps the locale", () => {
    const login = guessedAddressRedirects().find((r) => r.source.endsWith("/login"));
    expect(login).toEqual({ source: "/:locale(en|ar)/login", destination: "/:locale/sign-in", permanent: true });
  });

  it("is wired into next.config.mjs", () => {
    expect(readFileSync("next.config.mjs", "utf8")).toContain("...guessedAddressRedirects()");
  });

  it("leaves careers and jobs as not found", () => {
    const from = GUESSED_ADDRESSES.map(([f]) => f);
    expect(from).not.toContain("careers");
    expect(from).not.toContain("jobs");
  });
});
