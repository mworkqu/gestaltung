import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { acceptOpenSignal, OPEN_SIGNAL_PREFIX, openSignalMode, openSignalUrl, reportablePath } from "@/lib/analytics/page-open";
import { parseAccessLog } from "@/lib/mobile/sections/traffic";
import { createAccessLog, OPEN_PREFIX, requestKind } from "../../services/access-log.mjs";

describe("page-opened signal", () => {
  it("counts every visitor by default (owner decision 2026-12-02), and only a known word changes that", () => {
    expect(openSignalMode(undefined)).toBe("all");
    expect(openSignalMode("yes")).toBe("all");
    expect(openSignalMode("off")).toBe("off");
    expect(openSignalMode("consent")).toBe("consent");
  });

  it("puts the page's path in the URL and nothing else", () => {
    expect(openSignalUrl("/en/store/cart")).toBe("/api/open/en/store/cart");
    expect(openSignalUrl("/ar")).toBe("/api/open/ar");
  });

  it("never reports a query string, an API route, a file path trick or an over-long path", () => {
    expect(reportablePath("/en/store?q=someone@example.com")).toBeNull();
    expect(reportablePath("/en/store#top")).toBeNull();
    expect(reportablePath("/api/mobile/report")).toBeNull();
    expect(reportablePath("/en/../secret")).toBeNull();
    expect(reportablePath("//evil.example")).toBeNull();
    expect(reportablePath(`/en/${"a".repeat(300)}`)).toBeNull();
    expect(reportablePath("")).toBeNull();
    expect(reportablePath(null)).toBeNull();
  });

  it("refuses a signal another site made the browser send", () => {
    expect(acceptOpenSignal(["en", "store"], "same-origin")).toBe(true);
    expect(acceptOpenSignal(["en", "store"], null)).toBe(true);
    expect(acceptOpenSignal(["en", "store"], "cross-site")).toBe(false);
    expect(acceptOpenSignal(["api", "admin"], "same-origin")).toBe(false);
  });

  it("uses the same prefix as the log writer", () => {
    expect(OPEN_SIGNAL_PREFIX).toBe(OPEN_PREFIX);
  });
});

describe("request kind", () => {
  it("marks the router's background loads", () => {
    expect(requestKind({ "next-router-prefetch": "1", rsc: "1" })).toEqual({ f: 1, n: 0 });
    expect(requestKind({ "sec-purpose": "prefetch;prerender" })).toEqual({ f: 1, n: 0 });
    expect(requestKind({ purpose: "prefetch" })).toEqual({ f: 1, n: 0 });
  });

  it("marks a click the router fetched, and leaves a whole page load unmarked", () => {
    expect(requestKind({ rsc: "1" })).toEqual({ f: 0, n: 1 });
    expect(requestKind({ "sec-fetch-dest": "document" })).toEqual({ f: 0, n: 0 });
    expect(requestKind()).toEqual({ f: 0, n: 0 });
  });
});

describe("access log writer", () => {
  const agent = "Mozilla/5.0 (Macintosh) Safari/605";
  const req = (method: string, url: string, headers: Record<string, string> = {}) => ({
    method,
    url,
    headers: { "user-agent": agent, "cf-connecting-ip": "203.0.113.9", "cf-ipcountry": "QA", ...headers },
  });

  async function written(run: (log: ReturnType<typeof createAccessLog>) => void) {
    const dir = mkdtempSync(join(tmpdir(), "access-log-"));
    const log = createAccessLog({ dir });
    run(log);
    await log.close();
    const file = readdirSync(dir)[0];
    return file ? readFileSync(join(dir, file), "utf8") : "";
  }

  it("writes a background load with f, using the headers as they ARRIVED", async () => {
    const text = await written((log) => {
      const request = req("GET", "/en/store?_rsc=abc", { "next-router-prefetch": "1", rsc: "1" });
      const kind = requestKind(request.headers);
      // Next removes these while it works; the mark must survive that.
      delete (request.headers as Record<string, string>)["next-router-prefetch"];
      delete (request.headers as Record<string, string>).rsc;
      log.record(request, { statusCode: 200 }, Date.now(), kind);
    });
    const [entry] = parseAccessLog(text);
    expect(entry.p).toBe("/en/store");
    expect(entry.f).toBe(1);
    expect(entry.o).toBeUndefined();
  });

  it("writes an accepted signal as the page itself, marked o, with no new kind of data", async () => {
    const text = await written((log) => {
      log.record(req("POST", "/api/open/en/store/cart"), { statusCode: 204 }, Date.now(), requestKind({}));
      log.record(req("GET", "/en/store/cart"), { statusCode: 200 }, Date.now(), requestKind({}));
    });
    const lines = text.trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines[0]).toMatchObject({ p: "/en/store/cart", s: 204, o: 1, b: 0, c: "QA" });
    // Exactly the fields every line has, plus the mark; the same visitor key as the page load.
    expect(Object.keys(lines[0]).sort()).toEqual(["b", "c", "d", "o", "p", "r", "s", "t", "v"]);
    expect(Object.keys(lines[1]).sort()).toEqual(["b", "c", "d", "p", "r", "s", "t", "v"]);
    expect(lines[0].v).toBe(lines[1].v);
    expect(text).not.toContain("203.0.113.9");
    expect(text).not.toContain("Mozilla");
  });

  it("does not count a refused signal or a GET to the same address", async () => {
    const text = await written((log) => {
      log.record(req("POST", "/api/open/api/admin"), { statusCode: 400 }, Date.now());
      log.record(req("GET", "/api/open/en"), { statusCode: 405 }, Date.now());
    });
    expect(parseAccessLog(text).some((e) => e.o === 1)).toBe(false);
  });
});
