// Email: a store order was marked delivered (0042 trigger; the backend also
// records a ledger entry, which the email does not mention). A thank-you.
// payload: { ref, order_short } — optional. circuit_credits / cad_credits may
// still be present in the payload; the text does not use them.

import { buildEmail, str, type RenderArgs, type Rendered } from "./layout";

export function render({ locale, payload, links }: RenderArgs): Rendered {
  const order = str(payload.order_short);

  if (locale === "ar") {
    return buildEmail({
      locale,
      links,
      subject: order ? `شكرًا لطلبك رقم ${order}` : "شكرًا لطلبك",
      headline: order ? `تم تسليم طلبك رقم ${order}.` : "تم تسليم طلبك.",
      paragraphs: ["شكرًا لطلبك من Gestaltung360. يمكنك متابعة تصميم مشروعك القادم في أي وقت."],
      cta: { label: "افتح مشاريعي", url: links.projectsUrl },
    });
  }

  return buildEmail({
    locale,
    links,
    subject: order ? `Thank you for your order #${order}` : "Thank you for your order",
    headline: order ? `Your order #${order} has been delivered.` : "Your order has been delivered.",
    paragraphs: ["Thank you for ordering from Gestaltung360. You can keep designing your next project any time."],
    cta: { label: "Open my projects", url: links.projectsUrl },
  });
}
