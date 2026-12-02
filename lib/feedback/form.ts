// The customer feedback survey (/feedback). The page is ours; the answers are
// stored in the owner's Google Form, so its response sheet keeps working.
//
// Google accepts a plain POST to .../formResponse with one `entry.<id>` field
// per question. A choice question only accepts the option text EXACTLY as it is
// written in the Google Form, so `value` below is that Arabic text whatever
// language the customer read the page in (one consistent sheet for the owner).
// What the customer sees comes from the Feedback messages, keyed by `id`.
//
// If a question or an option is edited in Google Forms, update this list to
// match, or Google answers 400 and the page shows its error. Entry ids and
// option texts were read from the public form on 2026-12-02.

import { z } from "zod";

export const FEEDBACK_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSdzoaiqgxcSCGJbphDTOsTJmgknbAiI5OYdl4RAbdeUObZcUQ/formResponse";

export const FEEDBACK_NAME_MAX = 100;
export const FEEDBACK_PRODUCT_MAX = 200;
export const FEEDBACK_NOTES_MAX = 2000;
export const FEEDBACK_RATINGS = [1, 2, 3, 4, 5] as const;

type Option = { id: string; value: string };
export type FeedbackQuestion =
  | { key: string; entry: number; kind: "text" | "textarea" | "scale"; required: boolean }
  | { key: string; entry: number; kind: "choice"; required: boolean; options: readonly Option[] };

export const FEEDBACK_QUESTIONS = [
  { key: "name", entry: 521099296, kind: "text", required: false },
  { key: "product", entry: 137222935, kind: "text", required: true },
  { key: "service", entry: 1008250725, kind: "choice", required: true, options: [{ id: "design", value: "تصميم" }, { id: "print", value: "طباعة" }, { id: "both", value: "تصميم وطباعة معًا." }] },
  { key: "designQuality", entry: 774479010, kind: "choice", required: true, options: [{ id: "very", value: "راض جدا" }, { id: "mostly", value: "راض إلى حد ما" }, { id: "partly", value: "راض جزئيا" }, { id: "not", value: "غير راضٍ" }] },
  { key: "printQuality", entry: 1927666173, kind: "choice", required: true, options: [{ id: "very", value: "راض جدا" }, { id: "mostly", value: "راض إلى حد ما" }, { id: "partly", value: "راض جزئيا" }, { id: "not", value: "غير راضٍ" }] },
  { key: "match", entry: 1593982943, kind: "choice", required: true, options: [{ id: "full", value: "مطابق تمامًا" }, { id: "mostly", value: "مطابق إلى حد ما" }, { id: "partly", value: "مطابق جزئيًا" }, { id: "none", value: "غير مطابق" }] },
  { key: "onTime", entry: 1302477213, kind: "choice", required: true, options: [{ id: "excellent", value: "ممتاز" }, { id: "good", value: "جيد" }, { id: "fair", value: "مقبول" }, { id: "poor", value: "ضعيف" }] },
  { key: "communication", entry: 2094653388, kind: "choice", required: true, options: [{ id: "excellent", value: "ممتازجدا" }, { id: "good", value: "جيد" }, { id: "fair", value: "مقبول" }, { id: "improve", value: "يحتاج تحسين" }] },
  { key: "recommend", entry: 1759183794, kind: "choice", required: true, options: [{ id: "yes", value: "نعم" }, { id: "maybe", value: "ربما" }, { id: "no", value: "لا" }] },
  { key: "rating", entry: 507686520, kind: "scale", required: true },
  { key: "notes", entry: 1788674881, kind: "textarea", required: false },
] as const satisfies readonly FeedbackQuestion[];

export type FeedbackKey = (typeof FEEDBACK_QUESTIONS)[number]["key"];
type ChoiceQuestion = Extract<(typeof FEEDBACK_QUESTIONS)[number], { kind: "choice" }>;
export type FeedbackChoiceKey = ChoiceQuestion["key"];

function choice<K extends FeedbackChoiceKey>(key: K) {
  const q = FEEDBACK_QUESTIONS.find((x) => x.key === key) as Extract<ChoiceQuestion, { key: K }>;
  const ids = q.options.map((o) => o.id) as [string, ...string[]];
  return z.enum(ids);
}

const text = (max: number) => z.string().trim().max(max);

export const feedbackSchema = z.object({
  name: text(FEEDBACK_NAME_MAX).optional().default(""),
  product: text(FEEDBACK_PRODUCT_MAX).min(1),
  service: choice("service"),
  designQuality: choice("designQuality"),
  printQuality: choice("printQuality"),
  match: choice("match"),
  onTime: choice("onTime"),
  communication: choice("communication"),
  recommend: choice("recommend"),
  rating: z.number().int().min(1).max(5),
  notes: text(FEEDBACK_NOTES_MAX).optional().default(""),
  turnstileToken: z.string().max(4096).optional(),
});

export type FeedbackAnswers = z.infer<typeof feedbackSchema>;

/** The form-encoded body Google expects. Empty optional answers are left out. */
export function toGoogleFields(answers: FeedbackAnswers): URLSearchParams {
  const fields = new URLSearchParams();
  for (const q of FEEDBACK_QUESTIONS) {
    const raw = answers[q.key];
    let value: string;
    if (q.kind === "choice") {
      value = q.options.find((o) => o.id === raw)?.value ?? "";
    } else {
      value = String(raw ?? "").trim();
    }
    if (value) fields.set(`entry.${q.entry}`, value);
  }
  return fields;
}
