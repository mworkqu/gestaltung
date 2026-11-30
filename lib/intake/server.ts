// Server side of the free idea summary. Server-only: every read and write goes
// through the caller's own cookie-bound client (RLS), so a visitor can only
// ever unlock or read their own project.
//
//   loadSummary     the page's data: the summary, whether it is unlocked, the price
//   unlockSummary   a WhatsApp number in -> the owner report out (one lead per
//                   project), then projects.spec.intake.contactAt is stamped

import type { User } from "@supabase/supabase-js";

import { EVALUATION_INTERNAL_KEY, EVALUATION_SETTINGS_KEY, readEvaluationSettings, type EvaluationSettings } from "@/lib/evaluation/settings";
import { leadDeps } from "@/lib/leads/deps";
import { parseLead } from "@/lib/leads/parse";
import { createLead, leadDelivered } from "@/lib/leads/save";
import type { Locale } from "@/lib/locale";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { parseStudioDoc } from "@/lib/studio/schema";
import type { DbClient } from "@/lib/supabase/db";
import { createServiceClient } from "@/lib/supabase/service";

import { newIntake, readIntake, type Intake } from "./intake";
import { ideaSummary, type IdeaSummary } from "./summary";

/**
 * The prices (public row) plus the owner's expected totals (hidden row, read
 * with the service key — a customer's session cannot see it). Either row
 * missing: the defaults.
 */
export async function evaluationSettings(db: DbClient): Promise<EvaluationSettings> {
  try {
    const value = (key: string, client: DbClient) =>
      client.from("store_settings").select("value").eq("key", key).maybeSingle().then((r) => (r.data as { value: unknown } | null)?.value);
    const service = createServiceClient();
    const [prices, internal] = await Promise.all([
      value(EVALUATION_SETTINGS_KEY, db),
      service ? value(EVALUATION_INTERNAL_KEY, service) : null,
    ]);
    return readEvaluationSettings(prices, internal);
  } catch {
    return readEvaluationSettings(null);
  }
}

export type SummaryLoad =
  | { ok: false }
  | {
      ok: true;
      projectName: string;
      isAdmin: boolean;
      intake: Intake | null;
      /** null until the idea chat has produced a card. */
      summary: IdeaSummary | null;
      /** A WhatsApp number is already on the profile: the summary unlocks without asking. */
      knownPhone: string | null;
      unlocked: boolean;
    };

/** The project as its owner (or a super_admin) may read it. Anyone else: not found. */
export async function loadSummary(db: DbClient, user: User, projectId: string): Promise<SummaryLoad> {
  const [{ data: project }, { data: me }, settings] = await Promise.all([
    db.from("projects").select("id, name, user_id, spec, studio").eq("id", projectId).maybeSingle(),
    db.from("profiles").select("role, phone").eq("id", user.id).maybeSingle(),
    evaluationSettings(db),
  ]);
  const row = project as { name: string | null; user_id: string | null; spec: unknown; studio: unknown } | null;
  const profile = me as { role?: string | null; phone?: string | null } | null;
  const isAdmin = profile?.role === "super_admin";
  if (!row || (row.user_id !== user.id && !isAdmin)) return { ok: false };
  const intake = readIntake(row.spec);
  return {
    ok: true,
    projectName: row.name ?? "",
    isAdmin,
    intake,
    summary: ideaSummary(parseStudioDoc(row.studio)?.spec, intake, settings),
    knownPhone: profile?.phone?.trim() || null,
    unlocked: isAdmin || !!intake?.contactAt,
  };
}

/** The number to reach the visitor on: the one just typed (saved to the profile), else the one on file. */
async function contactFor(db: DbClient, user: User, typedRaw: string): Promise<{ phone: string; fullName: string } | null> {
  const { data: me } = await db.from("profiles").select("phone, full_name").eq("id", user.id).maybeSingle();
  const profile = me as { phone?: string | null; full_name?: string | null } | null;
  const typed = normalizePhone(typedRaw);
  const phone = isValidPhone(typed) ? typed : (profile?.phone?.trim() ?? "");
  if (!isValidPhone(phone)) return null;
  if (phone === typed && typed !== profile?.phone) {
    const { error } = await db.from("profiles").update({ phone: typed }).eq("id", user.id);
    if (error) console.error("[intake] profile phone save failed:", error.message);
  }
  return { phone, fullName: profile?.full_name?.trim() ?? "" };
}

export type UnlockError = "not_found" | "invalid_phone" | "not_delivered" | "failed";
export type UnlockResult = { ok: true; already: boolean } | { ok: false; error: UnlockError };

export async function unlockSummary(
  db: DbClient,
  user: User,
  origin: string,
  input: { projectId: string; name: string; phone: string; email: string; locale: Locale },
  now: Date = new Date(),
): Promise<UnlockResult> {
  const { data: project, error } = await db.from("projects").select("id, user_id, spec").eq("id", input.projectId).maybeSingle();
  if (error) return { ok: false, error: "failed" };
  const row = project as { user_id: string | null; spec: unknown } | null;
  if (!row || row.user_id !== user.id) return { ok: false, error: "not_found" };

  const intake = readIntake(row.spec);
  if (intake?.contactAt) return { ok: true, already: true };

  const contact = await contactFor(db, user, input.phone);
  if (!contact) return { ok: false, error: "invalid_phone" };
  const { phone, fullName } = contact;

  const parsed = parseLead({
    source: "idea_summary",
    projectId: input.projectId,
    name: input.name || fullName,
    phone,
    email: input.email || user.email || "",
    locale: input.locale,
  });
  if (!parsed.ok) return { ok: false, error: parsed.code === "invalid_phone" ? "invalid_phone" : "failed" };
  const delivered = leadDelivered(await createLead(leadDeps(origin), parsed.lead));
  if (!delivered) return { ok: false, error: "not_delivered" };

  // Stamp the contact so the lead is sent once and the page stays open. A
  // project that never went through the front door (older, or from the chat
  // plugin) gets a plain "product" record.
  const base = (row.spec && typeof row.spec === "object" ? row.spec : {}) as Record<string, unknown>;
  const next: Intake = { ...(intake ?? newIntake({ path: "product", reason: "chosen", now })), contactAt: now.toISOString() };
  const { error: stampError } = await db.from("projects").update({ spec: { ...base, intake: next } }).eq("id", input.projectId);
  if (stampError) {
    console.error("[intake] contact stamp failed:", stampError.message);
    return { ok: false, error: "failed" };
  }
  return { ok: true, already: false };
}
