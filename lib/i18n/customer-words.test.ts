// Words a customer must never meet again (owner, 2026-11-30): credit, token,
// tier, plan (as a price plan), session, regeneration, Maker Pass. This test
// reads every English message a customer page can show and fails when one of
// them comes back. The Arabic file is checked for the same ideas.
//
// What is NOT checked, and why:
//   ADMIN        namespaces only the owner's dashboard reads.
//   RETIRED      namespaces of pages that are no longer reachable (/tokens is
//                redirected, the credit notes are admin-only or reworded here).
//   WAITING      the school and partner offers. They are sold as credit packs;
//                what replaces them is the owner's decision, not a wording fix.
//                This list may only shrink.
//   ALLOWED      single keys where the word means something else ("plan a
//                product" is a verb; Google's "free tier" in the consent text).
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import en from "@/messages/en.json";

const ADMIN = [
  "Admin", "AdminJobs", "AdminPayments", "AiCosts", "AiUsage", "ClientView", "Customers", "Dashboard", "DashboardMeetings",
  "DashboardNav", "Discounts", "Notifications", "Payment", "PrintReward", "QuickEntry", "Safety", "SchoolsAdmin",
];
const RETIRED = ["Credits", "Tokens", "PriceInvite"];
const WAITING = ["Schools", "SchoolClasses", "Institutions", "Partners"];
const WAITING_KEYS = ["Meta.partnersAcceleratorsDescription"];
const ALLOWED_KEYS = [
  // Admin-only since 2026-12-01 (StepPanel.canRequest); kept for the admin's own view.
  "Engineering.stepCost", "Engineering.getTokens", "Engineering.err_no_tokens",
  // Google's own "free tier", in the consent and data texts.
  "Prototyping.aiConsentLabel", "Trust.dataMore",
  // The admin-only workspace.
  "Prototyping.regenerate", "Prototyping.circuitRegenerate", "Prototyping.hard_shorted_supplies", "Prototyping.electronicsCircuitFailed",
];
// Kept for the checkout and order discount lines, which read two Credits keys.
const RETIRED_BUT_SHOWN = ["Credits.checkoutLine", "Credits.checkoutExpiry", "Credits.blockedNoWiring", "Credits.blockedNoCad", "Credits.blockedSignInWiring", "Credits.blockedSignInCad", "Credits.seeReportLink", "Credits.signInCta", "Credits.buyCreditsCta", "Credits.buyWhatsappText", "Credits.buyWhatsappTextNoName"];

const BANNED_EN = /\b(credits?|tokens?|tiers?|sessions?|regenerat\w*|maker pass)\b/i;
// "plan" is banned as a noun for a price plan; "plan a product", "we help you plan", "while you plan", "lesson plan" and "See the plan" stay.
const PLAN_NOUN = /\b(plans\b|(a|the|your|team|term|paid|institutions?) plan\b(?! (a|the|it|your)\b))/i;
const PLAN_OK = /\b(see the plan|lesson plan|change the plan)\b/i;
const BANNED_AR = /رصيد|أرصدة|ارصدة|رموز الأفكار|رمز الأفكار|الباقة|باقات|باقة/;

function entries(o: unknown, path = ""): [string, string][] {
  // Placeholder names like {tier} are code, not words on the page.
  if (typeof o === "string") return [[path, o.replace(/\{[a-zA-Z0-9_]+\}/g, "{}")]];
  if (!o || typeof o !== "object") return [];
  return Object.entries(o).flatMap(([k, v]) => entries(v, path ? `${path}.${k}` : k));
}

const skipped = (key: string) => {
  const ns = key.split(".")[0]!;
  return ADMIN.includes(ns) || WAITING.includes(ns) || WAITING_KEYS.includes(key) || ALLOWED_KEYS.includes(key) || (RETIRED.includes(ns) && !RETIRED_BUT_SHOWN.includes(key));
};

describe("words a customer never sees", () => {
  const english = entries(en).filter(([k]) => !skipped(k));
  const arabic = entries(ar).filter(([k]) => !skipped(k));

  it("no English customer message says credit, token, tier, session, regeneration or Maker Pass", () => {
    expect(english.filter(([, v]) => BANNED_EN.test(v)).map(([k, v]) => `${k}: ${v}`)).toEqual([]);
  });

  it("no English customer message uses 'plan' for a price plan", () => {
    expect(english.filter(([, v]) => PLAN_NOUN.test(v) && !PLAN_OK.test(v)).map(([k, v]) => `${k}: ${v}`)).toEqual([]);
  });

  it("no Arabic customer message names a balance, an idea token or a price plan", () => {
    expect(arabic.filter(([, v]) => BANNED_AR.test(v)).map(([k, v]) => `${k}: ${v}`)).toEqual([]);
  });

  it("the waiting list only shrinks", () => {
    expect(WAITING).toEqual(["Schools", "SchoolClasses", "Institutions", "Partners"]);
    expect(WAITING_KEYS).toEqual(["Meta.partnersAcceleratorsDescription"]);
  });
});
