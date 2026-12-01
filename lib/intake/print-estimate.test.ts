import { describe, expect, it } from "vitest";

import { DEFAULT_QUOTE_RULE } from "@/lib/studio/request-summary";

import { printEstimate } from "./print-estimate";
import { stlVolumeMm3 } from "./stl-volume";

type V = [number, number, number];

/** The 12 triangles of an axis-aligned box from the origin, wound outwards. */
function box(x: number, y: number, z: number): [V, V, V][] {
  const p = (i: number): V => [i & 1 ? x : 0, i & 2 ? y : 0, i & 4 ? z : 0];
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return quads.flatMap(([a, b, c, d]) => [[p(a!), p(b!), p(c!)], [p(a!), p(c!), p(d!)]] as [V, V, V][]);
}

function binaryStl(tris: [V, V, V][]): ArrayBuffer {
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const view = new DataView(buf);
  view.setUint32(80, tris.length, true);
  tris.forEach((t, i) => t.flat().forEach((n, k) => view.setFloat32(84 + i * 50 + 12 + k * 4, n, true)));
  return buf;
}

const asciiStl = (tris: [V, V, V][]) =>
  new TextEncoder().encode(`solid box\n${tris.map((t) => `facet normal 0 0 0\nouter loop\n${t.map((v) => `vertex ${v.join(" ")}`).join("\n")}\nendloop\nendfacet`).join("\n")}\nendsolid box\n`).buffer as ArrayBuffer;

describe("stlVolumeMm3", () => {
  it("measures a closed box, binary or ASCII", () => {
    expect(stlVolumeMm3(binaryStl(box(20, 30, 40)))).toBeCloseTo(24000, 3);
    expect(stlVolumeMm3(asciiStl(box(20, 30, 40)))).toBeCloseTo(24000, 3);
  });

  it("gives nothing for bytes that are not a model", () => {
    expect(stlVolumeMm3(new ArrayBuffer(10))).toBeNull();
    expect(stlVolumeMm3(new TextEncoder().encode("hello, this is a text file").buffer as ArrayBuffer)).toBeNull();
    // A header that claims more triangles than the file holds.
    const bad = binaryStl(box(10, 10, 10));
    new DataView(bad).setUint32(80, 999, true);
    expect(stlVolumeMm3(bad)).toBeNull();
  });
});

describe("printEstimate", () => {
  it("is the owner's rule on the solid PLA weight, rounded up to QAR 5", () => {
    // 100 x 100 x 10 mm = 100 cm3 of PLA (1.24 g/cm3) = 124 g -> 100 + 0.7 x 124 = 186.8 -> 190.
    const e = printEstimate(binaryStl(box(100, 100, 10)), DEFAULT_QUOTE_RULE);
    expect(e).toEqual({ grams: 124, qar: 190 });
  });

  it("follows the rule the owner saved", () => {
    const e = printEstimate(binaryStl(box(100, 100, 10)), { ...DEFAULT_QUOTE_RULE, base_qar: 50, per_gram_qar: 1 });
    expect(e?.qar).toBe(175);
  });

  it("prices nothing it cannot measure, and nothing very large", () => {
    expect(printEstimate(new ArrayBuffer(4), DEFAULT_QUOTE_RULE)).toBeNull();
    expect(printEstimate(binaryStl(box(1000, 1000, 100)), DEFAULT_QUOTE_RULE)).toBeNull();
  });
});
