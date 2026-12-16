// The idea-page emails (migration 0118). Pure: each returns subject, html, text.
// Client emails go out in the brief's language; owner emails in English, in
// the same branded shell as the "New project brief" alert.

import { renderBrandedEmail, type EmailLocale } from "@/lib/email/brand-layout";
import { leadsDashboardUrl, renderOwnerEmail } from "@/lib/email/lead-email";

export type Mail = { subject: string; html: string; text: string };

const LINK_COPY = {
  en: {
    subject: "Your project page: a few questions first",
    title: (n: string) => `Thank you, ${n}. We have your brief.`,
    body: [
      "Next, please answer a few short questions about your idea. They are written for your project and take about two minutes.",
      "When you send your answers, we prepare your concept page with a 3D model of the product, and email you when it is ready.",
    ],
    button: "Open my project page",
    next: "What happens next: your answers, then your concept page, then a quote from our engineer, then the build.",
  },
  ar: {
    subject: "صفحة مشروعك: بعض الأسئلة أولاً",
    title: (n: string) => `شكراً لك يا ${n}، وصلنا ملخص مشروعك.`,
    body: [
      "الخطوة التالية: أجب عن بعض الأسئلة القصيرة عن فكرتك. كُتبت خصيصاً لمشروعك وتستغرق دقيقتين تقريباً.",
      "عند إرسال إجاباتك نجهّز صفحة المفهوم مع نموذج ثلاثي الأبعاد للمنتج، ونرسل لك بريداً عندما تكون جاهزة.",
    ],
    button: "افتح صفحة مشروعي",
    next: "الخطوات التالية: إجاباتك، ثم صفحة المفهوم، ثم عرض من مهندسنا، ثم التنفيذ.",
  },
} as const;

/** Sent by the website the moment the brief is saved. */
export function ideaLinkEmail(i: { locale: EmailLocale; name: string; url: string; siteUrl?: string }): Mail {
  const c = LINK_COPY[i.locale === "ar" ? "ar" : "en"];
  const { html, text } = renderBrandedEmail({
    locale: i.locale,
    title: c.title(i.name),
    preheader: c.body[0],
    paragraphs: [...c.body, c.next],
    buttons: [{ label: c.button, url: i.url }],
    siteUrl: i.siteUrl,
  });
  return { subject: c.subject, html, text };
}

const READY_COPY = {
  en: {
    subject: (t: string) => `Your concept page is ready: ${t}`,
    title: "Your concept page is ready",
    thanks: "Thank you for your answers. Here is the first concept of your product: a 3D model you can turn and open, the key sizes, how it works and what we would build.",
    button: "Open your concept page",
    next: "What happens next: our engineer reviews the concept and sends you a quote within one working day. Press \"Ask for a quote\" on the page, or reply to this email.",
  },
  ar: {
    subject: (t: string) => `صفحة المفهوم جاهزة: ${t}`,
    title: "صفحة المفهوم جاهزة",
    thanks: "شكراً على إجاباتك. هذا المفهوم الأول لمنتجك: نموذج ثلاثي الأبعاد يمكنك تدويره وفتحه، والمقاسات الرئيسية، وطريقة العمل، وما سننفذه.",
    button: "افتح صفحة المفهوم",
    next: "الخطوة التالية: يراجع مهندسنا المفهوم ويرسل لك عرضاً خلال يوم عمل واحد. اضغط \"اطلب عرضاً\" في الصفحة، أو رد على هذا البريد.",
  },
} as const;

export function ideaReadyEmail(i: { locale: EmailLocale; title: string; summary: string; url: string; siteUrl?: string }): Mail {
  const c = READY_COPY[i.locale === "ar" ? "ar" : "en"];
  const { html, text } = renderBrandedEmail({
    locale: i.locale,
    title: c.title,
    preheader: i.title,
    paragraphs: [c.thanks, i.summary, c.next].filter(Boolean),
    buttons: [{ label: c.button, url: i.url }],
    siteUrl: i.siteUrl,
  });
  return { subject: c.subject(i.title), html, text };
}

export type OwnerIdeaEvent =
  | { kind: "ready"; sent: boolean }
  | { kind: "held"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "quote" }
  | { kind: "limit"; limit: number }
  | { kind: "payment"; ref: string; amount: number }
  | { kind: "pack"; lines: string[] };

/** The owner's short note about one idea page. */
export function ownerIdeaEmail(i: { event: OwnerIdeaEvent; name: string; title: string; pageUrl: string | null; leadId: string | null; siteUrl?: string }): Mail {
  const dash = i.leadId ? `${leadsDashboardUrl(i.siteUrl)}/${i.leadId}` : leadsDashboardUrl(i.siteUrl);
  const e = i.event;
  const who = i.title ? `${i.name}: ${i.title}` : i.name;
  const copy: Record<OwnerIdeaEvent["kind"], { subject: string; title: string; body: string }> = {
    ready: {
      subject: `Idea page ready for ${who}`,
      title: "Idea page ready",
      body: e.kind === "ready" && e.sent ? "The client has the link by email." : "Automatic sending is off or there is no client email: send it from the lead in the dashboard.",
    },
    held: {
      subject: `Idea page held for you: ${who}`,
      title: "Idea page held for your review",
      body: `The page passed the code check but the review still had doubts, so the client does not see it yet. Open it, then press "Send to client" or "Regenerate". ${e.kind === "held" ? e.reason : ""}`,
    },
    failed: {
      subject: `Idea page failed: ${who}`,
      title: "Idea page could not be built",
      body: `${e.kind === "failed" ? e.reason : ""} Press "Regenerate" on the lead, or reply to the client yourself.`,
    },
    quote: {
      subject: `Quote requested: ${who}`,
      title: "The client asked for a quote",
      body: "They read their concept page and pressed \"Ask for a quote\". Write the quote on the lead.",
    },
    limit: {
      subject: "Idea pages: daily limit reached",
      title: "Daily limit reached",
      body: `${e.kind === "limit" ? e.limit : ""} idea pages were built in the last 24 hours. New ones wait until the count drops, or raise IDEA_DAILY_LIMIT.`,
    },
    payment: {
      subject: `Fawran payment to check: ${e.kind === "payment" ? e.ref : ""} (${who})`,
      title: "A client says they paid for a fast concept page",
      body: e.kind === "payment" ? `Check your Fawran account for ${e.amount} QAR with the reference ${e.ref}. When it is there, press "Payment received" on the lead: the page is built at once. Until then it waits as a free page.` : "",
    },
    pack: {
      subject: `Quote pack: ${who}`,
      title: "Quote pack (internal)",
      body: "For you only: the client never sees this. Full detail on the lead.",
    },
  };
  const c = copy[e.kind];
  const { html, text } = renderOwnerEmail({
    title: c.title,
    preheader: c.subject,
    paragraphs: [c.body, ...(e.kind === "pack" ? e.lines : [])],
    facts: [{ label: "Client", value: who }],
    buttons: [
      ...(i.pageUrl ? [{ label: "Open idea page", url: i.pageUrl }] : []),
      { label: "Open the lead", url: dash, variant: "secondary" as const },
    ],
    siteUrl: i.siteUrl,
  });
  return { subject: c.subject, html, text };
}
