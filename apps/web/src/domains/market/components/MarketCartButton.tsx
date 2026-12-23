import { ShoppingCart } from "lucide-react";
import { useId } from "react";

import { useMarketCart } from "../hooks/use-market-cart";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

interface MarketCartButtonProps {
  readonly resourceId: string;
  readonly resourceName: string;
  readonly className?: string;
  readonly announceStorageError?: boolean;
}

export function MarketCartButton({ resourceId, resourceName, className, announceStorageError = true }: MarketCartButtonProps) {
  const bt = useBilingual("MarketCartButton");
  const { isInCart, addToCart, storageError, storageReadUnavailable } = useMarketCart();
  const errorId = useId();
  const saved = isInCart(resourceId);
  const controlClass = buttonClass({ variant: "outline", size: "sm", className: "min-h-11 w-full gap-1.5 whitespace-normal [word-break:keep-all]" });

  return (
    <div className={className}>
      {saved ? (
        <Link href="/market/cart" className={controlClass} aria-describedby={storageError ? errorId : undefined} aria-label={bt(`${resourceName} 담김 · 장바구니 보기`, `${resourceName} is in the cart · View cart`)}>
          <ShoppingCart className="size-4 shrink-0" aria-hidden="true" />
          {bt("담김 · 장바구니 보기", "In cart · View cart")}
        </Link>
      ) : (
        <button type="button" onClick={() => addToCart(resourceId)} className={controlClass} aria-describedby={storageError ? errorId : undefined} aria-label={bt(`${resourceName} 장바구니 담기`, `Add ${resourceName} to cart`)}>
          <ShoppingCart className="size-4 shrink-0" aria-hidden="true" />
          {bt("장바구니 담기", "Add to cart")}
        </button>
      )}
      {storageError ? <p id={errorId} role={announceStorageError || !storageReadUnavailable ? "alert" : undefined} className="mt-2 text-xs leading-5 text-bad [word-break:keep-all]">{storageError}</p> : null}
    </div>
  );
}
