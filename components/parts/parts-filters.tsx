"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useTranslations, useLocale } from "next-intl";
import { ChevronDown, Loader2, Search, X } from "lucide-react";

import { useRouter } from "@/i18n/navigation";
import {
  activeFilterCount,
  hasActiveFilters,
  LEAD_FILTER_OPTIONS,
  MAX_STORE_QUERY,
  sortOptions,
  storeQuery,
  type StorePatch,
  type StoreState,
} from "@/lib/store/catalog";
import { materialLabel } from "@/lib/parts/part-key";
import { categoryLabel } from "@/lib/store/category-label";
import { comboboxAttrs, LazyStoreSuggest, useSuggestArmed } from "@/components/search/suggest-shell";

const DEBOUNCE_MS = 300;
/**
 * W7: the first search from the plain /store listing moves to the search route
 * (next.config.mjs rewrite), which mounts a NEW bar and dropped the caret mid-word.
 * A bar mounted within this window after a keystroke takes the focus back (and
 * re-opens the instant results).
 */
const REFOCUS_MS = 4000;
let lastTypedAt = 0;

// Search + filter bar for the public catalog. The URL is the single source of
// truth: every control navigates to /store?… (storeQuery: empty values drop,
// any change resets to page 1) and the server component re-reads it. Typing
// is debounced; Enter searches at once; the × clears the search. Categories
// and materials come from the data, never from a list in code.
//
// Layout (Shop mockup): the page heading and the search box share a row, the
// category chips sit under it (one scrolling row on phones), and material /
// delivery time / sort live quietly in a "More filters" disclosure.
export function PartsFilters({
  categories,
  materials,
  state,
  heading,
}: {
  categories: string[];
  materials: string[];
  state: StoreState;
  /** The page <h1>, shown on the same row as the search box. */
  heading: ReactNode;
}) {
  const t = useTranslations("Parts");
  const tR = useTranslations("R.shop");
  const tD = useTranslations("Delivery");
  const locale = useLocale();
  const router = useRouter();
  // Always /store: filtered views are served by an internal rewrite to
  // /store/search (next.config.mjs), which must never end up in the URL.
  const pathname = "/store" as const;
  const [pending, startTransition] = useTransition();

  const [text, setText] = useState(state.q);
  // W7: instant results under the search box (top 6, Add to cart in place), loaded on first focus.
  const suggestId = useId();
  const searchForm = useRef<HTMLFormElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [suggestArmed, armSuggest] = useSuggestArmed();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The q we last navigated to: a URL change to anything else (back button,
  // "Clear filters", a link) replaces the box; our own navigation doesn't, so
  // a slow response never overwrites what is being typed.
  const lastSent = useRef(state.q);
  useEffect(() => {
    if (state.q !== lastSent.current) {
      lastSent.current = state.q;
      setText(state.q);
    }
  }, [state.q]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    const el = searchInput.current;
    if (!el || Date.now() - lastTypedAt > REFOCUS_MS) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  function go(patch: StorePatch, mode: "push" | "replace" = "push") {
    // A filter clicked mid-typing carries the typed text with it.
    if (timer.current && !("q" in patch)) {
      cancelTyping();
      const q = text.replace(/\s+/g, " ").trim();
      lastSent.current = q;
      patch = { ...patch, q };
    }
    const query = storeQuery(state, patch);
    startTransition(() => {
      if (mode === "replace") router.replace({ pathname, query }, { scroll: false });
      else router.push({ pathname, query }, { scroll: false });
    });
  }

  function cancelTyping() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }

  function search(value: string, mode: "push" | "replace") {
    cancelTyping();
    const q = value.replace(/\s+/g, " ").trim();
    if (q === state.q) return;
    lastSent.current = q;
    go({ q }, mode);
  }

  function onType(value: string) {
    lastTypedAt = Date.now();
    setText(value);
    cancelTyping();
    // Typing replaces the history entry instead of adding one per pause.
    timer.current = setTimeout(() => search(value, "replace"), DEBOUNCE_MS);
  }

  function clearAll() {
    cancelTyping();
    setText("");
    lastSent.current = "";
    startTransition(() => router.push({ pathname, query: {} }, { scroll: false }));
  }

  const fieldClass = "g-input min-h-11 w-auto py-2 text-[0.9375rem]";

  const hasQuery = !!state.q;
  const filterCount = activeFilterCount(state);

  // Category chips: "All" + the real categories. Own scrolling row on phones.
  const categoryBlock =
    categories.length > 0 ? (
      <div role="group" aria-label={tR("categories")} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
        <button
          type="button"
          onClick={() => go({ category: "" })}
          aria-pressed={!state.category}
          className="g-chip shrink-0 rounded-full"
        >
          {t("filterAll")}
        </button>
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => go({ category: c })}
            aria-pressed={state.category === c}
            className="g-chip shrink-0 whitespace-nowrap rounded-full"
          >
            {categoryLabel(c, locale)}
          </button>
        ))}
      </div>
    ) : null;

  const label = "g-label";

  return (
    <div className="flex flex-col gap-6" aria-busy={pending}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        {heading}
        {/* Search: always visible, also on phones. */}
        <form
          ref={searchForm}
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            search(text, "push");
          }}
          className="w-full sm:w-auto sm:flex-[0_1_460px]"
        >
          <label htmlFor="store-search" className="sr-only">
            {t("searchLabel")}
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute start-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-steel" aria-hidden />
            <input
              id="store-search"
              type="search"
              value={text}
              ref={searchInput}
              onFocus={armSuggest}
              onChange={(e) => {
                onType(e.target.value);
                armSuggest();
              }}
              {...comboboxAttrs(suggestId)}
              placeholder={tR("searchPlaceholder")}
              enterKeyHint="search"
              maxLength={MAX_STORE_QUERY}
              className="g-input ps-11 pe-11 [&::-webkit-search-cancel-button]:hidden"
            />
            <span className="absolute end-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
              {pending && <Loader2 className="h-4 w-4 animate-spin text-steel" aria-hidden />}
              {text && (
                <button
                  type="button"
                  onClick={() => {
                    setText("");
                    search("", "push");
                  }}
                  aria-label={t("searchClear")}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-steel hover:text-navy focus:outline-none focus:ring-2 focus:ring-signal/40"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </span>
            {suggestArmed && <LazyStoreSuggest query={text} input={searchInput} wrapper={searchForm} listId={suggestId} />}
          </div>
        </form>
      </div>

      {categoryBlock}

      {/* Material, delivery time and sort: reachable, but out of the way. */}
      <details className="group" open={filterCount > 0 || undefined}>
        <summary className="inline-flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 rounded-[10px] text-[0.9375rem] font-medium text-steel hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/40 [&::-webkit-details-marker]:hidden">
          {tR("moreFilters")}
          {filterCount > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-signal px-1.5 text-[11px] font-bold leading-none text-white">
              {filterCount}
            </span>
          )}
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="flex flex-wrap items-end gap-4 pt-2">
          {materials.length > 0 && (
            <div>
              <label htmlFor="store-material" className={label}>
                {t("filterMaterial")}
              </label>
              <select
                id="store-material"
                value={state.material ?? ""}
                onChange={(e) => go({ material: e.target.value })}
                className={fieldClass}
              >
                <option value="">{t("filterAllMaterials")}</option>
                {materials.map((m) => (
                  <option key={m} value={m}>
                    {materialLabel(m)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Delivery time (lead-time ranges; never "out of stock") */}
          <div>
            <label htmlFor="store-stock" className={label}>
              {tD("filterLead")}
            </label>
            <select
              id="store-stock"
              value={state.stock ?? ""}
              onChange={(e) => go({ stock: e.target.value as StorePatch["stock"] })}
              className={fieldClass}
            >
              <option value="">{tD("filterAllLead")}</option>
              {LEAD_FILTER_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {tD(`leadOpt_${o}`)}
                </option>
              ))}
            </select>
          </div>

          {/* Sort */}
          <div>
            <label htmlFor="store-sort" className={label}>
              {t("sortLabel")}
            </label>
            <select
              id="store-sort"
              value={state.sort}
              onChange={(e) => go({ sort: e.target.value as StorePatch["sort"] })}
              className={fieldClass}
            >
              {sortOptions(hasQuery).map((s) => (
                <option key={s} value={s}>
                  {t(`sort_${s}`)}
                </option>
              ))}
            </select>
          </div>

          {hasActiveFilters(state) && (
            <button
              type="button"
              onClick={clearAll}
              className="g-link inline-flex min-h-11 items-center text-[0.9375rem] font-medium hover:underline"
            >
              {t("clearFilters")}
            </button>
          )}
        </div>
      </details>
    </div>
  );
}
