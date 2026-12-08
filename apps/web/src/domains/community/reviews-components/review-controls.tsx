import { ArrowDownWideNarrow, ChevronDown, Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";

import type { ReviewSort } from "@/shared/lib/types";

import { parseReviewRating, parseReviewSort, type ReviewRatingFilter } from "./review-query";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { usePathname, useRouter, useSearchParams } from "@/shared/navigation/navigation";

type Bilingual = readonly [ko: string, en: string];

const SORTS: ReadonlyArray<{ readonly value: ReviewSort; readonly label: Bilingual }> = [
  { value: "recent", label: ["최신순", "Newest"] },
  { value: "likes", label: ["공감순", "Most liked"] },
  { value: "high", label: ["별점 높은순", "Highest rated"] },
  { value: "low", label: ["별점 낮은순", "Lowest rated"] },
];

const RATINGS: ReadonlyArray<{ readonly value: ReviewRatingFilter; readonly label: Bilingual }> = [
  { value: "all", label: ["전체 평점", "All ratings"] },
  { value: "high", label: ["고평점 4★+", "4★ and up"] },
  { value: "low", label: ["저평점 ~3★", "3★ and below"] },
];

const SEGMENT_GROUP = "inline-flex w-max max-w-full flex-wrap items-center gap-0.5 rounded-[10px] bg-panel p-1";
const SEGMENT_BUTTON = "min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none";

/**
 * 리뷰 정렬·평점·스포일러 컨트롤 — 다른 검색 조건을 보존한 채 주소를 갱신한다.
 * 기본 정렬은 선택 상자, 보조 필터는 펼침 안의 토글 버튼으로 알린다.
 */
export function ReviewControls() {
  const bt = useBilingual("ReviewControls");
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const sort = parseReviewSort(sp.get("sort"));
  const rating = parseReviewRating(sp.get("rating"));
  const spoilerHidden = sp.get("spoiler") === "hide";
  const summaryView = sp.get("view") === "summary";
  const [filtersOpen, setFiltersOpen] = useState(() => rating !== "all" || summaryView);

  useEffect(() => {
    if (rating !== "all" || summaryView) setFiltersOpen(true);
  }, [rating, summaryView]);

  const setParam = (key: "sort" | "rating" | "spoiler" | "view", value: string | null) => {
    const next = new URLSearchParams(sp.toString());
    if (!value) next.delete(key);
    else next.set(key, value);
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <div className="flex min-w-0 flex-wrap items-start gap-2">
      <label className="flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel pl-3 text-xs text-fg-2">
        <ArrowDownWideNarrow size={16} aria-hidden="true" />
        <span className="sr-only">{bt("리뷰 정렬", "Sort reviews")}</span>
        <select value={sort} onChange={(event) => setParam("sort", event.target.value === "recent" ? null : event.target.value)} className="min-h-11 min-w-0 rounded-lg bg-panel px-2 text-sm font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          {SORTS.map((option) => <option key={option.value} value={option.value}>{bt(...option.label)}</option>)}
        </select>
      </label>
      <button
        type="button"
        aria-pressed={spoilerHidden}
        onClick={() => setParam("spoiler", spoilerHidden ? null : "hide")}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none",
          spoilerHidden
            ? "border-accent/55 bg-accent-soft text-accent"
            : "border-line bg-panel text-fg-3 hover:text-fg-2",
        )}
      >
        {spoilerHidden ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
        {bt("스포일러 숨기기", "Hide spoilers")}
      </button>

      <details className="group min-w-0 flex-1 basis-32" open={filtersOpen} onToggle={(event) => setFiltersOpen(event.currentTarget.open)}>
        <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <SlidersHorizontal size={15} aria-hidden="true" />
          {bt("필터·보기", "Filters & view")}
          {rating !== "all" || summaryView ? <span className="rounded bg-accent-soft px-1.5 text-fg">{Number(rating !== "all") + Number(summaryView)}</span> : null}
          <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="flex min-w-0 flex-wrap gap-2 pt-2">
          <div role="group" aria-label={bt("평점 필터", "Rating filter")} className={SEGMENT_GROUP}>
            {RATINGS.map((option) => (
              <button key={option.value} type="button" aria-pressed={option.value === rating} onClick={() => setParam("rating", option.value === "all" ? null : option.value)} className={cn(SEGMENT_BUTTON, option.value === rating ? "bg-raised font-semibold text-fg" : "text-fg-3 hover:text-fg-2")}>
                {bt(...option.label)}
              </button>
            ))}
          </div>
          <div role="group" aria-label={bt("보기 방식", "View mode")} className={SEGMENT_GROUP}>
            <button
              type="button"
              aria-pressed={!summaryView}
              onClick={() => setParam("view", null)}
              className={cn(SEGMENT_BUTTON, !summaryView ? "bg-raised font-semibold text-fg" : "text-fg-3 hover:text-fg-2")}
            >
              {bt("원본 피드", "Original feed")}
            </button>
            <button
              type="button"
              aria-pressed={summaryView}
              onClick={() => setParam("view", "summary")}
              className={cn(SEGMENT_BUTTON, summaryView ? "bg-raised font-semibold text-fg" : "text-fg-3 hover:text-fg-2")}
            >
              {bt("반응 요약", "Reaction summary")}
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
