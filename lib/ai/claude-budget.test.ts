import { describe, expect, it } from "vitest";

import { applyClaudeMode, claudeBudgetUsd, claudeCarefulDaily, claudeMode } from "./claude-budget";

describe("the brake on the paid provider", () => {
  it("is normal under half the pot, careful from half, off when it is used up", () => {
    expect(claudeMode(0, 20, 0, 10)).toBe("normal");
    expect(claudeMode(9.99, 20, 500, 10)).toBe("normal");
    expect(claudeMode(10, 20, 0, 10)).toBe("careful");
    expect(claudeMode(19.99, 20, 9, 10)).toBe("careful");
    expect(claudeMode(20, 20, 0, 10)).toBe("off");
    expect(claudeMode(25, 20, 0, 10)).toBe("off");
  });

  it("stops for the day at the daily number once it is careful", () => {
    expect(claudeMode(12, 20, 10, 10)).toBe("off");
    expect(claudeMode(12, 20, 11, 10)).toBe("off");
  });

  it("is off with no pot", () => {
    expect(claudeMode(0, 0, 0, 10)).toBe("off");
  });

  it("moves Claude last when careful, drops it when off, and leaves the others alone", () => {
    const order = ["claude", "ollama", "gemini"];
    expect(applyClaudeMode(order, "normal")).toEqual(["claude", "ollama", "gemini"]);
    expect(applyClaudeMode(order, "careful")).toEqual(["ollama", "gemini", "claude"]);
    expect(applyClaudeMode(order, "off")).toEqual(["ollama", "gemini"]);
    expect(applyClaudeMode(["ollama", "gemini"], "off")).toEqual(["ollama", "gemini"]);
  });

  it("reads the pot and the daily number from the settings, with safe defaults", () => {
    expect(claudeBudgetUsd({})).toBe(20);
    expect(claudeBudgetUsd({ CLAUDE_BUDGET_USD: "50" })).toBe(50);
    expect(claudeBudgetUsd({ CLAUDE_BUDGET_USD: "abc" })).toBe(20);
    expect(claudeBudgetUsd({ CLAUDE_BUDGET_USD: "0" })).toBe(0);
    expect(claudeCarefulDaily({})).toBe(10);
    expect(claudeCarefulDaily({ CLAUDE_CAREFUL_DAILY: "3" })).toBe(3);
  });
});
