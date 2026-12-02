// Where an old GR-… product link goes now.
//
// GR-001 … GR-120 were the placeholder products of the first catalogue (the
// owner's sheet, ten of them repeated about ten times each). The 2026-09-29
// store cleanup deleted them, and unpublished the twelve that old orders still
// point at. Their links are still asked for: 92 "not found" answers between
// 2026-11-23 and 2026-12-02, one of them a person arriving from Google.
//
// WHY THE MERGE REDIRECT DOES NOT COVER THEM. part_merged_redirect_sku() (0030)
// follows parts.merged_into. These rows were never merged into anything: most
// no longer exist and the rest have merged_into = null. Measured 2026-12-02: it
// answered null for all 56 codes asked for. So the mapping has to live here.
//
// HOW SURE EACH TARGET IS.
//  - "product": the old product's name is on file (the twelve kept rows, and
//    the names old order lines still carry) AND the same item is on sale now.
//  - "search" / "category": the name is on file but no single product is
//    plainly the same one, so the visitor gets the matching shelf.
//  - GR-031 … GR-120 repeat GR-021 … GR-030 (migration 0030 records the diode
//    as GR-024, GR-034 … GR-114 and the battery holder as GR-028 / GR-038), so
//    a code there goes where its GR-02x twin goes.
//  - anything else (the name is lost) goes to the store's front page.
//
// Pure: no database, no next/*. The page checks that a product target is still
// published before it sends anyone there.

import type { StoreCategory } from "@/lib/store/store-categories";

export type LegacyTarget =
  | { kind: "product"; sku: string; fallback: StoreCategory }
  | { kind: "search"; q: string }
  | { kind: "category"; category: StoreCategory }
  | { kind: "store" };

const STORE: LegacyTarget = { kind: "store" };
const STEPPER: LegacyTarget = { kind: "product", sku: "VLT-12176546791526", fallback: "Motors and mechanical" };
const DIODE: LegacyTarget = { kind: "search", q: "1N4148" };
const PUSH_BUTTON: LegacyTarget = { kind: "search", q: "push button" };
const BATTERY_HOLDER: LegacyTarget = { kind: "search", q: "AA battery holder" };
const DC_MOTOR: LegacyTarget = { kind: "search", q: "DC motor" };
const RESISTOR: LegacyTarget = { kind: "category", category: "Chips and ICs" };

/** GR-001 … GR-020: one product each. A number not listed has no name on file. */
const FIRST_TWENTY: Readonly<Record<number, LegacyTarget>> = {
  // Breadboard 830 Tie-Points -> Full-Size Solderless Breadboard – 830 Tie Points
  8: { kind: "product", sku: "VLT-12179016286310", fallback: "Tools and accessories" },
  // Jumper Wires Male to Male 40pcs -> three 40-packs are on sale (short, medium, long)
  9: { kind: "search", q: "jumper wires male to male" },
  // 5V Relay Module 1-Channel -> 1 Channel Relay Module
  10: { kind: "product", sku: "VLT-12339538559078", fallback: "Modules" },
  // ESP32 Wi-Fi & Bluetooth Module -> several ESP32 boards are on sale
  11: { kind: "search", q: "ESP32" },
  // DHT11 Temperature and Humidity Sensor -> DHT11 Digital Temperature and Humidity Sensor
  12: { kind: "product", sku: "VLT-12177957290086", fallback: "Sensors" },
  // 10K Ohm Potentiometer -> no plain 10K potentiometer on sale
  19: { kind: "search", q: "potentiometer" },
};

/** GR-021 … GR-120, by last digit: the ten products that were repeated. */
const REPEATED: Readonly<Record<number, LegacyTarget>> = {
  1: RESISTOR, // Resistor 10K: none on sale
  4: DIODE, // Diode 1N4148: two packs on sale
  5: PUSH_BUTTON, // Push Button Switch: several on sale
  8: BATTERY_HOLDER, // AA Battery Holder: 1x, 2x, 3x, 4x on sale
  9: DC_MOTOR, // DC Motor 3V-6V
  0: STEPPER, // Stepper Motor 28BYJ-48 -> 28BYJ-48 5V Stepper Motor with ULN2003 Driver Module
};

/** Where an old GR- code goes, or null when the SKU is not one of them. */
export function legacySkuTarget(sku: string): LegacyTarget | null {
  const m = /^GR-(\d{1,3})$/i.exec(sku.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (n < 1 || n > 120) return null;
  if (n <= 20) return FIRST_TWENTY[n] ?? STORE;
  return REPEATED[n % 10] ?? STORE;
}

/** The path after "/<locale>" for a target. */
export function legacyTargetPath(target: LegacyTarget): string {
  switch (target.kind) {
    case "product":
      return `/store/${encodeURIComponent(target.sku)}`;
    case "search":
      return `/store/search?q=${encodeURIComponent(target.q)}`;
    case "category":
      return `/store/search?category=${encodeURIComponent(target.category)}`;
    case "store":
      return "/store";
  }
}
