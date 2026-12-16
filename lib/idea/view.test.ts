import { describe, expect, it } from "vitest";

import { DEFAULT_QUESTIONS } from "./questions";
import { FALLBACK_AFTER_S, ideaView } from "./view";

const QS = [{ en: "A?", ar: "أ؟", options_en: [], options_ar: [] }];
const base = { questions: null, answered: false, visible: false, ageSeconds: 0 };

describe("ideaView", () => {
  it("visible -> page", () => {
    expect(ideaView({ ...base, status: "ready", visible: true })).toEqual({ screen: "page" });
  });
  it("failed", () => {
    expect(ideaView({ ...base, status: "failed" })).toEqual({ screen: "failed" });
  });
  it("answered or later statuses -> preparing", () => {
    for (const status of ["answers_in", "generating", "ready"]) expect(ideaView({ ...base, status })).toEqual({ screen: "preparing" });
    expect(ideaView({ ...base, status: "questions_ready", questions: QS, answered: true })).toEqual({ screen: "preparing" });
  });
  it("questions_ready shows the questions", () => {
    expect(ideaView({ ...base, status: "questions_ready", questions: QS })).toEqual({ screen: "questions", questions: QS, fallback: false });
  });
  it("pending waits, then falls back after 120 s", () => {
    expect(ideaView({ ...base, status: "questions_pending", ageSeconds: 10 })).toEqual({ screen: "writing", retryInS: 15 });
    expect(ideaView({ ...base, status: "questions_pending", ageSeconds: 118 })).toEqual({ screen: "writing", retryInS: 5 });
    expect(ideaView({ ...base, status: "questions_pending", ageSeconds: FALLBACK_AFTER_S })).toEqual({
      screen: "questions",
      questions: DEFAULT_QUESTIONS,
      fallback: true,
    });
  });
});
