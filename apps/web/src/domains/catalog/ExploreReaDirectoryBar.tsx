import type { SortKey } from "@/shared/lib/search";
import type { SerialStatus } from "@/shared/lib/types";
import type { TitleFilterState } from "@/shared/lib/title-filters";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import {
  EXPLORE_DIRECTORY_MODES,
  EXPLORE_PREFERENCE_TAG_COMBOS,
  runSameDocumentViewTransition,
  type ExploreDirectoryMode,
  type ExploreDirectoryModeId,
} from "@/shared/navigation/webtoon-platform-router-ux-model";

export interface ExploreReaDirectoryBarProps {
  readonly filters: TitleFilterState;
  readonly sort: string;
  readonly onApplyFilters: (next: TitleFilterState) => void;
  readonly onChangeSort: (nextSort: SortKey) => void;
}

const DIRECTORY_MODE_LABELS: Readonly<Record<ExploreDirectoryModeId, readonly [string, string]>> = {
  all: ["전체 목록", "All titles"],
  ongoing: ["연재 중", "Ongoing"],
  completed: ["완결 작품", "Completed"],
  hiatus: ["시즌 휴재", "Season hiatus"],
  alpha: ["가나다순", "A–Z order"],
  updated: ["최근 업데이트순", "Recently updated"],
};

const COMBO_LABELS: Readonly<
  Record<string, { readonly label: readonly [string, string]; readonly tag: readonly [string, string] }>
> = {
  "regression-fantasy": {
    label: ["회귀 · 헌터 판타지", "Regression & hunter fantasy"],
    tag: ["#회귀", "#Regression"],
  },
  "contract-rofan": {
    label: ["계약결혼 · 로맨스판타지", "Contract romance fantasy"],
    tag: ["#로맨스판타지", "#RoFan"],
  },
  "cyberpunk-sf": {
    label: ["근미래 · 디스토피아 SF", "Near-future & sci-fi"],
    tag: ["#SF", "#SciFi"],
  },
  "mystery-thriller": {
    label: ["추리 · 심리 스릴러", "Mystery & thriller"],
    tag: ["#반전", "#Mystery"],
  },
  "slice-of-life-cuts": {
    label: ["일상 · 가벼운 개그", "Slice of life & comedy"],
    tag: ["#일상", "#SliceOfLife"],
  },
};

/** 연재 상태와 정렬을 한 번에 고른다. 이름은 실제로 거는 조건 그대로 적는다. */
const QUICK_SORTS: readonly {
  readonly id: string;
  readonly label: readonly [string, string];
  readonly status: SerialStatus[];
  readonly sortKey: SortKey;
}[] = [
  { id: "ongoing-popular", label: ["연재 중 인기순", "Ongoing, most popular"], status: ["ongoing"], sortKey: "popular" },
  { id: "ongoing-newest", label: ["연재 중 최신순", "Ongoing, newest"], status: ["ongoing"], sortKey: "newest" },
  { id: "ongoing-rating", label: ["연재 중 평점순", "Ongoing, top rated"], status: ["ongoing"], sortKey: "rating" },
  { id: "completed-rating", label: ["완결 평점순", "Completed, top rated"], status: ["completed"], sortKey: "rating" },
];

function mapSortKey(sortValue: ExploreDirectoryMode["sortValue"]): SortKey {
  if (sortValue === "latest") return "newest";
  return sortValue;
}

function mapStatusFilter(statusValue: ExploreDirectoryMode["statusValue"]): SerialStatus[] {
  if (statusValue === "ONGOING") return ["ongoing"];
  if (statusValue === "COMPLETED") return ["completed"];
  if (statusValue === "HIATUS") return ["hiatus"];
  return [];
}

export function ExploreReaDirectoryBar({
  filters,
  sort,
  onApplyFilters,
  onChangeSort,
}: ExploreReaDirectoryBarProps) {
  const bt = useBilingual("ExplorePage");

  const isModeActive = (mode: ExploreDirectoryMode): boolean => {
    const mapped = mapStatusFilter(mode.statusValue);
    const mappedSort = mapSortKey(mode.sortValue);
    if (mapped.length === 0) {
      return filters.status.length === 0 && (sort === mode.sortValue || sort === mappedSort);
    }
    return filters.status.length === 1 && filters.status[0] === mapped[0];
  };

  return (
    <section
      aria-label={bt("빠른 조건", "Quick filters")}
      data-testid="explore-rea-directory-bar"
      className="rounded-2xl border border-line bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("연재 상태 빠른 전환", "Status presets")}>
        <span className="mr-1 text-xs font-semibold text-fg-2">
          {bt("연재 상태", "Status")}
        </span>
        {EXPLORE_DIRECTORY_MODES.map((mode) => {
          const active = isModeActive(mode);
          const labelPair = DIRECTORY_MODE_LABELS[mode.id];
          return (
            <button
              key={mode.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                runSameDocumentViewTransition(() => {
                  onApplyFilters({
                    ...filters,
                    status: mapStatusFilter(mode.statusValue),
                  });
                  onChangeSort(mapSortKey(mode.sortValue));
                });
              }}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none",
                active
                  ? "border-accent bg-accent text-on-accent font-semibold"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              <span>{bt(...labelPair)}</span>
            </button>
          );
        })}
      </div>

      <div
        role="group"
        aria-label={bt("취향 태그 조합 프리셋", "Preference tag combination presets")}
        data-testid="explore-preference-tag-combos"
        className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-3"
      >
        <span className="mr-1 text-xs font-semibold text-fg-2">
          {bt("인기 조합", "Popular themes")}
        </span>
        {EXPLORE_PREFERENCE_TAG_COMBOS.map((combo) => {
          const active = filters.genres.length === 1 && filters.genres[0] === combo.genreValue;
          const comboCopy = COMBO_LABELS[combo.id];
          return (
            <button
              key={combo.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                runSameDocumentViewTransition(() => {
                  onApplyFilters({
                    ...filters,
                    genres: active ? [] : [combo.genreValue],
                  });
                });
              }}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none",
                active
                  ? "border-accent/65 bg-accent-soft text-accent font-semibold"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              <span>{comboCopy ? bt(...comboCopy.label) : combo.id}</span>
              <span className="text-xs text-fg-3">{comboCopy ? bt(...comboCopy.tag) : ""}</span>
            </button>
          );
        })}
      </div>

      <div
        role="group"
        aria-label={bt("상태와 정렬 한 번에 고르기", "Status and sort together")}
        data-testid="explore-quick-sort-bar"
        className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-3 text-xs"
      >
        <span className="mr-1 font-semibold text-fg-2">
          {bt("바로 정렬", "Quick sort")}
        </span>
        {QUICK_SORTS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`explore-quick-sort-${preset.id}`}
            onClick={() => {
              runSameDocumentViewTransition(() => {
                onApplyFilters({ ...filters, status: preset.status });
                onChangeSort(preset.sortKey);
              });
            }}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 py-1.5 font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none"
          >
            {bt(...preset.label)}
          </button>
        ))}
      </div>
    </section>
  );
}
