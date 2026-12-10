import { getTranslations } from "next-intl/server";
import { MessageCircle } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { PartCard } from "@/components/parts/part-card";
import { OccasionBanner } from "@/components/store/occasion-banner";
import { PartsFilters } from "@/components/parts/parts-filters";
import { BackToTop } from "@/components/back-to-top";
import { DemandBeacon } from "@/components/parts/demand-beacon";
import { RequestItemButton } from "@/components/parts/request-item-button";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { TurnstileChallenge } from "@/components/turnstile-challenge";
import { turnstileEnabledForPages } from "@/lib/turnstile-server";
import { emptyState, hasActiveFilters, MAX_STORE_PAGE, storeQuery, STORE_PAGE_SIZE, type StoreState } from "@/lib/store/catalog";
import { getStoreFacets, getStoreListing } from "@/lib/store/public-catalog";
import { loadShippingSettings } from "@/lib/store/shipping-settings";
import { getContactPhone } from "@/lib/contact-phone-server";
import { arabicCountForm } from "@/lib/text/count";

// The /store list, shared by the static default listing (store/page.tsx, no
// query params) and the dynamic search/filter route (store/search/page.tsx,
// reached through the next.config.mjs rewrite when the URL has any of
// STORE_URL_PARAMS). Reads only cached, cookie-free data
// (lib/store/public-catalog.ts) and sends cards only StoreCardPart fields.
// The seasonal OccasionBanner (only when an occasion is on today) sits above the
// list on the default view: no search, filter, sort or page.
export async function StoreListing({ locale, state }: { locale: string; state: StoreState }) {
  const t = await getTranslations("Parts");
  const tR = await getTranslations("R.shop");
  const phone = await getContactPhone();

  // Filter options (every listed category/material) and one page of cards,
  // plus the Standard-tier delivery settings for every card's "Arrives by".
  const [{ categories, materials }, { parts, total }, shipping, turnstileEnabled] = await Promise.all([
    getStoreFacets(),
    getStoreListing(state, locale),
    loadShippingSettings(),
    turnstileEnabledForPages(),
  ]);

  // The pager stops at MAX_STORE_PAGE (deeper ?page= URLs answer 404).
  const pages = Math.min(MAX_STORE_PAGE, Math.max(1, Math.ceil(total / STORE_PAGE_SIZE)));
  const href = (patch: Parameters<typeof storeQuery>[1]) => ({ pathname: "/store" as const, query: storeQuery(state, patch) });
  const empty = emptyState(state, total, parts.length);

  const waHref = (text: string) => `${phone.whatsappUrl}?text=${encodeURIComponent(text)}`;
  const whatsapp = (text: string) => (
    <div className="flex flex-col items-center gap-1">
      <a href={waHref(text)} target="_blank" rel="noopener noreferrer" className="g-btn-secondary">
        <MessageCircle className="h-4 w-4" aria-hidden />
        {t("emptyCta")}
      </a>
      <span dir="ltr" className="text-xs tabular-nums text-steel">{phone.display}</span>
    </div>
  );
  const pill = "g-btn-secondary";

  return (
    <MessagesScope scope="store">
      <div className="g-container flex flex-col gap-6 pb-16 pt-10">
        {/* P3-07: the seasonal banner, only on the default listing. */}
        {!hasActiveFilters(state) && state.page === 1 && <OccasionBanner locale={locale} />}

        <PartsFilters
          categories={categories}
          materials={materials}
          state={state}
          heading={<h1 className="text-[2rem] font-bold leading-tight tracking-[-0.02em] text-navy sm:text-4xl">{tR("title")}</h1>}
        />

        {empty ? (
          <div className="g-card flex flex-col items-center gap-4 p-6 text-center sm:p-12">
            {empty.kind === "search" && (
              <>
                <DemandBeacon kind="zero_search" searchTerm={state.q} />
                <p className="max-w-lg break-words text-lg font-semibold text-navy">{t("emptySearchTitle", { q: state.q })}</p>
                <p className="max-w-md text-steel">{t("emptySearchBody")}</p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <RequestItemButton itemName={state.q} variant="default" size="default" />
                  <Link href={href({ q: "" })} className={pill}>{t("searchClear")}</Link>
                  {empty.clearFilters && <Link href="/store" className={pill}>{t("clearFilters")}</Link>}
                </div>
                {whatsapp(t("emptyWhatsappSearch", { q: state.q }))}
              </>
            )}
            {empty.kind === "filters" && (
              <>
                <p className="text-lg font-semibold text-navy">{t("emptyFiltersTitle")}</p>
                <Link href="/store" className={pill}>{t("clearFilters")}</Link>
                {whatsapp(t("emptyWhatsapp"))}
              </>
            )}
            {empty.kind === "page" && (
              <>
                <p className="text-lg font-semibold text-navy">{t("emptyTitle")}</p>
                <Link href={href({ page: 1 })} className={pill}>{t("emptyPageBack")}</Link>
              </>
            )}
            {empty.kind === "catalog" && (
              <>
                <p className="text-lg font-semibold text-navy">{t("emptyTitle")}</p>
                {whatsapp(t("emptyWhatsapp"))}
              </>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm text-steel" aria-live="polite">{t("resultCount", { count: total, form: arabicCountForm(total) })}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {/* The first row (4 cards on desktop, 2 rows on phones) is above the fold: eager, not lazy. */}
              {parts.map((part, i) => (
                <PartCard key={part.id} part={part} locale={locale} shipping={shipping} priority={state.page === 1 && i < 4} />
              ))}
            </div>
            {pages > 1 && (
              <nav className="flex flex-wrap items-center justify-center gap-3 text-sm" aria-label={t("pagination")}>
                {state.page > 1 ? (
                  <Link href={href({ page: Math.min(state.page - 1, pages) })} className={pill}>
                    {t("prevPage")}
                  </Link>
                ) : null}
                <span className="tabular-nums text-steel">{t("pageOf", { page: state.page, pages })}</span>
                {state.page < pages ? (
                  <Link href={href({ page: state.page + 1 })} className={pill}>
                    {t("nextPage")}
                  </Link>
                ) : null}
              </nav>
            )}
          </>
        )}

        <p className="text-sm text-steel">
          {tR("note")}{" "}
          <Link href="/contact" className="g-link">
            {tR("noteAsk")}
          </Link>
        </p>
        <BackToTop />
        {/* Add to cart may mint a guest session: the on-demand check (renders nothing while off). */}
        <TurnstileChallenge enabled={turnstileEnabled} />
      </div>
    </MessagesScope>
  );
}
