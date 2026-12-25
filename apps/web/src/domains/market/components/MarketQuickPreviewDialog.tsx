import {
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ExternalLink,
  Heart,
  Layers,
  LoaderCircle,
  ShieldCheck,
  Compass,
  Store,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketRecentlyViewed } from "../hooks/use-market-recently-viewed";
import {
  useMarketStudioHandoff,
  useMarketStudioHrefBuilder,
} from "../hooks/use-market-studio-handoff";
import { useMarketWishlist } from "../hooks/use-market-wishlist";
import {
  DELIVERY_LABELS,
  ENGINE_LABELS,
  formatMarketByteSize,
  formatMarketDate,
  marketKindMeta,
  marketLicenseMeta,
} from "../models/market-kind";
import { marketPreviewEntryIds } from "../models/market-preview";
import { marketDetailLink } from "../models/market-result-navigation";
import { useMarketCardPrice } from "./use-market-card-price";
import "./market-sheets.css";

import { MarketCompareToggle } from "./MarketCompareToggle";
import { MarketInteractivePreviewStage } from "./MarketInteractivePreviewStage";
import { MarketProductionFitBadge } from "./MarketProductionFitBadge";
import { MarketResourceCover } from "./MarketResourceCover";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

interface MarketQuickPreviewDialogProps {
  readonly record: CreatorMarketplaceResourceRecord | null;
  readonly onClose: () => void;
  readonly items?: readonly CreatorMarketplaceResourceRecord[];
  readonly onPreview?: (record: CreatorMarketplaceResourceRecord) => void;
  readonly returnTo?: string;
  readonly allowPublicActions?: boolean;
}

function PreviewPrice({ record }: { readonly record: CreatorMarketplaceResourceRecord }) {
  const price = useMarketCardPrice(record);
  return <div className="market-preview-price" data-market-price={price.kind}>
    <strong>{price.label}</strong>
    {price.caption && <small>{price.caption}</small>}
  </div>;
}

function QuickPreviewInteractiveScroll({
  record,
  kind,
  license,
  coverBlock,
  wishlisted,
  onToggleWishlist,
  returnTo,
  allowPublicActions,
  closeSafely,
  scrollRef,
}: {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly kind: ReturnType<typeof marketKindMeta>;
  readonly license: ReturnType<typeof marketLicenseMeta>;
  readonly coverBlock: React.ReactNode;
  readonly wishlisted: boolean;
  readonly onToggleWishlist: () => void;
  readonly returnTo?: string;
  readonly allowPublicActions: boolean;
  readonly closeSafely: () => void;
  readonly scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useBilingual("MarketQuickPreviewDialog");
  const [trackedRecordId, setTrackedRecordId] = useState(record.id);
  const [selectedEntryIndex, setSelectedEntryIndex] = useState(0);
  if (trackedRecordId !== record.id) {
    setTrackedRecordId(record.id);
    setSelectedEntryIndex(0);
  }
  const price = useMarketCardPrice(record);
  const { isAcquired } = useMarketLibrary();
  const acquired = isAcquired(record.id);
  const pricePending = price.kind === "pending";
  const needsPurchase =
    (price.kind === "paid" || price.kind === "paid-unknown") && !acquired;
  const canOpenInStudio = allowPublicActions && !pricePending && !needsPurchase;
  const previewEntryIds = useMemo(() => marketPreviewEntryIds(record), [record]);
  const safeEntryIndex = Math.min(selectedEntryIndex, Math.max(0, previewEntryIds.length - 1));
  const selectedEntryId = previewEntryIds.length > 1 ? previewEntryIds[safeEntryIndex] : undefined;
  const handoff = useMarketStudioHandoff(record, "no-verified-receipt", {
    returnTo,
    entryId: selectedEntryId,
  });
  const buildStudioHref = useMarketStudioHrefBuilder(record.id, { returnTo });
  const buildStudioColorHref = canOpenInStudio
    ? (hex: string) => buildStudioHref({ entryId: selectedEntryId, colorHex: hex })
    : undefined;
  const fitLabSlug = record.id;

  return (
    <div
      ref={scrollRef}
      data-testid="market-quick-preview-scroll"
      className="max-h-[min(86dvh,48rem)] overflow-y-auto overscroll-contain"
    >
      <MarketInteractivePreviewStage
        record={record}
        cover={coverBlock}
        compact
        selectedEntryIndex={safeEntryIndex}
        onSelectEntryIndex={setSelectedEntryIndex}
        buildStudioColorHref={buildStudioColorHref}
      />

      <div className="space-y-4 p-4 sm:p-6 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-accent">
              {t(kind.label, kind.english)}
            </p>
            <h2
              id="market-quick-preview-title"
              className="mt-1 break-words text-lg font-bold leading-snug text-fg sm:text-xl [overflow-wrap:anywhere]"
            >
              {record.name}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-fg-2">
              <Link
                href={`/market/creator/${encodeURIComponent(record.publisher.id)}`}
                onClick={closeSafely}
                className="inline-flex min-h-11 min-w-11 max-w-full items-center gap-1 rounded-lg px-1.5 font-semibold text-accent [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <Store className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="break-words [overflow-wrap:anywhere]">
                  {record.publisher.name}
                </span>
              </Link>
              <span aria-hidden="true">·</span>
              <span>
                {t(
                  `${formatMarketDate(record.updatedAt)} 업데이트`,
                  `Updated ${formatMarketDate(record.updatedAt)}`,
                )}
              </span>
            </div>
          </div>

          {allowPublicActions ? (
            <div className="flex flex-wrap items-center gap-2 [&_button]:min-h-11 [&_button]:min-w-11">
              <button
                type="button"
                aria-pressed={wishlisted}
                onClick={onToggleWishlist}
                className={buttonClass({
                  variant: wishlisted ? "solid" : "outline",
                  size: "sm",
                  className: "min-h-11 min-w-11 gap-1.5 px-3.5",
                })}
              >
                <Heart
                  className={cn("size-3.5", wishlisted && "fill-current")}
                  aria-hidden="true"
                />
                {wishlisted ? t("찜함", "Saved") : t("찜하기", "Save")}
              </button>
              <MarketCompareToggle record={record} />
            </div>
          ) : null}
        </div>

        <p className="text-sm leading-relaxed text-fg-2">{record.description}</p>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card p-3">
          <MarketProductionFitBadge record={record} showCounts />
          <span className="inline-flex items-center gap-1 rounded-md bg-raised px-2 py-1 text-xs font-medium text-fg-2">
            <Layers className="size-3.5 text-accent" aria-hidden="true" />
            {t(`구성 항목 ${record.entries.length}개`, `${record.entries.length} entries`)}
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-card/70 p-3 text-xs">
            <span className="font-bold text-fg">{t("사용권 요약", "License summary")}</span>
            <p className="mt-1 leading-relaxed text-fg-2">
              <strong className="text-fg">{license.label}</strong> — {license.summary}
            </p>
            {record.attributionText ? (
              <p className="mt-1 truncate text-fg-3">
                {t("출처 표기:", "Attribution:")} {record.attributionText}
              </p>
            ) : null}
          </div>

          <div className="rounded-xl border border-line bg-card/70 p-3 text-xs">
            <span className="font-bold text-fg">
              {t("패키지 구성 미리보기", "Package entries")}
            </span>
            <ul className="mt-1 space-y-1 text-fg-2">
              {record.entries.slice(0, 3).map((entry) => (
                <li key={entry.id} className="truncate font-medium text-fg">
                  {entry.name}
                </li>
              ))}
              {record.entries.length > 3 ? (
                <li className="text-xs text-fg-3">
                  {t(
                    `외 ${record.entries.length - 3}개 항목 더 포함`,
                    `+${record.entries.length - 3} more entries`,
                  )}
                </li>
              ) : null}
            </ul>
          </div>
        </div>

        <details className="group rounded-xl border border-line bg-card/60 px-3 py-1 [word-break:keep-all]">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-accent">
            <span>{t("호환·파일 상세", "Compatibility & file details")}</span>
            <ChevronDown className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="space-y-2.5 border-t border-line/70 py-3 text-xs text-fg-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-raised px-2 py-1 font-medium text-fg-2 tabular-nums">
                v{record.resourceVersion} · {formatMarketByteSize(record.manifestByteSize)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-raised px-2 py-1 font-medium text-fg-2">
                <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
                Studio ≥ v{record.minimumStudioVersion}
              </span>
              {record.compatibility.engines.map((engine) => (
                <span
                  key={engine}
                  className="rounded-md border border-line bg-panel px-2 py-0.5 font-semibold text-fg-2 [word-break:keep-all]"
                >
                  {ENGINE_LABELS[engine] ?? engine}
                </span>
              ))}
            </div>
            <ul className="space-y-1">
              {record.entries.slice(0, 3).map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-fg">{entry.name}</span>
                  <span className="shrink-0 text-fg-3 [word-break:keep-all]">
                    {DELIVERY_LABELS[entry.delivery.mode] ?? entry.delivery.mode}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </details>

        {record.tags.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {record.tags.map((tag) => (
              <Link
                key={tag}
                href={`/market/browse?tag=${encodeURIComponent(tag)}`}
                onClick={closeSafely}
                className="inline-flex min-h-11 min-w-11 max-w-full items-center justify-center rounded-lg bg-raised px-3 py-1.5 text-xs font-medium text-fg-2 [overflow-wrap:anywhere] transition-colors motion-reduce:transition-none hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                #{tag}
              </Link>
            ))}
          </div>
        ) : null}

        <div className="flex flex-col gap-3 border-t border-line pt-4">
          {allowPublicActions ? (
            <div className="flex flex-wrap items-center gap-2">
              {pricePending ? (
                <button
                  type="button"
                  disabled
                  data-testid="market-quick-preview-price-pending"
                  className={buttonClass({
                    variant: "outline",
                    size: "sm",
                    className: "min-h-11 min-w-11 w-full gap-1.5 px-4 font-bold sm:w-auto [word-break:keep-all]",
                  })}
                >
                  <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  {t("가격 확인 중…", "Checking price…")}
                </button>
              ) : needsPurchase ? (
                <Link
                  href={`/market/resource/${encodeURIComponent(record.id)}`}
                  onClick={closeSafely}
                  className={buttonClass({
                    variant: "solid",
                    size: "sm",
                    className: "min-h-11 min-w-11 w-full gap-1.5 bg-accent px-4 font-bold text-on-accent hover:bg-accent-2 sm:w-auto [word-break:keep-all]",
                  })}
                >
                  {t("구매·이용 조건 보기", "View purchase & terms")}
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              ) : (
                <Link
                  href={handoff.href}
                  onClick={closeSafely}
                  className={buttonClass({
                    variant: "solid",
                    size: "sm",
                    className: "min-h-11 min-w-11 w-full gap-1.5 bg-accent px-4 font-bold text-on-accent hover:bg-accent-2 sm:w-auto [word-break:keep-all]",
                  })}
                >
                  {t("Studio에서 열기", "Open in Studio")}
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>
          ) : (
            <p
              role="status"
              data-testid="market-quick-preview-unlisted-notice"
              className="rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-xs leading-relaxed text-fg [word-break:keep-all]"
            >
              {t(
                "내림 또는 숨김 상태인 릴리스예요. 다시 게시한 뒤 상세와 Studio 열기를 이용할 수 있어요.",
                "This release is unlisted or hidden. Relist it first to open its detail page or launch it in Studio.",
              )}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={closeSafely}
                data-testid="market-quick-preview-footer-close"
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 min-w-11 gap-1.5 px-3.5",
                })}
              >
                <X className="size-3.5" aria-hidden="true" />
                {t("닫기", "Close")}
              </button>
              {allowPublicActions ? (
                <Link
                  href={`/market/fit-lab?slug=${encodeURIComponent(fitLabSlug)}`}
                  onClick={closeSafely}
                  className={buttonClass({
                    variant: "outline",
                    size: "sm",
                    className: "min-h-11 min-w-11 gap-1.5 px-3.5",
                  })}
                >
                  <Compass className="size-3.5 text-accent" aria-hidden="true" />
                  {t("원고 위 시험 (Fit Lab)", "Test on manuscript (Fit Lab)")}
                </Link>
              ) : null}
            </div>

            {allowPublicActions ? (
              <Link
                {...marketDetailLink(record.id, returnTo)}
                onClick={closeSafely}
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 min-w-11 gap-1.5 px-3.5",
                })}
              >
                {t("상세 페이지 보기", "View full details")}
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function applyBodyScrollState(overflow: string, targetScrollY: number | null) {
  document.body.style.overflow = overflow;
  if (
    targetScrollY !== null &&
    (targetScrollY !== 0 || Math.round(window.scrollY) !== 0)
  ) {
    try {
      window.scrollTo(0, targetScrollY);
    } catch {
      // ignore in non-scrolling test environments
    }
  }
}

/**
 * 탐색·홈·배급자 스토어 목록을 벗어나지 않고 핵심 manifest 사양·권리·사전점검 결과를 확인하는 빠른 미리보기 모달.
 * `<dialog closedby="any">` + `showModal()` 표준을 사용하며, Safari 호환을 위한 backdrop 좌표 경계 클릭 닫기 폴백을 함께 제공한다.
 */
export function MarketQuickPreviewDialog({
  record,
  onClose,
  items = [],
  onPreview,
  returnTo,
  allowPublicActions = true,
}: MarketQuickPreviewDialogProps) {
  const t = useBilingual("MarketQuickPreviewDialog");
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const pendingFocusRestoreRef = useRef(false);
  const savedScrollYRef = useRef<number | null>(null);
  const savedBodyOverflowRef = useRef<string | null>(null);
  const [failedCoverRecordId, setFailedCoverRecordId] = useState<string | null>(null);
  const { recordRecentlyViewed } = useMarketRecentlyViewed();
  const { isWishlisted, toggleWishlist } = useMarketWishlist();

  const index = record ? items.findIndex((item) => item.id === record.id) : -1;
  const canStep = index >= 0 && items.length > 1 && Boolean(onPreview);
  const step = useCallback((delta: number) => {
    if (!canStep) return;
    const next = items[(index + delta + items.length) % items.length];
    if (next) onPreview?.(next);
  }, [canStep, index, items, onPreview]);

  const restoreBackgroundScroll = useCallback((clearSaved = false) => {
    const prevOverflow = savedBodyOverflowRef.current;
    const targetY = savedScrollYRef.current;
    if (clearSaved) {
      savedBodyOverflowRef.current = null;
      savedScrollYRef.current = null;
    }
    if (prevOverflow !== null || targetY !== null) {
      applyBodyScrollState(prevOverflow ?? "", targetY);
    }
  }, []);

  const restoreTriggerFocus = useCallback(() => {
    if (!pendingFocusRestoreRef.current) return;
    pendingFocusRestoreRef.current = false;
    const trigger = triggerRef.current;
    triggerRef.current = null;
    if (trigger && trigger.isConnected && !trigger.hasAttribute("disabled")) {
      trigger.focus({ preventScroll: true });
      return;
    }
    const fallback =
      document.querySelector<HTMLElement>(
        '#main-content button:not([disabled]), #main-content input:not([disabled]), #main-content a[href], main button:not([disabled]), main input:not([disabled]), main a[href]',
      ) ?? document.querySelector<HTMLElement>("#main-content, main");
    if (fallback) {
      if (!fallback.hasAttribute("tabindex") && fallback.tabIndex < 0) {
        fallback.setAttribute("tabindex", "-1");
      }
      fallback.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (record) {
      pendingFocusRestoreRef.current = true;
      if (savedScrollYRef.current === null) {
        savedScrollYRef.current = window.scrollY;
      }
      if (savedBodyOverflowRef.current === null) {
        savedBodyOverflowRef.current = document.body.style.overflow;
      }
      applyBodyScrollState("hidden", savedScrollYRef.current);
      if (
        document.activeElement instanceof HTMLElement &&
        !dialog.contains(document.activeElement)
      ) {
        triggerRef.current = document.activeElement;
      }
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
        closeButtonRef.current?.focus({ preventScroll: true });
      }
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    } else {
      if (dialog.open) {
        if (typeof dialog.close === "function") {
          dialog.close();
        } else {
          dialog.removeAttribute("open");
        }
      }
      restoreTriggerFocus();
      restoreBackgroundScroll(true);
    }

    return () => {
      if (!dialog.open) {
        restoreBackgroundScroll(true);
      }
    };
  }, [record, restoreBackgroundScroll, restoreTriggerFocus]);

  useEffect(
    () => () => {
      restoreBackgroundScroll(true);
    },
    [restoreBackgroundScroll],
  );

  useEffect(() => {
    if (!record || !allowPublicActions) return;
    recordRecentlyViewed(record);
  }, [allowPublicActions, record, recordRecentlyViewed]);

  const closeSafely = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
    restoreTriggerFocus();
    restoreBackgroundScroll(false);
    onClose();
  }, [onClose, restoreBackgroundScroll, restoreTriggerFocus]);

  const handleDialogClose = useCallback(() => {
    restoreTriggerFocus();
    restoreBackgroundScroll(false);
    onClose();
  }, [onClose, restoreBackgroundScroll, restoreTriggerFocus]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !record) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (canStep && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !(event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], [role="slider"], [role="application"], [role="tab"]'))) {
        event.preventDefault();
        if (!event.repeat) step(event.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeSafely();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    dialog.addEventListener("keydown", handleKeyDown);
    return () => {
      dialog.removeEventListener("keydown", handleKeyDown);
    };
  }, [canStep, closeSafely, record, step]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      // 합성 클릭(clientX/Y 0, rect 크기 0) 환경에서는 닫히지 않도록 실제 경계가 있을 때만 좌표 밖 클릭으로 판정한다.
      if (rect.width === 0 && rect.height === 0) {
        closeSafely();
        return;
      }
      const clickedInDialog =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!clickedInDialog) {
        closeSafely();
      }
    };
    dialog.addEventListener("click", handleBackdropClick);
    return () => {
      dialog.removeEventListener("click", handleBackdropClick);
    };
  }, [closeSafely]);

  const kind = record ? marketKindMeta(record.kind) : null;
  const license = record ? marketLicenseMeta(record.license) : null;
  const wishlisted = record ? isWishlisted(record.id) : false;
  const coverImageFailed = Boolean(record && failedCoverRecordId === record.id);

  const coverBlock = record && kind && license ? (
    <div
      key={record.id}
      data-testid="market-quick-preview-cover"
      onErrorCapture={(event) => {
        if (event.target instanceof HTMLImageElement) {
          event.target.style.display = "none";
          setFailedCoverRecordId(record.id);
        }
      }}
      className="ink-sheen relative aspect-[16/9] max-h-[28dvh] w-full overflow-hidden border-b border-line bg-card sm:max-h-56"
    >
      <MarketResourceCover record={record} />
      {coverImageFailed ? (
        <div
          data-testid="market-cover-fallback"
          className="absolute inset-0 z-[5] flex flex-col items-center justify-center gap-1 bg-card/90 px-4 pt-8 text-center text-xs font-medium text-fg-2"
        >
          <Layers className="size-5 text-accent" aria-hidden="true" />
          <span>
            {t(
              "미리보기 이미지를 불러오지 못해 기본 표지로 표시해요.",
              "Preview image unavailable; showing default cover.",
            )}
          </span>
        </div>
      ) : null}
      <div className="absolute left-3 right-16 top-3 z-10 flex flex-wrap items-center gap-1.5">
        <span className="rounded-[6px] border border-line/70 bg-canvas/95 px-2 py-0.5 text-xs font-medium text-fg">
          {kind.label}
        </span>
        <span className="rounded-[6px] border border-line/70 bg-canvas/95 px-2 py-0.5 text-xs font-medium text-fg">
          {license.label}
        </span>
        <span
          className={cn(
            "rounded-[6px] border px-2 py-0.5 text-xs font-medium",
            record.containsAi
              ? "border-warn/35 bg-warn/15 text-fg"
              : "border-good/35 bg-good/15 text-fg",
          )}
        >
          {record.containsAi
            ? t("AI 사용 포함 공개", "AI usage disclosed")
            : t("AI 사용 미포함으로 공개", "Disclosed as No-AI")}
        </span>
      </div>
    </div>
  ) : null;

  return (
    <dialog
      ref={dialogRef}
      // HTML Standard light-dismiss attribute (`closedby="any"`) + Safari backdrop coordinate fallback
      {...({ closedby: "any" } as Record<string, string>)}
      aria-modal={record ? "true" : undefined}
      aria-labelledby={record ? "market-quick-preview-title" : undefined}
      onClose={handleDialogClose}
      data-testid="market-quick-preview-dialog"
      data-own-control-size=""
      className="market-quick-sheet m-auto max-w-none overflow-hidden border bg-panel p-0 text-fg"
    >
      {record && kind && license ? (
        <div className="market-preview-frame relative">
          <div className="market-preview-tools">
            <PreviewPrice record={record} />
            {canStep && <div className="market-preview-sequence" role="group" aria-label={t("목록에서 미리보기", "Preview this list")}>
              <button type="button" aria-label={t("이전 소재", "Previous material")} aria-keyshortcuts="ArrowLeft"
                className="min-h-11 min-w-11" onClick={() => step(-1)}>
                <ArrowLeft size={18} aria-hidden="true" />
              </button>
              <span role="status" aria-atomic="true">
                <span className="sr-only">{record.name} </span>{index + 1} / {items.length}
              </span>
              <button type="button" aria-label={t("다음 소재", "Next material")} aria-keyshortcuts="ArrowRight"
                className="min-h-11 min-w-11" onClick={() => step(1)}>
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={closeSafely}
              aria-label={t("빠른 미리보기 닫기", "Close quick preview")}
              className="market-preview-close inline-flex size-11 min-h-11 min-w-11 items-center justify-center"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <QuickPreviewInteractiveScroll
            record={record}
            kind={kind}
            license={license}
            coverBlock={coverBlock}
            wishlisted={wishlisted}
            onToggleWishlist={() => toggleWishlist(record)}
            returnTo={returnTo}
            allowPublicActions={allowPublicActions}
            closeSafely={closeSafely}
            scrollRef={scrollRef}
          />
        </div>
      ) : null}
    </dialog>
  );
}
