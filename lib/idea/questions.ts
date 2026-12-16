// The client's questions on /idea/<token> (migration 0118). Pure.
//
// The Mac listener asks Claude for up to 10 questions written for the brief
// (lib/idea/prompts.ts); parseQuestions() checks what came back. When the Mac
// has not written them within two minutes, the page shows DEFAULT_QUESTIONS so
// the client is never left waiting.

import { z } from "zod";

export type IdeaQuestion = {
  en: string;
  ar: string;
  /** Tap-to-answer choices (0-5). The page always adds a free-text "Other". */
  options_en: string[];
  options_ar: string[];
};

export const MAX_QUESTIONS = 10;
export const MAX_ANSWER = 600;

/** Always first: it changes the design and the price more than anything else. */
export const PROTOTYPE_QUESTION: IdeaQuestion = {
  en: "Is this a prototype to test the idea, or will it become a real product made in large numbers?",
  ar: "هل هذا نموذج أولي لتجربة الفكرة، أم سيصبح منتجاً حقيقياً يُصنع بكميات كبيرة؟",
  options_en: ["A prototype to test the idea", "A real product, made in numbers", "Not sure yet"],
  options_ar: ["نموذج أولي لتجربة الفكرة", "منتج حقيقي يُصنع بكميات", "لم أقرر بعد"],
};

export const DEFAULT_QUESTIONS: IdeaQuestion[] = [
  PROTOTYPE_QUESTION,
  {
    en: "Where will it be used most of the time?",
    ar: "أين سيُستخدم في أغلب الوقت؟",
    options_en: ["Indoors", "Outdoors, in the sun", "Both"],
    options_ar: ["في الداخل", "في الخارج تحت الشمس", "الاثنان"],
  },
  {
    en: "How will it get its power?",
    ar: "كيف سيحصل على الطاقة؟",
    options_en: ["Wall socket", "Battery, charged by the user", "Solar", "No power needed"],
    options_ar: ["مقبس الحائط", "بطارية يشحنها المستخدم", "الطاقة الشمسية", "لا يحتاج طاقة"],
  },
  {
    en: "Should it connect to a phone or the internet?",
    ar: "هل يجب أن يتصل بالهاتف أو بالإنترنت؟",
    options_en: ["Yes, a phone app or web page", "No, it works on its own", "Not sure"],
    options_ar: ["نعم، تطبيق أو صفحة ويب", "لا، يعمل وحده", "لست متأكداً"],
  },
  {
    en: "About how big should it be?",
    ar: "ما الحجم التقريبي المطلوب؟",
    options_en: ["Fits in a hand", "Size of a shoebox", "Bigger, like furniture"],
    options_ar: ["بحجم اليد", "بحجم علبة الحذاء", "أكبر، بحجم قطعة أثاث"],
  },
  {
    en: "Who will see or use it first?",
    ar: "من سيرى المنتج أو يستخدمه أولاً؟",
    options_en: ["Our own team", "Customers or the public", "Judges or investors at an event"],
    options_ar: ["فريقنا", "العملاء أو الجمهور", "لجنة تحكيم أو مستثمرون في فعالية"],
  },
];

const text = (max: number) => z.string().trim().min(1).max(max);
const options = z.array(z.string().trim().min(1).max(60)).max(5).default([]);

const QuestionSchema = z.object({
  en: text(220),
  ar: text(220),
  options_en: options,
  options_ar: options,
});

/**
 * The listener's output: `{"questions": [...]}`, or a bare array. Returns null
 * when it is not usable. Options are kept only when both languages have the
 * same number; the prototype question is put first if Claude left it out.
 */
export function parseQuestions(raw: unknown): IdeaQuestion[] | null {
  const list = Array.isArray(raw) ? raw : (raw as { questions?: unknown } | null)?.questions;
  if (!Array.isArray(list)) return null;
  const out: IdeaQuestion[] = [];
  for (const item of list) {
    const r = QuestionSchema.safeParse(item);
    if (!r.success) continue;
    const q = r.data;
    const same = q.options_en.length === q.options_ar.length;
    out.push({ ...q, options_en: same ? q.options_en : [], options_ar: same ? q.options_ar : [] });
  }
  if (!out.length) return null;
  const hasPrototype = out.some((q) => /prototype/i.test(q.en) && /large numbers|in numbers|mass/i.test(q.en));
  const all = hasPrototype ? out : [PROTOTYPE_QUESTION, ...out];
  return all.slice(0, MAX_QUESTIONS);
}

/** The answers as the client sent them: one string per question, trimmed and capped. */
export function cleanAnswers(raw: unknown, count: number): string[] | null {
  if (!Array.isArray(raw) || raw.length !== count) return null;
  const out = raw.map((a) => (typeof a === "string" ? a.trim().slice(0, MAX_ANSWER) : ""));
  return out.some(Boolean) ? out : null;
}
