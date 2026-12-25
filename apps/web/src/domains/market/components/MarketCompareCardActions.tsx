import { ArrowUpRight, Eye, LoaderCircle, Lock, Palette, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useMarketCardPrice } from "./use-market-card-price";
import { useMarketDeviceInstall } from "../hooks/use-market-device-install";
import { useMarketLibrary } from "../hooks/use-market-library";
import {
  useMarketStudioHandoff,
  useMarketStudioHrefBuilder,
} from "../hooks/use-market-studio-handoff";
import {
  marketPreviewEntryIds,
  palettePreviewData,
} from "../models/market-preview";
import { canBypassMarketPurchaseForStudio } from "../models/market-price";
import { marketDetailLink } from "../models/market-result-navigation";

import { buttonClass } from "@/shared/components/ui/button-utils";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export function MarketCompareRevalidationBanners({
  delistedCount,
  hasStaleError,
  revalidating,
  onCleanupDelisted,
  onRetry,
}: {
  readonly delistedCount: number;
  readonly hasStaleError: boolean;
  readonly revalidating: boolean;
  readonly onCleanupDelisted: () => void;
  readonly onRetry: () => void;
}) {
  const t = useBilingual("MarketComparePage");
  if (delistedCount <= 0 && !hasStaleError) return null;
  return (
    <>
      {delistedCount > 0 ? (
        <div
          role="status"
          data-testid="market-compare-delisted-banner"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-xs text-fg [word-break:keep-all]"
        >
          <p className="m-0 leading-5">
            {t(
              `비공개로 전환된 소재 ${delistedCount}개는 비교에서 제외했어요.`,
              `Excluded ${delistedCount} private or delisted asset(s) from comparison.`,
            )}
          </p>
          <button
            type="button"
            onClick={onCleanupDelisted}
            className={buttonClass({
              variant: "outline",
              size: "sm",
              className: "min-h-11 shrink-0 [word-break:keep-all]",
            })}
          >
            {t("비교함에서 정리", "Remove from compare")}
          </button>
        </div>
      ) : null}
      {hasStaleError ? (
        <div
          role="status"
          data-testid="market-compare-stale-banner"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/40 bg-panel px-4 py-3 text-xs text-fg-2 [word-break:keep-all]"
        >
          <p className="m-0 leading-5">
            {t(
              "서버 최신 공개 상태와 가격을 확인하지 못해 캐시 사양만 표시하며 스튜디오·구매 이동을 잠시 잠갔어요.",
              "Could not verify live server availability and prices; showing cached specs with Studio and purchase actions locked.",
            )}
          </p>
          <button
            type="button"
            disabled={revalidating}
            onClick={onRetry}
            className={buttonClass({
              variant: "outline",
              size: "sm",
              className: "min-h-11 shrink-0 gap-1.5 [word-break:keep-all]",
            })}
          >
            <RefreshCw
              className={cn("size-3.5", revalidating && "animate-spin motion-reduce:animate-none")}
              aria-hidden="true"
            />
            {t("다시 확인", "Retry check")}
          </button>
        </div>
      ) : null}
    </>
  );
}

export interface MarketCompareCardActionsProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly returnTo: string;
  readonly actionsLocked?: boolean;
  readonly onQuickPreview: (record: CreatorMarketplaceResourceRecord) => void;
}

const NON_TRACKABLE_TARGET = {
  logicalPackId: "",
  kind: "asset" as const,
  resourceVersion: "",
  manifestHash: "",
};

/**
 * 비교 카드 하단 행동 영역:
 * - 가격 확인 중(pending) 미보유 소재는 fail-closed로 스튜디오·스와치 딥링크를 차단한다.
 * - 서버 재검증이 일시 실패한 stale 항목은 스튜디오·구매 행동을 잠근다.
 * - 다중 항목·팔레트 패키지는 카드에서 바로 항목/대표 색상을 골라 스튜디오로 연결한다.
 */
export function MarketCompareCardActions({
  record,
  returnTo,
  actionsLocked = false,
  onQuickPreview,
}: MarketCompareCardActionsProps) {
  const t = useBilingual("MarketComparePage");
  const [selectedEntryIndex, setSelectedEntryIndex] = useState(0);
  useEffect(() => {
    setSelectedEntryIndex(0);
  }, [record.id]);

  const price = useMarketCardPrice(record);
  const { isAcquired } = useMarketLibrary();
  const acquired = isAcquired(record.id);
  const canOpenInStudio = !actionsLocked && canBypassMarketPurchaseForStudio(price.kind, acquired);
  const pricePending = price.kind === "pending" && !acquired;

  const canTrackInstall = Boolean(
    record.packageId && record.manifestHash && record.resourceVersion && record.publisher?.id,
  );
  const deviceInstall = useMarketDeviceInstall(canTrackInstall ? record : NON_TRACKABLE_TARGET);

  const previewEntryIds = useMemo(() => marketPreviewEntryIds(record), [record]);
  const safeEntryIndex = Math.min(selectedEntryIndex, Math.max(0, previewEntryIds.length - 1));
  const selectedEntryId = previewEntryIds.length > 1 ? previewEntryIds[safeEntryIndex] : undefined;

  const entryOptions = useMemo(() => {
    if (previewEntryIds.length <= 1) return [];
    const byId = new Map(record.entries.map((entry) => [entry.id, entry.name]));
    return previewEntryIds.map((entryId, idx) => ({
      id: entryId,
      name: byId.get(entryId) ?? `${t("항목", "Entry")} ${idx + 1}`,
    }));
  }, [previewEntryIds, record.entries, t]);

  const palettes = useMemo(() => palettePreviewData(record), [record]);
  const activePalette = palettes?.[safeEntryIndex] ?? palettes?.[0] ?? null;
  const representativeColors = activePalette ? activePalette.colors.slice(0, 5) : [];

  const handoff = useMarketStudioHandoff(record, deviceInstall.state, {
    returnTo,
    ...(selectedEntryId ? { entryId: selectedEntryId } : {}),
  });
  const buildStudioHref = useMarketStudioHrefBuilder(record.id, { returnTo });

  return (
    <div className="mt-3 space-y-2.5">
      {entryOptions.length > 1 ? (
        <div>
          <label className="sr-only" htmlFor={`compare-entry-${record.id}`}>
            {t(`${record.name} 적용 항목 선택`, `Choose entry for ${record.name}`)}
          </label>
          <select
            id={`compare-entry-${record.id}`}
            value={safeEntryIndex}
            onChange={(event) => setSelectedEntryIndex(Number(event.target.value) || 0)}
            disabled={actionsLocked}
            className="min-h-11 w-full rounded-[8px] border border-line bg-panel px-2.5 text-xs text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-50"
          >
            {entryOptions.map((entry, idx) => (
              <option key={entry.id} value={idx}>
                {entry.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {canOpenInStudio && representativeColors.length > 0 ? (
        <div
          role="group"
          aria-label={t(`${record.name} 대표 색상 바로 열기`, `Quick open swatches for ${record.name}`)}
          className="flex flex-wrap items-center gap-1"
        >
          {representativeColors.map((hex) => (
            <Link
              key={hex}
              href={buildStudioHref({ entryId: selectedEntryId, colorHex: hex })}
              aria-label={t(`${record.name} ${hex} 색으로 스튜디오 열기`, `Open ${record.name} color ${hex} in Studio`)}
              title={`${hex} · ${t("스튜디오에서 열기", "Open in Studio")}`}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border border-line bg-panel transition-colors duration-150 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none"
            >
              <span
                aria-hidden="true"
                className="size-5 rounded-full border border-line-strong"
                style={{ backgroundColor: hex }}
              />
            </Link>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onQuickPreview(record)}
          aria-label={t(`${record.name} 미리보기`, `Preview ${record.name}`)}
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px] [word-break:keep-all]",
          })}
        >
          <Eye className="size-3.5" aria-hidden="true" />
          {t("미리보기", "Preview")}
        </button>
        <Link
          {...marketDetailLink(record.id, returnTo)}
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px]",
          })}
        >
          {t("상세", "Details")}
          <ArrowUpRight className="size-3" aria-hidden="true" />
        </Link>

        {actionsLocked ? (
          <button
            type="button"
            disabled
            data-testid="market-compare-stale-locked"
            className={buttonClass({
              variant: "outline",
              size: "sm",
              className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px] opacity-60 [word-break:keep-all]",
            })}
          >
            <Lock className="size-3" aria-hidden="true" />
            {t("상태 확인 필요", "Verify status")}
          </button>
        ) : pricePending ? (
          <button
            type="button"
            disabled
            data-testid="market-compare-price-pending"
            className={buttonClass({
              variant: "outline",
              size: "sm",
              className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px] opacity-60 [word-break:keep-all]",
            })}
          >
            <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {t("가격 확인 중…", "Checking price…")}
          </button>
        ) : !canBypassMarketPurchaseForStudio(price.kind, acquired) ? (
          <Link
            {...marketDetailLink(record.id, returnTo)}
            className={buttonClass({
              variant: "solid",
              size: "sm",
              className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px] [word-break:keep-all]",
            })}
          >
            {t("구매·조건", "Buy / terms")}
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </Link>
        ) : (
          <Link
            href={handoff.href}
            title={handoff.actionLabel}
            className={buttonClass({
              variant: "solid",
              size: "sm",
              className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px] [word-break:keep-all]",
            })}
          >
            <Palette className="size-3" aria-hidden="true" />
            {t("스튜디오", "Studio")}
          </Link>
        )}
      </div>
    </div>
  );
}
