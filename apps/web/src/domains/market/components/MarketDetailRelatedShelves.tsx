import { ArrowRight, GitCompareArrows } from "lucide-react";
import { useMemo, useState } from "react";

import { MARKET_COMPARE_MAX_ITEMS, useMarketCompare } from "../hooks/use-market-compare";
import { scoreComplementarySceneKit } from "../models/market-complementary-kit";
import { formatMarketByteSize } from "../models/market-kind";
import { scoreSimilarMarketResources } from "../models/market-similar-resources";

import { MarketCoverGrid, MarketCoverTile } from "./MarketCoverTile";
import { MarketRecentlyViewedStrip } from "./MarketRecentlyViewedStrip";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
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

  const shelves = [
    { id: "similar", title: t("비슷한 소재", "Similar"), items: similarItems, href: `/market/browse?kind=${encodeURIComponent(record.kind)}`, more: t("더 보기", "More") },
    { id: "kit", title: t("함께 쓰기", "Use together"), items: complementaryKit.companions },
    { id: "publisher", title: t("같은 배급자", "Same publisher"), items: otherFromPublisher, href: `/market/creator/${encodeURIComponent(record.publisher.id)}`, more: t("배급자 스토어 전체 보기", "Visit creator storefront") },
  ].filter((shelf) => shelf.items.length > 0);
  const [picked, setPicked] = useState("similar");
  const shelf = shelves.find((item) => item.id === picked) ?? shelves[0];

  return (
    <div className="market-related">
      {shelf ? (
        <section aria-labelledby="market-related-heading" data-testid={shelf.id === "kit" ? "market-complementary-kit-shelf" : undefined}>
          <div className="market-related__head">
            <h2 id="market-related-heading" className="sr-only">{shelf.title}</h2>
            <MoreMenu
              label={t(`소재 묶음: ${shelf.title}`, `Shelf: ${shelf.title}`)}
              text={shelf.title}
              items={shelves.map((item) => ({ id: item.id, label: item.title, active: item.id === shelf.id, onSelect: () => setPicked(item.id) }))}
            />
            {shelf.href ? (
              <Link href={shelf.href} className="market-related__more" aria-label={shelf.more}>
                <ArrowRight size={20} aria-hidden="true" />
              </Link>
            ) : null}
            {shelf.id === "kit" && canCompareKit ? (
              <button type="button" onClick={handleStageKitToCompare} className="market-related__more"
                aria-label={t("조합 일괄 비교 담기", "Compare kit together")} title={t("조합 일괄 비교 담기", "Compare kit together")}>
                <GitCompareArrows size={20} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {shelf.id === "kit" ? (
            <p className="market-related__kit">
              <meter min={0} max={100} value={complementaryKit.readinessPercent} aria-label={t("공정 커버리지", "Stage coverage")} />
              <span>
                {complementaryKit.readinessPercent}% · {formatMarketByteSize(complementaryKit.totalManifestBytes)}
                {complementaryKit.allCommercialSafe ? t(" · 모두 상업 가능", " · All commercial-ready") : ""}
              </span>
            </p>
          ) : null}
          <MarketCoverGrid>
            {shelf.items.map((item) => <li key={item.id}><MarketCoverTile record={item} /></li>)}
          </MarketCoverGrid>
        </section>
      ) : null}

      <MarketRecentlyViewedStrip excludeId={record.id} />
    </div>
  );
}
