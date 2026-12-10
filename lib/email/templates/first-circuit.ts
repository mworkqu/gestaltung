// Email: the user's first drawn circuit. payload: { ref, project_id,
// project_name }. circuit_balance / cad_balance may still be present; the
// text does not use them. Sent once per user, after the first circuit is
// drawn (0046 trigger on projects.free_wiring_used).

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
        name ? `تم رسم دائرة مشروعك «${name}».` : "تم رسم دائرتك.",
        "افتح مشروعك لترى التوصيلات وقائمة القطع.",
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
      name ? `The circuit for “${name}” is drawn.` : "Your circuit is drawn.",
      "Open your project to see the wiring and the parts list.",
    ],
    cta: { label: hasProject ? "Open my project" : "Open my projects", url },
  });
}
