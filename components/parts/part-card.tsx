import { getTranslations } from "next-intl/server";

import type { StoreCardPart } from "@/lib/store/catalog";
import { HoverPrefetchLink } from "@/components/parts/hover-prefetch-link";
import { formatPrice, partName, partImageUrl } from "@/lib/parts/format";
import { CARD_SIZES, IMAGE_WIDTHS, sizedImage, sizedSrcSet } from "@/lib/store/image-url";
import { arrivesByDate, type ShippingSettings } from "@/lib/store/delivery";
import { canRequestItem, showMinOrder } from "@/lib/store/product-display";
import { loadShippingSettings } from "@/lib/store/shipping-settings";
import { GearPlaceholder } from "@/components/parts/gear-placeholder";
import { ArrivalBadge } from "@/components/parts/arrival-badge";
import { AddToCartButton } from "@/components/parts/add-to-cart-button";
import { RequestItemButton } from "@/components/parts/request-item-button";
import { IsolatedTitle } from "@/components/ltr-isolate";
import { truncateAtWord } from "@/lib/text/title";

// Catalog grid card. Server component; the cart action lives in the client
// AddToCartButton child. Image URLs are admin-pasted from arbitrary hosts, so a
// plain <img> is used rather than next/image (which needs configured domains);
// the Shopify CDN resizes it to the card size (lib/store/image-url.ts). Cards
// are lazy except the first row of a store listing (`priority`), where the cards
// are the first thing on the page. The home pages do NOT set it: their featured
// row sits below the hero, the tiles and the video, so loading it eagerly only
// steals bandwidth from what the visitor can actually see.
// Reads only StoreCardPart (lib/store/catalog.ts) — the /store list sends no more.
//
// The SKU is not shown (owner decision D4); it stays in the product URL.
// "Arrives by" is computed here from the shipping settings (no call per card):
// the /store list reads the settings once and passes them in; other callers
// (the homepage) omit them and get the request-cached read.
export async function PartCard({
  part,
  locale,
  shipping,
  priority = false,
  upsell,
}: {
  part: StoreCardPart;
  locale: string;
  shipping?: ShippingSettings | null;
  /** Above the fold: load eagerly with high priority instead of lazily. */
  priority?: boolean;
  /** Shown as an upsell (P3-06): Add to cart also fires upsell_added with this placement. */
  upsell?: "product";
}) {
  const t = await getTranslations("Parts");
  const name = partName(part, locale);
  const imageUrl = partImageUrl(part);
  const settings = shipping === undefined ? await loadShippingSettings() : shipping;
  const arrives = arrivesByDate(part.lead_time_class, settings);
  // Arabic titles can be long; the card shows the first 80 characters (cut at a
  // word) and keeps the full title in title/aria-label.
  const shownName = locale === "ar" ? truncateAtWord(name) : name;

  return (
    <div className="g-card flex min-w-0 flex-col overflow-hidden">
      <HoverPrefetchLink
        href={`/store/${part.sku}`}
        className="block aspect-[4/3] overflow-hidden bg-well"
        aria-label={name}
      >
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={sizedImage(imageUrl, IMAGE_WIDTHS.card)!}
            srcSet={sizedSrcSet(imageUrl, [300, IMAGE_WIDTHS.card])}
            sizes={CARD_SIZES}
            width={IMAGE_WIDTHS.card}
            height={IMAGE_WIDTHS.card}
            alt={name}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            decoding="async"
            className="h-full w-full object-contain p-3"
          />
        ) : (
          <GearPlaceholder className="h-full w-full" />
        )}
      </HoverPrefetchLink>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3 sm:p-3.5">
        <HoverPrefetchLink
          href={`/store/${part.sku}`}
          className="line-clamp-2 break-words text-[15px] font-semibold leading-snug text-navy hover:text-signal"
          title={name}
          aria-label={name}
        >
          <IsolatedTitle text={shownName} locale={locale} />
        </HoverPrefetchLink>

        <ArrivalBadge leadClass={part.lead_time_class} date={arrives} />
        {showMinOrder(part.min_order_qty) && (
          <p className="text-xs text-steel">{t("minOrder", { qty: part.min_order_qty })}</p>
        )}

        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          <p dir="ltr" className="min-w-0 text-start font-bold text-navy">
            {formatPrice(part.unit_price, locale)}
          </p>
          <AddToCartButton
            part={{ id: part.id, min_order_qty: part.min_order_qty, ...(upsell ? { sku: part.sku } : {}) }}
            upsell={upsell}
          />
        </div>
        {canRequestItem(part.lead_time_class) && (
          <RequestItemButton
            partId={part.id}
            partName={name}
            size="sm"
            className="w-full max-sm:h-auto max-sm:whitespace-normal max-sm:px-2 max-sm:py-2 max-sm:leading-tight"
          />
        )}
      </div>
    </div>
  );
}
