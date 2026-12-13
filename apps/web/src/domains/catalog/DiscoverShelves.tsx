import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { ErrorState } from "@/shared/components/feedback/error-state";
import { Rail, Section } from "@/shared/components/section";
import { TitleCard } from "@/shared/components/title-card";
import { useInfiniteScrollSentinel } from "@/shared/hooks/use-infinite-scroll-sentinel";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { DiscoverBelowFold } from "./DiscoverBelowFold";
import { buildDiscoverShelves, type DiscoverHomeSnapshot, type DiscoverShelfId } from "./discover-home";
import { discoverShelfCopies } from "./discover-shelf-copy";
import { useCatalogInkIndicator } from "./use-catalog-ink-indicator";

const SKELETON_SHELF_COUNT = 2;
const SKELETON_CARD_COUNT = 6;
const INITIAL_VISIBLE_SHELVES = 3;
const INITIAL_CARDS_PER_SHELF = 8;

type ShelfFilterKey = "all" | DiscoverShelfId;

const SHELF_FILTER_LABELS: Readonly<Record<ShelfFilterKey, readonly [string, string]>> = {
  all: ["전체 선반", "All shelves"],
  weekday: ["요일 연재", "By weekday"],
  "top-rated": ["평점 상위", "Top rated"],
  free: ["무료·기다무", "Free & wait-free"],
  newest: ["최근 공개", "Recent releases"],
};

export function DiscoverShelfSkeleton({ label }: { readonly label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="skeleton-group">
      <span data-slot="skeleton" className="skeleton block h-3 w-20" aria-hidden="true" />
      <span data-slot="skeleton" className="skeleton mt-2 block h-6 w-56 max-w-full" aria-hidden="true" />
      <div className="mt-4 flex gap-3 overflow-hidden" aria-hidden="true">
        {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
          <div key={index} className="w-[150px] shrink-0 sm:w-[172px]">
            <span data-slot="skeleton" className="skeleton block aspect-[3/4] w-full rounded-xl" />
            <span data-slot="skeleton" className="skeleton mt-2.5 block h-3.5 w-4/5" />
            <span data-slot="skeleton" className="skeleton mt-1.5 block h-3 w-3/5" />
          </div>
        ))}
      </div>
    </div>
  );
}

export interface DiscoverShelvesProps {
  readonly snapshot: DiscoverHomeSnapshot | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
}

/**
 * 탐색 허브의 작품 레일 — 요일 연재·평점·무료·최신 네 줄을 실제 카탈로그 스냅샷으로 보여 준다.
 * 불러오는 동안에는 레일 모양 스켈레톤, 실패하면 재시도 블록을 같은 자리에 둔다.
 */
export function DiscoverShelves({ snapshot, loading, error, onRetry }: DiscoverShelvesProps) {
  const bt = useBilingual("DiscoverShelves");
  const [expandedShelves, setExpandedShelves] = useState(false);
  const [userCollapsed, setUserCollapsed] = useState(false);
  const [selectedShelf, setSelectedShelf] = useState<ShelfFilterKey>("all");
  const filterStripRef = useRef<HTMLDivElement>(null);
  const shelfTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const filterInk = useCatalogInkIndicator(filterStripRef, selectedShelf, {
    activeSelector: '[aria-pressed="true"]',
    itemSelector: "button",
    maxInsetPx: 6,
  });

  const shelves = useMemo(
    () => (snapshot ? buildDiscoverShelves(snapshot) : []),
    [snapshot],
  );
  const availableFilterKeys: ShelfFilterKey[] = useMemo(
    () => ["all", ...shelves.map((shelf) => shelf.id)],
    [shelves],
  );
  const activeFilter: ShelfFilterKey = availableFilterKeys.includes(selectedShelf) ? selectedShelf : "all";
  const hasHiddenShelfContent =
    activeFilter === "all" &&
    (shelves.length > INITIAL_VISIBLE_SHELVES ||
      shelves.some((shelf) => shelf.titles.length > INITIAL_CARDS_PER_SHELF));
  const hasMoreShelves = Boolean(snapshot) && hasHiddenShelfContent && !expandedShelves;

  const revealMoreShelves = useCallback(() => {
    setExpandedShelves(true);
  }, []);

  const handleShelfTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = availableFilterKeys.length;
    if (count <= 1) return;
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") {
      nextIdx = (index + 1) % count;
    } else if (event.key === "ArrowLeft") {
      nextIdx = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = count - 1;
    }
    if (nextIdx === null) return;
    event.preventDefault();
    const nextKey = availableFilterKeys[nextIdx];
    if (!nextKey) return;
    setSelectedShelf(nextKey);
    setUserCollapsed(false);
    shelfTabRefs.current[nextIdx]?.focus();
  };

  const { sentinelRef: shelvesSentinelRef, isEnd: isShelvesEnd } = useInfiniteScrollSentinel({
    hasMore: hasMoreShelves,
    isLoading: loading,
    disabled: userCollapsed || !snapshot || Boolean(error),
    itemCount: expandedShelves ? shelves.length : Math.min(shelves.length, INITIAL_VISIBLE_SHELVES),
    onLoadMore: revealMoreShelves,
  });

  if (!snapshot) {
    if (error) {
      return (
        <ErrorState
          title={bt("추천 작품을 불러오지 못했어요", "Couldn't load the story picks")}
          message={bt(
            "검색과 아래 탐색 도구는 그대로 쓸 수 있어요. 잠시 뒤 다시 시도해 주세요.",
            "Search and the discovery tools below still work. Please try again in a moment.",
          )}
          onRetry={onRetry}
          className="discover-hub-error"
        />
      );
    }
    if (!loading) return null;
    const label = bt("추천 작품을 불러오는 중", "Loading story picks");
    return (
      <div className="flex flex-col gap-8 sm:gap-10">
        {Array.from({ length: SKELETON_SHELF_COUNT }, (_, index) => (
          <DiscoverShelfSkeleton key={index} label={label} />
        ))}
      </div>
    );
  }

  if (shelves.length === 0) {
    return (
      <div
        role="status"
        data-testid="discover-shelves-empty"
        className="rounded-xl border border-dashed border-line bg-card/60 p-8 text-center"
      >
        <p className="text-sm font-semibold text-fg">
          {bt("현재 표시할 추천 작품이 없어요.", "No story picks are available right now.")}
        </p>
        <p className="mt-1 text-xs text-fg-3">
          {bt(
            "카탈로그를 다시 불러오거나 조건별 탐색에서 전체 작품을 둘러보세요.",
            "Reload the catalog or browse all stories in Explore.",
          )}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-4 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
          >
            {bt("다시 시도", "Try again")}
          </button>
          <Link
            href="/explore"
            className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-xs font-medium text-on-accent transition-colors hover:bg-accent-2"
          >
            {bt("조건으로 작품 찾기", "Explore by filters")}
          </Link>
        </div>
      </div>
    );
  }

  const copies = discoverShelfCopies(bt, snapshot);
  const visibleShelves =
    activeFilter === "all"
      ? expandedShelves
        ? shelves
        : shelves.slice(0, INITIAL_VISIBLE_SHELVES)
      : shelves.filter((shelf) => shelf.id === activeFilter);

  return (
    <div className="flex flex-col gap-6 sm:gap-8" data-discover-shelves="">
      {shelves.length > 1 ? (
        <div
          ref={filterStripRef}
          role="group"
          aria-label={bt("선반 주제 전환", "Filter story shelves")}
          onPointerMove={filterInk.onPointerMove}
          onPointerLeave={filterInk.onPointerLeave}
          onFocusCapture={filterInk.onFocusCapture}
          onBlurCapture={filterInk.onBlurCapture}
          className="discover-shelf-tabs"
        >
          {availableFilterKeys.map((key, index) => {
            const active = key === activeFilter;
            return (
              <button
                key={key}
                ref={(element) => {
                  shelfTabRefs.current[index] = element;
                }}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedShelf(key);
                  setUserCollapsed(false);
                }}
                onKeyDown={(event) => handleShelfTabKeyDown(event, index)}
                className={cn(
                  "discover-shelf-tab",
                  active && "is-active",
                )}
              >
                {bt(...SHELF_FILTER_LABELS[key])}
              </button>
            );
          })}
          <span aria-hidden="true" className="discover-ink-indicator" style={filterInk.style} />
        </div>
      ) : null}

      <div
        key={`${activeFilter}-${expandedShelves ? "all" : "compact"}`}
        className="ink-cascade flex flex-col gap-10 sm:gap-12"
      >
        {visibleShelves.map((shelf, index) => {
          const copy = copies[shelf.id];
          const visibleTitles =
            activeFilter === "all" && !expandedShelves
              ? shelf.titles.slice(0, INITIAL_CARDS_PER_SHELF)
              : shelf.titles;
          const rail = (
            <Rail ariaLabel={copy.title} className="discover-shelf-rail">
              {visibleTitles.map((item, idx) => (
                <TitleCard
                  key={item.id}
                  title={item}
                  index={idx}
                  rank={idx + 1}
                  size="sm"
                  hideOverlayText
                  className="w-[150px] shrink-0 sm:w-[172px]"
                />
              ))}
            </Rail>
          );
          return (
            <Section
              key={shelf.id}
              eyebrow={copy.eyebrow}
              title={copy.title}
              desc={copy.desc}
              action={{ label: copy.action, href: shelf.href }}
              className="discover-shelf-section"
            >
              <div data-ink-stagger="panel">
                {index === 0 || expandedShelves ? rail : (
                  <DiscoverBelowFold reserve="h-[19rem] sm:h-[21rem]">{rail}</DiscoverBelowFold>
                )}
              </div>
            </Section>
          );
        })}
      </div>

      {hasHiddenShelfContent ? (
        <div
          ref={hasMoreShelves ? shelvesSentinelRef : undefined}
          data-infinite-scroll-sentinel={hasMoreShelves ? "active" : undefined}
          className="flex flex-col items-center gap-2.5 pt-1"
        >
          {expandedShelves ? (
            <div
              data-infinite-scroll-end="true"
              aria-live="polite"
              className="flex items-center justify-center gap-3 text-xs text-fg-3 [word-break:keep-all]"
            >
              <span aria-hidden="true" className="h-px w-8 bg-line sm:w-12" />
              <p>{bt("모든 항목을 확인했어요", "You've seen everything")}</p>
              <span aria-hidden="true" className="h-px w-8 bg-line sm:w-12" />
            </div>
          ) : null}
          <button
            type="button"
            aria-expanded={expandedShelves}
            data-testid="discover-shelves-more-toggle"
            onClick={() => {
              setExpandedShelves((prev) => {
                const next = !prev;
                setUserCollapsed(!next);
                return next;
              });
            }}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-5 py-2 text-xs font-medium text-fg-2 transition-[background-color,border-color,color,transform] duration-150 hover:border-line-strong hover:bg-raised hover:text-fg enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [word-break:keep-all] motion-reduce:transform-none motion-reduce:transition-none"
          >
            {expandedShelves
              ? bt("추천 선반 접기", "Show fewer shelves")
              : bt("추천 선반 더보기", "More recommended shelves")}
          </button>
        </div>
      ) : isShelvesEnd && visibleShelves.length > 0 ? (
        <div
          data-infinite-scroll-end="true"
          aria-live="polite"
          className="flex items-center justify-center gap-3 pt-1 text-xs text-fg-3 [word-break:keep-all]"
        >
          <span aria-hidden="true" className="h-px w-8 bg-line sm:w-12" />
          <p>{bt("모든 항목을 확인했어요", "You've seen everything")}</p>
          <span aria-hidden="true" className="h-px w-8 bg-line sm:w-12" />
        </div>
      ) : null}
    </div>
  );
}
