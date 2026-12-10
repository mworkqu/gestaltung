import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The redesign's strings (messages/redesign/{en,ar}/<file>.json, namespace "R")
// must exist in both languages with the same keys, and i18n/request.ts must
// load every file.
const DIR = path.join(__dirname, "..", "..", "messages", "redesign");
const files = (loc: string) => fs.readdirSync(path.join(DIR, loc)).filter((f) => f.endsWith(".json")).sort();
const keys = (o: unknown, pre = ""): string[] =>
  o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => keys(v, pre ? `${pre}.${k}` : k)) : [pre];

describe("redesign messages", () => {
  it("has the same files in English and Arabic, all loaded by i18n/request.ts", () => {
    expect(files("ar")).toEqual(files("en"));
    const request = fs.readFileSync(path.join(__dirname, "..", "..", "i18n", "request.ts"), "utf8");
    for (const f of files("en")) expect(request, f).toContain(`"${f.slice(0, -5)}"`);
  });

  it.each(files("en"))("%s has the same keys in both languages", (f) => {
    const en = JSON.parse(fs.readFileSync(path.join(DIR, "en", f), "utf8"));
    const ar = JSON.parse(fs.readFileSync(path.join(DIR, "ar", f), "utf8"));
    expect(keys(ar).sort()).toEqual(keys(en).sort());
  });
});
