import {
  Aperture,
  Archive,
  ArrowLeftRight,
  Building2,
  ChevronDown,
  Clapperboard,
  CloudRain,
  Compass,
  DoorOpen,
  Flame,
  Gem,
  Hammer,
  Layers,
  PackageOpen,
  PersonStanding,
  Search,
  Sun,
  Type,
  Users2,
  Wind,
  X,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { STUDIO_HYBRID_DCC_BLENDER_V28_VRM_KIT } from "./studio-hybrid-dcc-blender-pose-mannequin-kit";
import { STUDIO_HYBRID_DCC_BLENDER_V29_DUO_KIT } from "./studio-hybrid-dcc-blender-duo-eyeline-kit";
import {
  matchesKitSearchQuery,
  STUDIO_HYBRID_DCC_BLENDER_V30_GENRE_KIT,
} from "./studio-hybrid-dcc-blender-genre-expansion-kit";
import { STUDIO_HYBRID_DCC_BLENDER_V31_PROPS_KIT } from "./studio-hybrid-dcc-blender-genre-hero-props-kit";
import {
  STUDIO_HYBRID_DCC_BLENDER_V13_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V14_BG_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V15_ARTISAN_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V16_LUMIERE_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V17_SALON_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V18_HANDOFF_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V19_DATUM_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V20_ARTICULATED_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V21_GODRAY_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V22_BOKEH_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V23_ZDEPTH_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V24_WEATHER_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V25_DRAPE_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V26_AFTERMATH_KIT,
  STUDIO_HYBRID_DCC_BLENDER_V27_HEATHAZE_KIT,
  type StudioHybridDccBlenderKitItem,
  type StudioHybridDccPrecisionBgKitItem,
} from "./studio-hybrid-dcc-primitives";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const TILE_PRESS =
  "transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

type KitCategory = "all" | "space" | "character" | "props" | "fx";

interface KitDrawerGroupSpec {
  readonly key: string;
  readonly category: Exclude<KitCategory, "all">;
  readonly summaryTestId?: string;
  readonly icon: LucideIcon;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly searchAliases?: string;
  readonly items: readonly (StudioHybridDccBlenderKitItem | StudioHybridDccPrecisionBgKitItem)[];
}

const KIT_CATEGORY_TABS: readonly {
  readonly id: KitCategory;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "all", ko: "전체", en: "All" },
  { id: "space", ko: "공간·배경", en: "Spaces" },
  { id: "character", ko: "인물·포즈", en: "Cast & Pose" },
  { id: "props", ko: "소품·가동", en: "Props" },
  { id: "fx", ko: "조명·기상·연출", en: "Light & FX" },
];

const BLENDER_KIT_DRAWER_GROUPS: readonly KitDrawerGroupSpec[] = [
  {
    key: "v31-props",
    category: "props",
    summaryTestId: "studio-hybrid-dcc-v31-props-kit-summary",
    icon: Archive,
    titleKo: `장르 핵심 소품: 사물함·수사보드·각성비석 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V31_PROPS_KIT.length}종)`,
    titleEn: `Genre hero props: Locker, Pinboard & Obelisk (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V31_PROPS_KIT.length})`,
    searchAliases: "V31 세부 장르 히어로 소품",
    items: STUDIO_HYBRID_DCC_BLENDER_V31_PROPS_KIT,
  },
  {
    key: "v30-genre",
    category: "space",
    summaryTestId: "studio-hybrid-dcc-v30-genre-kit-summary",
    icon: Clapperboard,
    titleKo: `장르 공간 세트: 학원·느와르·헌터 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V30_GENRE_KIT.length}종)`,
    titleEn: `Genre stages: Academy, Noir & Hunter (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V30_GENRE_KIT.length})`,
    searchAliases: "V30 8대 장르 확장",
    items: STUDIO_HYBRID_DCC_BLENDER_V30_GENRE_KIT,
  },
  {
    key: "v29-duo",
    category: "character",
    summaryTestId: "studio-hybrid-dcc-v29-duo-kit-summary",
    icon: Users2,
    titleKo: `2인 시선·키 차이·어깨너머 구도 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V29_DUO_KIT.length}종)`,
    titleEn: `Duo eye-line & over-the-shoulder (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V29_DUO_KIT.length})`,
    searchAliases: "V29 OTS 듀오",
    items: STUDIO_HYBRID_DCC_BLENDER_V29_DUO_KIT,
  },
  {
    key: "v28-vrm",
    category: "character",
    summaryTestId: "studio-hybrid-dcc-v28-vrm-kit-summary",
    icon: PersonStanding,
    titleKo: `해부학 포즈 마네킹 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V28_VRM_KIT.length}종)`,
    titleEn: `Anatomical pose mannequin (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V28_VRM_KIT.length})`,
    searchAliases: "V28 VRM",
    items: STUDIO_HYBRID_DCC_BLENDER_V28_VRM_KIT,
  },
  {
    key: "v27-heathaze",
    category: "fx",
    summaryTestId: "studio-hybrid-dcc-v27-heathaze-kit-summary",
    icon: Flame,
    titleKo: `잔류 연무·열기 아지랑이 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V27_HEATHAZE_KIT.length}종)`,
    titleEn: `Post-impact dust & heat-haze (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V27_HEATHAZE_KIT.length})`,
    searchAliases: "V27",
    items: STUDIO_HYBRID_DCC_BLENDER_V27_HEATHAZE_KIT,
  },
  {
    key: "v26-aftermath",
    category: "fx",
    summaryTestId: "studio-hybrid-dcc-v26-aftermath-kit-summary",
    icon: Hammer,
    titleKo: `3단계 파손·전투 흔적 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V26_AFTERMATH_KIT.length}종)`,
    titleEn: `3-stage impact aftermath (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V26_AFTERMATH_KIT.length})`,
    searchAliases: "V26",
    items: STUDIO_HYBRID_DCC_BLENDER_V26_AFTERMATH_KIT,
  },
  {
    key: "v25-drape",
    category: "props",
    summaryTestId: "studio-hybrid-dcc-v25-drape-kit-summary",
    icon: Wind,
    titleKo: `바람 천·하프 미러 반사창 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V25_DRAPE_KIT.length}종)`,
    titleEn: `Wind drape & half-mirror window (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V25_DRAPE_KIT.length})`,
    searchAliases: "V25 기류 패브릭",
    items: STUDIO_HYBRID_DCC_BLENDER_V25_DRAPE_KIT,
  },
  {
    key: "v24-weather",
    category: "fx",
    summaryTestId: "studio-hybrid-dcc-v24-weather-kit-summary",
    icon: CloudRain,
    titleKo: `빗물 차폐·수막 파문 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V24_WEATHER_KIT.length}종)`,
    titleEn: `Weather occlusion & wet ripples (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V24_WEATHER_KIT.length})`,
    searchAliases: "V24 건축 차폐 기상",
    items: STUDIO_HYBRID_DCC_BLENDER_V24_WEATHER_KIT,
  },
  {
    key: "v23-zdepth",
    category: "fx",
    summaryTestId: "studio-hybrid-dcc-v23-zdepth-kit-summary",
    icon: Type,
    titleKo: `입체 효과음·군중·시간대 연출 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V23_ZDEPTH_KIT.length}종)`,
    titleEn: `Depth SFX, crowd & time-of-day (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V23_ZDEPTH_KIT.length})`,
    searchAliases: "V23 Z-심도",
    items: STUDIO_HYBRID_DCC_BLENDER_V23_ZDEPTH_KIT,
  },
  {
    key: "v22-bokeh",
    category: "fx",
    summaryTestId: "studio-hybrid-dcc-v22-bokeh-kit-summary",
    icon: Aperture,
    titleKo: `보케 입자·아웃포커스 심도 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V22_BOKEH_KIT.length}종)`,
    titleEn: `Atmospheric bokeh & depth of field (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V22_BOKEH_KIT.length})`,
    searchAliases: "V22 DoF",
    items: STUDIO_HYBRID_DCC_BLENDER_V22_BOKEH_KIT,
  },
  {
    key: "v21-godray",
    category: "fx",
    summaryTestId: "studio-hybrid-dcc-v21-godray-kit-summary",
    icon: Sun,
    titleKo: `틈새 빛내림 3단 시퀀스 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V21_GODRAY_KIT.length}종)`,
    titleEn: `Slit light-shaft 3-beat sequence (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V21_GODRAY_KIT.length})`,
    searchAliases: "V21 고드레이",
    items: STUDIO_HYBRID_DCC_BLENDER_V21_GODRAY_KIT,
  },
  {
    key: "v20-articulated",
    category: "props",
    summaryTestId: "studio-hybrid-dcc-v20-articulated-kit-summary",
    icon: DoorOpen,
    titleKo: `개폐형 문·창문·관절 소품 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V20_ARTICULATED_KIT.length}종)`,
    titleEn: `Articulated doors, windows & props (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V20_ARTICULATED_KIT.length})`,
    searchAliases: "V20 IK 소켓",
    items: STUDIO_HYBRID_DCC_BLENDER_V20_ARTICULATED_KIT,
  },
  {
    key: "v19-datum",
    category: "space",
    summaryTestId: "studio-hybrid-dcc-v19-datum-kit-summary",
    icon: Compass,
    titleKo: `장르 기준 공간: 현대·무협·SF (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V19_DATUM_KIT.length}종)`,
    titleEn: `Standard stages: Modern, Murim & Sci-Fi (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V19_DATUM_KIT.length})`,
    searchAliases: "V19 공통 기준선",
    items: STUDIO_HYBRID_DCC_BLENDER_V19_DATUM_KIT,
  },
  {
    key: "v18-handoff",
    category: "space",
    summaryTestId: "studio-hybrid-dcc-v18-handoff-kit-summary",
    icon: ArrowLeftRight,
    titleKo: `회차 전환 연결 공간 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V18_HANDOFF_KIT.length}종)`,
    titleEn: `Episode transition bridge stages (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V18_HANDOFF_KIT.length})`,
    searchAliases: "V18 듀얼 장르 브리지",
    items: STUDIO_HYBRID_DCC_BLENDER_V18_HANDOFF_KIT,
  },
  {
    key: "v17-salon",
    category: "space",
    summaryTestId: "studio-hybrid-dcc-v17-salon-kit-summary",
    icon: Gem,
    titleKo: `로판 살롱·응접실 세트 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V17_SALON_KIT.length}종)`,
    titleEn: `Classic salon & parlor stages (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V17_SALON_KIT.length})`,
    searchAliases: "V17 뤼미에르 살롱",
    items: STUDIO_HYBRID_DCC_BLENDER_V17_SALON_KIT,
  },
  {
    key: "v16-lumiere",
    category: "space",
    summaryTestId: "studio-hybrid-dcc-v16-lumiere-kit-summary",
    icon: Gem,
    titleKo: `아틀리에·작업실 실내 세트 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V16_LUMIERE_KIT.length}종)`,
    titleEn: `Atelier & studio interior stages (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V16_LUMIERE_KIT.length})`,
    searchAliases: "V16 뤼미에르 아틀리에",
    items: STUDIO_HYBRID_DCC_BLENDER_V16_LUMIERE_KIT,
  },
  {
    key: "v14-bg",
    category: "space",
    summaryTestId: "studio-hybrid-dcc-v14-bg-kit-summary",
    icon: Building2,
    titleKo: `정밀 웹툰 건축 모듈 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V14_BG_KIT.length}종)`,
    titleEn: `Precision architectural bays (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V14_BG_KIT.length})`,
    searchAliases: "V14 배경 베이",
    items: STUDIO_HYBRID_DCC_BLENDER_V14_BG_KIT,
  },
  {
    key: "v15-artisan",
    category: "props",
    summaryTestId: "studio-hybrid-dcc-v15-artisan-kit-summary",
    icon: Layers,
    titleKo: `공방 가구·실내 소품 (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V15_ARTISAN_KIT.length}종)`,
    titleEn: `Artisan furniture & interior props (CC0 · ${STUDIO_HYBRID_DCC_BLENDER_V15_ARTISAN_KIT.length})`,
    searchAliases: "V15 아티잔 아틀리에",
    items: STUDIO_HYBRID_DCC_BLENDER_V15_ARTISAN_KIT,
  },
  {
    key: "v13-flagship",
    category: "props",
    icon: PackageOpen,
    titleKo: "기본 스타터 모델 (CC0 · 8종)",
    titleEn: "Starter 3D models (CC0 · 8)",
    searchAliases: "플래그십",
    items: STUDIO_HYBRID_DCC_BLENDER_V13_KIT,
  },
];

export interface StudioHybridDccBlenderKitDrawersProps {
  readonly disabled: boolean;
  readonly disabledReason?: string;
  readonly fetchingId: string | null;
  readonly onSelectKitItem: (
    item: StudioHybridDccBlenderKitItem | StudioHybridDccPrecisionBgKitItem,
  ) => void;
}

/**
 * 카테고리 탭과 한글 초성·키워드 통합 검색(`ㅅㅁㅎ`, `ㄴㅇㄹ`, `ㅎㅌ`, `한옥` 등)을 제공하는 CC0 3D 소재 브라우저.
 */
export function StudioHybridDccBlenderKitDrawers({
  disabled,
  disabledReason,
  fetchingId,
  onSelectKitItem,
}: StudioHybridDccBlenderKitDrawersProps) {
  const bt = useBilingual("StudioHybridDccPrimitiveBar");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<KitCategory>("all");
  const unavailableTitle = disabled ? disabledReason : undefined;

  const trimmedQuery = searchQuery.trim();
  const hasActiveQuery = trimmedQuery.length > 0;
  const scopedGroups = activeCategory === "all" || hasActiveQuery
    ? BLENDER_KIT_DRAWER_GROUPS
    : BLENDER_KIT_DRAWER_GROUPS.filter((group) => group.category === activeCategory);
  const visibleGroups = hasActiveQuery
    ? scopedGroups.map((group) => ({
        group,
        matchedItems: group.items.filter((item) =>
          matchesKitSearchQuery(trimmedQuery, [
            group.titleKo,
            group.titleEn,
            group.searchAliases ?? "",
            item.label[0],
            item.label[1],
            item.hint[0],
            item.hint[1],
            item.id,
          ]),
        ),
      })).filter(({ matchedItems }) => matchedItems.length > 0)
    : scopedGroups.map((group) => ({
        group,
        matchedItems: group.items,
      }));

  const totalMatchedCount = visibleGroups.reduce(
    (sum, entry) => sum + entry.matchedItems.length,
    0,
  );

  return (
    <>
      <div className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-canvas/45 px-3 py-1.5">
        <Search
          size={16}
          strokeWidth={1.5}
          aria-hidden="true"
          className="shrink-0 text-fg-3"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={bt(
            "소재 초성·키워드 검색 (예: ㅅㅁㅎ, ㄴㅇㄹ, 한옥)",
            "Search CC0 assets (e.g. locker, noir, hanok)",
          )}
          aria-label={bt(
            "CC0 소재 서랍 초성·키워드 통합 검색",
            "Search CC0 kit drawers",
          )}
          data-testid="studio-hybrid-dcc-kit-search-input"
          className="min-h-11 min-w-0 flex-1 rounded-md bg-transparent font-mono text-xs text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        />
        {hasActiveQuery ? (
          <>
            <span
              data-testid="studio-hybrid-dcc-kit-search-count"
              className="shrink-0 rounded-md bg-raised px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-2"
            >
              {bt(`${totalMatchedCount}건`, `${totalMatchedCount}`)}
            </span>
            <button
              type="button"
              data-testid="studio-hybrid-dcc-kit-search-clear"
              aria-label={bt("검색어 지우기", "Clear search")}
              onClick={() => setSearchQuery("")}
              className={cn(
                "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-fg-3 hover:bg-raised hover:text-fg",
                FOCUS_RING,
              )}
            >
              <X size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </>
        ) : null}
      </div>

      <div
        role="group"
        aria-label={bt("3D 소재 분류", "3D asset categories")}
        data-testid="studio-hybrid-dcc-kit-category-tabs"
        className="flex flex-wrap gap-1"
      >
        {KIT_CATEGORY_TABS.map((cat) => {
          const selected = activeCategory === cat.id && !hasActiveQuery;
          return (
            <button
              key={cat.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setActiveCategory(cat.id)}
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-2.5 text-xs font-medium [word-break:keep-all]",
                selected
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                FOCUS_RING,
              )}
            >
              {bt(cat.ko, cat.en)}
            </button>
          );
        })}
      </div>

      {hasActiveQuery && visibleGroups.length === 0 ? (
        <p
          data-testid="studio-hybrid-dcc-kit-search-empty"
          className="rounded-xl border border-line bg-canvas/35 px-3 py-2 text-xs text-fg-3"
        >
          {bt(
            "일치하는 CC0 배경·마네킹 소재가 없어요.",
            "No matching CC0 kit assets found.",
          )}
        </p>
      ) : null}

      {visibleGroups.map(({ group, matchedItems }) => {
        const Icon = group.icon;
        return (
          <details
            key={group.key}
            data-studio-hybrid-dcc-kit-group={group.key}
            open={hasActiveQuery ? true : undefined}
            className="group rounded-xl border border-line bg-canvas/35"
          >
            <summary
              data-testid={group.summaryTestId}
              className={cn(
                "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium leading-[1.4] text-fg-2 hover:bg-raised/45 [word-break:keep-all] [&::-webkit-details-marker]:hidden",
                FOCUS_RING,
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <Icon
                  size={16}
                  strokeWidth={1.5}
                  aria-hidden="true"
                  className="shrink-0 text-fg-3 group-open:text-fg"
                />
                <span className="truncate tabular-nums">
                  {bt(group.titleKo, group.titleEn)}
                </span>
              </span>
              <ChevronDown
                size={16}
                strokeWidth={1.5}
                aria-hidden="true"
                className="shrink-0 text-fg-3 transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="max-h-80 space-y-2 overflow-y-auto overscroll-contain border-t border-line p-2">
              {matchedItems.map((item) => {
                const loading = fetchingId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={disabled}
                    title={unavailableTitle}
                    data-studio-hybrid-dcc-kit-item={item.id}
                    onClick={() => onSelectKitItem(item)}
                    className={cn(
                      "flex min-h-11 w-full items-center gap-3 rounded-lg border border-line bg-card p-2 text-left leading-[1.4] hover:border-accent/45 hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45 [word-break:keep-all]",
                      TILE_PRESS,
                      FOCUS_RING,
                    )}
                  >
                    <img
                      src={item.previewUrl}
                      alt=""
                      loading="lazy"
                      width={40}
                      height={40}
                      className="size-10 shrink-0 rounded-md bg-canvas object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-fg">
                        {loading
                          ? bt("불러오는 중…", "Loading…")
                          : bt(item.label[0], item.label[1])}
                      </span>
                      <span className="block truncate font-mono text-xs tabular-nums text-fg-3">
                        {bt(item.hint[0], item.hint[1])} ·{" "}
                        {item.triangles.toLocaleString("ko-KR")} tris
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </details>
        );
      })}
    </>
  );
}
