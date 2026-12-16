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
import { IMAGE_STEPS, MODELS, SYSTEM_PROMPT, fixPrompt, packPrompt, pagePrompt, planPrompt, questionsPrompt, reviewPrompt, type IdeaStep } from "./generator";
import { buildPack, catalogueText, packLines, type CatalogueItem } from "./pack";
import type { IdeaQuestion } from "./questions";
import { FAST_PRICE_QAR, PAYMENT_KEY, imagePaths, paymentOn, pickNext, type QueueRow } from "./queue";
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
  answeredAt: string | null;
  payRef: string | null;
  payClaimed: boolean;
  paid: boolean;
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
    answeredAt: typeof r.answered_at === "string" ? r.answered_at : null,
    payRef: typeof r.pay_ref === "string" ? r.pay_ref : null,
    payClaimed: r.pay_claimed === true,
    paid: r.paid === true,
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

/** The payment switch (store_settings 'idea_payment'). Any read error = off: nobody is held back. */
export async function ideaPaymentOn(): Promise<boolean> {
  const db = createServiceClient() ?? createPublicClient();
  if (!db) return false;
  const { data, error } = await db.from("store_settings").select("value").eq("key", PAYMENT_KEY).maybeSingle();
  return !error && paymentOn(data?.value);
}

/** The client's "I have sent the 10 QAR": once, then the owner is asked to check Fawran. */
export async function claimIdeaPayment(token: string): Promise<boolean> {
  const db = createPublicClient();
  if (!db || !TOKEN_RE.test(token)) return false;
  const { data, error } = await db.rpc("idea_claim_payment", { p_token: token });
  if (error) return false;
  const r = data as { ok?: boolean; first?: boolean; inquiry_id?: string; pay_ref?: string } | null;
  if (!r?.ok) return false;
  if (r.first && r.inquiry_id) {
    const svc = createServiceClient();
    const { data: lead } = svc ? await svc.from("inquiries").select("name").eq("id", r.inquiry_id).maybeSingle() : { data: null };
    await ownerNote({ kind: "payment", ref: r.pay_ref ?? "", amount: FAST_PRICE_QAR }, lead?.name ?? "Client", "", null, r.inquiry_id);
  }
  return true;
}

// ── 3. the Mac listener's jobs (CRON_SECRET routes) ──────────────────────────

/** `images`: how many of the brief's images go with this step (the listener fetches them once per job). */
export type IdeaJob = { id: string; kind: "questions" | "concept"; step: IdeaStep; model: string; system: string; prompt: string; ctx: StepCtx; images: number };

/** The brief as written, without the attachment paths (lib/brief/brief.ts starts it with "PROJECT BRIEF"). */
export function briefFromMessage(message: string): string {
  const i = message.indexOf("PROJECT BRIEF");
  return (i >= 0 ? message.slice(i) : message).slice(0, 8000);
}

const today = () => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Qatar" });

type JobData = { row: IdeaRow; brief: string; name: string; email: string | null; images: string[] };

async function loadJob(db: DbClient, id: string): Promise<JobData | null> {
  const { data: row } = await db.from("idea_pages").select("*").eq("id", id).maybeSingle();
  if (!row) return null;
  const { data: lead } = await db.from("inquiries").select("message, name, email").eq("id", row.inquiry_id).maybeSingle();
  const message = lead?.message ?? "";
  return { row, brief: briefFromMessage(message), name: lead?.name ?? "Client", email: lead?.email ?? null, images: imagePaths(message) };
}

/** The store parts the quote pack may pick from (published, real, not merged). */
async function loadCatalogue(db: DbClient): Promise<CatalogueItem[]> {
  const { data, error } = await db
    .from("parts")
    .select("sku, name, category, unit_price, stock_status")
    .eq("is_published", true)
    .eq("is_test", false)
    .is("merged_into", null)
    .order("category")
    .limit(2500);
  if (error) console.error("[idea] catalogue read failed:", error.message);
  return (data ?? []) as CatalogueItem[];
}

function buildPrompt(step: IdeaStep, d: JobData, ctx: StepCtx, problems: string[], catalogue: string): string {
  const locale = loc(d.row.locale);
  const questions = (d.row.questions as IdeaQuestion[] | null) ?? [];
  const answers = (d.row.answers as string[] | null) ?? [];
  const photos = d.images.length;
  switch (step) {
    case "questions":
      return questionsPrompt(d.brief, locale, photos);
    case "plan":
      return planPrompt(d.brief, questions, answers, today(), photos);
    case "page":
      return pagePrompt(ctx.plan, questions, answers, locale, today(), photos);
    case "fix":
      return fixPrompt(ctx.html ?? "", problems);
    case "review":
      return reviewPrompt(ctx.html ?? "", ctx.plan, ctx.notes);
    case "pack":
      return packPrompt(d.brief, ctx.plan, questions, answers, catalogue);
  }
}

async function job(db: DbClient, step: IdeaStep, d: JobData, ctx: StepCtx, problems: string[] = []): Promise<IdeaJob> {
  const catalogue = step === "pack" ? catalogueText(await loadCatalogue(db)) : "";
  // The pack keeps only the plan: the page itself is stored already.
  const keep = step === "pack" ? { round: 0, fixes: 0, plan: ctx.plan } : ctx;
  return {
    id: d.row.id,
    kind: step === "questions" ? "questions" : "concept",
    step,
    model: MODELS[step],
    system: SYSTEM_PROMPT,
    prompt: buildPrompt(step, d, keep, problems, catalogue),
    ctx: keep,
    images: IMAGE_STEPS.includes(step) ? d.images.length : 0,
  };
}

/** One of the brief's images, for the listener (it resizes and caches it). */
export async function ideaImage(id: string, n: number): Promise<{ bytes: ArrayBuffer; type: string } | null> {
  const db = createServiceClient();
  if (!db) return null;
  const d = await loadJob(db, id);
  const path = d?.images[n];
  if (!path) return null;
  const { data, error } = await db.storage.from("quote-uploads").download(path);
  if (error || !data) return null;
  return { bytes: await data.arrayBuffer(), type: data.type || "application/octet-stream" };
}

/**
 * The next job, claimed. `kind` picks one queue: "questions" (a client may be
 * waiting on the page) or "concept"; none = questions first, then concepts.
 * Concepts follow lib/idea/queue.ts (paid first; free after 24 hours while the
 * payment switch is on). A concept stuck in `generating` for 30 minutes goes
 * back to the queue; after 3 attempts it fails.
 */
export async function claimNextJob(kind?: "questions" | "concept"): Promise<IdeaJob | null> {
  const db = createServiceClient();
  if (!db) return null;
  if (kind !== "concept") {
    const q = await claimQuestions(db);
    if (q || kind === "questions") return q;
  }
  return claimConcept(db);
}

async function claimQuestions(db: DbClient): Promise<IdeaJob | null> {
  const fresh = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: q } = await db
    .from("idea_pages")
    .select("id, claimed_at")
    .eq("status", "questions_pending")
    .or(`claimed_at.is.null,claimed_at.lt.${fresh}`)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!q) return null;
  let claim = db.from("idea_pages").update({ claimed_at: new Date().toISOString() }).eq("id", q.id).eq("status", "questions_pending");
  claim = q.claimed_at ? claim.eq("claimed_at", q.claimed_at) : claim.is("claimed_at", null);
  const { data: won } = await claim.select("id");
  const d = won?.length ? await loadJob(db, q.id) : null;
  return d ? job(db, "questions", d, { round: 0, fixes: 0 }) : null;
}

async function releaseStuck(db: DbClient): Promise<void> {
  const stale = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { data: stuck } = await db.from("idea_pages").select("id, attempts").eq("status", "generating").lt("claimed_at", stale);
  for (const s of stuck ?? []) {
    await db
      .from("idea_pages")
      .update(s.attempts >= 3 ? { status: "failed", error: "Timed out 3 times." } : { status: "answers_in", claimed_at: null })
      .eq("id", s.id)
      .eq("status", "generating");
  }
}

async function claimConcept(db: DbClient): Promise<IdeaJob | null> {
  await releaseStuck(db);
  const { data: rows } = await db.from("idea_pages").select("id, attempts, answered_at, paid_at, retry_at").eq("status", "answers_in").order("answered_at").limit(100);
  const c = pickNext((rows ?? []) as QueueRow[], await ideaPaymentOn(), Date.now());
  if (!c) return null;
  if (!c.paid_at && (await builtToday(db)) >= dailyLimit()) {
    const day = new Date().toISOString().slice(0, 10);
    await ownerNote({ kind: "limit", limit: dailyLimit() }, "Idea pages", "", null, null, `idea-limit-${day}`);
    return null;
  }
  const { data: won } = await db
    .from("idea_pages")
    .update({ status: "generating", claimed_at: new Date().toISOString(), attempts: c.attempts + 1, retry_at: null })
    .eq("id", c.id)
    .eq("status", "answers_in")
    .select("id");
  const d = won?.length ? await loadJob(db, c.id) : null;
  return d ? job(db, "plan", d, { round: 0, fixes: 0 }) : null;
}

async function builtToday(db: DbClient): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from("idea_pages").select("id", { count: "exact", head: true }).gte("generated_at", since);
  return count ?? 0;
}

/** One step's reply from the listener: store the result, or hand back the next step. */
export async function completeStep(input: { id: string; step: IdeaStep; ctx: StepCtx; reply: string | null; error?: string | null }): Promise<{ next: IdeaJob | null; status: string }> {
  const db = createServiceClient();
  if (!db) return { next: null, status: "no_service_key" };
  const d = await loadJob(db, input.id);
  if (!d) return { next: null, status: "gone" };
  // The owner turned it off (or it was answered by the fallback) while Claude was working.
  const expected = input.step === "questions" ? "questions_pending" : input.step === "pack" ? "ready" : "generating";
  if (d.row.status !== expected) return { next: null, status: `stale:${d.row.status}` };

  const out = nextAfter(input.step, input.reply, input.ctx ?? { round: 0, fixes: 0 }, input.error);
  switch (out.action) {
    case "run":
      return { next: await job(db, out.step, d, out.ctx, out.problems), status: "running" };
    case "requeue":
      return { next: null, status: await requeue(db, d, out.reason) };
    case "save_pack":
      return { next: null, status: await savePack(db, d, out.pack) };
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
    case "publish": {
      const status = await publish(db, d, out.html, out.plan, out.held);
      const next = status === "failed" ? null : await job(db, "pack", { ...d, row: { ...d.row, status: "ready" } }, input.ctx);
      return { next, status };
    }
  }
}

/** A step that failed twice: back to the queue in 15 minutes (a usage limit or a slow hour passes); after 3 attempts it fails. */
async function requeue(db: DbClient, d: JobData, reason: string): Promise<string> {
  if (d.row.attempts >= 3) {
    await db.from("idea_pages").update({ status: "failed", error: reason.slice(0, 2000) }).eq("id", d.row.id);
    await ownerNote({ kind: "failed", reason: reason.slice(0, 600) }, d.name, "", null, d.row.inquiry_id);
    return "failed";
  }
  const retry = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await db.from("idea_pages").update({ status: "answers_in", claimed_at: null, retry_at: retry, error: reason.slice(0, 2000) }).eq("id", d.row.id).eq("status", "generating");
  return "requeued";
}

/** The owner's quote pack: stored on the row (internal) and emailed to the owner. */
async function savePack(db: DbClient, d: JobData, raw: Record<string, unknown> | null): Promise<string> {
  if (!raw) return "pack_unreadable";
  const pack = buildPack(raw, await loadCatalogue(db));
  const { error } = await db.from("idea_pages").update({ pack, pack_at: new Date().toISOString() }).eq("id", d.row.id);
  if (error) console.error("[idea] pack save failed:", error.message);
  await ownerNote({ kind: "pack", lines: packLines(pack) }, d.name, d.row.title_en, null, d.row.inquiry_id, `idea-pack-${d.row.id}`);
  return "pack_saved";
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

export type IdeaAdminAction = "send" | "regenerate" | "off" | "on" | "paid";

/** The owner's switch: charge 10 QAR for an immediate page (free pages wait 24 hours). */
export async function setIdeaPayment(enabled: boolean): Promise<boolean> {
  const db = createServiceClient();
  if (!db) return false;
  const { error } = await db.from("store_settings").upsert({ key: PAYMENT_KEY, value: { enabled }, updated_at: new Date().toISOString() });
  return !error;
}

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

  if (action === "paid") {
    if (row.paid_at) return { ok: true, message: "Already marked as paid." };
    await db.from("idea_pages").update({ paid_at: new Date().toISOString(), retry_at: null }).eq("id", row.id);
    return { ok: true, message: row.status === "answers_in" ? "Paid: the page starts within a minute." : "Paid: it goes first once the client has answered." };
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
    .select("id, inquiry_id, token, locale, status, questions, answers, answered_at, title_en, title_ar, summary_en, summary_ar, visible, error, attempts, claimed_at, questions_at, generated_at, sent_at, quote_requested_at, created_at, updated_at, html, pay_ref, pay_claimed_at, paid_at, retry_at, pack, pack_at")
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
