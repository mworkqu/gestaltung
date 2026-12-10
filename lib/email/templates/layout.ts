// Shared pieces of the notification emails (Phase I): payload readers, number
// and date wording for EN/AR and the one HTML/text shell every kind goes through. Pure — no I/O, safe in tests.

import { escapeHtml } from "@/lib/email";
import { BRAND, renderBrandedEmail } from "@/lib/email/brand-layout";
import { COMPANY } from "@/lib/company";
import { intlTag, type Locale } from "@/lib/locale";

export type NotificationLocale = Locale;

export type NotificationLinks = {
  siteUrl: string;
  projectsUrl: string;
  storeUrl: string;
  projectUrl?: string;
  /** /<locale>/orders/<id>, order emails only. */
  orderUrl?: string;
  /** Five one-tap score links (1 → 5), order_delivered only. */
  ratingUrls?: string[];
  /** Empty for transactional (order) emails: the footer then has no unsubscribe line. */
  unsubscribeUrl: string;
  whatsappUrl: string;
};

export type RenderArgs = {
  locale: NotificationLocale;
  payload: Record<string, unknown>;
  links: NotificationLinks;
};

export type Rendered = { subject: string; text: string; html: string };

// ─── payload readers (never throw) ──────────────────────────────────────────

/** A trimmed, single-line string from the payload; `fallback` when missing/blank. */
export function str(v: unknown, fallback = ""): string {
  if (typeof v === "string") {
    const s = v.replace(/\s+/g, " ").trim();
    return s || fallback;
  }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return fallback;
}

/** A finite number from the payload (numbers or numeric strings); else `fallback`. */
export function num(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

/** Like `num` but undefined when absent (for optional balances). */
export function optNum(v: unknown): number | undefined {
  const n = num(v, NaN);
  return Number.isNaN(n) ? undefined : n;
}

// ─── wording helpers ────────────────────────────────────────────────────────

/** "QAR 20" / "20 ر.ق". */
export function qar(amount: number, locale: NotificationLocale): string {
  const n = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return locale === "ar" ? `${n} ر.ق` : `QAR ${n}`;
}

/** A date in Qatar time, Latin digits: "31 October 2026" / "31 أكتوبر 2026". Null when unparseable. */
export function formatDate(value: unknown, locale: NotificationLocale): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(intlTag(locale), {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Qatar",
    }).format(d);
  } catch {
    return null;
  }
}

// ─── shared copy ────────────────────────────────────────────────────────────

const COPY = {
  en: {
    brandStrip: `${COMPANY.legalNameEn} · C.R. ${COMPANY.crNumber}`,
    help: "Questions? Message us on WhatsApp",
    unsubscribe: "Unsubscribe from these emails",
    reason: "You are receiving this email because you have an account on Gestaltung360.",
    orderReason: "You are receiving this email because you placed an order with Gestaltung360.",
  },
  ar: {
    brandStrip: `${COMPANY.legalNameAr} · س.ت ${COMPANY.crNumber}`,
    help: "لديك سؤال؟ راسلنا على واتساب",
    unsubscribe: "إلغاء الاشتراك في هذه الرسائل",
    reason: "وصلتك هذه الرسالة لأن لديك حسابًا في Gestaltung360.",
    orderReason: "وصلتك هذه الرسالة لأنك طلبت من Gestaltung360.",
  },
} as const;

// ─── the shell ──────────────────────────────────────────────────────────────

export type EmailDoc = {
  locale: NotificationLocale;
  links: NotificationLinks;
  subject: string;
  headline: string;
  /** Plain-text paragraphs (escaped on the way into HTML). */
  paragraphs: string[];
  /** Optional label/value lines (e.g. balances). */
  facts?: { label: string; value: string }[];
  cta: { label: string; url: string };
  /** One-tap rating row under the button: a question + one link per score. */
  rating?: { question: string; options: { label: string; url: string }[] };
  /** Order emails: "because you placed an order" instead of "because you have an account". */
  orderEmail?: boolean;
};

export function buildEmail(doc: EmailDoc): Rendered {
  const { locale, links } = doc;
  const c = COPY[locale];
  const unsub = links.unsubscribeUrl.trim();
  const reason = doc.orderEmail ? c.orderReason : c.reason;
  const rating = doc.rating?.options.length ? doc.rating : null;
  const e = escapeHtml;

  // Sections the shared shell has no slot for: the one-tap rating row.
  // Its plain-text twin carries the links.
  const ratingHtml = rating
    ? [
        `<p style="margin:18px 0 8px;font-weight:bold;color:${BRAND.ink}">${e(rating.question)}</p>`,
        `<table role="presentation" style="border-collapse:separate;border-spacing:6px 0;margin:0 0 6px"><tr>`,
        ...rating.options.map(
          (o) =>
            `<td><a href="${e(o.url)}" style="display:inline-block;min-width:40px;padding:10px 0;border-radius:10px;border:1px solid ${BRAND.border};background:${BRAND.white};color:${BRAND.ink};text-align:center;text-decoration:none;font-weight:bold;font-size:16px">${e(o.label)}</a></td>`
        ),
        `</tr></table>`,
      ].join("")
    : "";
  const afterText = rating ? [rating.question, ...rating.options.map((o) => `${o.label}: ${o.url}`)].join("\n") : "";

  const { html, text } = renderBrandedEmail({
    locale,
    title: doc.headline,
    preheader: doc.paragraphs[0],
    paragraphs: doc.paragraphs,
    facts: doc.facts?.map((f) => ({ label: f.label, value: f.value, ltr: false })),
    buttons: [{ label: doc.cta.label, url: doc.cta.url }],
    afterHtml: ratingHtml,
    afterText,
    footer: { reason, unsubscribe: unsub ? { label: c.unsubscribe, url: unsub } : undefined },
    siteUrl: links.siteUrl,
  });
  return { subject: doc.subject, text, html };
}
