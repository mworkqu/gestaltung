"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Plus } from "lucide-react";

import type { Part } from "@/lib/supabase/types";
import { Link } from "@/i18n/navigation";
import { useCart } from "@/components/parts/cart-provider";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";

// The round "+" on a product card. Adds the part's minimum order qty, then
// becomes a round check that links to the cart until the visitor navigates
// away. The accessible name is the "Add to Cart" label (then "Added, View
// cart"), so the control stays readable without the visible words.
// Products "available on request" can be added too: they sell at the listed
// price, date confirmed after the order (0032). `upsell` marks a card shown as
// an upsell (P3-06): a successful add also fires upsell_added.
const ROUND =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/40";

export function AddToCartButton({
  part,
  className,
  upsell,
}: {
  part: Pick<Part, "id" | "min_order_qty"> & { sku?: string };
  className?: string;
  upsell?: "bom" | "product";
}) {
  const t = useTranslations("Parts");
  const { addItem } = useCart();
  const [added, setAdded] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  // Takes focus when it appears, so a keyboard user lands on the new link.
  useEffect(() => {
    if (added) link.current?.focus();
  }, [added]);

  // aria-live announces the swap to screen readers.
  return (
    <div aria-live="polite" className="contents">
      {added ? (
        <Link
          href="/store/cart"
          aria-label={t("addedViewCart")}
          title={t("addedViewCart")}
          ref={link}
          className={cn(ROUND, "bg-signal hover:bg-signal-hover", className)}
        >
          <Check className="h-5 w-5" aria-hidden />
        </Link>
      ) : (
        <button
          type="button"
          aria-label={t("addToCart")}
          title={t("addToCart")}
          onClick={() => {
            void addItem(part, part.min_order_qty).then((ok) => {
              if (ok && upsell) track("upsell_added", { sku: part.sku ?? part.id, where: upsell });
            });
            setAdded(true);
          }}
          className={cn(ROUND, "bg-navy hover:bg-navy/90", className)}
        >
          <Plus className="h-5 w-5" aria-hidden />
        </button>
      )}
    </div>
  );
}
