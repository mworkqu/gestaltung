/**
 * Server data access for line-item quotes (migration 0117). Server-only.
 *
 * Same shape as lib/concept/server.ts: the client page reads one quote through
 * the anon SECURITY DEFINER functions quote_by_token / quote_accept (the token
 * is the authorisation), the staff card reads and writes the table with the
 * admin's own RLS client, and everything degrades to 404 / "Run migration
 * 0117 first" before the migration runs.
 */
import "server-only";

import { leadDashboardUrl } from "@/lib/concept/server";
import { TOKEN_RE } from "@/lib/concept/schema";
import { OWNER_EMAIL, sendEmail } from "@/lib/email";
import { renderOwnerEmail } from "@/lib/email/lead-email";
import type { DbClient, TableRow } from "@/lib/supabase/db";
import { isMissingSchemaObject } from "@/lib/supabase/errors";
import { createPublicClient } from "@/lib/supabase/public";

import { readPublicQuote, readQuoteLines, type PublicQuote, type QuoteLine } from "./schema";
import { formatQuoteQar } from "./totals";

export type QuoteRow = TableRow<"project_quotes">;

export type StaffQuote =
  | { state: "missing" }
  | { state: "error" }
  | { state: "ok"; quote: (QuoteRow & { parsedLines: QuoteLine[] }) | null };

/** The lead's quote for the staff card (the caller's RLS client, super_admin). */
export async function loadLeadQuote(db: DbClient, leadId: string): Promise<StaffQuote> {
  try {
    const { data, error } = await db.from("project_quotes").select("*").eq("inquiry_id", leadId).maybeSingle();
    if (error) {
      if (isMissingSchemaObject(error)) return { state: "missing" };
      console.error("[quote] staff read failed:", error);
      return { state: "error" };
    }
    if (!data) return { state: "ok", quote: null };
    return { state: "ok", quote: { ...data, parsedLines: readQuoteLines(data.lines) } };
  } catch (err) {
    if (isMissingSchemaObject(err)) return { state: "missing" };
    console.error("[quote] staff read failed:", err);
    return { state: "error" };
  }
}

/** One quote that has been sent at least once, by its token, or null. */
export async function quoteByToken(token: string): Promise<PublicQuote | null> {
  if (!TOKEN_RE.test(token)) return null;
  const supabase = createPublicClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc("quote_by_token", { p_token: token });
    if (error) {
      if (!isMissingSchemaObject(error)) console.error("[quote] token read failed:", error);
      return null;
    }
    return readPublicQuote(data);
  } catch (err) {
    console.error("[quote] token read failed:", err);
    return null;
  }
}

export type AcceptResult =
  | { ok: true; number: string; inquiryId: string | null; titleEn: string; total: number }
  | { ok: false; reason: "bad_token" | "already" | "not_sent" | "expired" | "bad_name" | "not_set_up" | "failed" };

const ACCEPT_REASONS = ["bad_token", "already", "not_sent", "expired", "bad_name"] as const;

export async function acceptQuote(token: string, name: string): Promise<AcceptResult> {
  const supabase = createPublicClient();
  if (!supabase) return { ok: false, reason: "not_set_up" };
  try {
    const { data, error } = await supabase.rpc("quote_accept", { p_token: token, p_name: name });
    if (error) {
      if (isMissingSchemaObject(error)) return { ok: false, reason: "not_set_up" };
      console.error("[quote] accept failed:", error);
      return { ok: false, reason: "failed" };
    }
    const r = (data ?? {}) as { ok?: unknown; reason?: unknown; number?: unknown; inquiry_id?: unknown; title_en?: unknown; total?: unknown };
    if (r.ok === true) {
      return {
        ok: true,
        number: String(r.number ?? ""),
        inquiryId: typeof r.inquiry_id === "string" ? r.inquiry_id : null,
        titleEn: String(r.title_en ?? ""),
        total: Number(r.total) || 0,
      };
    }
    const reason = ACCEPT_REASONS.find((x) => x === r.reason) ?? "bad_token";
    return { ok: false, reason };
  } catch (err) {
    console.error("[quote] accept failed:", err);
    return { ok: false, reason: "failed" };
  }
}

/** Tell the owner a quote was accepted (same sender as the store-lead alerts). Best-effort. */
export async function notifyQuoteAccepted(input: {
  number: string;
  inquiryId: string | null;
  titleEn: string;
  total: number;
  name: string;
}): Promise<boolean> {
  try {
    const mail = renderOwnerEmail({
      title: "Quote accepted",
      preheader: `${input.number} · ${formatQuoteQar(input.total, "en")}`,
      paragraphs: ["The client accepted the quote on the website. Send the first invoice and start the work."],
      facts: [
        { label: "Quote", value: input.number, ltr: true },
        ...(input.titleEn ? [{ label: "Project", value: input.titleEn }] : []),
        { label: "Total", value: formatQuoteQar(input.total, "en"), ltr: true },
        { label: "Accepted by", value: input.name },
      ],
      buttons: [{ label: "Open the lead", url: leadDashboardUrl(input.inquiryId) }],
    });
    const ok = await sendEmail({
      to: [OWNER_EMAIL],
      subject: `Quote accepted: ${input.number}${input.titleEn ? ` (${input.titleEn})` : ""}`,
      html: mail.html,
      text: mail.text,
    });
    if (!ok) console.warn("[quote] owner email not sent (RESEND_API_KEY missing or Resend error)");
    return ok;
  } catch (err) {
    console.error("[quote] owner email failed:", err);
    return false;
  }
}
