import { describe, expect, it } from "vitest";

import { createRateLimit, isPagePath, MAX_PAGES } from "../../services/rate-limit.mjs";
import { flagFastVisits, FAST_MAX_PAGES, type AccessEntry } from "@/lib/mobile/sections/traffic";

describe("the page speed limit", () => {
  it("lets a person through and stops a visitor over the limit", () => {
    const limit = createRateLimit();
    let now = 1_000_000;
    for (let i = 0; i < MAX_PAGES; i += 1) {
      expect(limit.check({ address: "1.2.3.4", path: `/en/store/P-${i}`, now }).limited).toBe(false);
      now += 300;
    }
    const over = limit.check({ address: "1.2.3.4", path: "/en/store/P-x", now });
    expect(over).toMatchObject({ limited: true, robot: true });
    expect(over.retryAfter).toBeGreaterThan(0);
    // Someone else is not affected.
    expect(limit.check({ address: "5.6.7.8", path: "/en", now }).limited).toBe(false);
  });

  it("opens again after the block, and still marks the address as a robot", () => {
    const limit = createRateLimit({ max: 2, windowMs: 1000, blockMs: 5000 });
    for (let i = 0; i < 3; i += 1) limit.check({ address: "a", path: "/en", now: 10 + i });
    expect(limit.check({ address: "a", path: "/en", now: 2000 }).limited).toBe(true);
    const later = limit.check({ address: "a", path: "/en", now: 6000 });
    expect(later).toMatchObject({ limited: false, robot: true });
  });

  it("does not count files, API calls or background loads, and never limits the Mac itself", () => {
    const limit = createRateLimit({ max: 2 });
    for (let i = 0; i < 50; i += 1) {
      expect(limit.check({ address: "a", path: "/_next/static/x.js", now: i }).limited).toBe(false);
      expect(limit.check({ address: "a", path: "/api/open/en", now: i }).limited).toBe(false);
      expect(limit.check({ address: "a", path: "/en/store", background: true, now: i }).limited).toBe(false);
      expect(limit.check({ address: "", path: "/en/store", now: i }).limited).toBe(false);
    }
    expect(isPagePath("/en/store/VLT-1")).toBe(true);
    expect(isPagePath("/robots.txt")).toBe(false);
  });

  it("serves files to a blocked address but not pages", () => {
    const limit = createRateLimit({ max: 1, windowMs: 1000, blockMs: 5000 });
    limit.check({ address: "a", path: "/en", now: 1 });
    limit.check({ address: "a", path: "/en", now: 2 });
    expect(limit.check({ address: "a", path: "/favicon.ico", now: 3 }).limited).toBe(false);
    expect(limit.check({ address: "a", path: "/en/store", now: 3 }).limited).toBe(true);
  });
});

describe("fast visits in the access log", () => {
  const line = (t: number, v: string, p = "/en/store/P"): AccessEntry => ({ t, p, s: 200, d: 5, v, b: 0, c: "NL", r: "" });
  const day = Date.UTC(2026, 11, 5);

  it("marks every line of a visit that asked for too many pages in a minute", () => {
    const robot = Array.from({ length: FAST_MAX_PAGES + 5 }, (_, i) => line(day + i * 300, "robot"));
    const person = Array.from({ length: 12 }, (_, i) => line(day + i * 20_000, "person"));
    const out = flagFastVisits([...robot, ...person]);
    expect(out.filter((e) => e.v === "robot").every((e) => e.b === 1)).toBe(true);
    expect(out.filter((e) => e.v === "person").every((e) => e.b === 0)).toBe(true);
  });

  it("leaves a long, slow visit alone", () => {
    const slow = Array.from({ length: 200 }, (_, i) => line(day + i * 5000, "reader"));
    expect(flagFastVisits(slow).some((e) => e.b === 1)).toBe(false);
  });
});
