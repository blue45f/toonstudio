import { ArrowRight, GitCompareArrows, Layers, Store } from "lucide-react";
import { useMemo } from "react";

import { MARKET_COMPARE_MAX_ITEMS, useMarketCompare } from "../hooks/use-market-compare";
import { scoreComplementarySceneKit } from "../models/market-complementary-kit";
import { formatMarketByteSize } from "../models/market-kind";
import { scoreSimilarMarketResources } from "../models/market-similar-resources";

import { MarketRecentlyViewedStrip } from "./MarketRecentlyViewedStrip";
import { MarketResourceCard } from "./MarketResourceCard";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

interface MarketDetailRelatedShelvesProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly relatedItems: readonly CreatorMarketplaceResourceRecord[];
  readonly publisherItems?: readonly CreatorMarketplaceResourceRecord[];
}

export function MarketDetailRelatedShelves({
  record,
  relatedItems,
  publisherItems = [],
}: MarketDetailRelatedShelvesProps) {
  const t = useBilingual("MarketDetailRelatedShelves");
  const compare = useMarketCompare();

  const complementaryKit = useMemo(
    () => scoreComplementarySceneKit(record, relatedItems, 3),
    [record, relatedItems],
  );

  const similarItems = useMemo(() => {
    const scored = scoreSimilarMarketResources(record, relatedItems, 4);
    return scored.length > 0
      ? scored
      : relatedItems.filter((item) => item.id !== record.id).slice(0, 4);
  }, [record, relatedItems]);

  const otherFromPublisher = useMemo(
    () => publisherItems.filter((item) => item.id !== record.id).slice(0, 4),
    [publisherItems, record.id],
  );

  const canCompareKit =
    "toggleCompare" in compare &&
    typeof compare.toggleCompare === "function" &&
    complementaryKit.companions.length > 0;

  const handleStageKitToCompare = () => {
    if (!("toggleCompare" in compare) || typeof compare.toggleCompare !== "function") return;
    const candidates = [record, ...complementaryKit.companions].slice(0, MARKET_COMPARE_MAX_ITEMS);
    for (const item of candidates) {
      if (!compare.isCompared(item.id)) compare.toggleCompare(item);
    }
  };

  return (
    <div className="space-y-6">
      {complementaryKit.companions.length > 0 ? (
        <section
          data-testid="market-complementary-kit-shelf"
          aria-labelledby="market-complementary-kit-heading"
          className="rounded-2xl border border-line bg-panel/60 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="market-complementary-kit-heading"
                className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-fg"
              >
                <Layers className="size-3.5 text-accent" aria-hidden="true" />
                {t("함께 쓰면 좋은 장면 완성 조합", "Complementary scene production kit")}
              </h2>
              <p className="mt-1 text-xs text-fg-2 tabular-nums">
                {t(
                  `공정 커버리지 ${complementaryKit.readinessPercent}% · 합산 ${formatMarketByteSize(complementaryKit.totalManifestBytes)}`,
                  `Stage coverage ${complementaryKit.readinessPercent}% · Total ${formatMarketByteSize(complementaryKit.totalManifestBytes)}`,
                )}
                {complementaryKit.allCommercialSafe
                  ? t(" · 전 항목 상업 연재 가능", " · All commercial-ready")
                  : ""}
              </p>
            </div>
            {canCompareKit ? (
              <button
                type="button"
                onClick={handleStageKitToCompare}
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 gap-1.5 rounded-[8px] text-xs",
                })}
              >
                <GitCompareArrows className="size-3.5 text-accent" aria-hidden="true" />
                {t("조합 일괄 비교 담기", "Compare kit together")}
              </button>
            ) : null}
          </div>
          <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {complementaryKit.companions.map((item) => (
              <li key={item.id}>
                <MarketResourceCard record={item} className="h-full" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {similarItems.length > 0 ? (
        <section aria-labelledby="market-related-heading">
          <div className="flex items-center justify-between gap-2">
            <h2 id="market-related-heading" className="eyebrow text-fg-3">
              {t("유사 소재 & 같은 종류 추천", "Similar & same-kind recommendations")}
            </h2>
            <Link
              href={`/market/browse?kind=${encodeURIComponent(record.kind)}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
            >
              {t("더 보기", "More")}
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {similarItems.map((item) => (
              <li key={item.id}>
                <MarketResourceCard record={item} className="h-full" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {otherFromPublisher.length > 0 ? (
        <section aria-labelledby="market-publisher-more-heading">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="market-publisher-more-heading"
              className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-fg-3"
            >
              <Store className="size-3.5 text-accent" aria-hidden="true" />
              {t(`${record.publisher.name} 배급자의 다른 소재`, `More from ${record.publisher.name}`)}
            </h2>
            <Link
              href={`/market/creator/${encodeURIComponent(record.publisher.id)}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
            >
              {t("배급자 스토어 전체 보기", "Visit creator storefront")}
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {otherFromPublisher.map((item) => (
              <li key={item.id}>
                <MarketResourceCard record={item} className="h-full" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <MarketRecentlyViewedStrip excludeId={record.id} />
    </div>
  );
}
