// The example quote at /quote/example (approved mockup Quote.dc.html /
// Quote-ar.dc.html). Prices are deliberately absent: every project gets its
// own quote, so the page shows a dash where the mockup says "[QAR]".

import type { Bi } from "@/lib/concept/schema";

export const EXAMPLE_QUOTE_NUMBER = "GS360-Q-2026-0xx";

export const EXAMPLE_QUOTE_TITLE: Bi = { en: "Small helper robot", ar: "روبوت مساعد صغير" };

export const EXAMPLE_QUOTE_DELIVERY: Bi = { en: "about 3 weeks", ar: "3 أسابيع تقريبًا" };

export const EXAMPLE_QUOTE_LINES: { item: Bi; qty: number }[] = [
  { item: { en: "Concept and design engineering", ar: "التصور والتصميم الهندسي" }, qty: 1 },
  { item: { en: "Electronics and smart features", ar: "الإلكترونيات والمزايا الذكية" }, qty: 1 },
  { item: { en: "Prototype production and finishing", ar: "إنتاج النموذج والتشطيب" }, qty: 1 },
  { item: { en: "Parts and components", ar: "القطع والمكونات" }, qty: 1 },
  { item: { en: "Assembly, testing and handover", ar: "التجميع والاختبار والتسليم" }, qty: 1 },
];
