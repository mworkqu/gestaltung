// Email: the owner adjusted the account by hand (dashboard > AI credits).
// payload: { ref, amount, credit_kind, note }. Only the sign of `amount`
// matters to the reader: positive = account updated, negative = adjusted.
// The wording never mentions the ledger behind it.

import { buildEmail, num, str, type RenderArgs, type Rendered } from "./layout";

export function render({ locale, payload, links }: RenderArgs): Rendered {
  const negative = Math.round(num(payload.amount, 0)) < 0;
  const note = str(payload.note);

  if (locale === "ar") {
    const tail = note ? `: ${note}` : ".";
    return buildEmail({
      locale,
      links,
      subject: negative ? "تم تعديل حسابك" : "تم تحديث حسابك",
      headline: negative ? `أجرينا تعديلًا على حسابك${tail}` : `حدّثنا حسابك${tail}`,
      paragraphs: [
        negative
          ? "إن كان لديك سؤال عن ذلك فراسلنا على واتساب."
          : "يمكنك الآن متابعة تصميم مشاريعك على Gestaltung360.",
      ],
      cta: { label: "افتح مشاريعي", url: links.projectsUrl },
    });
  }

  const tail = note ? `: ${note}` : ".";
  return buildEmail({
    locale,
    links,
    subject: negative ? "Your account has been adjusted" : "Your account has been updated",
    headline: negative ? `We have adjusted your account${tail}` : `We have updated your account${tail}`,
    paragraphs: [
      negative
        ? "If you have a question about it, message us on WhatsApp."
        : "You can continue designing your projects on Gestaltung360 now.",
    ],
    cta: { label: "Open my projects", url: links.projectsUrl },
  });
}
