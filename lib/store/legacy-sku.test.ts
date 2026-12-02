import { describe, expect, it } from "vitest";

import { legacySkuTarget, legacyTargetPath } from "@/lib/store/legacy-sku";
import { isStoreCategory } from "@/lib/store/store-categories";

// Every GR- code that answered "not found" between 2026-11-23 and 2026-12-02.
const ASKED_FOR = [3, 4, 6, 7, 8, 10, 11, 12, 14, 19, 25, 27, 29, 30, 31, 32, 34, 37, 38, 40, 42, 43, 44, 51, 52, 54, 56, 57, 58, 59, 67, 71, 77, 79, 80, 81, 83, 84, 88, 93, 97, 99, 100, 101, 102, 103, 104, 106, 108, 109, 110, 113, 114, 116, 118, 120];
const code = (n: number) => `GR-${String(n).padStart(3, "0")}`;

describe("old GR- product links", () => {
  it("sends every code that was asked for somewhere real", () => {
    expect(ASKED_FOR).toHaveLength(56);
    for (const n of ASKED_FOR) {
      const target = legacySkuTarget(code(n));
      expect(target, code(n)).not.toBeNull();
      expect(legacyTargetPath(target!), code(n)).toMatch(/^\/store(\/|$)/);
    }
  });

  it("goes to the same product only where the old name is on file and the item is on sale", () => {
    expect(legacySkuTarget("GR-008")).toMatchObject({ kind: "product", sku: "VLT-12179016286310" });
    expect(legacySkuTarget("GR-010")).toMatchObject({ kind: "product", sku: "VLT-12339538559078" });
    expect(legacySkuTarget("GR-012")).toMatchObject({ kind: "product", sku: "VLT-12177957290086" });
    expect(legacySkuTarget("GR-030")).toMatchObject({ kind: "product", sku: "VLT-12176546791526" });
  });

  it("treats GR-031 to GR-120 as repeats of GR-021 to GR-030", () => {
    for (const n of [24, 34, 44, 104, 114]) expect(legacySkuTarget(code(n))).toEqual({ kind: "search", q: "1N4148" });
    expect(legacySkuTarget("GR-038")).toEqual(legacySkuTarget("GR-028"));
    expect(legacySkuTarget("GR-120")).toEqual(legacySkuTarget("GR-030"));
  });

  it("falls back to the store front when the old product's name is lost", () => {
    expect(legacySkuTarget("GR-003")).toEqual({ kind: "store" }); // tempered glass: nothing like it on sale
    expect(legacySkuTarget("GR-006")).toEqual({ kind: "store" });
    expect(legacySkuTarget("GR-027")).toEqual({ kind: "store" });
    expect(legacyTargetPath({ kind: "store" })).toBe("/store");
  });

  it("leaves every other SKU alone", () => {
    for (const sku of ["VLT-12176546791526", "DK-1N4148FSCTND", "GR-000", "GR-121", "GR-12a", "GR-", "XGR-010", "GR-0100"]) {
      expect(legacySkuTarget(sku), sku).toBeNull();
    }
    expect(legacySkuTarget("gr-010")).not.toBeNull();
  });

  it("builds a safe path, and names only real store categories", () => {
    expect(legacyTargetPath({ kind: "search", q: "AA battery holder" })).toBe("/store/search?q=AA%20battery%20holder");
    expect(legacyTargetPath({ kind: "category", category: "Chips and ICs" })).toBe("/store/search?category=Chips%20and%20ICs");
    for (let n = 1; n <= 120; n += 1) {
      const t = legacySkuTarget(code(n))!;
      if (t.kind === "category") expect(isStoreCategory(t.category)).toBe(true);
      if (t.kind === "product") expect(isStoreCategory(t.fallback)).toBe(true);
    }
  });
});
