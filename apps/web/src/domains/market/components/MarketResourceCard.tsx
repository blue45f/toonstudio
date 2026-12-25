import { Eye, Heart, MessageSquare, ShieldCheck, ThumbsUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { marketDetailLink } from "../models/market-result-navigation";
import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketWishlist } from "../hooks/use-market-wishlist";
import { marketKindMeta, marketLicenseMeta } from "../models/market-kind";
import { marketKindArtForRecord } from "../models/market-kind-tiles";
import { useMarketCardPrice } from "./use-market-card-price";
import "./market-sheets.css";
import "./market-card.css";

import { MarketKindStroke } from "./MarketKindArt";
import { MarketProductionFitBadge } from "./MarketProductionFitBadge";
import { MarketResourceCover } from "./MarketResourceCover";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("MarketResourceCard", ko, en);

interface MarketResourceCardProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly className?: string;
  readonly presentation?: "card" | "row";
  readonly onQuickPreview?: (record: CreatorMarketplaceResourceRecord) => void;
  readonly returnTo?: string;
}

/** 이만큼 누르고 있으면 그 소재로 그려지는 모습이 움직인다. */
const LONG_PRESS_MS = 380;

function licenseStatusDotClass(license: CreatorMarketplaceResourceRecord["license"]): string {
  if (license === "cc0-1.0" || license === "cc-by-4.0") return "bg-good";
  if (license === "cc-by-nc-4.0") return "bg-warn";
  return "bg-accent";
}

/**
 * 선택에 필요한 표지·가격·이용 조건을 먼저 보여 준다.
 * 비교·원고 위 시험·상세 메타데이터는 기존 상세와 미리보기에서 이어서 확인한다.
 */
export function MarketResourceCard({
  record,
  className,
  presentation = "card",
  onQuickPreview,
  returnTo,
}: MarketResourceCardProps) {
  useBilingualI18nRevision();
  const kind = marketKindMeta(record.kind);
  const license = marketLicenseMeta(record.license);
  const { isAcquired } = useMarketLibrary();
  const acquired = isAcquired(record.id);
  const { isWishlisted, toggleWishlist, storageError } = useMarketWishlist();
  const price = useMarketCardPrice(record);
  const detailLink = marketDetailLink(record.id, returnTo);
  const reviewCount = record.catalog?.reviewCount;
  const reviewCountBadge = reviewCount !== undefined ? (
    <span
      data-market-review-count={reviewCount}
      className="inline-flex items-center gap-1 rounded-[6px] border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums"
    >
      <MessageSquare className="size-3" aria-hidden="true" />
      {bi(`공개 리뷰 ${reviewCount.toLocaleString("ko-KR")}개`, `Public reviews: ${reviewCount.toLocaleString("en-US")}`)}
    </span>
  ) : null;
  const helpfulCount = record.catalog?.helpfulCount;
  const helpfulCountBadge = helpfulCount !== undefined ? (
    <span
      data-market-helpful-count={helpfulCount}
      className="inline-flex items-center gap-1 rounded-[6px] border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums"
    >
      <ThumbsUp className="size-3" aria-hidden="true" />
      {bi(`리뷰 도움 반응 ${helpfulCount.toLocaleString("ko-KR")}개`, `Helpful review reactions: ${helpfulCount.toLocaleString("en-US")}`)}
    </span>
  ) : null;
  const wishlisted = isWishlisted(record.id);
  const [live, setLive] = useState(false);
  const pressTimer = useRef<number | undefined>(undefined);
  const endPress = () => {
    window.clearTimeout(pressTimer.current);
    setLive(false);
  };
  useEffect(() => () => window.clearTimeout(pressTimer.current), []);
  const licenseDot = licenseStatusDotClass(record.license);

  if (presentation === "row") {
    const usageCondition =
      record.license === "cc-by-nc-4.0"
        ? bi("비상업 · 출처 표기 필요", "Non-commercial · attribution required")
        : record.license === "cc-by-4.0"
          ? bi("출처 표기 필요", "Attribution required")
          : record.license === "cc0-1.0"
            ? bi("공개 이용", "Open use")
            : bi("리소스 재배포 불가", "No raw redistribution");

    return (
      <article
        data-market-sheet="row"
        className={cn(
          "market-resource-card--row ink-frame relative overflow-hidden rounded-[14px] border border-line bg-card transition-colors duration-150 hover:border-line-strong",
          className,
        )}
      >
        <div className="market-resource-card__cover ink-cover ink-sheen relative overflow-hidden rounded-[10px] border border-line/70 bg-panel">
          <Link
            {...detailLink}
            aria-label={bi(`${record.name} 상세 보기`, `View ${record.name} details`)}
            className="absolute inset-0 z-[1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70"
          >
            <span className="sr-only">
              {bi(`${record.name} 상세 보기`, `View ${record.name} details`)}
            </span>
          </Link>
          <MarketResourceCover record={record} />
        </div>
        <div className="market-resource-card__body min-w-0">
          <div className="market-resource-card__heading flex min-w-0 items-start justify-between gap-2">
            <h3 className="market-resource-card__title min-w-0 text-sm font-semibold leading-snug text-fg [word-break:keep-all]">
              <span className="line-clamp-2 break-words [overflow-wrap:anywhere]">
                {record.name}
              </span>
            </h3>
            <span
              data-market-price={price.kind}
              className={cn(
                "market-resource-card__price shrink-0 text-right text-xs font-medium tabular-nums",
                price.kind === "free" ? "text-good" : "text-fg",
              )}
            >
              {price.label}
              {price.caption ? (
                <span className="block text-xs font-normal text-fg-3">{price.caption}</span>
              ) : null}
            </span>
          </div>
          <p className="market-resource-card__conditions flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-relaxed text-fg-2">
            <span>{bi(kind.label, kind.english)}</span>
            <span aria-hidden="true" className="text-fg-3/50">
              ·
            </span>
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className={cn("size-1.5 rounded-full", licenseDot)} />
              <span data-market-license-badge="true">{license.label}</span>
            </span>
            <span>{usageCondition}</span>
          </p>
          <div data-market-card-badges="" className="mt-1 flex flex-wrap items-center gap-1.5">
            {acquired ? (
              <span
                data-market-acquired-badge="true"
                className="inline-flex items-center rounded-full bg-good/15 px-2 py-0.5 text-xs font-semibold text-good"
              >
                {bi("보관됨", "Owned")}
              </span>
            ) : null}
            {reviewCountBadge}
            {helpfulCountBadge}
            <MarketProductionFitBadge record={record} />
            {!record.containsAi ? (
              <span
                data-market-no-ai-disclosed="true"
                className="inline-flex items-center gap-1 rounded-[6px] border border-good/30 bg-good/10 px-2 py-0.5 text-xs font-medium text-good"
              >
                <ShieldCheck className="size-3" aria-hidden="true" />
                {bi("No-AI", "No-AI")}
              </span>
            ) : null}
          </div>
          {storageError ? (
            <p role="alert" className="rounded-[8px] border border-bad/30 bg-bad/10 p-2 text-xs text-fg">
              {storageError}
            </p>
          ) : null}
          <div
            className={cn(
              "market-resource-card__actions grid gap-1.5",
              onQuickPreview ? "grid-cols-2" : "grid-cols-1",
            )}
          >
            {onQuickPreview ? (
              <button
                type="button"
                onClick={() => onQuickPreview(record)}
                aria-label={bi(`${record.name} 미리보기`, `Preview ${record.name}`)}
                className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-[8px] bg-accent px-2 text-xs font-medium text-on-accent transition-colors duration-150 hover:bg-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none"
              >
                {bi("미리보기", "Preview")}
              </button>
            ) : null}
            <Link
              {...marketDetailLink(record.id, returnTo, true)}
              aria-label={bi(`${record.name} 이용 조건`, `Usage terms for ${record.name}`)}
              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-[8px] border border-line bg-panel px-2 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none"
            >
              {bi("이용 조건", "Usage terms")}
            </Link>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-market-sheet="grid"
      data-kind-live={live || undefined}
      className={cn("market-card", className)}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse") return;
        window.clearTimeout(pressTimer.current);
        pressTimer.current = window.setTimeout(() => setLive(true), LONG_PRESS_MS);
      }}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onPointerLeave={endPress}
      onContextMenu={(event) => {
        if (live) event.preventDefault();
      }}
    >
      <div className="market-card__art">
        <Link
          {...detailLink}
          aria-label={bi(`${record.name} 상세 보기`, `View ${record.name} details`)}
          className="market-card__hit"
        >
          <span className="sr-only">
            {bi(`${record.name} 상세 보기`, `View ${record.name} details`)}
          </span>
        </Link>

        <MarketResourceCover record={record} />
        <MarketKindStroke kind={marketKindArtForRecord(record.kind, record.tags)} />

        <button
          type="button"
          onClick={() => toggleWishlist(record)}
          aria-label={
            wishlisted
              ? bi(`${record.name} 찜 해제`, `Remove ${record.name} from wishlist`)
              : bi(`${record.name} 찜하기`, `Save ${record.name}`)
          }
          aria-pressed={wishlisted}
          className="market-card__icon market-card__icon--start"
        >
          <Heart size={18} className={cn(wishlisted && "fill-current")} aria-hidden="true" />
        </button>

        {onQuickPreview ? (
          <button
            type="button"
            onClick={() => onQuickPreview(record)}
            aria-label={bi(`${record.name} 미리보기`, `Preview ${record.name}`)}
            className="market-card__icon market-card__icon--end"
          >
            <Eye size={18} aria-hidden="true" />
          </button>
        ) : null}

        <span className="market-card__marks max-w-[calc(100%-1.25rem)] flex-wrap items-center">
          <Link
            {...marketDetailLink(record.id, returnTo, true)}
            aria-label={bi(`${record.name} 이용 조건`, `Usage terms for ${record.name}`)}
            title={license.label}
            style={{ inlineSize: "auto", blockSize: "auto", display: "inline-flex" }}
            className="market-card__mark market-card__mark--terms max-w-full items-center gap-1 rounded-full border border-line bg-panel/90! px-2 py-0.5 text-[11px] font-semibold leading-tight text-fg! [word-break:keep-all]"
          >
            <span aria-hidden="true" className={cn("market-card__dot shrink-0", licenseDot)} />
            <span data-market-license-badge="true" className="truncate">{license.label}</span>
          </Link>
          {!record.containsAi ? (
            <span data-market-no-ai-disclosed="true" className="market-card__mark" title="No-AI">
              <ShieldCheck size={14} aria-hidden="true" />
              <span className="sr-only">No-AI</span>
            </span>
          ) : null}
          {reviewCount !== undefined ? (
            <span data-market-review-count={reviewCount} className="market-card__mark market-card__mark--count">
              <MessageSquare size={13} aria-hidden="true" />
              <span aria-hidden="true">{reviewCount.toLocaleString("ko-KR")}</span>
              <span className="sr-only">{bi(`공개 리뷰 ${reviewCount.toLocaleString("ko-KR")}개`, `Public reviews: ${reviewCount.toLocaleString("en-US")}`)}</span>
            </span>
          ) : null}
          {helpfulCount !== undefined ? (
            <span data-market-helpful-count={helpfulCount} className="market-card__mark market-card__mark--count">
              <ThumbsUp size={13} aria-hidden="true" />
              <span aria-hidden="true">{helpfulCount.toLocaleString("ko-KR")}</span>
              <span className="sr-only">{bi(`리뷰 도움 반응 ${helpfulCount.toLocaleString("ko-KR")}개`, `Helpful review reactions: ${helpfulCount.toLocaleString("en-US")}`)}</span>
            </span>
          ) : null}
          <span className="sr-only">{bi(kind.label, kind.english)}</span>
        </span>
      </div>

      <div className="market-card__label">
        <Link {...detailLink} className="market-card__name">
          {record.name}
        </Link>
        {acquired ? (
          <span className="inline-flex shrink-0 items-center gap-1.5">
            <span
              data-market-acquired-badge="true"
              className="inline-flex items-center rounded-full bg-good/15 px-2 py-0.5 text-xs font-semibold text-good"
            >
              {bi("보관됨", "Owned")}
            </span>
            <span data-market-price={price.kind} className="market-card__price">
              {price.label}
              {price.caption ? <span className="sr-only">{price.caption}</span> : null}
            </span>
          </span>
        ) : (
          <span data-market-price={price.kind} className="market-card__price">
            {price.label}
            {price.caption ? <span className="sr-only">{price.caption}</span> : null}
          </span>
        )}
      </div>

      {storageError ? (
        <p role="alert" className="market-card__alert">
          {storageError}
        </p>
      ) : null}
    </article>
  );
}
