// Email: the user's first drawn circuit. payload: { ref, project_id,
// project_name, circuit_balance?, cad_balance? }. Sent once per user, after
// the first circuit is drawn (0046 trigger on projects.free_wiring_used).
// 2026-12-01: says nothing about balances; the circuit is part of the
// project's full report (the balances in the payload are ignored).

import { buildEmail, str, type RenderArgs, type Rendered } from "./layout";

export function render({ locale, payload, links }: RenderArgs): Rendered {
  const name = str(payload.project_name);
  const url = links.projectUrl ?? links.projectsUrl;
  const hasProject = !!links.projectUrl;

  if (locale === "ar") {
    return buildEmail({
      locale,
      links,
      subject: "دائرتك الأولى جاهزة",
      headline: "دائرتك الأولى جاهزة.",
      paragraphs: [
        `${name ? `رُسمت دائرة مشروعك «${name}»` : "رُسمت دائرتك"}. تجد مخطط التوصيل والمخطط الكهربائي في مشروعك.`,
        "الخطوة التالية: راجع التوصيلات، ثم أضف القطع إلى سلتك أو اسأل مهندسنا عن التصنيع.",
      ],
      cta: { label: hasProject ? "افتح مشروعي" : "افتح مشاريعي", url },
    });
  }

  return buildEmail({
    locale,
    links,
    subject: "Your first circuit is ready",
    headline: "Your first circuit is ready.",
    paragraphs: [
      `${name ? `The circuit for “${name}” is drawn` : "Your circuit is drawn"}. The wiring diagram and the schematic are in your project.`,
      "Next: check the wiring, then add the parts to your cart or ask our engineer about making it.",
    ],
    cta: { label: hasProject ? "Open my project" : "Open my projects", url },
  });
}
