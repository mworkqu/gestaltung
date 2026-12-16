import { describe, expect, it } from "vitest";

import { DEFAULT_QUESTIONS } from "./questions";
import { MAX_FIXES, nextAfter, readPlan, type StepCtx } from "./steps";
import { validPage } from "./test-page";

const ctx = (o: Partial<StepCtx> = {}): StepCtx => ({ round: 0, fixes: 0, ...o });
const PLAN = { title: { en: "Door light", ar: "ضوء الباب" }, summary: { en: "A light.", ar: "ضوء." }, model: { parts: [] } };
const fenced = (html: string) => "```html\n" + html + "\n```";
const QS = JSON.stringify({ questions: [{ en: "Colour?", ar: "اللون؟", options_en: [], options_ar: [] }] });

describe("readPlan", () => {
  it("needs title, summary and model", () => {
    expect(readPlan(PLAN)?.title.en).toBe("Door light");
    expect(readPlan({ ...PLAN, model: undefined })).toBeNull();
    expect(readPlan(null)).toBeNull();
  });
});

describe("questions step", () => {
  it("valid reply saves the questions", () => {
    const o = nextAfter("questions", QS, ctx());
    expect(o.action).toBe("save_questions");
    if (o.action === "save_questions") {
      expect(o.fallback).toBe(false);
      expect(o.questions.length).toBeGreaterThanOrEqual(1);
    }
  });
  it("invalid first time reruns round 1", () => {
    expect(nextAfter("questions", "nope", ctx())).toEqual({ action: "run", step: "questions", ctx: ctx({ round: 1 }) });
  });
  it("invalid second time falls back to the default set", () => {
    expect(nextAfter("questions", "nope", ctx({ round: 1 }))).toEqual({ action: "save_questions", questions: DEFAULT_QUESTIONS, fallback: true });
  });
});

describe("plan step", () => {
  it("ok plan runs the page step", () => {
    const o = nextAfter("plan", JSON.stringify(PLAN), ctx());
    expect(o).toMatchObject({ action: "run", step: "page", ctx: { round: 0, fixes: 0 } });
  });
  it("bad plan twice fails", () => {
    const first = nextAfter("plan", "bad", ctx());
    expect(first).toMatchObject({ action: "run", step: "plan", ctx: { round: 1 } });
    expect(nextAfter("plan", "bad", ctx({ round: 1 })).action).toBe("fail");
  });
  it("a listener error retries then fails", () => {
    expect(nextAfter("plan", null, ctx(), "timeout")).toMatchObject({ action: "run", step: "plan", ctx: { round: 1 } });
    expect(nextAfter("plan", null, ctx({ round: MAX_FIXES }), "timeout").action).toBe("fail");
  });
});

describe("page, fix and review", () => {
  const bad = validPage({ extraBody: "<p>3D printed</p>" });
  const good = validPage();

  it("a page failing the check runs fix with problems", () => {
    const o = nextAfter("page", fenced(bad), ctx({ plan: PLAN }));
    expect(o.action).toBe("run");
    if (o.action === "run") {
      expect(o.step).toBe("fix");
      expect(o.ctx.fixes).toBe(1);
      expect(o.problems?.length).toBeGreaterThan(0);
    }
  });
  it("fails after MAX_FIXES", () => {
    expect(nextAfter("fix", fenced(bad), ctx({ plan: PLAN, fixes: MAX_FIXES })).action).toBe("fail");
  });
  it("a passing page runs review with ctx.html", () => {
    const o = nextAfter("page", fenced(good), ctx({ plan: PLAN }));
    expect(o).toMatchObject({ action: "run", step: "review" });
    if (o.action === "run") expect(o.ctx.html).toBe(good);
  });
  it("review pass publishes with held null", () => {
    const o = nextAfter("review", '{"pass": true, "problems": []}', ctx({ plan: PLAN, html: good }));
    expect(o).toMatchObject({ action: "publish", held: null, html: good });
  });
  it("review pass with notes gets one polish round, then publishes", () => {
    const o = nextAfter("review", '{"pass": true, "problems": ["say free-standing"]}', ctx({ plan: PLAN, html: good }));
    expect(o).toMatchObject({ action: "run", step: "fix", problems: ["say free-standing"], ctx: { polished: true } });
    const again = nextAfter("review", '{"pass": true, "problems": ["tiny"]}', ctx({ plan: PLAN, html: good, polished: true }));
    expect(again).toMatchObject({ action: "publish", held: null });
  });
  it("review fail runs fix", () => {
    const o = nextAfter("review", '{"pass": false, "problems": ["too dense"]}', ctx({ plan: PLAN, html: good }));
    expect(o).toMatchObject({ action: "run", step: "fix", problems: ["too dense"], ctx: { fixes: 1 } });
  });
  it("review fail at MAX_FIXES publishes held", () => {
    const o = nextAfter("review", '{"pass": false, "problems": ["too dense"]}', ctx({ plan: PLAN, html: good, fixes: MAX_FIXES }));
    expect(o.action).toBe("publish");
    if (o.action === "publish") expect(o.held).toContain("too dense");
  });
  it("unreadable review publishes", () => {
    const o = nextAfter("review", "looks fine to me", ctx({ plan: PLAN, html: good }));
    expect(o).toMatchObject({ action: "publish", held: null });
  });
});
