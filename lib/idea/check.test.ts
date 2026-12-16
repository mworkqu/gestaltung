import { describe, expect, it } from "vitest";

import { bannedWords, checkIdeaHtml, extractHtml, extractJson, REQUIRED_IDS } from "./check";
import { validPage } from "./test-page";

const has = (html: string, re: RegExp) => checkIdeaHtml(html).some((p) => re.test(p));

describe("checkIdeaHtml", () => {
  it("accepts a valid page", () => {
    const html = validPage();
    expect(new TextEncoder().encode(html).length).toBeGreaterThan(20 * 1024);
    expect(checkIdeaHtml(html)).toEqual([]);
  });

  it.each([
    ["3D printed", "<p>The case is 3D printed.</p>"],
    ["Arduino", "<p>Runs on an Arduino board.</p>"],
    ["PLA as a word", "<p>Made of PLA today.</p>"],
  ])("catches a banned word in text: %s", (_n, body) => {
    expect(has(validPage({ extraBody: body }), /Banned words/)).toBe(true);
  });

  it("catches a banned word inside a JS string label", () => {
    const html = validPage({ extraScript: `const label = "Laser cutter part";` });
    expect(has(html, /Banned words.*laser/i)).toBe(true);
  });

  it("does not trip ABS or PLA on Math.abs or 'place'", () => {
    const html = validPage({ extraBody: "<p>Find a place for it.</p>", extraScript: "const y = Math.abs(-1);" });
    expect(bannedWords(html)).toEqual([]);
    expect(checkIdeaHtml(html)).toEqual([]);
  });

  it("catches Arabic banned words", () => {
    expect(has(validPage({ extraBody: "<p>الطابعة تعمل</p>" }), /طابعة/)).toBe(true);
  });

  it("rejects forms, fetch, foreign scripts, foreign urls, prices, small files, missing ids", () => {
    expect(has(validPage({ extraBody: "<form></form>" }), /<form>/)).toBe(true);
    expect(has(validPage({ extraScript: "fetch('/x')" }), /fetch\(/)).toBe(true);
    expect(has(validPage({ head: '<script src="https://evil.example.com/a.js"></script>' }), /Script source not allowed/)).toBe(true);
    expect(has(validPage({ extraBody: '<img src="https://evil.example.com/a.png">' }), /Link or address not allowed/)).toBe(true);
    expect(has(validPage({ extraBody: "<p>Only 1200 QAR</p>" }), /price/)).toBe(true);
    expect(has(validPage({ pad: false }), /too small/)).toBe(true);
    const missing = validPage().replace(`id="${REQUIRED_IDS[2]}"`, 'id="zzz"');
    expect(has(missing, new RegExp(`id="${REQUIRED_IDS[2]}"`))).toBe(true);
  });
});

describe("extractHtml", () => {
  it("pulls the document out of a fence with words around it", () => {
    const out = extractHtml("Here you go:\n```html\n<!DOCTYPE html><html><body>x</body></html>\n```\nEnjoy.");
    expect(out).toBe("<!DOCTYPE html><html><body>x</body></html>");
  });
  it("returns null without a doctype", () => {
    expect(extractHtml("no page here")).toBeNull();
  });
});

describe("extractJson", () => {
  it("reads a fenced block", () => {
    expect(extractJson('text\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });
  it("reads JSON after leading prose", () => {
    expect(extractJson('Sure! {"pass": true, "problems": []}')).toEqual({ pass: true, problems: [] });
    expect(extractJson("Here: [1,2,3]")).toEqual([1, 2, 3]);
  });
  it("returns null for no JSON", () => {
    expect(extractJson("nothing")).toBeNull();
  });

  it("allows the Google Fonts preconnect links (bare origins, no trailing slash)", () => {
    const head = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>';
    expect(checkIdeaHtml(validPage({ head }))).toEqual([]);
  });

  it("requires the wheel to stay with the page when OrbitControls is used", () => {
    const trapped = validPage({ extraScript: "const c = new OrbitControls(camera, el);" });
    expect(checkIdeaHtml(trapped).join(" ")).toContain("enableZoom");
    const ok = validPage({ extraScript: "const c = new OrbitControls(camera, el); c.enableZoom = false;" });
    expect(checkIdeaHtml(ok)).toEqual([]);
  });
});
