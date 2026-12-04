// Per-page <title> and meta description (audit #56). Copy lives in the Meta
// namespace of messages/*.json as <key>Title / <key>Description. Canonical,
// hreflang, Open Graph and Twitter come from pageMetadata() in lib/seo.ts.

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { pageMetadata } from "@/lib/seo";

export type MetaKey =
  | "store"
  | "cart"
  | "checkout"
  | "success"
  | "about"
  | "connect"
  | "contact"
  | "feedback"
  | "drawing"
  | "students"
  | "schools"
  | "schoolClasses"
  | "join"
  | "trust"
  | "institutions"
  | "institutionsProposal"
  | "pricing"
  | "caseStudies"
  | "partnersSchools"
  | "partnersAccelerators"
  | "signIn"
  | "signUp"
  | "dashboard";

// Where each page lives (no locale prefix) and whether it is private. Layouts
// that use metaFor() cover whole areas, so a private area is noindex.
const PAGES: Record<MetaKey, { path: string; noindex?: boolean }> = {
  store: { path: "/store" },
  cart: { path: "/store/cart", noindex: true },
  checkout: { path: "/store/checkout", noindex: true },
  success: { path: "/store/checkout/success", noindex: true },
  about: { path: "/about" },
  connect: { path: "/connect" },
  contact: { path: "/contact" },
  // Reached from a link we send to customers, not from search.
  feedback: { path: "/feedback", noindex: true },
  drawing: { path: "/design/drawing" },
  students: { path: "/students" },
  schools: { path: "/schools" },
  // The teacher area and the student join form are useless without a
  // session or a class code, so they stay out of search results.
  schoolClasses: { path: "/schools/classes", noindex: true },
  join: { path: "/join", noindex: true },
  trust: { path: "/trust" },
  institutions: { path: "/institutions" },
  // P2-05: the print sheet is not for search results.
  institutionsProposal: { path: "/institutions/proposal", noindex: true },
  pricing: { path: "/pricing" },
  caseStudies: { path: "/case-studies" },
  partnersSchools: { path: "/partners/schools" },
  partnersAccelerators: { path: "/partners/accelerators" },
  signIn: { path: "/sign-in", noindex: true },
  signUp: { path: "/sign-up", noindex: true },
  dashboard: { path: "/dashboard", noindex: true },
};

export async function pageMeta(
  locale: string,
  key: MetaKey,
  /** Overrides the page's default robots rule (e.g. /case-studies is noindex while empty). */
  opts: { noindex?: boolean } = {}
): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "Meta" });
  const { path } = PAGES[key];
  const noindex = opts.noindex ?? PAGES[key].noindex;
  return pageMetadata({
    locale,
    path,
    title: t(`${key}Title`),
    description: t(`${key}Description`),
    noindex,
  });
}

/** generateMetadata for a page or layout that only needs its locale. */
export const metaFor =
  (key: MetaKey) =>
  async ({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> =>
    pageMeta((await params).locale, key);
