import { describe, expect, it } from "vitest";

import { isDesignFile, isIntakePath, suggestPath } from "./route";

describe("suggestPath", () => {
  it("a design file means they want it made, whatever the words say", () => {
    expect(suggestPath({ text: "please help", fileNames: ["bracket.STL"] })).toEqual({ path: "make", reason: "design_file" });
    expect(suggestPath({ text: "", fileNames: ["photo.jpg", "plate.dxf"] }).path).toBe("make");
    expect(suggestPath({ text: "an idea for a robot", fileNames: ["arm.step"] }).path).toBe("make");
  });

  it("a photo or a PDF alone decides nothing", () => {
    expect(suggestPath({ text: "a device that waters my plants", fileNames: ["sketch.png", "notes.pdf"] })).toEqual({
      path: "product",
      reason: "idea",
    });
  });

  it("asking how to connect parts is a circuit request", () => {
    expect(suggestPath({ text: "How do I connect a DHT22 to an Arduino Uno?" }).path).toBe("circuit");
    expect(suggestPath({ text: "I need a wiring diagram for 4 relays" }).path).toBe("circuit");
    expect(suggestPath({ text: "كيف أوصل حساس الحرارة مع الأردوينو" }).path).toBe("circuit");
  });

  it("'connects to' inside an idea is not a circuit request", () => {
    expect(suggestPath({ text: "A lamp that connects to wifi and dims at night" }).path).toBe("product");
  });

  it("making words without a file still suggest making", () => {
    expect(suggestPath({ text: "Can you 3D print 20 copies of a holder?" })).toEqual({ path: "make", reason: "make_words" });
    expect(suggestPath({ text: "أريد قص ليزر للوح أكريليك" }).path).toBe("make");
  });

  it("asking for a part is a store request", () => {
    expect(suggestPath({ text: "Do you have an ESP32 in stock?" })).toEqual({ path: "parts", reason: "parts_words" });
    expect(suggestPath({ text: "كم سعر محرك سيرفو" }).path).toBe("parts");
  });

  it("buy-words inside a build request stay a full product", () => {
    expect(suggestPath({ text: "I want to buy parts and build a robot that follows a line" }).path).toBe("product");
  });

  it("anything else is an idea", () => {
    expect(suggestPath({ text: "" }).path).toBe("product");
    expect(suggestPath({ text: "Something to remind my grandmother to take her pills" }).path).toBe("product");
  });
});

describe("helpers", () => {
  it("knows design files by extension only", () => {
    expect(isDesignFile("a.stp")).toBe(true);
    expect(isDesignFile("a.IGES")).toBe(true);
    expect(isDesignFile("stl")).toBe(false);
    expect(isDesignFile("a.stl.png")).toBe(false);
  });

  it("accepts only the four paths", () => {
    expect(isIntakePath("make")).toBe(true);
    expect(isIntakePath("school")).toBe(false);
    expect(isIntakePath(undefined)).toBe(false);
  });
});
