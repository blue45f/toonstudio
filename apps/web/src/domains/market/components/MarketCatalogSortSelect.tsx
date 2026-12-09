import {
  CreatorMarketplaceResourceSortSchema,
  type CreatorMarketplaceResourceSort,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function MarketCatalogSortSelect({
  sort,
  hasSearch,
  onChange,
}: {
  readonly sort: CreatorMarketplaceResourceSort;
  readonly hasSearch: boolean;
  readonly onChange: (sort: CreatorMarketplaceResourceSort) => void;
}) {
  const t = useBilingual("MarketBrowsePage");
  return (
    <select
      aria-label={t("정렬 기준", "Sort by")}
      value={sort}
      onChange={(event) => {
        const next = CreatorMarketplaceResourceSortSchema.safeParse(event.currentTarget.value);
        if (next.success && (next.data !== "relevance" || hasSearch)) onChange(next.data);
      }}
      className="h-12 min-h-12 rounded-[9px] border border-line bg-card pl-2.5 pr-9 py-2 text-base leading-snug text-fg outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/70 sm:text-sm"
    >
      <option value="relevance" disabled={!hasSearch}>{t("관련도순", "By relevance")}</option>
      <option value="newest">{t("최신순", "Newest")}</option>
      <option value="nameAsc">{t("이름 오름차순", "Name A–Z")}</option>
      <option value="nameDesc">{t("이름 내림차순", "Name Z–A")}</option>
      <option value="priceAsc">{t("낮은 가격순", "Price: low to high")}</option>
      <option value="priceDesc">{t("높은 가격순", "Price: high to low")}</option>
      <option value="reviewCount">{t("공개 리뷰 많은순", "Most public reviews")}</option>
      <option value="helpfulCount">{t("리뷰 도움 반응순", "Most helpful review reactions")}</option>
    </select>
  );
}
