// Shared pieces of the notification emails (Phase I): payload readers, number
// and date wording for EN/AR, the common "how to use your credit" text and the
// one HTML/text shell every kind goes through. Pure — no I/O, safe in tests.

import { escapeHtml } from "@/lib/email";
import { BRAND, renderBrandedEmail } from "@/lib/email/brand-layout";
import { COMPANY } from "@/lib/company";
import { CAD_GENERATIONS, CREDIT_QAR, REDEEM_DAYS } from "@/lib/credits/constants";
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

export type CreditWord = "circuit" | "cad" | "any";
/** Arabic grammatical case of the counted noun: subject / object / after a preposition. */
export type ArCase = "nom" | "acc" | "gen";

/**
 * "3 circuit credits", "1 CAD credit", Arabic with number agreement:
 * 1 → "رصيد مخطط توصيل واحد", 2 → "رصيدا مخطط توصيل" (رصيدي in object/prepositional use),
 * 3-10 → "N أرصدة مخططات التوصيل", 11+ → "N رصيد مخططات التوصيل". `any` = credits of unspecified kind.
 */
export function creditCount(n: number, word: CreditWord, locale: NotificationLocale, arCase: ArCase = "acc"): string {
  const count = Math.max(0, Math.round(n));
  if (locale === "en") {
    const noun = word === "circuit" ? "circuit credit" : word === "cad" ? "CAD credit" : "credit";
    return `${count} ${noun}${count === 1 ? "" : "s"}`;
  }
  // "توصيل" alone also means delivery, and "CAD" is untranslated, so the kind
  // is spelled out: wiring-diagram credits / 3D-model credits (F-050). The
  // noun after the credit is singular for 1-2 and plural from 3.
  const plural = count >= 3;
  const tail =
    word === "circuit"
      ? plural ? " مخططات التوصيل" : " مخطط توصيل"
      : word === "cad"
        ? plural ? " النماذج ثلاثية الأبعاد" : " نموذج ثلاثي الأبعاد"
        : "";
  if (count === 0) return `لا أرصدة${tail ? ` ${word === "circuit" ? "مخططات التوصيل" : "النماذج ثلاثية الأبعاد"}` : ""}`;
  if (count === 1) return `رصيد${tail} واحد${arCase === "acc" ? "ًا" : ""}`;
  if (count === 2) return `${arCase === "nom" ? "رصيدا" : "رصيدي"}${tail}`;
  if (count <= 10) return `${count} أرصدة${tail}`;
  return `${count} رصيد${arCase === "acc" && !tail ? "ًا" : ""}${tail}`;
}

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
    howTitle: "How to use your credits",
    how: [
      `Every circuit drawing (wiring diagram and schematic) costs 1 circuit credit; the parts list is free. 1 CAD credit covers one CAD session for a 3D model, with up to ${CAD_GENERATIONS} versions.`,
      `Every credit you spend comes back as a QAR ${CREDIT_QAR} discount on any order with us (parts, 3D printing, laser or CNC) within ${REDEEM_DAYS} days, applied at checkout. Credits are never refunded as cash.`,
    ],
    howLink: "See how credits work",
    help: "Questions? Message us on WhatsApp",
    unsubscribe: "Unsubscribe from these emails",
    reason: "You are receiving this email because you have an account on Gestaltung360.",
    orderReason: "You are receiving this email because you placed an order with Gestaltung360.",
  },
  ar: {
    brandStrip: `${COMPANY.legalNameAr} · س.ت ${COMPANY.crNumber}`,
    howTitle: "كيف تستخدم أرصدتك",
    how: [
      `كل رسم للدائرة (مخطط التوصيل والمخطط الكهربائي) يكلّف رصيد مخطط توصيل واحدًا، وقائمة القطع مجانية. رصيد النموذج ثلاثي الأبعاد الواحد يغطي جلسة نموذج ثلاثي الأبعاد بحتى ${CAD_GENERATIONS} نسخ.`,
      `كل رصيد تستخدمه يعود إليك كخصم ${CREDIT_QAR} ر.ق على أي طلب معنا (قطع، طباعة ثلاثية الأبعاد، قص ليزر أو CNC) خلال ${REDEEM_DAYS} يومًا، ويُطبَّق عند إتمام الطلب. لا تُستردّ الأرصدة نقدًا أبدًا.`,
    ],
    howLink: "تعرّف على كيفية عمل الأرصدة",
    help: "لديك سؤال؟ راسلنا على واتساب",
    unsubscribe: "إلغاء الاشتراك في هذه الرسائل",
    reason: "وصلتك هذه الرسالة لأن لديك حسابًا في Gestaltung360.",
    orderReason: "وصلتك هذه الرسالة لأنك طلبت من Gestaltung360.",
  },
} as const;

export function creditsPageUrl(links: NotificationLinks, locale: NotificationLocale): string {
  // "How credits work" lives on /pricing#credits (P1-06); old /credits links 308 there.
  return `${links.siteUrl.replace(/\/+$/, "")}/${locale}/pricing#credits`;
}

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
  /** Include the shared "how to use your credits" block. Off unless asked for (2026-12-01: credits are no longer shown to customers). */
  howTo?: boolean;
  /** One-tap rating row under the button: a question + one link per score. */
  rating?: { question: string; options: { label: string; url: string }[] };
  /** Order emails: "because you placed an order" instead of "because you have an account". */
  orderEmail?: boolean;
};

export function buildEmail(doc: EmailDoc): Rendered {
  const { locale, links } = doc;
  const c = COPY[locale];
  const howTo = doc.howTo === true;
  const learnUrl = creditsPageUrl(links, locale);
  const unsub = links.unsubscribeUrl.trim();
  const reason = doc.orderEmail ? c.orderReason : c.reason;
  const rating = doc.rating?.options.length ? doc.rating : null;
  const e = escapeHtml;

  // Sections the shared shell has no slot for: the one-tap rating row and the
  // "how to use your credits" box. Plain-text twins carry their links.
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
  const how = howTo
    ? [
        `<div style="margin:20px 0 0;padding:14px 16px;border-radius:12px;background:${BRAND.recessed};border:1px solid ${BRAND.border}">`,
        `<p style="margin:0 0 8px;font-weight:bold;color:${BRAND.ink}">${e(c.howTitle)}</p>`,
        ...c.how.map((p) => `<p style="margin:0 0 10px;font-size:14px;line-height:1.6;color:${BRAND.body}">${e(p)}</p>`),
        `<p style="margin:0;font-size:14px"><a href="${e(learnUrl)}" style="color:${BRAND.cobalt}">${e(c.howLink)}</a></p>`,
        `</div>`,
      ].join("")
    : "";
  const afterText = [
    ...(rating ? [rating.question, ...rating.options.map((o) => `${o.label}: ${o.url}`)] : []),
    ...(howTo ? [...(rating ? [""] : []), c.howTitle, ...c.how.flatMap((p) => ["", p]), "", `${c.howLink}: ${learnUrl}`] : []),
  ].join("\n");

  const { html, text } = renderBrandedEmail({
    locale,
    title: doc.headline,
    preheader: doc.paragraphs[0],
    paragraphs: doc.paragraphs,
    facts: doc.facts?.map((f) => ({ label: f.label, value: f.value, ltr: false })),
    buttons: [{ label: doc.cta.label, url: doc.cta.url }],
    afterHtml: ratingHtml + how,
    afterText,
    footer: { reason, unsubscribe: unsub ? { label: c.unsubscribe, url: unsub } : undefined },
    siteUrl: links.siteUrl,
  });
  return { subject: doc.subject, text, html };
}
