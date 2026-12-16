"use server";

// The engineer's Concept and Quote cards on one lead (migration 0117).
// super_admin only: checked here first, and again by RLS on both tables. The
// writes go through the admin's own cookie client, so the 0117 guard triggers
// keep the token, the number, the client's answers and the acceptance out of
// reach; only send_project_quote() allocates a number.

import { revalidatePath } from "next/cache";

import { getSessionContextCached } from "@/lib/auth/guards";
import { ideaAdminAction, setIdeaPayment } from "@/lib/idea/server";
import { conceptFormSchema, conceptFromForm, type ConceptFormField } from "@/lib/concept/form";
import { publishProblems, type PublishProblem } from "@/lib/concept/schema";
import { asLocale } from "@/lib/locale";
import { quoteFormSchema, quoteFromForm, type QuoteFormProblem } from "@/lib/quote/form";
import { quoteTotal } from "@/lib/quote/totals";
import { isMissingSchemaObject } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/uuid";

type Common = "forbidden" | "invalid" | "run_0117" | "failed";

export type SaveConceptResult =
  | { ok: true; status: "draft" | "published"; token: string }
  | { ok: false; error: Common; bad?: ConceptFormField[] }
  | { ok: false; error: "not_ready"; problems: PublishProblem[] };

async function isAdmin(): Promise<boolean> {
  const session = await getSessionContextCached();
  return session?.profile.role === "super_admin";
}

function refresh(locale: unknown, leadId: string) {
  const l = asLocale(locale);
  revalidatePath(`/${l}/dashboard/leads/${leadId}`);
  revalidatePath(`/${l}/dashboard/leads`);
}

/**
 * Save the concept as a draft, publish it, or take it back to draft.
 * `publish`: true = published (refused with the missing parts when not ready),
 * false = draft. The client link works only while it is published.
 */
export async function saveLeadConcept(input: { leadId: string; locale: string; form: unknown; publish: boolean }): Promise<SaveConceptResult> {
  if (!(await isAdmin())) return { ok: false, error: "forbidden" };
  if (!UUID_RE.test(String(input.leadId))) return { ok: false, error: "invalid" };
  const form = conceptFormSchema.safeParse(input.form);
  if (!form.success) return { ok: false, error: "invalid" };
  const built = conceptFromForm(form.data);
  if (!built.ok) return { ok: false, error: "invalid", bad: built.bad };
  if (input.publish) {
    const problems = publishProblems(built.title, built.content);
    if (problems.length) return { ok: false, error: "not_ready", problems };
  }

  const status = input.publish ? "published" : "draft";
  const row = { title_en: built.title.en, title_ar: built.title.ar, content: built.content, status } as const;
  const supabase = await createClient();
  try {
    const { data: existing, error: readErr } = await supabase
      .from("project_concepts")
      .select("id")
      .eq("inquiry_id", input.leadId)
      .maybeSingle();
    if (readErr) return { ok: false, error: isMissingSchemaObject(readErr) ? "run_0117" : "failed" };
    const q = existing
      ? supabase.from("project_concepts").update(row).eq("id", existing.id)
      : supabase.from("project_concepts").insert({ ...row, inquiry_id: input.leadId });
    const { data, error } = await q.select("status, token").single();
    if (error || !data) {
      if (error) console.error("[concept] save failed:", error);
      return { ok: false, error: isMissingSchemaObject(error) ? "run_0117" : "failed" };
    }
    refresh(input.locale, input.leadId);
    return { ok: true, status: data.status === "published" ? "published" : "draft", token: data.token };
  } catch (err) {
    console.error("[concept] save failed:", err);
    return { ok: false, error: isMissingSchemaObject(err) ? "run_0117" : "failed" };
  }
}

export type SaveQuoteDraftResult =
  | { ok: true; status: "draft" | "sent" | "accepted"; total: number }
  | { ok: false; error: Common | "accepted"; problems?: QuoteFormProblem[] };

export type SendQuoteResult =
  | { ok: true; number: string; total: number; validUntil: string | null }
  | { ok: false; error: Common | "accepted" | "bad_lines" | "no_delivery"; problems?: QuoteFormProblem[] };

type QuoteInput = { leadId: string; locale: string; form: unknown };

/** Insert or update the lead's quote body. Changing a sent quote takes it back to draft (0117 guard). */
async function writeQuote(input: QuoteInput, forSend: boolean): Promise<{ ok: true; id: string; status: string; total: number } | Extract<SendQuoteResult, { ok: false }>> {
  if (!UUID_RE.test(String(input.leadId))) return { ok: false, error: "invalid" };
  const form = quoteFormSchema.safeParse(input.form);
  if (!form.success) return { ok: false, error: "invalid" };
  const built = quoteFromForm(form.data, forSend);
  if (!built.ok) return { ok: false, error: "invalid", problems: built.problems };

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("project_quotes")
    .select("id, status")
    .eq("inquiry_id", input.leadId)
    .maybeSingle();
  if (readErr) return { ok: false, error: isMissingSchemaObject(readErr) ? "run_0117" : "failed" };
  if (existing?.status === "accepted") return { ok: false, error: "accepted" };

  // Link the lead's concept when there is one (best-effort; the quote stands alone too).
  const { data: concept } = await supabase.from("project_concepts").select("id").eq("inquiry_id", input.leadId).maybeSingle();
  const row = {
    title_en: built.title.en,
    title_ar: built.title.ar,
    delivery_en: built.delivery.en,
    delivery_ar: built.delivery.ar,
    lines: built.lines,
    concept_id: concept?.id ?? null,
  };
  const q = existing
    ? supabase.from("project_quotes").update(row).eq("id", existing.id)
    : supabase.from("project_quotes").insert({ ...row, inquiry_id: input.leadId });
  const { data, error } = await q.select("id, status").single();
  if (error || !data) {
    if (error) console.error("[quote] save failed:", error);
    return { ok: false, error: isMissingSchemaObject(error) ? "run_0117" : /quote_accepted/.test(error?.message ?? "") ? "accepted" : "failed" };
  }
  return { ok: true, id: data.id, status: data.status, total: quoteTotal(built.lines) };
}

export async function saveLeadQuoteDraft(input: QuoteInput): Promise<SaveQuoteDraftResult> {
  if (!(await isAdmin())) return { ok: false, error: "forbidden" };
  try {
    const r = await writeQuote(input, false);
    if (!r.ok) {
      const error = r.error === "bad_lines" || r.error === "no_delivery" ? "invalid" : r.error;
      return { ok: false, error, problems: r.problems };
    }
    refresh(input.locale, input.leadId);
    const status = r.status === "sent" || r.status === "accepted" ? r.status : "draft";
    return { ok: true, status, total: r.total };
  } catch (err) {
    console.error("[quote] save failed:", err);
    return { ok: false, error: isMissingSchemaObject(err) ? "run_0117" : "failed" };
  }
}

/**
 * Save, then send: send_project_quote() gives the quote its number (once),
 * marks it sent and valid for 14 days, and copies the total onto the lead's
 * final_quote_qar so the existing quote views show the same figure.
 */
export async function sendLeadQuote(input: QuoteInput): Promise<SendQuoteResult> {
  if (!(await isAdmin())) return { ok: false, error: "forbidden" };
  try {
    const saved = await writeQuote(input, true);
    if (!saved.ok) return saved;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("send_project_quote", { p_quote: saved.id });
    if (error) {
      console.error("[quote] send failed:", error);
      return { ok: false, error: isMissingSchemaObject(error) ? "run_0117" : "failed" };
    }
    const r = (data ?? {}) as { ok?: unknown; reason?: unknown; number?: unknown; total?: unknown };
    if (r.ok !== true) {
      const reason = r.reason === "accepted" || r.reason === "bad_lines" || r.reason === "no_delivery" ? r.reason : "failed";
      return { ok: false, error: reason };
    }
    const { data: row } = await supabase.from("project_quotes").select("valid_until").eq("id", saved.id).maybeSingle();
    refresh(input.locale, input.leadId);
    return { ok: true, number: String(r.number ?? ""), total: Number(r.total) || 0, validUntil: row?.valid_until ?? null };
  } catch (err) {
    console.error("[quote] send failed:", err);
    return { ok: false, error: isMissingSchemaObject(err) ? "run_0117" : "failed" };
  }
}

/**
 * The idea page's buttons (migration 0118): send to client, regenerate, turn
 * off / on. super_admin only; the writes use the service role in lib/idea/server.ts.
 */
export async function leadIdeaAction(input: { leadId: string; locale: string; action: "send" | "regenerate" | "off" | "on" | "paid" }): Promise<{ ok: boolean; message?: string }> {
  if (!(await isAdmin())) return { ok: false, message: "Not allowed." };
  if (!UUID_RE.test(input.leadId) || !["send", "regenerate", "off", "on", "paid"].includes(input.action)) return { ok: false, message: "Invalid." };
  const r = await ideaAdminAction(input.leadId, input.action);
  refresh(input.locale, input.leadId);
  return r;
}

/** The 10 QAR fast-lane switch (0119): on = free pages wait 24 hours; off (an event) = every page at once. */
export async function ideaPaymentSwitch(input: { locale: string; leadId: string; enabled: boolean }): Promise<{ ok: boolean; message?: string }> {
  if (!(await isAdmin())) return { ok: false, message: "Not allowed." };
  const ok = await setIdeaPayment(input.enabled === true);
  if (UUID_RE.test(input.leadId)) refresh(input.locale, input.leadId);
  return ok ? { ok: true, message: input.enabled ? "Payment on: free pages wait 24 hours, 10 QAR builds at once." : "Payment off: every page is built at once." } : { ok: false, message: "Could not save." };
}
