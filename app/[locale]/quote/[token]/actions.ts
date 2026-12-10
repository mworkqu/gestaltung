"use server";

// The client accepts their quote, authorised by the quote token itself (no
// sign-in). quote_accept() (0117) re-checks everything — sent, not expired,
// not already accepted, a name of 2-80 characters — and accepts at most once.
// The owner is e-mailed the same way /api/store-lead e-mails a new lead.

import { TOKEN_RE } from "@/lib/concept/schema";
import { acceptQuote, notifyQuoteAccepted } from "@/lib/quote/server";

export type AcceptQuoteResult =
  | { ok: true; name: string; acceptedAt: string }
  | { ok: false; error: "bad_token" | "already" | "not_sent" | "expired" | "bad_name" | "not_set_up" | "failed" };

export async function acceptQuoteAction(token: string, name: string): Promise<AcceptQuoteResult> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return { ok: false, error: "bad_token" };
  const n = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (n.length < 2 || n.length > 80) return { ok: false, error: "bad_name" };

  const r = await acceptQuote(token, n);
  if (!r.ok) return { ok: false, error: r.reason };

  await notifyQuoteAccepted({ number: r.number, inquiryId: r.inquiryId, titleEn: r.titleEn, total: r.total, name: n });
  return { ok: true, name: n, acceptedAt: new Date().toISOString() };
}
