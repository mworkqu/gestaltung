import { cn } from "@/lib/utils";

// Building blocks of the marketing pages (home, how-it-works, design, store; P3-03). Server
// components only: nothing here reads cookies or headers, so the pages stay
// static / ISR. Tokens come from DESIGN.md section 10; the one addition is the
// larger hero scale (V2_TITLE), shared by the four v2 heroes.

/** v2 hero h1: visibly larger than .title-page (36 / 48 / 48 px). 34 px on phones so the CTA stays above the fold. */
export const V2_TITLE =
  "text-balance text-[2.125rem] font-extrabold leading-[1.08] tracking-tight text-heading sm:text-6xl sm:leading-[1.05] lg:text-[4.5rem] lg:leading-[1.03]";

/** Blueprint motif for the hero card only (DESIGN.md: blueprint in hero and dividers). Decorative; the card needs `relative overflow-hidden`. */
export function BlueprintDecor() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <div className="bg-blueprint-grid absolute inset-0 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      <span className="absolute -end-24 -top-24 hidden h-80 w-80 rounded-full border border-borderstrong opacity-70 sm:block" />
      <span className="absolute -end-40 -top-40 hidden h-[34rem] w-[34rem] rounded-full border border-dashed border-borderstrong/70 opacity-70 sm:block" />
    </div>
  );
}

/** Kicker + h2 (+ optional line) above a section. */
export function SectionHead({
  kicker,
  title,
  intro,
  id,
  className,
}: {
  kicker?: string;
  title: string;
  intro?: string;
  id?: string;
  className?: string;
}) {
  return (
    <div className={cn("max-w-2xl space-y-2", className)}>
      {kicker && <span className="kicker block text-cobalt">{kicker}</span>}
      <h2 id={id} className="text-balance title-section">
        {title}
      </h2>
      {intro && <p className="text-sm leading-relaxed text-body sm:text-base">{intro}</p>}
    </div>
  );
}

/** Icon chip + title + text, the head of a path / outcome tile. */
export function ChoiceHead({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-cobalt shadow-neu-sm"
          aria-hidden
        >
          {icon}
        </span>
        <h3 className="title-card">{title}</h3>
      </div>
      <p className="text-sm leading-relaxed text-body">{text}</p>
    </div>
  );
}
