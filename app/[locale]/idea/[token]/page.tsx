import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { IDEA_COPY } from "@/components/idea/idea-copy";
import { IdeaFastLane } from "@/components/idea/idea-fast-lane";
import { IdeaFrame } from "@/components/idea/idea-frame";
import { IdeaQuestions } from "@/components/idea/idea-questions";
import { IdeaQuoteButton } from "@/components/idea/idea-quote-button";
import { IdeaRefresh } from "@/components/idea/idea-refresh";
import { getContactPhone } from "@/lib/contact-phone-server";
import { whatsappLink } from "@/lib/contact-phone";
import { OWNER_EMAIL } from "@/lib/email";
import { getFawranDetails } from "@/lib/cad-champions/payments/fawran";
import { freeReadyAt } from "@/lib/idea/queue";
import { ideaByToken, ideaPaymentOn } from "@/lib/idea/server";
import { TOKEN_RE } from "@/lib/idea/token";
import { ideaView } from "@/lib/idea/view";
import { asLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";

import { askIdeaQuote, claimFastLane, sendIdeaAnswers } from "./actions";

// The client's own project page (migration 0118): a private link from the
// brief's thank-you screen and email, never indexed. The token is the
// authorisation. One link, three screens: the questions (written for the brief
// by Claude on the Mac, or a standard set after two minutes), "preparing", and
// the finished concept page in a sealed frame with the reply buttons.
// Unknown, turned off, or before 0118 runs: 404.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: IDEA_COPY[asLocale(locale) === "ar" ? "ar" : "en"].metaTitle, robots: { index: false, follow: false } };
}

function Steps({ labels, current }: { labels: readonly string[]; current: number }) {
  return (
    <ol className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Steps">
      {labels.map((l, i) => (
        <li key={l} className={cn("flex items-center gap-2 text-[0.875rem]", i === current ? "font-semibold text-navy" : "text-steel")} aria-current={i === current ? "step" : undefined}>
          <span className={cn("flex h-6 w-6 items-center justify-center rounded-full text-[0.75rem]", i <= current ? "bg-signal text-white" : "border border-line bg-white text-steel")}>{i + 1}</span>
          {l}
        </li>
      ))}
    </ol>
  );
}

/** "Preparing": with the payment switch on and no payment yet, the free date and the 10 QAR choice (0119). */
async function Preparing({ token, locale, idea }: { token: string; locale: "en" | "ar"; idea: NonNullable<Awaited<ReturnType<typeof ideaByToken>>> }) {
  const c = IDEA_COPY[locale];
  const free = freeReadyAt(idea.answeredAt);
  const waiting = idea.status === "answers_in" && !idea.paid && !!idea.payRef && !!free && free.getTime() > Date.now() && (await ideaPaymentOn());
  if (!waiting) {
    return (
      <section className="g-card flex flex-col gap-3 p-6" role="status">
        <IdeaRefresh everyS={20} />
        <h1 className="g-h2">{c.preparingTitle}</h1>
        <p className="text-steel">{c.preparingBody}</p>
      </section>
    );
  }
  const when = free.toLocaleString(locale === "ar" ? "ar-QA" : "en-GB", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Qatar" });
  const fawran = getFawranDetails();
  return (
    <>
      <section className="g-card flex flex-col gap-3 p-6" role="status">
        <IdeaRefresh everyS={60} />
        <h1 className="g-h2">{c.waitTitle(when)}</h1>
        <p className="text-steel">{c.waitBody}</p>
      </section>
      <IdeaFastLane token={token} locale={locale} alias={fawran.alias} mobile={fawran.mobile} payRef={idea.payRef ?? ""} claimed={idea.payClaimed} action={claimFastLane} />
    </>
  );
}

export default async function IdeaPage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale: raw, token } = await params;
  setRequestLocale(raw);
  const locale = asLocale(raw) === "ar" ? "ar" : "en";
  if (!TOKEN_RE.test(token)) notFound();
  const idea = await ideaByToken(token);
  if (!idea) notFound();

  const c = IDEA_COPY[locale];
  const view = ideaView(idea);
  const contact = await getContactPhone();
  const whatsappUrl = whatsappLink(contact, c.whatsappText);
  const title = (locale === "ar" ? idea.title.ar : idea.title.en) || idea.title.en;

  return (
    <main className="mx-auto flex w-full max-w-[1240px] flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10" data-testid="idea-page" data-screen={view.screen}>
      <Steps labels={c.steps} current={1} />

      {view.screen === "writing" && (
        <section className="g-card flex flex-col gap-3 p-6" role="status">
          <IdeaRefresh everyS={view.retryInS} />
          <h1 className="g-h2">{c.writingTitle}</h1>
          <p className="text-steel">{c.writingBody}</p>
        </section>
      )}

      {view.screen === "questions" && (
        <>
          <header className="flex flex-col gap-2">
            <h1 className="g-h2">{c.questionsTitle}</h1>
            <p className="text-steel">{c.questionsBody(view.questions.length)}</p>
          </header>
          <IdeaQuestions token={token} questions={view.questions} locale={locale} action={sendIdeaAnswers} />
        </>
      )}

      {view.screen === "preparing" && <Preparing token={token} locale={locale} idea={idea} />}

      {view.screen === "failed" && (
        <section className="g-card flex flex-col gap-4 p-6">
          <h1 className="g-h2">{c.failedTitle}</h1>
          <p className="text-steel">{c.failedBody}</p>
          <div>
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="g-btn-secondary">
              {c.whatsapp}
            </a>
          </div>
        </section>
      )}

      {view.screen === "page" && (
        <>
          <h1 className="sr-only">{title || c.frameTitle}</h1>
          <IdeaFrame src={`/api/idea-page/${token}?lang=${locale}`} title={title || c.frameTitle} />
          <section className="g-card flex flex-col gap-4 p-6" data-testid="idea-next">
            <p className="font-semibold text-navy">{c.next}</p>
            <div className="flex flex-wrap items-center gap-3">
              <IdeaQuoteButton token={token} locale={locale} done={idea.quoteRequested} action={askIdeaQuote} />
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="g-btn-secondary">
                {c.whatsapp}
              </a>
              <a href={`mailto:${OWNER_EMAIL}?subject=${encodeURIComponent(title || c.frameTitle)}`} className="g-btn-secondary">
                {c.email}
              </a>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
