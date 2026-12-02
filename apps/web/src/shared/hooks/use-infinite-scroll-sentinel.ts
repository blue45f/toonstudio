import { useCallback, useEffect, useRef, useState } from "react";

export interface UseInfiniteScrollSentinelOptions {
  /** 더 불러올 항목이 남아 있는지 여부 */
  readonly hasMore: boolean;
  /** 다음 배치를 불러오는 중인지 여부. true일 때는 자동 호출을 멈춘다. */
  readonly isLoading?: boolean;
  /** 오류·수동 접기 등으로 자동 로드를 일시 중지할 때 true */
  readonly disabled?: boolean;
  /** 하단 센티넬이 뷰포트에 가까워졌을 때 호출할 다음 배치 로더 */
  readonly onLoadMore: () => void;
  /** IntersectionObserver rootMargin. 모바일·데스크톱 선행 로드를 위해 기본 320px */
  readonly rootMargin?: string;
  /** IntersectionObserver threshold. 기본 0 */
  readonly threshold?: number;
  /** 연속 중복 발화를 막는 최소 간격(ms). 기본 160ms */
  readonly cooldownMs?: number;
  /** 현재 렌더된 항목 수. 0이면 목록 끝(isEnd) 안내를 숨기고, 배치 증가 감지에 쓰인다. */
  readonly itemCount?: number;
}

export interface UseInfiniteScrollSentinelResult {
  /** 목록 하단 센티넬 엘리먼트에 붙이는 콜백 ref */
  readonly sentinelRef: (node: HTMLDivElement | null) => void;
  /** IntersectionObserver가 활성 연결되어 있는지 여부 */
  readonly isObserving: boolean;
  /** 모든 항목을 표시했고 1개 이상 존재할 때 true */
  readonly isEnd: boolean;
  /** 키보드·스크린리더·수동 폴백 버튼용 안전한 더 불러오기 핸들러 */
  readonly triggerManualLoad: () => void;
}

const DEFAULT_ROOT_MARGIN = "320px 0px";
const DEFAULT_THRESHOLD = 0;
const DEFAULT_COOLDOWN_MS = 160;

/**
 * 목록 하단 센티넬이 뷰포트 하단 여유(`rootMargin: "320px 0px"`)에 진입하면
 * 다음 배치를 부드럽게 이어 불러오는 공용 무한 스크롤 훅.
 *
 * - 콜백 ref를 사용해 초기 로딩 스켈레톤 뒤에 마운트되는 센티넬도 놓치지 않고 관찰한다.
 * - 진행 중(`isLoading`)·비활성(`disabled`)·쿨다운 중에는 중복 호출을 차단한다.
 * - 넓은 화면에서 첫 배치가 뷰포트를 채우지 못해 센티넬이 계속 보이는 경우에도
 *   쿨다운 이후 안전하게 재평가해 자연스럽게 화면을 채운다.
 * - 키보드·스크린리더·IntersectionObserver 미지원 환경에서는 `triggerManualLoad`로
 *   동일한 가드 아래 수동 폴백 버튼을 연결한다.
 */
export function useInfiniteScrollSentinel({
  hasMore,
  isLoading = false,
  disabled = false,
  onLoadMore,
  rootMargin = DEFAULT_ROOT_MARGIN,
  threshold = DEFAULT_THRESHOLD,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  itemCount,
}: UseInfiniteScrollSentinelOptions): UseInfiniteScrollSentinelResult {
  const [sentinelNode, setSentinelNode] = useState<HTMLDivElement | null>(null);
  const [rearmTick, setRearmTick] = useState(0);

  const hasMoreRef = useRef(hasMore);
  const isLoadingRef = useRef(isLoading);
  const disabledRef = useRef(disabled);
  const onLoadMoreRef = useRef(onLoadMore);
  hasMoreRef.current = hasMore;
  isLoadingRef.current = isLoading;
  disabledRef.current = disabled;
  onLoadMoreRef.current = onLoadMore;

  const inFlightRef = useRef(false);
  const lastIntersectingRef = useRef(false);
  const cooldownTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  const clearCooldown = useCallback(() => {
    if (cooldownTimerRef.current !== null) {
      globalThis.clearTimeout(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
  }, []);

  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    setSentinelNode(node);
  }, []);

  // 로딩 완료나 비활성화 전환 시 쿨다운 잠금을 정리해 다음 스크롤이 막히지 않게 한다.
  useEffect(() => {
    if (!isLoading) {
      clearCooldown();
      inFlightRef.current = false;
    }
  }, [isLoading, clearCooldown]);

  // 항목 수가 바뀌어 목록 길이가 변했을 때, 센티넬이 여전히 화면 안에 남아 있으면
  // 짧은 쿨다운 뒤 옵저버를 1회 재연결해 빈 여백 없이 다음 배치를 이어 붙인다.
  const prevItemCountRef = useRef(itemCount);
  useEffect(() => {
    const previous = prevItemCountRef.current;
    prevItemCountRef.current = itemCount;
    if (previous === itemCount) return;
    if (!hasMoreRef.current || isLoadingRef.current || disabledRef.current) return;
    if (!lastIntersectingRef.current) {
      clearCooldown();
      inFlightRef.current = false;
      return;
    }
    clearCooldown();
    if (cooldownMs <= 0) {
      inFlightRef.current = false;
      setRearmTick((tick) => tick + 1);
      return;
    }
    cooldownTimerRef.current = globalThis.setTimeout(() => {
      cooldownTimerRef.current = null;
      inFlightRef.current = false;
      if (lastIntersectingRef.current && hasMoreRef.current && !isLoadingRef.current && !disabledRef.current) {
        setRearmTick((tick) => tick + 1);
      }
    }, cooldownMs);
  }, [itemCount, cooldownMs, clearCooldown]);

  useEffect(() => {
    return () => {
      clearCooldown();
      inFlightRef.current = false;
      lastIntersectingRef.current = false;
    };
  }, [clearCooldown]);

  const canObserve =
    sentinelNode !== null
    && hasMore
    && !isLoading
    && !disabled
    && typeof IntersectionObserver !== "undefined";

  useEffect(() => {
    if (!canObserve || !sentinelNode) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = entries.some((entry) => entry.isIntersecting);
        lastIntersectingRef.current = intersecting;

        if (!intersecting) {
          clearCooldown();
          inFlightRef.current = false;
          return;
        }

        if (
          isLoadingRef.current
          || disabledRef.current
          || !hasMoreRef.current
          || inFlightRef.current
        ) {
          return;
        }

        inFlightRef.current = true;
        clearCooldown();
        if (cooldownMs > 0) {
          cooldownTimerRef.current = globalThis.setTimeout(() => {
            cooldownTimerRef.current = null;
            inFlightRef.current = false;
          }, cooldownMs);
        }
        onLoadMoreRef.current();
      },
      { rootMargin, threshold },
    );

    observer.observe(sentinelNode);
    return () => {
      observer.disconnect();
    };
  }, [canObserve, sentinelNode, rootMargin, threshold, cooldownMs, rearmTick, clearCooldown]);

  const triggerManualLoad = useCallback(() => {
    if (!hasMoreRef.current || isLoadingRef.current || disabledRef.current) return;
    clearCooldown();
    inFlightRef.current = false;
    onLoadMoreRef.current();
  }, [clearCooldown]);

  const isEnd =
    !hasMore
    && !isLoading
    && !disabled
    && (itemCount === undefined || itemCount > 0);

  return {
    sentinelRef,
    isObserving: canObserve,
    isEnd,
    triggerManualLoad,
  };
}
