import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface InfiniteScrollFooterProps {
  /** `useInfiniteScrollSentinel`이 반환하는 센티넬 콜백 ref */
  readonly sentinelRef: (node: HTMLDivElement | null) => void;
  /** 추가 배치 존재 여부 */
  readonly hasMore: boolean;
  /** 추가 배치를 불러오는 중인지 여부 */
  readonly isLoading?: boolean;
  /** 목록의 모든 항목을 확인한 상태인지 여부 */
  readonly isEnd?: boolean;
  /** 추가 로드 실패 시 오류 메시지 (있으면 자동 로드 대신 재시도 안내를 표시) */
  readonly error?: string | null;
  /** 수동 폴백 버튼 또는 오류 재시도 클릭 핸들러 */
  readonly onLoadMore: () => void;
  /** 폴백 버튼 문구 (기본: "더 불러오기" / "Load more") */
  readonly loadMoreLabel?: string;
  /** 로딩 필 문구 (기본: "불러오는 중…" / "Loading…") */
  readonly loadingLabel?: string;
  /** 목록 끝 안내 문구 (기본: "모든 항목을 확인했어요" / "You've seen everything") */
  readonly endLabel?: string;
  /** 재시도 버튼 문구 (기본: "다시 시도" / "Try again") */
  readonly retryLabel?: string;
  /** 현재 표시된 항목 수 */
  readonly shownCount?: number;
  /** 전체 항목 수 */
  readonly totalCount?: number;
  /** 보조 액션 슬롯(선택) */
  readonly secondaryAction?: ReactNode;
  readonly ariaControls?: string;
  readonly testId?: string;
  readonly buttonTestId?: string;
  readonly className?: string;
}

/**
 * 무한 스크롤 하단 센티넬 + 접근성 폴백 버튼 + 로딩 필 + 목록 끝 안내 공용 푸터.
 *
 * - IntersectionObserver가 동작하지 않거나 키보드·스크린리더 탐색 중일 때도
 *   44px 이상 크기의 "더 불러오기" 버튼으로 같은 동작을 수행할 수 있다(WCAG 2.2 AA).
 * - 기존 페이지의 `role="status"` 단일 결과 요약과 충돌하지 않도록
 *   로딩·완료 알림은 `aria-live="polite"`로 전달한다.
 */
export function InfiniteScrollFooter({
  sentinelRef,
  hasMore,
  isLoading = false,
  isEnd = false,
  error = null,
  onLoadMore,
  loadMoreLabel,
  loadingLabel,
  endLabel,
  retryLabel,
  shownCount,
  totalCount,
  secondaryAction,
  ariaControls,
  testId,
  buttonTestId,
  className,
}: InfiniteScrollFooterProps) {
  const bt = useBilingual("InfiniteScrollFooter");

  const resolvedLoadMore = loadMoreLabel ?? bt("더 불러오기", "Load more");
  const resolvedLoading = loadingLabel ?? bt("불러오는 중…", "Loading…");
  const resolvedEnd = endLabel ?? bt("모든 항목을 확인했어요", "You've seen everything");
  const resolvedRetry = retryLabel ?? bt("다시 시도", "Try again");
  const showProgress =
    typeof shownCount === "number"
    && typeof totalCount === "number"
    && totalCount > 0;

  if (error) {
    return (
      <div
        role="alert"
        data-testid={testId}
        className={cn(
          "mt-6 flex flex-wrap items-center justify-center gap-3 rounded-xl border border-bad/25 bg-bad/5 px-4 py-3 text-center text-xs text-bad [word-break:keep-all]",
          className,
        )}
      >
        <span>{error}</span>
        <button
          type="button"
          onClick={onLoadMore}
          disabled={isLoading}
          aria-busy={isLoading || undefined}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card px-4 text-xs font-medium text-fg transition-[background-color,border-color,color,transform] duration-150 hover:border-line-strong hover:bg-raised enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-50 motion-reduce:transform-none motion-reduce:transition-none"
        >
          {isLoading ? resolvedLoading : resolvedRetry}
        </button>
      </div>
    );
  }

  if (hasMore) {
    return (
      <div
        ref={sentinelRef}
        data-testid={testId}
        data-infinite-scroll-sentinel="active"
        className={cn(
          "mt-6 flex flex-col items-center justify-center gap-2.5 py-2",
          className,
        )}
      >
        <div aria-live="polite" aria-atomic="true" className="min-h-6">
          {isLoading ? (
            <span
              data-testid="infinite-scroll-loading-pill"
              className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3.5 py-1 text-xs font-medium text-fg-2"
            >
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-accent animate-pulse motion-reduce:animate-none"
              />
              {resolvedLoading}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            data-testid={buttonTestId}
            aria-controls={ariaControls}
            aria-busy={isLoading || undefined}
            disabled={isLoading}
            onClick={onLoadMore}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-5 py-2 text-xs font-medium text-fg-2 transition-[background-color,border-color,color,transform] duration-150 hover:border-line-strong hover:bg-raised hover:text-fg enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-60 [word-break:keep-all] motion-reduce:transform-none motion-reduce:transition-none"
          >
            <span>{isLoading ? resolvedLoading : resolvedLoadMore}</span>
            {showProgress ? (
              <span className="numeral tabular-nums text-fg-3">
                {shownCount.toLocaleString()} / {totalCount.toLocaleString()}
              </span>
            ) : null}
          </button>
          {secondaryAction}
        </div>
      </div>
    );
  }

  if (isEnd) {
    return (
      <div
        data-testid={testId ? `${testId}-end` : "infinite-scroll-end"}
        data-infinite-scroll-end="true"
        aria-live="polite"
        className={cn(
          "mt-6 flex items-center justify-center gap-3 py-2 text-xs text-fg-3 [word-break:keep-all]",
          className,
        )}
      >
        <span aria-hidden="true" className="h-px w-8 bg-line sm:w-12" />
        <p className="inline-flex items-center gap-1.5">
          <span>{resolvedEnd}</span>
          {typeof totalCount === "number" && totalCount > 0 ? (
            <span className="numeral tabular-nums text-fg-3">
              · {totalCount.toLocaleString()}
            </span>
          ) : null}
        </p>
        <span aria-hidden="true" className="h-px w-8 bg-line sm:w-12" />
      </div>
    );
  }

  return null;
}
