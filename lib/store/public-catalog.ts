import "server-only";

// Cached, cookie-free catalogue reads for the public storefront (Phase G).
//
// Every function here uses the anon client (lib/supabase/public.ts: no
// cookies, no headers), so the pages calling them can be static / ISR, and is
// wrapped in unstable_cache with the "parts" tag (lib/cache/storefront.ts):
// the data is reused across renders and across visitors for up to 5 minutes,
// or until an admin write calls revalidateStorefront(). The reads that belong
// to one product carry "part-<sku>" as well, so an edit that cannot show up in
// a listing refreshes that product alone (revalidatePart). The search route is
// dynamic HTML, but its data still comes from here, keyed by the normalised
// query, so repeated searches do not hit the database.

import { unstable_cache } from "next/cache";

import type { Part } from "@/lib/supabase/types";
import { createPublicClient } from "@/lib/supabase/public";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { isListed, listedCategories } from "@/lib/store/categories";
import { isStoreCategory, storeCategoryOf } from "@/lib/store/store-categories";
import {
  leadClassesFor,
  searchFilter,
  STORE_CARD_COLUMNS,
  STORE_PAGE_SIZE,
  type StoreCardPart,
  type StoreState,
} from "@/lib/store/catalog";
import { sortProducts } from "@/lib/store/search";
import type { DeliveryQuote } from "@/lib/store/delivery";
import { loadShippingSettings } from "@/lib/store/shipping-settings";
import type { LeadTimeClass } from "@/lib/store/sourcing";
import { CATALOG_TAG, LISTING_TAG, partTag, SETTINGS_TAG, STOREFRONT_REVALIDATE } from "@/lib/cache/storefront";
import { parseTrustedBy, TRUSTED_BY_KEY, type TrustedLogo } from "@/lib/trust";
import { PRICING_PLANS_KEY, SERVICE_PRICES_KEY, type PricingPlans, type ServicePrices } from "@/lib/pricing/defaults";
import { parsePricingPlans, parseServicePrices } from "@/lib/pricing/plans";
import { EVALUATION_SETTINGS_KEY, readEvaluationSettings, type EvaluationSettings } from "@/lib/evaluation/settings";
import { ENGINEER_SERVICES_KEY, parseEngineerServices, type EngineerServices } from "@/lib/services/quote";
import { QUOTE_RULE_KEY, parseQuoteRule, type QuoteRule } from "@/lib/studio/request-summary";
import { OCCASIONS_KEY, parseOccasions, type Occasion } from "@/lib/occasions";
import { parseSchoolPricing, SCHOOL_PRICING_KEY, type SchoolPricing } from "@/lib/schools/pricing";
import { EMPTY_YOUTUBE, parseYoutube, YOUTUBE_KEY, type Youtube } from "@/lib/youtube";
import { parsePartSource, withoutPrivateFields, type PartSource } from "@/lib/store/part-source";
import { parseApprovedReviews, parseReviewCount, type ApprovedReview } from "@/lib/reviews/reviews";
import {
  inSkuOrder,
  mergeBoughtTogether,
  parseCoPurchased,
  rankInStockFirst,
  UPSELL_COUNT,
  type UpsellPick,
} from "@/lib/store/bought-together";
import { PART_PUBLIC_COLUMNS } from "@/lib/store/part-columns";
import { isMissingFunction } from "@/lib/supabase/errors";
import type { SitemapProduct } from "@/lib/seo";

/**
 * Listing-level reads (several products at once): "parts" for the full purge
 * plus "parts-listing", which a supplier sync purges only when a field these
 * reads show or filter on moved (lib/cache/catalog-tags.ts). Product pages
 * never read one of these at the top level (getUpsellPool runs nested inside
 * the bought-together cache, where Next adds no tags to the page), so a
 * listing purge does not re-render the ~2,600 product pages.
 */
const CACHE = { revalidate: STOREFRONT_REVALIDATE, tags: [CATALOG_TAG, LISTING_TAG] };

/**
 * Cache options for a read that belongs to ONE product: the broad "parts" tag
 * as before, plus "part-<sku>". Next gives a page the tags of every cache
 * entry it read, so the product's own two pages carry the narrow tag too and
 * revalidatePart(sku) can refresh just them — a single-product edit then costs
 * two ISR writes instead of ~2,600. The unstable_cache wrapper is built per
 * call because the tag depends on the argument; the cache key does not change
 * (it is the key parts plus the arguments), so the entry is still shared.
 */
const partCache = (sku: string, settings = false) => ({
  revalidate: STOREFRONT_REVALIDATE,
  tags: settings ? [CATALOG_TAG, SETTINGS_TAG, partTag(sku)] : [CATALOG_TAG, partTag(sku)],
});

// A search ranks every matching row before paging; the catalogue is a few
// hundred to ~1,000 products, so this stays a handful of slim rows.
const MAX_SEARCH_ROWS = 3000;

/**
 * Does parts.store_category exist yet (C5, migration 0048)? Selecting a
 * missing column is an error in PostgREST, so every storefront read asks this
 * first (one tiny cached request per cache window) and names the column only
 * when it exists; before 0048 everything reads parts.category as before. Any
 * error counts as "not yet": the fallback is always safe.
 */
export const hasStoreCategory = unstable_cache(
  async (): Promise<boolean> => {
    const supabase = createPublicClient();
    if (!supabase) return false;
    const { error } = await supabase.from("parts").select("store_category").limit(1);
    return !error;
  },
  ["store:has-store-category"],
  CACHE,
);

/** Card columns, plus store_category once 0048 has run. */
// The column list depends on whether 0048 ran, so supabase-js cannot parse it:
// the reads below name their row type (CardRow) as the select type argument.
const cardColumns = (store: boolean): string => (store ? `${STORE_CARD_COLUMNS}, store_category` : STORE_CARD_COLUMNS);

type CardRow = StoreCardPart & { store_category?: string | null };

/** Keep only the card's fields (a full row must never reach a client prop); category = the storefront one. */
function toCard(p: CardRow): StoreCardPart {
  return {
    id: p.id,
    sku: p.sku,
    name: p.name,
    name_ar: p.name_ar,
    unit_price: p.unit_price,
    image_url: p.image_url,
    category: storeCategoryOf(p) ?? p.category,
    min_order_qty: p.min_order_qty,
    lead_time_class: p.lead_time_class ?? null,
  };
}

type FacetRow = {
  category: string | null;
  store_category?: string | null;
  material: string | null;
  is_published: boolean;
  merged_into: string | null;
};

/** Every listed category and material (filter options, home quick-links). Paged past PostgREST's 1,000 cap. */
export const getStoreFacets = unstable_cache(
  async (): Promise<{ categories: string[]; materials: string[] }> => {
    const supabase = createPublicClient();
    if (!supabase) return { categories: [], materials: [] };
    const store = await hasStoreCategory();
    const { rows } = await fetchAllRows<FacetRow>((from, to) =>
      supabase
        .from("parts")
        .select(store ? "category, store_category, material, is_published, merged_into" : "category, material, is_published, merged_into")
        .eq("is_published", true)
        .not("lead_time_class", "is", null)
        .order("id")
        .range(from, to),
    );
    return {
      categories: listedCategories(rows),
      materials: Array.from(new Set(rows.filter(isListed).map((p) => p.material).filter((m): m is string => !!m))).sort(),
    };
  },
  ["store:facets"],
  CACHE,
);

/**
 * One page of the /store list for a parsed URL state. Browse states (no search
 * text) are cached: the key is the state itself (parseStoreParams already
 * normalised it) plus the locale (sorting by name differs per locale), and the
 * key space is small. A state with a query is read live: every distinct query
 * (bots, the instant-search box typing) would otherwise write its own cache
 * entry and rarely be read twice (ISR-write allowance, 2026-10-16).
 */
export async function getStoreListing(state: StoreState, locale: string): Promise<{ parts: StoreCardPart[]; total: number }> {
  // ?stock= filters on the computed arrival date (F-013). Dates move daily, so
  // resolve the option to lead classes for today here and pass them in: they
  // join the cache key, and the filter stays in the query (paging is exact).
  const leadClasses = state.stock ? leadClassesFor(state.stock, await loadShippingSettings()) : undefined;
  return state.q ? storeListing(state, locale, leadClasses) : cachedStoreListing(state, locale, leadClasses);
}

const cachedStoreListing = unstable_cache(storeListing, ["store:listing"], CACHE);

async function storeListing(
  state: StoreState,
  locale: string,
  leadClasses?: LeadTimeClass[],
): Promise<{ parts: StoreCardPart[]; total: number }> {
    const supabase = createPublicClient();
    if (!supabase) return { parts: [], total: 0 };
    // No lead class arrives inside the chosen range today: nothing to list.
    if (leadClasses && leadClasses.length === 0) return { parts: [], total: 0 };
    const store = await hasStoreCategory();
    const filter = searchFilter(state.q, { storeCategory: store });
    // ?category= is a store category once 0048 has run; an older source
    // category in a saved link (e.g. "Microcontrollers") still filters
    // parts.category, so the link keeps working.
    const categoryColumn = store && isStoreCategory(state.category) ? "store_category" : "category";
    const base = (withCount: boolean) => {
      let query = supabase
        .from("parts")
        .select<string, CardRow>(cardColumns(store), withCount ? { count: "exact" } : undefined)
        .eq("is_published", true)
        .is("merged_into", null)
        // Nothing without a delivery date is listed (owner, 2026-09-29); its
        // page still opens from an old link.
        .not("lead_time_class", "is", null);
      if (state.category) query = query.eq(categoryColumn, state.category);
      if (state.material) query = query.eq("material", state.material);
      if (leadClasses) query = query.in("lead_time_class", leadClasses);
      if (filter) query = query.or(filter);
      return query;
    };
    const from = (state.page - 1) * STORE_PAGE_SIZE;
    if (filter) {
      // Search: every matching slim row, ranked / sorted here, then one page.
      const { rows } = await fetchAllRows<CardRow>((a, b) => base(false).order("id").range(a, b), 1000, MAX_SEARCH_ROWS);
      // Rank on the storefront category (its weight), not the source one.
      const sorted = sortProducts(rows.map(toCard), state.sort, state.q, locale);
      return { parts: sorted.slice(from, from + STORE_PAGE_SIZE), total: sorted.length };
    }
    // Browse: sorted and paged in the database.
    let query = base(true);
    if (state.sort === "price_asc" || state.sort === "price_desc") {
      query = query.order("unit_price", { ascending: state.sort === "price_asc" });
    }
    if (locale === "ar") query = query.order("name_ar", { ascending: true, nullsFirst: false });
    query = query.order("name", { ascending: true }).order("id", { ascending: true });
    const { data, count } = await query.range(from, from + STORE_PAGE_SIZE - 1);
    const parts = (data ?? []).map(toCard);
    return { parts, total: count ?? parts.length };
}

/**
 * Every product the storefront page serves (published, not merged) with its
 * updated_at, for the sitemap's <lastmod>. Paged past PostgREST's 1,000 cap;
 * cached like the other listing reads, so a sitemap rebuild costs no query
 * until a listing purge or the 24 h expiry.
 */
export const getSitemapProducts = unstable_cache(
  async (): Promise<SitemapProduct[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { rows } = await fetchAllRows<SitemapProduct>((from, to) =>
      supabase
        .from("parts")
        .select("sku, updated_at")
        .eq("is_published", true)
        .is("merged_into", null)
        .order("id")
        .range(from, to),
    );
    return rows;
  },
  ["store:sitemap-products"],
  CACHE,
);

/**
 * The homepage's featured row: in-stock products with a photo, one per
 * category first so the row shows the range (owner, 2026-09-29), then the
 * newest of the rest; eight in all. Card fields only.
 */
export const getFeaturedParts = unstable_cache(
  async (): Promise<StoreCardPart[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const store = await hasStoreCategory();
    const { data } = await supabase
      .from("parts")
      .select<string, CardRow & { is_published: boolean; merged_into: string | null }>(`${cardColumns(store)}, is_published, merged_into`)
      .eq("is_published", true)
      .eq("lead_time_class", "in_stock")
      .not("image_url", "is", null)
      .order("updated_at", { ascending: false })
      .limit(200);
    const pool = (data ?? [])
      .filter(isListed)
      .map(toCard);
    const byCategory = new Map<string, StoreCardPart>();
    for (const p of pool) if (!byCategory.has(p.category ?? "")) byCategory.set(p.category ?? "", p);
    const firsts = new Set(byCategory.values());
    return [...firsts, ...pool.filter((p) => !firsts.has(p))].slice(0, 8);
  },
  ["store:featured"],
  CACHE,
);

/** A published product by SKU (the product page needs description/specs; private sourcing fields dropped), or null. */
export function getPublishedPart(sku: string): Promise<Part | null> {
  return unstable_cache(publishedPart, ["store:part"], partCache(sku))(sku);
}

async function publishedPart(sku: string): Promise<Part | null> {
  const supabase = createPublicClient();
  if (!supabase) return null;
  // Named public columns: anon may not select the cost / sourcing columns (0105).
  const { data } = await supabase.from("parts").select(PART_PUBLIC_COLUMNS).eq("sku", sku).eq("is_published", true).maybeSingle();
  // Cost / income / sourcing internals never enter the cached public row (P2-07).
  return data ? withoutPrivateFields(data as Part) : null;
}

/** The SKU an old, merged product now lives under (0030), or null. */
export function getMergedRedirectSku(sku: string): Promise<string | null> {
  return unstable_cache(mergedRedirectSku, ["store:merged-redirect"], partCache(sku))(sku);
}

async function mergedRedirectSku(sku: string): Promise<string | null> {
  const supabase = createPublicClient();
  if (!supabase) return null;
  const { data } = await supabase.rpc("part_merged_redirect_sku", { p_sku: sku });
  return typeof data === "string" && data && data !== sku ? data : null;
}

/**
 * order_delivery_quote for one product (the same computation checkout
 * records). Dates move daily: the daily cron purge re-renders it each morning,
 * and both tags (offers move the lead time, settings move tier days and prices)
 * keep it current between purges. The sku is passed for the per-product tag
 * only — the cached value is still keyed by the part and the quantity.
 */
export function getProductDeliveryQuote(partId: string, quantity: number, sku: string): Promise<DeliveryQuote | null> {
  return unstable_cache(deliveryQuote, ["store:delivery-quote"], partCache(sku, true))(partId, quantity);
}

async function deliveryQuote(partId: string, quantity: number): Promise<DeliveryQuote | null> {
  const supabase = createPublicClient();
  if (!supabase) return null;
  const { data } = await supabase.rpc("order_delivery_quote", { p_items: [{ part_id: partId, quantity }] });
  return (data ?? null) as DeliveryQuote | null;
}

/**
 * store_settings.trusted_by → the "Trusted by" logos (P1-04). Same cookie-free
 * anon client + unstable_cache + "store-settings" tag as the other settings
 * reads, so the site-wide trust block (rendered in the locale layout) keeps
 * static / ISR pages static. Empty when the key is missing, malformed or [].
 */
export const getTrustedBy = unstable_cache(
  async (): Promise<TrustedLogo[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data } = await supabase.from("store_settings").select("value").eq("key", TRUSTED_BY_KEY).maybeSingle();
    return parseTrustedBy(data?.value);
  },
  ["store-settings:trusted-by"],
  { revalidate: STOREFRONT_REVALIDATE, tags: [SETTINGS_TAG] },
);

/** Plans for /pricing (P1-06): store_settings.pricing_plans (0051), else the identical defaults. */
export const getPricingPlans = unstable_cache(
  async (): Promise<PricingPlans> => {
    const supabase = createPublicClient();
    if (!supabase) return parsePricingPlans(null);
    const { data } = await supabase.from("store_settings").select("value").eq("key", PRICING_PLANS_KEY).maybeSingle();
    return parsePricingPlans(data?.value);
  },
  ["store-settings:pricing-plans"],
  { revalidate: STOREFRONT_REVALIDATE, tags: [SETTINGS_TAG] },
);

/** "Services, from" prices (P1-07): store_settings.service_prices (0051), else the identical defaults. */
export const getServicePrices = unstable_cache(
  async (): Promise<ServicePrices> => {
    const supabase = createPublicClient();
    if (!supabase) return parseServicePrices(null);
    const { data } = await supabase.from("store_settings").select("value").eq("key", SERVICE_PRICES_KEY).maybeSingle();
    return parseServicePrices(data?.value);
  },
  ["store-settings:service-prices"],
  { revalidate: STOREFRONT_REVALIDATE, tags: [SETTINGS_TAG] },
);

export type PriceRules = { evaluation: EvaluationSettings; print: QuoteRule; services: EngineerServices };

/**
 * The public price rules shown on /pricing: the report price per project size
 * and the engineer's hour (store_settings.evaluation), the 3D-print rule
 * (studio_quote_rule) and the assembly rule (engineer_services). Each falls
 * back to its code defaults. The owner's internal expected totals are in a
 * hidden row and are never read here.
 */
export const getPriceRules = unstable_cache(
  async (): Promise<PriceRules> => {
    const supabase = createPublicClient();
    const rows = new Map<string, unknown>();
    if (supabase) {
      const { data } = await supabase
        .from("store_settings")
        .select("key, value")
        .in("key", [EVALUATION_SETTINGS_KEY, QUOTE_RULE_KEY, ENGINEER_SERVICES_KEY]);
      for (const r of (data ?? []) as { key: string; value: unknown }[]) rows.set(r.key, r.value);
    }
    return {
      evaluation: readEvaluationSettings(rows.get(EVALUATION_SETTINGS_KEY)),
      print: parseQuoteRule(rows.get(QUOTE_RULE_KEY)),
      services: parseEngineerServices(rows.get(ENGINEER_SERVICES_KEY)),
    };
  },
  ["store-settings:price-rules:v2"],
  { revalidate: STOREFRONT_REVALIDATE, tags: [SETTINGS_TAG] },
);

// Lives in lib/store/holidays.ts so shipping-settings.ts can read it without a
// cycle back through this module; re-exported here for the existing callers.
export { getHolidays } from "@/lib/store/holidays";

/**
 * store_settings.occasions (P3-07, 0056): the seasonal campaigns, validated
 * (invalid entries dropped). Empty when the row is missing or malformed. Same
 * cookie-free anon client + "store-settings" tag as the other settings reads,
 * so the pages showing the banner stay static / ISR. Which one is ON today is
 * decided by the caller (activeOccasions + qatarToday) at render time.
 */
export const getOccasions = unstable_cache(
  async (): Promise<Occasion[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data } = await supabase.from("store_settings").select("value").eq("key", OCCASIONS_KEY).maybeSingle();
    return parseOccasions(data?.value);
  },
  ["store-settings:occasions"],
  { revalidate: STOREFRONT_REVALIDATE, tags: [SETTINGS_TAG] },
);

/**
 * The studio's YouTube channel and video links (P4-05): store_settings.youtube,
 * invalid entries dropped. Empty when the row is missing or the read fails. Same
 * cookie-free anon client + "store-settings" tag as getOccasions, so the pages
 * showing it stay static / ISR.
 */
export const getYoutube = unstable_cache(
  async (): Promise<Youtube> => {
    const supabase = createPublicClient();
    if (!supabase) return EMPTY_YOUTUBE;
    const { data } = await supabase.from("store_settings").select("value").eq("key", YOUTUBE_KEY).maybeSingle();
    return parseYoutube(data?.value);
  },
  ["store-settings:youtube"],
  { revalidate: STOREFRONT_REVALIDATE, tags: [SETTINGS_TAG] },
);

/**
 * School pricing (3e, migration 0096): the team / class credit packs, the
 * school print rule and the free-delivery-on-a-class-order switch. Same
 * cookie-free anon client + "store-settings" tag as the other settings reads,
 * so /schools stays static / ISR. Falls back to the identical defaults when the
 * row is missing or malformed (before 0096 runs).
 */
export const getSchoolPricing = unstable_cache(
  async (): Promise<SchoolPricing> => {
    const supabase = createPublicClient();
    if (!supabase) return parseSchoolPricing(null);
    const { data } = await supabase.from("store_settings").select("value").eq("key", SCHOOL_PRICING_KEY).maybeSingle();
    return parseSchoolPricing(data?.value);
  },
  ["store-settings:school-pricing"],
  { revalidate: STOREFRONT_REVALIDATE, tags: [SETTINGS_TAG] },
);

/**
 * An occasion's explicit product list (P3-07): listed products (published,
 * unmerged, with a delivery date) for these SKUs, in the given order, card
 * fields only. A SKU that is missing or unpublished is simply skipped.
 */
export const getCardsBySkus = unstable_cache(
  async (skus: string[]): Promise<StoreCardPart[]> => {
    const supabase = createPublicClient();
    if (!supabase || skus.length === 0) return [];
    const store = await hasStoreCategory();
    const { data } = await supabase
      .from("parts")
      .select<string, CardRow>(cardColumns(store))
      .in("sku", skus)
      .eq("is_published", true)
      .is("merged_into", null)
      .not("lead_time_class", "is", null);
    return inSkuOrder((data ?? []).map(toCard), skus);
  },
  ["store:cards-by-sku"],
  CACHE,
);

/**
 * Where a product comes from, for the product page's "Source" line (P2-07):
 * part_public_source() (0054, SECURITY DEFINER) returns ONLY the preferred
 * offer's supplier code, the lead class and the backup product's sku /
 * supplier code / lead class — never a cost, landed cost, income or margin
 * (suppliers and supplier_offers stay admin-only). null before 0054 runs or
 * when the product is not published. Same tags as the product read: offer and
 * supplier writes call revalidateStorefront(). The sku is passed for the
 * per-product tag only; the cached value is still keyed by the part.
 */
export function getPartSource(partId: string, sku: string): Promise<PartSource | null> {
  return unstable_cache(partSource, ["store:part-source"], partCache(sku, true))(partId);
}

async function partSource(partId: string): Promise<PartSource | null> {
  const supabase = createPublicClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("part_public_source", { p_part: partId });
  if (error) return null;
  return parsePartSource(data);
}

// ── Upsell (P3-06 / WF-34) ──────────────────────────────────────────────────

// Enough candidates per category set that a BOM's own SKUs can be left out
// and three still remain.
const UPSELL_POOL = 36;

const upsellPool = unstable_cache(
  async (categories: string[]): Promise<StoreCardPart[]> => {
    const supabase = createPublicClient();
    if (!supabase || !categories.length) return [];
    const store = await hasStoreCategory();
    const column = store ? "store_category" : "category";
    // Two small reads instead of one sorted one: the lead class is text, so
    // "in stock first" cannot be an ORDER BY. Newest first inside each.
    const base = () =>
      supabase
        .from("parts")
        .select<string, CardRow>(cardColumns(store))
        .eq("is_published", true)
        .is("merged_into", null)
        .in(column, categories)
        .order("updated_at", { ascending: false })
        .limit(UPSELL_POOL);
    const [inStock, later] = await Promise.all([
      base().eq("lead_time_class", "in_stock"),
      base().not("lead_time_class", "is", null).neq("lead_time_class", "in_stock"),
    ]);
    const rows = [...(inStock.data ?? []), ...(later.data ?? [])];
    return rankInStockFirst(rows.map(toCard)).slice(0, UPSELL_POOL);
  },
  ["store:upsell-pool"],
  CACHE,
);

/**
 * Listed products (published, unmerged, with a delivery date) in these store
 * categories, in stock first, card fields only. The key is the sorted set, so
 * the same categories in another order hit the same cache entry. Used by the
 * product page's fallback and the BOM's "Also useful" (/api/bom/match).
 */
export function getUpsellPool(categories: readonly string[]): Promise<StoreCardPart[]> {
  const set = [...new Set(categories.map((c) => c.trim()).filter(Boolean))].sort().slice(0, 9);
  return set.length ? upsellPool(set) : Promise.resolve([]);
}

/**
 * The product page's "Frequently bought together" (P3-06). co_purchased()
 * (migration 0057, SECURITY DEFINER, anon) ranks the SKUs bought in the same
 * orders — it returns only SKU + order count; the cards are read here from the
 * public catalogue. Until 0057 runs the call errors (PGRST202) and the list is
 * same-category products; fewer than three co-purchased products are topped
 * up the same way. `source` says which, so the heading stays honest.
 */
export async function getFrequentlyBoughtTogether(sku: string, storeCategory: string | null): Promise<UpsellPick> {
  const pick = await unstable_cache(boughtTogether, ["store:bought-together"], partCache(sku))(sku, storeCategory);
  // Which products to show is cached with this product; each card's own fields
  // (price, lead time, photo) are re-read per card under that card's own
  // "part-<sku>" tag, so a sync that reprices product X also refreshes every
  // product page showing X here — without purging the whole catalogue.
  const fresh = await Promise.all(pick.parts.map((p) => getPartCard(p.sku)));
  return { ...pick, parts: fresh.filter((p): p is StoreCardPart => p !== null) };
}

/** One listed product's card fields (published, unmerged, with a delivery date), or null. */
function getPartCard(sku: string): Promise<StoreCardPart | null> {
  return unstable_cache(partCard, ["store:part-card"], partCache(sku))(sku);
}

async function partCard(sku: string): Promise<StoreCardPart | null> {
  const supabase = createPublicClient();
  if (!supabase) return null;
  const store = await hasStoreCategory();
  const { data } = await supabase
    .from("parts")
    .select<string, CardRow>(cardColumns(store))
    .eq("sku", sku)
    .eq("is_published", true)
    .is("merged_into", null)
    .not("lead_time_class", "is", null)
    .maybeSingle();
  return data ? toCard(data) : null;
}

const boughtTogether = async (sku: string, storeCategory: string | null): Promise<UpsellPick> => {
    const supabase = createPublicClient();
    if (!supabase) return { parts: [], source: "category" };
    let together: StoreCardPart[] = [];
    const { data, error } = await supabase.rpc("co_purchased", { p_sku: sku, p_limit: UPSELL_COUNT });
    if (error && error.code !== "PGRST202") console.warn(`[store] co_purchased failed: ${error.message}`);
    const ranked = error ? [] : parseCoPurchased(data);
    if (ranked.length) {
      const store = await hasStoreCategory();
      const { data: rows } = await supabase
        .from("parts")
        .select<string, CardRow>(cardColumns(store))
        .in("sku", ranked)
        .eq("is_published", true)
        .is("merged_into", null)
        .not("lead_time_class", "is", null);
      together = inSkuOrder((rows ?? []).map(toCard), ranked);
    }
    const fallback = together.length >= UPSELL_COUNT || !storeCategory ? [] : await getUpsellPool([storeCategory]);
    return mergeBoughtTogether({ together, fallback, currentSku: sku, category: storeCategory });
};

// Approved customer reviews (P4-03, migration 0058). approved_reviews() and
// approved_review_count() are anon-callable and return only approved rows with
// the first name — never an order id, email or surname. Before 0058 runs the
// calls fail with PGRST202: everything below answers "no reviews" silently, so
// the sections that use it render nothing. Any other error is warned once.
export const REVIEWS_PER_SECTION = 6;
let reviewsWarned = false;
function reviewsFailed(what: string, error: { code?: string; message: string }): void {
  if (isMissingFunction(error) || error.code === "42P01") return;
  if (reviewsWarned) return;
  reviewsWarned = true;
  console.warn(`[store] ${what} failed: ${error.message}`);
}

/** Up to six approved reviews from orders that contained this SKU, newest first. */
export function getApprovedReviewsForSku(sku: string): Promise<ApprovedReview[]> {
  return unstable_cache(approvedReviewsForSku, ["store:reviews-by-sku"], partCache(sku))(sku);
}

async function approvedReviewsForSku(sku: string): Promise<ApprovedReview[]> {
  const supabase = createPublicClient();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("approved_reviews", { p_sku: sku, p_limit: REVIEWS_PER_SECTION });
  if (error) {
    reviewsFailed("approved_reviews", error);
    return [];
  }
  return parseApprovedReviews(data);
}

/** The home strip: how many approved reviews exist, plus the newest six. */
export const getHomeReviews = unstable_cache(
  async (): Promise<{ count: number; reviews: ApprovedReview[] }> => {
    const supabase = createPublicClient();
    if (!supabase) return { count: 0, reviews: [] };
    const counted = await supabase.rpc("approved_review_count");
    if (counted.error) {
      reviewsFailed("approved_review_count", counted.error);
      return { count: 0, reviews: [] };
    }
    const count = parseReviewCount(counted.data);
    if (count === 0) return { count, reviews: [] };
    const { data, error } = await supabase.rpc("approved_reviews", { p_limit: REVIEWS_PER_SECTION });
    if (error) {
      reviewsFailed("approved_reviews", error);
      return { count: 0, reviews: [] };
    }
    return { count, reviews: parseApprovedReviews(data) };
  },
  ["store:home-reviews"],
  CACHE,
);
