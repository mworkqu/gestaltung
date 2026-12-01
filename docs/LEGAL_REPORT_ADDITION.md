# Proposed terms wording: the idea summary and the paid project report

**APPLIED 2026-12-02** (the owner approved; sections 1 and 2 below are now in `LEGAL_PAGES_DRAFT.md` and the generated pages, with "starting price" added beside "estimate" in 13A(c) and the AI providers updated in Terms 11 and Privacy). Section 3 is still open. Original note follows.

**For the owner to approve.** Claude does not touch the legal pages:
`content/legal/**` is generated from `LEGAL_PAGES_DRAFT.md` and the wording is
yours (decision D8). If you approve the text below, paste it into
`LEGAL_PAGES_DRAFT.md` under the Terms page (English and Arabic), then run:

```bash
node scripts/split-legal-draft.mjs
```

and check it with `node scripts/split-legal-draft.mjs --check`.

Have your lawyer read it with the rest of the terms. Both languages must say
the same thing; the Arabic version is the binding one for Qatari consumers.

## What changes and why

The Terms describe the planning tool as "the parts list is free; wiring
diagrams and 3D models cost credits" (section 3(d)). After this work the tool
is an idea summary at no charge and a paid project report. Section 3(d) should
say that, and a new section should state the report's rules.

**Section 13 (Credits) should stay for now.** Customers still hold credits and
this work does not remove them. Change section 13 only when the credits are
retired (round 3), and decide then what happens to balances people still hold.

## 1. Replace section 3(d)

**English — current**

> (d) A "Turn an idea into a product" planning tool (the parts list is free; wiring diagrams and 3D models cost credits).

**English — proposed**

> (d) A "Turn an idea into a product" planning tool. Describing your idea and reading its summary costs nothing. A full project report for the idea is a paid service (section 13A).

**Arabic — proposed**

> (د) أداة تخطيط بعنوان "حوّل فكرتك إلى منتج". وصف فكرتك وقراءة ملخّصها بلا مقابل. أما التقرير الكامل للمشروع فخدمة مدفوعة (البند 13أ).

## 2. Add section 13A after section 13

**English — proposed**

> **13A. Project report.** (a) The price of a project report depends on the size of the project and is shown before you pay. (b) The report is a page in your account. It lists the parts with our store prices on the day you open it, and the cost of each further step we can price. (c) A price marked "estimate" is not a quote. It becomes binding only when our engineer confirms it in writing. A step with no price shown is quoted by our engineer. (d) Store prices and availability can change after the report is opened. (e) If you order the report's parts from us, or have the project made by us, within 30 days of paying for the report, we take the price of the report off that order. It applies once, to one order worth at least the price of the report, and has no cash value. (f) The report is a plan, not a tested product. You are responsible for building and using what it describes, unless we build and test it for you.

**Arabic — proposed**

> **13أ. تقرير المشروع.** (أ) يعتمد سعر تقرير المشروع على حجم المشروع، ويُعرض قبل الدفع. (ب) التقرير صفحة في حسابك، تعرض القطع بأسعار متجرنا في يوم فتحها، وتكلفة كل خطوة إضافية نستطيع تسعيرها. (ج) السعر الموسوم بكلمة "تقدير" ليس عرض سعر، ولا يصبح ملزمًا إلا بعد أن يؤكده مهندسنا كتابةً. والخطوة التي لا يظهر لها سعر يسعّرها مهندسنا. (د) قد تتغير أسعار المتجر وتوفّر القطع بعد فتح التقرير. (هـ) إذا طلبت قطع التقرير منا، أو صنّعت المشروع لدينا، خلال 30 يومًا من دفع ثمن التقرير، نخصم ثمن التقرير من ذلك الطلب. يُطبَّق الخصم مرة واحدة، على طلب واحد لا تقل قيمته عن ثمن التقرير، ولا قيمة نقدية له. (و) التقرير خطة وليس منتجًا مُجرَّبًا. أنت المسؤول عن بناء ما يصفه واستخدامه، ما لم نبنه ونجرّبه لك.

## 3. Two things only you can decide

These are not in the proposed text because they are your decisions (and your
lawyer's), not something the code implies:

1. **Refunds for a report.** Is the price of a report refundable, and until
   when (before it is opened, or never once opened)? The current refund rule in
   Delivery and Returns section 12 is written for goods.
2. **The number 30.** The site reads the number of days from the settings
   (`evaluation.order_credit_days`, 30 today). If you change the setting, this
   section must change with it.

## 4. Privacy

To read the idea summary a visitor gives a WhatsApp number, and may give a
name and an e-mail. The Privacy page already covers contact details given in a
form; check that its list of what you collect names the idea summary, or add
one line there.
