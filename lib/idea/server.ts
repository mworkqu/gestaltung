/**
 * Server data access for idea pages (migration 0118). Server-only.
 *
 * Every write uses the service role (the table has no anon grants). Before
 * 0118 runs, every function here degrades to "nothing" (logged), so a brief
 * still saves and emails the owner exactly as before.
 */
import "server-only";

import { OWNER_EMAIL, sendEmailResult } from "@/lib/email";
import { defaultSiteUrl, type EmailLocale } from "@/lib/email/brand-layout";
import { isPlausibleEmail } from "@/lib/email-address";
import type { DbClient, TableRow } from "@/lib/supabase/db";
import { isMissingSchemaObject } from "@/lib/supabase/errors";
import { createPublicClient } from "@/lib/supabase/public";
import { createServiceClient } from "@/lib/supabase/service";

import { TOKEN_RE } from "./token";
import { ideaLinkEmail, ideaReadyEmail, ownerIdeaEmail, type OwnerIdeaEvent } from "./emails";
import { MODELS, SYSTEM_PROMPT, fixPrompt, pagePrompt, planPrompt, questionsPrompt, reviewPrompt, type IdeaStep } from "./generator";
import type { IdeaQuestion } from "./questions";
import { nextAfter, type Plan, type StepCtx } from "./steps";

export type IdeaRow = TableRow<"idea_pages">;
type Locale = "en" | "ar";

const loc = (l: string | null | undefined): Locale => (l === "ar" ? "ar" : "en");
const site = () => defaultSiteUrl().replace(/\/+$/, "");

export function ideaPageUrl(token: string, locale: string, siteUrl: string = site()): string {
  return `${siteUrl.replace(/\/+$/, "")}/${loc(locale)}/idea/${token}`;
}

/** IDEA_AUTO_SEND (default true): the client sees the finished page without the owner pressing "Send". */
export function autoSend(): boolean {
  return (process.env.IDEA_AUTO_SEND ?? "true").trim().toLowerCase() !== "false";
}

export function dailyLimit(): number {
  const n = Number(process.env.IDEA_DAILY_LIMIT ?? 20);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 20;
}

// ── 1. when the brief is saved ───────────────────────────────────────────────

/**
 * One idea row for a saved project_brief lead, and the client's email with the
 * link. Spam rule: the same phone or email with 3 or more idea rows in 24 hours
 * gets a `skipped` row and no email. Returns the token for the thank-you screen,
 * or null (skipped, no service key, 0118 not run).
 */
export async function createIdeaForLead(input: {
  leadId: string;
  name: string;
  phone: string;
  email: string | null;
  locale: string;
  origin: string;
}): Promise<string | null> {
  const svc = createServiceClient();
  if (!svc) return null;
  try {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const q = (v: string) => `"${v.replace(/["\\]/g, "")}"`;
    const or = [`phone.eq.${q(input.phone)}`, ...(input.email ? [`email.eq.${q(input.email)}`] : [])].join(",");
    const { data: recent } = await svc
      .from("inquiries")
      .select("id, idea_pages!inner(id)")
      .or(or)
      .gte("created_at", since)
      .neq("id", input.leadId);
    const skipped = (recent?.length ?? 0) >= 3;

    const { data, error } = await svc
      .from("idea_pages")
      .insert({ inquiry_id: input.leadId, locale: loc(input.locale), status: skipped ? "skipped" : "questions_pending", error: skipped ? "Skipped: more than 3 briefs from this phone or email in 24 hours." : null })
      .select("token")
      .single();
    if (error || !data) {
      if (!isMissingSchemaObject(error)) console.error("[idea] create failed:", error?.message);
      return null;
    }
    if (skipped) return null;

    if (input.email && isPlausibleEmail(input.email)) {
      const mail = ideaLinkEmail({
        locale: loc(input.locale) as EmailLocale,
        name: input.name.split(/\s+/)[0] || input.name,
        // The public origin, never the request's (the site runs behind a tunnel).
        url: ideaPageUrl(data.token, input.locale),
      });
      const r = await sendEmailResult({ to: [input.email], replyTo: OWNER_EMAIL, ...mail, idempotencyKey: `idea-link-${data.token}` });
      if (!r.ok) console.error("[idea] link email failed:", r.error);
    }
    return data.token;
  } catch (err) {
    if (!isMissingSchemaObject(err)) console.error("[idea] create failed:", err);
    return null;
  }
}

// ── 2. the client page (anon, by token) ──────────────────────────────────────

export type PublicIdea = {
  status: IdeaRow["status"];
  locale: Locale;
  title: { en: string; ar: string };
  questions: IdeaQuestion[] | null;
  answered: boolean;
  visible: boolean;
  quoteRequested: boolean;
  ageSeconds: number;
};

export async function ideaByToken(token: string): Promise<PublicIdea | null> {
  if (!TOKEN_RE.test(token)) return null;
  const db = createPublicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("idea_by_token", { p_token: token });
  if (error) {
    if (!isMissingSchemaObject(error)) console.error("[idea] read failed:", error.message);
    return null;
  }
  const r = data as Record<string, unknown> | null;
  if (!r) return null;
  return {
    status: String(r.status) as IdeaRow["status"],
    locale: loc(String(r.locale)),
    title: { en: String(r.title_en ?? ""), ar: String(r.title_ar ?? "") },
    questions: Array.isArray(r.questions) ? (r.questions as IdeaQuestion[]) : null,
    answered: r.answered === true,
    visible: r.visible === true,
    quoteRequested: r.quote_requested === true,
    ageSeconds: Number(r.age_seconds) || 0,
  };
}

export async function ideaHtmlByToken(token: string): Promise<string | null> {
  if (!TOKEN_RE.test(token)) return null;
  const db = createPublicClient();
  if (!db) return null;
  const { data, error } = await db.rpc("idea_html_by_token", { p_token: token });
  if (error) {
    if (!isMissingSchemaObject(error)) console.error("[idea] html read failed:", error.message);
    return null;
  }
  return typeof data === "string" ? data : null;
}

/** Any stored page by token, visible or not. Only for a caller that checked super_admin. */
export async function ideaHtmlForOwner(token: string): Promise<string | null> {
  const db = createServiceClient();
  if (!db || !TOKEN_RE.test(token)) return null;
  const { data } = await db.from("idea_pages").select("html").eq("token", token).maybeSingle();
  return data?.html ?? null;
}

export async function submitIdeaAnswers(token: string, questions: IdeaQuestion[], answers: string[]): Promise<{ ok: boolean; reason?: string }> {
  const db = createPublicClient();
  if (!db || !TOKEN_RE.test(token)) return { ok: false, reason: "bad_token" };
  const { data, error } = await db.rpc("idea_submit_answers", { p_token: token, p_questions: questions, p_answers: answers });
  if (error) {
    console.error("[idea] answers failed:", error.message);
    return { ok: false, reason: "error" };
  }
  const r = data as { ok?: boolean; reason?: string } | null;
  return { ok: r?.ok === true, reason: r?.reason };
}

export async function requestIdeaQuote(token: string): Promise<boolean> {
  const db = createPublicClient();
  if (!db || !TOKEN_RE.test(token)) return false;
  const { data, error } = await db.rpc("idea_request_quote", { p_token: token });
  if (error) return false;
  const r = data as { ok?: boolean; first?: boolean; inquiry_id?: string; title_en?: string } | null;
  if (!r?.ok) return false;
  if (r.first && r.inquiry_id) {
    const svc = createServiceClient();
    const { data: lead } = svc ? await svc.from("inquiries").select("name").eq("id", r.inquiry_id).maybeSingle() : { data: null };
    await ownerNote({ kind: "quote" }, lead?.name ?? "Client", r.title_en ?? "", null, r.inquiry_id);
  }
  return true;
}

// ── 3. the Mac listener's jobs (CRON_SECRET routes) ──────────────────────────

export type IdeaJob = { id: string; kind: "questions" | "concept"; step: IdeaStep; model: string; system: string; prompt: string; ctx: StepCtx };

/** The brief as written, without the attachment paths (lib/brief/brief.ts starts it with "PROJECT BRIEF"). */
export function briefFromMessage(message: string): string {
  const i = message.indexOf("PROJECT BRIEF");
  return (i >= 0 ? message.slice(i) : message).slice(0, 8000);
}

const today = () => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Qatar" });

type JobData = { row: IdeaRow; brief: string; name: string; email: string | null };

async function loadJob(db: DbClient, id: string): Promise<JobData | null> {
  const { data: row } = await db.from("idea_pages").select("*").eq("id", id).maybeSingle();
  if (!row) return null;
  const { data: lead } = await db.from("inquiries").select("message, name, email").eq("id", row.inquiry_id).maybeSingle();
  return { row, brief: briefFromMessage(lead?.message ?? ""), name: lead?.name ?? "Client", email: lead?.email ?? null };
}

function buildPrompt(step: IdeaStep, d: JobData, ctx: StepCtx, problems: string[] = []): string {
  const locale = loc(d.row.locale);
  const questions = (d.row.questions as IdeaQuestion[] | null) ?? [];
  const answers = (d.row.answers as string[] | null) ?? [];
  switch (step) {
    case "questions":
      return questionsPrompt(d.brief, locale);
    case "plan":
      return planPrompt(d.brief, questions, answers, today());
    case "page":
      return pagePrompt(ctx.plan, questions, answers, locale, today());
    case "fix":
      return fixPrompt(ctx.html ?? "", problems);
    case "review":
      return reviewPrompt(ctx.html ?? "", ctx.plan);
  }
}

function job(step: IdeaStep, d: JobData, ctx: StepCtx, problems?: string[]): IdeaJob {
  return { id: d.row.id, kind: step === "questions" ? "questions" : "concept", step, model: MODELS[step], system: SYSTEM_PROMPT, prompt: buildPrompt(step, d, ctx, problems), ctx };
}

/**
 * The next job, claimed. Questions first (a client may be waiting on the page),
 * then concepts, oldest first. A concept stuck in `generating` for 30 minutes
 * goes back to the queue; after 3 attempts it fails.
 */
export async function claimNextJob(): Promise<IdeaJob | null> {
  const db = createServiceClient();
  if (!db) return null;
  const stale = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { data: stuck } = await db.from("idea_pages").select("id, attempts").eq("status", "generating").lt("claimed_at", stale);
  for (const s of stuck ?? []) {
    await db
      .from("idea_pages")
      .update(s.attempts >= 3 ? { status: "failed", error: "Timed out 3 times." } : { status: "answers_in", claimed_at: null })
      .eq("id", s.id)
      .eq("status", "generating");
  }

  const fresh = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: q } = await db
    .from("idea_pages")
    .select("id, claimed_at")
    .eq("status", "questions_pending")
    .or(`claimed_at.is.null,claimed_at.lt.${fresh}`)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (q) {
    let claim = db.from("idea_pages").update({ claimed_at: new Date().toISOString() }).eq("id", q.id).eq("status", "questions_pending");
    claim = q.claimed_at ? claim.eq("claimed_at", q.claimed_at) : claim.is("claimed_at", null);
    const { data: won } = await claim.select("id");
    const d = won?.length ? await loadJob(db, q.id) : null;
    if (d) return job("questions", d, { round: 0, fixes: 0 });
  }

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from("idea_pages").select("id", { count: "exact", head: true }).gte("generated_at", since);
  const { data: c } = await db.from("idea_pages").select("id, attempts").eq("status", "answers_in").order("answered_at").limit(1).maybeSingle();
  if (!c) return null;
  if ((count ?? 0) >= dailyLimit()) {
    await ownerNote({ kind: "limit", limit: dailyLimit() }, "Idea pages", "", null, null, `idea-limit-${since.slice(0, 10)}`);
    return null;
  }
  const { data: won } = await db
    .from("idea_pages")
    .update({ status: "generating", claimed_at: new Date().toISOString(), attempts: c.attempts + 1 })
    .eq("id", c.id)
    .eq("status", "answers_in")
    .select("id");
  const d = won?.length ? await loadJob(db, c.id) : null;
  return d ? job("plan", d, { round: 0, fixes: 0 }) : null;
}

/** One step's reply from the listener: store the result, or hand back the next step. */
export async function completeStep(input: { id: string; step: IdeaStep; ctx: StepCtx; reply: string | null; error?: string | null }): Promise<{ next: IdeaJob | null; status: string }> {
  const db = createServiceClient();
  if (!db) return { next: null, status: "no_service_key" };
  const d = await loadJob(db, input.id);
  if (!d) return { next: null, status: "gone" };
  // The owner turned it off (or it was answered by the fallback) while Claude was working.
  const expected = input.step === "questions" ? "questions_pending" : "generating";
  if (d.row.status !== expected) return { next: null, status: `stale:${d.row.status}` };

  const out = nextAfter(input.step, input.reply, input.ctx ?? { round: 0, fixes: 0 }, input.error);
  switch (out.action) {
    case "run":
      return { next: job(out.step, d, out.ctx, out.problems), status: "running" };
    case "save_questions": {
      await db
        .from("idea_pages")
        .update({ questions: out.questions, status: "questions_ready", questions_at: new Date().toISOString(), error: out.fallback ? "Standard questions (Claude's reply was not usable)." : null })
        .eq("id", d.row.id)
        .eq("status", "questions_pending");
      return { next: null, status: "questions_ready" };
    }
    case "fail": {
      await db.from("idea_pages").update({ status: "failed", error: out.reason.slice(0, 2000) }).eq("id", d.row.id);
      await ownerNote({ kind: "failed", reason: out.reason.slice(0, 600) }, d.name, "", null, d.row.inquiry_id);
      return { next: null, status: "failed" };
    }
    case "publish":
      return { next: null, status: await publish(db, d, out.html, out.plan, out.held) };
  }
}

async function publish(db: DbClient, d: JobData, html: string, plan: Plan, held: string | null): Promise<string> {
  const visible = autoSend() && !held;
  const { error } = await db
    .from("idea_pages")
    .update({
      html,
      title_en: plan.title.en,
      title_ar: plan.title.ar,
      summary_en: plan.summary.en,
      summary_ar: plan.summary.ar,
      status: "ready",
      visible,
      generated_at: new Date().toISOString(),
      error: held,
    })
    .eq("id", d.row.id);
  if (error) {
    console.error("[idea] publish failed:", error.message);
    await db.from("idea_pages").update({ status: "failed", error: `Store failed: ${error.message}`.slice(0, 2000) }).eq("id", d.row.id);
    return "failed";
  }
  const url = ideaPageUrl(d.row.token, d.row.locale);
  let sent = false;
  if (visible) sent = await sendReadyEmail(db, { ...d.row, title_en: plan.title.en, title_ar: plan.title.ar, summary_en: plan.summary.en, summary_ar: plan.summary.ar }, d.email);
  await ownerNote(held ? { kind: "held", reason: held.slice(0, 600) } : { kind: "ready", sent }, d.name, plan.title.en, url, d.row.inquiry_id);
  return held ? "held" : visible ? "published" : "ready_unsent";
}

/** The client's "your concept page is ready" email; never twice for one page. */
async function sendReadyEmail(db: DbClient, row: IdeaRow, email: string | null): Promise<boolean> {
  if (row.sent_at || !email || !isPlausibleEmail(email)) return false;
  const l = loc(row.locale);
  const mail = ideaReadyEmail({
    locale: l as EmailLocale,
    title: (l === "ar" ? row.title_ar : row.title_en) || row.title_en,
    summary: (l === "ar" ? row.summary_ar : row.summary_en) || row.summary_en,
    url: ideaPageUrl(row.token, l),
  });
  const r = await sendEmailResult({ to: [email], replyTo: OWNER_EMAIL, ...mail, idempotencyKey: `idea-ready-${row.token}` });
  if (!r.ok) {
    console.error("[idea] ready email failed:", r.error);
    return false;
  }
  await db.from("idea_pages").update({ sent_at: new Date().toISOString() }).eq("id", row.id).is("sent_at", null);
  return true;
}

async function ownerNote(event: OwnerIdeaEvent, name: string, title: string, pageUrl: string | null, leadId: string | null, idempotencyKey?: string): Promise<void> {
  const mail = ownerIdeaEmail({ event, name, title, pageUrl, leadId });
  const r = await sendEmailResult({ to: [OWNER_EMAIL], ...mail, ...(idempotencyKey ? { idempotencyKey } : {}) });
  if (!r.ok) console.error("[idea] owner email failed:", r.error);
}

// ── 4. the owner's buttons (dashboard; the caller checked super_admin) ───────

export type IdeaAdminAction = "send" | "regenerate" | "off" | "on";

export async function ideaAdminAction(leadId: string, action: IdeaAdminAction): Promise<{ ok: boolean; message?: string }> {
  const db = createServiceClient();
  if (!db) return { ok: false, message: "No service key." };
  const { data: row } = await db.from("idea_pages").select("*").eq("inquiry_id", leadId).maybeSingle();
  const { data: lead } = await db.from("inquiries").select("id, name, phone, email, locale").eq("id", leadId).maybeSingle();
  if (!lead) return { ok: false, message: "Lead not found." };

  if (!row) {
    if (action !== "regenerate") return { ok: false, message: "This lead has no idea page." };
    const { error } = await db.from("idea_pages").insert({ inquiry_id: leadId, locale: loc(lead.locale), status: "questions_pending" });
    return error ? { ok: false, message: error.message } : { ok: true, message: "Queued: questions first." };
  }

  if (action === "off") {
    await db.from("idea_pages").update({ status: "off", visible: false }).eq("id", row.id);
    return { ok: true, message: "Turned off: the link now shows \"not found\"." };
  }
  if (action === "on") {
    const status = row.html ? "ready" : row.answered_at ? "answers_in" : row.questions ? "questions_ready" : "questions_pending";
    await db.from("idea_pages").update({ status, error: null }).eq("id", row.id);
    return { ok: true, message: "Turned back on." };
  }
  if (action === "regenerate") {
    const status = row.answered_at ? "answers_in" : "questions_pending";
    await db.from("idea_pages").update({ status, visible: false, claimed_at: null, attempts: 0, error: null, ...(row.answered_at ? {} : { questions: null }) }).eq("id", row.id);
    return { ok: true, message: row.answered_at ? "Queued: a new concept page in about 10 minutes." : "Queued: new questions in about a minute." };
  }
  // send
  if (row.status !== "ready" || !row.html) return { ok: false, message: "The page is not ready yet." };
  await db.from("idea_pages").update({ visible: true, error: null }).eq("id", row.id);
  const sent = await sendReadyEmail(db, row, lead.email);
  return { ok: true, message: sent ? "Visible to the client, and emailed." : row.sent_at ? "Visible to the client (already emailed before)." : "Visible to the client (no valid client email: send them the link)." };
}

/** The dashboard card's read (the caller's RLS client, super_admin). */
export async function loadLeadIdea(db: DbClient, leadId: string): Promise<{ state: "missing" } | { state: "ok"; row: Omit<IdeaRow, "html"> & { has_html: boolean } | null }> {
  const { data, error } = await db
    .from("idea_pages")
    .select("id, inquiry_id, token, locale, status, questions, answers, answered_at, title_en, title_ar, summary_en, summary_ar, visible, error, attempts, claimed_at, questions_at, generated_at, sent_at, quote_requested_at, created_at, updated_at, html")
    .eq("inquiry_id", leadId)
    .maybeSingle();
  if (error) return isMissingSchemaObject(error) ? { state: "missing" } : { state: "ok", row: null };
  if (!data) return { state: "ok", row: null };
  const { html, ...rest } = data;
  return { state: "ok", row: { ...rest, has_html: !!html } };
}

/** For the daily report: the last 24 hours. */
export async function ideaStats(): Promise<{ generated: number; sent: number; failed: number; waiting: number } | null> {
  const db = createServiceClient();
  if (!db) return null;
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const head = () => db.from("idea_pages").select("id", { count: "exact", head: true });
  try {
    const [g, s, f, w] = await Promise.all([
      head().gte("generated_at", since),
      head().gte("sent_at", since),
      head().eq("status", "failed").gte("updated_at", since),
      head().in("status", ["questions_pending", "answers_in", "generating"]),
    ]);
    return { generated: g.count ?? 0, sent: s.count ?? 0, failed: f.count ?? 0, waiting: w.count ?? 0 };
  } catch {
    return null;
  }
}
