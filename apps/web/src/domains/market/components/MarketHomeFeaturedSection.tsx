import { ArrowRight, Check, ChevronDown, ShieldCheck, type LucideIcon } from "lucide-react";
import { isValidElement, type CSSProperties, type ReactElement } from "react";

import { MarketKindTiles } from "./MarketKindTiles";
import { MarketResourceCard } from "./MarketResourceCard";
import { MARKET_KIND_TILES, MARKET_RIGHTS_MARKS, marketKindTileHref } from "../models/market-kind-tiles";
import type { MarketRightsFilterId } from "../pages/market-home-csv";

import { ActionableEmptyState, type ActionableEmptyStateAction } from "@/shared/components/ActionableEmptyState";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import type { MarketEcosystemPresetId } from "@/shared/navigation/webtoon-platform-router-ux-model";

const FEATURED_STARTER_CARDS = [
  {
    tile: MARKET_KIND_TILES[0]!,
    imageSrc: "/brand/ink-tide/tools/line.webp",
    badgeKo: "상업 허용 필터",
    badgeEn: "Commercial filter",
    descKo: "선화·채색 펜과 질감 브러시",
    descEn: "Inking, coloring, and textured brushes",
  },
  {
    tile: MARKET_KIND_TILES[1]!,
    imageSrc: "/brand/ink-tide/jobs/background.webp",
    badgeKo: "CC0 · 무료 포함",
    badgeEn: "Includes CC0 & free",
    descKo: "학교·거리·실내 배경 소재",
    descEn: "School, street, and interior scenes",
  },
  {
    tile: MARKET_KIND_TILES[5]!,
    imageSrc: "/brand/ink-tide/formats/stage.webp",
    badgeKo: "스튜디오 바로 장착",
    badgeEn: "Ready for Studio",
    descKo: "3D 무대·소품과 조명 세트",
    descEn: "3D stages, props, and lighting sets",
  },
] as const;

const QUICK_PRESET_OPTIONS: readonly {
  readonly id: Exclude<MarketEcosystemPresetId, "all" | "free-point">;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "brush-2d", ko: "브러시", en: "Brushes" },
  { id: "bg-3d", ko: "3D 배경", en: "3D scenes" },
  { id: "char-pose-3d", ko: "3D 인물", en: "3D figures" },
  { id: "tone-sfx", ko: "톤·효과", en: "Tone · SFX" },
];

const DISCLOSURE_SUMMARY_CLASS =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 py-2 text-sm font-semibold text-fg transition-colors duration-150 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] [&::-webkit-details-marker]:hidden";

const FILTER_PILL_BASE =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]";

const SECONDARY_OUTLINE_ACTION_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-card px-4 py-2 text-sm font-semibold text-fg no-underline transition-colors duration-150 hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]";

interface MarketHomeDecisionBarProps {
  readonly browseHref: string;
  readonly commercialOnly: boolean;
  readonly onToggleCommercialOnly: () => void;
}

/** 첫 화면 1결정: 투명한 정렬 원칙, 1-클릭 상업 이용 필터 칩, 단일 주 행동 버튼을 함께 보여 준다. */
export function MarketHomeDecisionBar({
  browseHref,
  commercialOnly,
  onToggleCommercialOnly,
}: MarketHomeDecisionBarProps) {
  const t = useBilingual("MarketHomePage");
  return (
    <div
      data-testid="market-first-decision"
      className="mt-2 flex flex-col gap-3 rounded-2xl border border-line bg-card px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between [word-break:keep-all]"
    >
      <p
        data-testid="market-ranking-transparency-note"
        className="m-0 flex items-center gap-2 text-sm text-fg-2"
      >
        <ShieldCheck size={16} aria-hidden="true" className="shrink-0 text-accent" />
        <span>
          {t(
            "최신 등록순 · 스폰서 순위 개입 없음 · 상업 이용 조건을 카드에서 바로 확인하세요",
            "Newest first · No sponsored ranking boost · Check commercial license terms on each card",
          )}
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
        <button
          type="button"
          data-testid="market-commercial-only-toggle"
          aria-pressed={commercialOnly}
          onClick={onToggleCommercialOnly}
          className={`${FILTER_PILL_BASE} cursor-pointer ${
            commercialOnly
              ? "border-accent bg-accent-soft text-fg"
              : "border-line-strong bg-panel text-fg hover:border-accent hover:text-accent"
          }`}
        >
          {commercialOnly ? (
            <Check size={15} aria-hidden="true" className="shrink-0 text-accent" />
          ) : (
            <ShieldCheck size={15} aria-hidden="true" className="shrink-0 text-fg-2" />
          )}
          <span>{t("상업 이용 가능만", "Commercial use only")}</span>
        </button>
        <Link
          href={browseHref}
          data-testid="market-primary-cta"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent transition-opacity duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
        >
          <span>{t("전체 소재 둘러보기", "Browse all materials")}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

export interface MarketDrawerNoticeProps {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly primary: ActionableEmptyStateAction | ReactElement;
  readonly role?: "status" | "alert";
  readonly busy?: boolean;
  readonly testId?: string;
}

/** 대기·오프라인·오류·빈 서랍 상태를 차가운 빈 네모 대신 소재 서랍 삽화 한 장으로 안내한다. */
export function MarketDrawerNotice({
  icon,
  title,
  description,
  primary,
  role,
  busy,
  testId,
}: MarketDrawerNoticeProps) {
  const resolvedPrimary =
    !isValidElement(primary) && "href" in primary ? (
      <Link
        href={primary.href}
        data-market-action-variant="secondary-outline"
        className={SECONDARY_OUTLINE_ACTION_CLASS}
      >
        {primary.label}
      </Link>
    ) : (
      primary
    );

  return (
    <div
      role={role}
      aria-busy={busy || undefined}
      data-testid={testId}
      className="mt-4"
    >
      <ActionableEmptyState
        art="market"
        imageLoading="eager"
        icon={icon}
        title={title}
        description={description}
        primary={resolvedPrimary}
      />
    </div>
  );
}

interface MarketHomeStarterCardsProps {
  readonly rights: MarketRightsFilterId;
}

/** 공개 목록이 비어 있을 때도 첫 화면에 3개 이하 시각 카드로 바로 탐색을 연다. */
export function MarketHomeStarterCards({ rights }: MarketHomeStarterCardsProps) {
  const t = useBilingual("MarketHomePage");
  return (
    <ul
      data-testid="market-featured-cards"
      aria-label={t("추천 시작 소재", "Featured starter materials")}
      className="mt-4 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-3"
    >
      {FEATURED_STARTER_CARDS.map((card) => (
        <li key={card.tile.id}>
          <Link
            href={marketKindTileHref(card.tile, rights)}
            className="group flex h-full min-h-11 flex-col overflow-hidden rounded-2xl border border-line bg-card text-fg no-underline transition-colors duration-150 hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
          >
            <div className="aspect-[16/10] w-full overflow-hidden bg-raised">
              <img
                src={card.imageSrc}
                alt=""
                aria-hidden="true"
                width={480}
                height={300}
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex flex-1 flex-col justify-between gap-2 p-3.5">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                  <ShieldCheck size={12} aria-hidden="true" />
                  {t(card.badgeKo, card.badgeEn)}
                </span>
                <p className="mt-2 mb-0 text-base font-bold text-fg">
                  {t(card.tile.ko, card.tile.en)}
                </p>
                <p className="mt-1 mb-0 text-xs leading-relaxed text-fg-2">
                  {t(card.descKo, card.descEn)}
                </p>
              </div>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

interface MarketHomeSecondaryDisclosuresProps {
  readonly remainingItems: readonly CreatorMarketplaceResourceRecord[];
  readonly returnTo: string;
  readonly onQuickPreview: (record: CreatorMarketplaceResourceRecord) => void;
  readonly rights: MarketRightsFilterId;
  readonly onRights: (next: MarketRightsFilterId) => void;
  readonly presetId: MarketEcosystemPresetId;
  readonly onPreset: (next: MarketEcosystemPresetId) => void;
  readonly onClearAll: () => void;
  readonly exploreHref: string;
  readonly sellHref: string;
  readonly guideHref: string;
}

/** 카테고리 벽·추가 카탈로그·조건 필터·순위 투명성 안내는 접힌 단일 깊이 <details>로 정리한다. */
export function MarketHomeSecondaryDisclosures({
  remainingItems,
  returnTo,
  onQuickPreview,
  rights,
  onRights,
  presetId,
  onPreset,
  onClearAll,
  exploreHref,
  sellHref,
  guideHref,
}: MarketHomeSecondaryDisclosuresProps) {
  const t = useBilingual("MarketHomePage");
  const hasFilters = rights !== "all" || presetId !== "all";

  return (
    <div className="mt-8 space-y-2 [word-break:keep-all]">
      {remainingItems.length > 0 ? (
        <details
          data-testid="market-more-catalog-disclosure"
          className="group border-t border-line pt-2"
        >
          <summary className={DISCLOSURE_SUMMARY_CLASS}>
            <span className="inline-flex items-center gap-2">
              <span>{t("최근 공유 더 보기", "More recent materials")}</span>
              <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
                {remainingItems.length}
              </span>
            </span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="pb-4 pt-3">
            <ul data-ink-stagger="panel" className="market-home-recent__grid">
              {remainingItems.map((record, index) => (
                <li
                  key={record.id}
                  {...introItemProps(index + 3)}
                  style={{ "--ink-radius": "0px" } as CSSProperties}
                >
                  <MarketResourceCard
                    record={record}
                    returnTo={returnTo}
                    onQuickPreview={onQuickPreview}
                    className="h-full"
                  />
                </li>
              ))}
            </ul>
          </div>
        </details>
      ) : null}

      <details
        data-testid="market-categories-disclosure"
        className="group border-t border-line pt-2"
      >
        <summary className={DISCLOSURE_SUMMARY_CLASS}>
          <span className="inline-flex items-center gap-2">
            <span>{t("소재 종류별로 찾아보기", "Browse by material kind")}</span>
            <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
              {MARKET_KIND_TILES.length}
            </span>
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="pb-4 pt-3">
          <MarketKindTiles rights={rights} />
        </div>
      </details>

      <details
        data-testid="market-filters-and-policy-disclosure"
        className="group border-t border-line pt-2"
      >
        <summary className={DISCLOSURE_SUMMARY_CLASS}>
          <span>{t("이용 조건 거르기 · 순위 투명성 안내", "License filters & ranking transparency")}</span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="space-y-4 pb-4 pt-3 text-sm text-fg-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("빠른 이용 조건 필터", "Quick license filters")}>
            <button
              type="button"
              aria-pressed={!hasFilters}
              onClick={onClearAll}
              className={`${FILTER_PILL_BASE} ${!hasFilters ? "border-accent bg-accent-soft text-fg" : "border-line bg-raised text-fg hover:border-accent"}`}
            >
              {t("전체", "All")}
            </button>
            {MARKET_RIGHTS_MARKS.map((mark) => {
              const pressed = rights === mark.id;
              return (
                <button
                  key={mark.id}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => onRights(pressed ? "all" : mark.id)}
                  className={`${FILTER_PILL_BASE} ${pressed ? "border-accent bg-accent-soft text-fg" : "border-line bg-raised text-fg hover:border-accent"}`}
                >
                  {t(mark.ko, mark.en)}
                </button>
              );
            })}
            {QUICK_PRESET_OPTIONS.map((preset) => {
              const pressed = presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => onPreset(pressed ? "all" : preset.id)}
                  className={`${FILTER_PILL_BASE} ${pressed ? "border-accent bg-accent-soft text-fg" : "border-line bg-raised text-fg hover:border-accent"}`}
                >
                  {t(preset.ko, preset.en)}
                </button>
              );
            })}
          </div>

          <p className="m-0 leading-relaxed text-fg-2">
            {t(
              "공개 순위와 최신 소재 목록에는 스폰서·유료 프로모션을 섞지 않습니다. 광고·스폰서 지면은 별도 배지로 분리하며, 베타 기간에는 실결제 없이 무료(₩0)로 이용 조건을 확인하고 쓸 수 있습니다.",
              "Public rankings and recent feeds never mix paid or sponsored boosts. Any sponsored slot stays separated with its own badge, and during beta every listed material can be checked and used at ₩0 without checkout.",
            )}
          </p>

          <div className="flex flex-wrap gap-2">
            <Link
              href={exploreHref}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-raised px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none [word-break:keep-all]"
            >
              {t("카테고리·스튜디오 둘러보기", "Explore shelves")}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link
              href={sellHref}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-raised px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none [word-break:keep-all]"
            >
              {t("소재 공유하기", "Share materials")}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link
              href={guideHref}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-raised px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none [word-break:keep-all]"
            >
              {t("이용권·라이선스 안내", "Usage & license guide")}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </details>
    </div>
  );
}
