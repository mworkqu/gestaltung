import { describe, expect, it } from "vitest";

import { cleanAnswers, MAX_QUESTIONS, parseQuestions, PROTOTYPE_QUESTION } from "./questions";

const q = (n: number, extra: object = {}) => ({ en: `Question ${n}?`, ar: `سؤال ${n}؟`, options_en: [], options_ar: [], ...extra });

describe("parseQuestions", () => {
  it("puts the prototype question first when missing", () => {
    const out = parseQuestions({ questions: [q(1)] })!;
    expect(out[0]).toEqual(PROTOTYPE_QUESTION);
    expect(out).toHaveLength(2);
  });
  it("keeps Claude's own prototype question in place", () => {
    const own = q(0, { en: "Is this a prototype or will it be made in large numbers?" });
    const out = parseQuestions([q(1), own])!;
    expect(out[0].en).toBe("Question 1?");
    expect(out).toHaveLength(2);
  });
  it("caps at 10", () => {
    const out = parseQuestions(Array.from({ length: 15 }, (_, i) => q(i)))!;
    expect(out).toHaveLength(MAX_QUESTIONS);
  });
  it("drops options when en/ar counts differ", () => {
    const out = parseQuestions([q(1, { options_en: ["a", "b"], options_ar: ["أ"] })])!;
    expect(out[1].options_en).toEqual([]);
    expect(out[1].options_ar).toEqual([]);
  });
  it("rejects non-arrays and empties", () => {
    expect(parseQuestions("x")).toBeNull();
    expect(parseQuestions({ questions: "x" })).toBeNull();
    expect(parseQuestions(null)).toBeNull();
    expect(parseQuestions([])).toBeNull();
    expect(parseQuestions([{ en: "only english" }])).toBeNull();
  });
});

describe("cleanAnswers", () => {
  it("trims and caps", () => {
    expect(cleanAnswers([" a ", "x".repeat(900)], 2)![1]).toHaveLength(600);
    expect(cleanAnswers([" a ", ""], 2)).toEqual(["a", ""]);
  });
  it("length mismatch or all empty -> null", () => {
    expect(cleanAnswers(["a"], 2)).toBeNull();
    expect(cleanAnswers(["", "  "], 2)).toBeNull();
    expect(cleanAnswers("x", 1)).toBeNull();
  });
});
