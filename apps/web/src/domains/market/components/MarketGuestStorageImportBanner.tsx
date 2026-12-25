import { useEffect, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type MarketGuestImportKind = "wishlist" | "compare" | "cart" | "workshop";

export interface MarketGuestStorageImportBannerProps {
  readonly kind: MarketGuestImportKind;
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
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    if (guestCount <= 0) setStatusNotice(null);
  }, [guestCount]);

  if (guestCount <= 0) return null;

  const regionLabel = kind === "wishlist"
    ? bt("게스트 찜 목록 가져오기", "Import guest wishlist")
    : kind === "compare"
      ? bt("게스트 비교함 가져오기", "Import guest compare list")
      : kind === "cart"
        ? bt("게스트 장바구니 가져오기", "Import guest cart")
        : bt("게스트 워크숍 초안 가져오기", "Import guest workshop draft");

  const promptText = kind === "wishlist"
    ? bt(
        `로그인 전에 찜해 둔 소재 ${guestCount}개가 있어요. 현재 계정으로 가져올까요?`,
        `You have ${guestCount} saved item(s) from before signing in. Move them to this account?`,
      )
    : kind === "compare"
      ? bt(
          `로그인 전에 담아 둔 비교 소재 ${guestCount}개가 있어요. 현재 계정으로 가져올까요?`,
          `You have ${guestCount} comparison item(s) saved before signing in. Move them to this account?`,
        )
      : kind === "cart"
        ? bt(
            `로그인 전에 담은 소재 ${guestCount}개가 있어요. 현재 계정으로 가져올까요?`,
            `You have ${guestCount} item(s) saved before signing in. Move them to this account?`,
          )
        : bt(
            "로그인 전에 작성하던 워크숍 초안이 있어요. 현재 계정으로 가져올까요?",
            "You have a workshop draft from before signing in. Move it to this account?",
          );

  const importLabel = kind === "wishlist"
    ? bt("내 찜 목록으로 가져오기", "Move to my wishlist")
    : kind === "compare"
      ? bt("내 비교함으로 가져오기", "Move to my compare list")
      : kind === "cart"
        ? bt("내 장바구니로 가져오기", "Move to my cart")
        : bt("내 워크숍으로 가져오기", "Move to my workshop");

  const handleImport = () => {
    const beforeCount = guestCount;
    const imported = onImport();
    if (typeof imported === "number" && imported < beforeCount) {
      const remaining = beforeCount - imported;
      setStatusNotice(
        imported === 0
          ? bt(
              `보관 한도에 도달해 게스트 항목 ${beforeCount}개를 가져오지 못했어요. 기존 항목을 정리한 뒤 다시 시도해 주세요.`,
              `Could not import ${beforeCount} guest item(s) because the capacity limit was reached. Free up space and try again.`,
            )
          : bt(
              `보관 한도 때문에 ${imported}개만 가져왔고 ${remaining}개는 게스트 보관함에 남았어요.`,
              `Imported ${imported} item(s); ${remaining} remained in guest storage due to the capacity limit.`,
            ),
      );
    } else {
      setStatusNotice(null);
    }
  };

  const handleDiscard = () => {
    setStatusNotice(null);
    onDiscard();
  };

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
          onClick={handleImport}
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
          onClick={handleDiscard}
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className: "min-h-11 [word-break:keep-all]",
          })}
        >
          {bt("버리기", "Discard")}
        </button>
      </div>
      {statusNotice ? (
        <p role="status" className="m-0 w-full text-xs leading-5 text-warn">
          {statusNotice}
        </p>
      ) : null}
    </div>
  );
}
