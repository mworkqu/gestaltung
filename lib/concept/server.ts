/**
 * Server data access for engineering concepts (migration 0117). Server-only.
 *
 * Degrades on purpose: before 0117 runs, the client page gets null (404) and
 * the staff card gets `missing` ("Run migration 0117 first"), detected from
 * PGRST202 / PGRST205 / 42P01 / 42883, never a 500.
 *
 * The client page authorises by the token alone and reads through the anon
 * SECURITY DEFINER functions concept_by_token / concept_submit_answers, which
 * return one published concept and only its client-facing fields; the table
 * itself is super_admin only.
 */
import "server-only";

import { OWNER_EMAIL, sendEmail } from "@/lib/email";
import { leadsDashboardUrl, renderOwnerEmail } from "@/lib/email/lead-email";
import { defaultSiteUrl } from "@/lib/email/brand-layout";
import type { DbClient, TableRow } from "@/lib/supabase/db";
import { isMissingSchemaObject } from "@/lib/supabase/errors";
import { createPublicClient } from "@/lib/supabase/public";

import { readAnswers, readConceptContent, TOKEN_RE, type Bi, type ConceptContent } from "./schema";

export type ConceptRow = TableRow<"project_concepts">;

export type StaffConcept =
  | { state: "missing" }
  | { state: "error" }
  | { state: "ok"; concept: (ConceptRow & { parsed: ConceptContent; answerList: string[] | null }) | null };

/** The lead's concept for the staff card (the caller's RLS client, super_admin). */
export async function loadLeadConcept(db: DbClient, leadId: string): Promise<StaffConcept> {
  try {
    const { data, error } = await db.from("project_concepts").select("*").eq("inquiry_id", leadId).maybeSingle();
    if (error) {
      if (isMissingSchemaObject(error)) return { state: "missing" };
      console.error("[concept] staff read failed:", error);
      return { state: "error" };
    }
    if (!data) return { state: "ok", concept: null };
    return { state: "ok", concept: { ...data, parsed: readConceptContent(data.content), answerList: readAnswers(data.answers) } };
  } catch (err) {
    if (isMissingSchemaObject(err)) return { state: "missing" };
    console.error("[concept] staff read failed:", err);
    return { state: "error" };
  }
}

export type PublicConcept = {
  title: Bi;
  content: ConceptContent;
  answers: string[] | null;
  answeredAt: string | null;
};

/** One published concept by its token, or null (unknown, unpublished, or 0117 not run). */
export async function conceptByToken(token: string): Promise<PublicConcept | null> {
  if (!TOKEN_RE.test(token)) return null;
  const supabase = createPublicClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc("concept_by_token", { p_token: token });
    if (error) {
      if (!isMissingSchemaObject(error)) console.error("[concept] token read failed:", error);
      return null;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const row = data as { title_en?: unknown; title_ar?: unknown; content?: unknown; answers?: unknown; answered_at?: unknown };
    return {
      title: { en: String(row.title_en ?? ""), ar: String(row.title_ar ?? "") },
      content: readConceptContent(row.content),
      answers: readAnswers(row.answers),
      answeredAt: typeof row.answered_at === "string" ? row.answered_at : null,
    };
  } catch (err) {
    console.error("[concept] token read failed:", err);
    return null;
  }
}

export type SubmitAnswersResult =
  | { ok: true; inquiryId: string | null; titleEn: string }
  | { ok: false; reason: "bad_token" | "already" | "bad_answers" | "not_set_up" | "failed" };

export async function submitConceptAnswers(token: string, answers: string[]): Promise<SubmitAnswersResult> {
  const supabase = createPublicClient();
  if (!supabase) return { ok: false, reason: "not_set_up" };
  try {
    const { data, error } = await supabase.rpc("concept_submit_answers", { p_token: token, p_answers: answers });
    if (error) {
      if (isMissingSchemaObject(error)) return { ok: false, reason: "not_set_up" };
      console.error("[concept] answers not saved:", error);
      return { ok: false, reason: "failed" };
    }
    const r = (data ?? {}) as { ok?: unknown; reason?: unknown; inquiry_id?: unknown; title_en?: unknown };
    if (r.ok === true) {
      return { ok: true, inquiryId: typeof r.inquiry_id === "string" ? r.inquiry_id : null, titleEn: String(r.title_en ?? "") };
    }
    const reason = r.reason === "already" || r.reason === "bad_answers" ? r.reason : "bad_token";
    return { ok: false, reason };
  } catch (err) {
    console.error("[concept] answers not saved:", err);
    return { ok: false, reason: "failed" };
  }
}

/** Where a lead opens in the dashboard (owner e-mails are English). */
export function leadDashboardUrl(inquiryId: string | null): string {
  const site = defaultSiteUrl().replace(/\/+$/, "");
  return inquiryId ? `${site}/en/dashboard/leads/${inquiryId}` : leadsDashboardUrl(site);
}

/**
 * Tell the owner the client answered (same sender and branded shell as the
 * lead alerts from /api/store-lead). Best-effort: the answers are already saved.
 */
export async function notifyConceptAnswered(input: {
  inquiryId: string | null;
  titleEn: string;
  questions: string[];
  answers: string[];
}): Promise<boolean> {
  try {
    const text = input.questions.map((q, i) => `${i + 1}. ${q}\n${input.answers[i] || "(no answer)"}`).join("\n\n");
    const mail = renderOwnerEmail({
      title: "Concept answered",
      preheader: input.titleEn || "A client answered the concept questions",
      paragraphs: ["The client answered the questions on their engineering concept. The quote is next."],
      facts: input.titleEn ? [{ label: "Project", value: input.titleEn }] : [],
      quote: { label: "Answers", text },
      buttons: [{ label: "Open the lead", url: leadDashboardUrl(input.inquiryId) }],
    });
    const ok = await sendEmail({
      to: [OWNER_EMAIL],
      subject: `Concept answered: ${input.titleEn || "a project"}`,
      html: mail.html,
      text: mail.text,
    });
    if (!ok) console.warn("[concept] owner email not sent (RESEND_API_KEY missing or Resend error)");
    return ok;
  } catch (err) {
    console.error("[concept] owner email failed:", err);
    return false;
  }
}
