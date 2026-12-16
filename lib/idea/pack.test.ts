import { describe, expect, it } from "vitest";

import { buildPack, packLines, type CatalogueItem } from "./pack";

const CAT: CatalogueItem[] = [
  { sku: "SEN-SOIL-01", name: "Capacitive soil sensor", category: "sensors", unit_price: 12.5, stock_status: "in_stock" },
  { sku: "MCU-C3", name: "Small controller board", category: "boards", unit_price: 30, stock_status: "in_stock" },
];

describe("buildPack", () => {
  it("prices store parts from the catalogue, not from Claude", () => {
    const p = buildPack(
      {
        summary: "Soil stick",
        store_parts: [{ sku: "sen-soil-01", qty: 30, unit_qar: 1, why: "sensing" }, { sku: "NOPE", qty: 1 }],
        buy_elsewhere: [{ name: "Wood cap", qty: 30, est_unit_qar: 4 }],
        hours: { design: 6, build: 10, assembly_test: 8, software: 4 },
        ask_on_whatsapp: ["How many pots?"],
      },
      CAT,
    );
    expect(p.store_parts[0]).toMatchObject({ sku: "SEN-SOIL-01", qty: 30, unit_qar: 12.5, line_qar: 375 });
    expect(p.unknown_skus).toEqual(["NOPE"]);
    expect(p.totals).toEqual({ store_qar: 375, elsewhere_qar: 120, parts_qar: 495 });
    expect(p.hours.total).toBe(28);
    expect(packLines(p).join(" ")).toContain("495 QAR");
  });
  it("survives junk", () => {
    const p = buildPack({ store_parts: "x", hours: null }, CAT);
    expect(p.store_parts).toEqual([]);
    expect(p.totals.parts_qar).toBe(0);
  });
});
