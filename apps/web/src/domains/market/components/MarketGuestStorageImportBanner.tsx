import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface MarketGuestStorageImportBannerProps {
  readonly kind: "wishlist" | "compare";
  readonly guestCount: number;
  readonly onImport: () => number | void;
  readonly onDiscard: () => boolean | void;
  readonly className?: string;
}

export function MarketGuestStorageImportBanner({
  kind,
  guestCount,
  onImport,
  onDiscard,
  className,
}: MarketGuestStorageImportBannerProps) {
  const bt = useBilingual("MarketGuestStorageImportBanner");
  if (guestCount <= 0) return null;

  const isWishlist = kind === "wishlist";
  const regionLabel = isWishlist
    ? bt("게스트 찜 목록 가져오기", "Import guest wishlist")
    : bt("게스트 비교함 가져오기", "Import guest compare list");
  const promptText = isWishlist
    ? bt(
        `로그인 전에 찜해 둔 소재 ${guestCount}개가 있어요. 현재 계정으로 가져올까요?`,
        `You have ${guestCount} saved item(s) from before signing in. Move them to this account?`,
      )
    : bt(
        `로그인 전에 담아 둔 비교 소재 ${guestCount}개가 있어요. 현재 계정으로 가져올까요?`,
        `You have ${guestCount} comparison item(s) saved before signing in. Move them to this account?`,
      );
  const importLabel = isWishlist
    ? bt("내 찜 목록으로 가져오기", "Move to my wishlist")
    : bt("내 비교함으로 가져오기", "Move to my compare list");

  return (
    <div
      role="region"
      aria-label={regionLabel}
      data-testid={`market-guest-${kind}-import-banner`}
      className={cn(
        "mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-panel p-3.5 text-sm text-fg [word-break:keep-all]",
        className,
      )}
    >
      <p className="m-0 tabular-nums leading-6 text-fg-2">{promptText}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onImport()}
          className={buttonClass({
            variant: "solid",
            size: "sm",
            className: "min-h-11 [word-break:keep-all]",
          })}
        >
          {importLabel}
        </button>
        <button
          type="button"
          onClick={() => onDiscard()}
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className: "min-h-11 [word-break:keep-all]",
          })}
        >
          {bt("버리기", "Discard")}
        </button>
      </div>
    </div>
  );
}
