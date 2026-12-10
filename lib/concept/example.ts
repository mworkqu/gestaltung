// The example concept at /concept/example: the small helper robot from the
// approved mockup (Concept.dc.html / Concept-ar.dc.html), word for word, in
// the same shape a real concept is stored in.

import type { Bi, ConceptContent } from "./schema";

export const EXAMPLE_CONCEPT_TITLE: Bi = { en: "Small helper robot", ar: "روبوت مساعد صغير" };

const p = (en: string, ar: string, qty = 1) => ({ name: { en, ar }, qty });

export const EXAMPLE_CONCEPT: ConceptContent = {
  problem: {
    problem: { en: "Stands at events struggle to draw visitors in.", ar: "أجنحة الفعاليات تجد صعوبة في جذب الزوار." },
    who_where: { en: "Event visitors, indoors, a full day on the floor.", ar: "زوار الفعاليات، داخلي، يوم كامل على الأرض." },
    success: {
      en: "A friendly robot that roams the stand safely and is steered from a phone.",
      ar: "روبوت ودود يتجول في الجناح بأمان ويُوجَّه من الهاتف.",
    },
  },
  deliverables: [
    { en: "A small two-wheel robot, about 13 × 9 × 10 cm", ar: "روبوت صغير بعجلتين، حوالي 13 × 9 × 10 سم" },
    { en: "Sees obstacles ahead and drives around them", ar: "يرى العوائق أمامه ويتجاوزها" },
    { en: "Drive it from your phone", ar: "تحكّم به من هاتفك" },
    { en: "Glowing eyes show when it is on", ar: "عيون مضيئة تُظهر أنه يعمل" },
    { en: "Rechargeable, with a white body and blue trim", ar: "قابل للشحن، بهيكل أبيض وحافة زرقاء" },
  ],
  plan: [
    { phase: { en: "Design", ar: "التصميم" }, week: "1" },
    { phase: { en: "Build", ar: "الصنع" }, week: "2" },
    { phase: { en: "Assembly and test", ar: "التجميع والاختبار" }, week: "3" },
    { phase: { en: "Handover", ar: "التسليم" }, week: "3" },
  ],
  circuit: {
    blocks: [
      { kind: "battery", name: { en: "Battery", ar: "البطارية" }, note: { en: "rechargeable", ar: "قابلة للشحن" } },
      { kind: "power", name: { en: "Power and charging", ar: "الطاقة والشحن" }, note: { en: "switch + port", ar: "مفتاح + منفذ" } },
      { kind: "controller", name: { en: "Main controller", ar: "وحدة التحكم" }, note: { en: "brain of the robot", ar: "عقل الروبوت" } },
      { kind: "driver", name: { en: "Motor driver", ar: "مشغّل المحركات" }, note: { en: "", ar: "" } },
      { kind: "sensor", name: { en: "Distance sensor", ar: "حساس المسافة" }, note: { en: "sees obstacles", ar: "يرى العوائق" } },
      { kind: "light", name: { en: "Eye lights", ar: "إضاءة العيون" }, note: { en: "status", ar: "الحالة" } },
      { kind: "motor", name: { en: "Drive motors ×2", ar: "محركات الدفع ×2" }, note: { en: "left + right wheel", ar: "العجلة اليمنى واليسرى" } },
      { kind: "wireless", name: { en: "Phone link (wireless)", ar: "ربط الهاتف (لاسلكي)" }, note: { en: "", ar: "" } },
    ],
  },
  parts: {
    body: [
      p("Body shell with blue band", "غلاف الهيكل مع الحافة الزرقاء"),
      p("Head with eye windows", "الرأس مع نوافذ العيون"),
      p("Chassis base", "قاعدة الهيكل"),
      p("Wheels with grip tyres", "عجلات بإطارات مانعة للانزلاق", 2),
      p("Front ball wheel", "عجلة كروية أمامية"),
      p("Fixings set", "طقم التثبيت"),
    ],
    electronics: [
      p("Main controller", "وحدة التحكم"),
      p("Distance sensor", "حساس المسافة"),
      p("Motor driver", "مشغّل المحركات"),
      p("Drive motors", "محركات الدفع", 2),
      p("Eye lights", "إضاءة العيون", 2),
      p("Rechargeable battery", "بطارية قابلة للشحن"),
      p("Power switch and charging port", "مفتاح الطاقة ومنفذ الشحن"),
    ],
    software: [p("Robot control program", "برنامج تحكم الروبوت"), p("Phone control screen", "شاشة التحكم من الهاتف")],
  },
  flow: [
    { label: { en: "Switch on", ar: "التشغيل" }, decision: false },
    { label: { en: "Connects to phone", ar: "يتصل بالهاتف" }, decision: false },
    { label: { en: "Drives where you steer", ar: "يتحرك حيث توجهه" }, decision: false },
    { label: { en: "Obstacle ahead?", ar: "عائق أمامه؟" }, decision: true },
    { label: { en: "Slows and steers around", ar: "يبطئ ويتجاوزه" }, decision: false },
    { label: { en: "Battery low: eyes blink", ar: "بطارية منخفضة: العيون تومض" }, decision: false },
  ],
  dimensions: { length_cm: 13, width_cm: 9, height_cm: 10 },
  questions: [
    { en: "Should it roam freely, or follow a line on the floor?", ar: "هل يتجول بحرية، أم يتبع خطًا على الأرض؟" },
    { en: "Do you need phone control, or should it drive on its own?", ar: "هل تحتاج التحكم من الهاتف، أم يتحرك وحده؟" },
    { en: "Any colour or logo on the body?", ar: "هل تريد لونًا أو شعارًا على الهيكل؟" },
  ],
  image_url: null,
  model: "robot",
};
