import { useEffect, useRef, useState } from "react";

import { cx } from "@/shared/lib/cx";
import {
  isProxiedCoverUrl,
  isRenderableCoverUrl,
  proxiedCoverSrc,
  proxiedCoverSrcSet,
  withCoverRetryParam,
  withCoverSrcSetRetryParam,
} from "@/shared/lib/cover-proxy";
import { useAppConfig } from "@/platform/environment/use-app-config";

import { resolveCoverSizes } from "./cover-image-sizing";

// 표지 로드 상한(ms) — 프록시·업스트림이 멈추면 브라우저가 error를 아주 늦게 주거나
// 영원히 주지 않아 포스터 자리가 빈 이미지로 남는다(F-B13-1). 이 시간 안에 load도
// error도 없으면 실패로 보고 <img>를 걷어낸다. 단, 폴백 표시는 이 판정을 기다리지
// 않는다 — 폴백은 첫 페인트부터 이미지 아래에 서 있고(S3-16 표지 계약), 상한은
// 깨진 채 매달린 <img>를 정리하는 용도로만 남는다.
// loading="lazy"(!priority) 이미지는 뷰포트 근접(IntersectionObserver 300px) 이후에만
// 상한 타이머를 시작해, 스크롤 전 미요청 상태의 표지가 12초 뒤 영구 실패로 고착되지 않게 한다.
export const COVER_LOAD_TIMEOUT_MS = 12_000;

// 프록시(`/api/cover`) 표지가 원점 절전 해제·재시작(503) 등으로 일시 실패했을 때
// 영구 폴백으로 내려가기 전에 1회 자동 재시도하기까지의 대기 시간(ms).
export const COVER_TRANSIENT_RETRY_DELAY_MS = 1_200;
export const COVER_MAX_TRANSIENT_RETRIES = 1;

interface CoverLoadState {
  readonly forSrc: string;
  readonly loaded: boolean;
  readonly failed: boolean;
  readonly retryAttempt: number;
  readonly waitingRetry: boolean;
}

function initialCoverLoadState(src: string): CoverLoadState {
  return {
    forSrc: src,
    loaded: false,
    failed: false,
    retryAttempt: 0,
    waitingRetry: false,
  };
}

function applyCoverFailureState(
  prev: CoverLoadState,
  src: string,
  canTransientRetry: boolean,
): CoverLoadState {
  const active = prev.forSrc === src ? prev : initialCoverLoadState(src);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (!offline && canTransientRetry && active.retryAttempt < COVER_MAX_TRANSIENT_RETRIES) {
    return { ...active, loaded: false, waitingRetry: true };
  }
  return { ...active, loaded: false, failed: true, waitingRetry: false };
}

function applyCoverSuccessState(prev: CoverLoadState, src: string): CoverLoadState {
  const active = prev.forSrc === src ? prev : initialCoverLoadState(src);
  if (active.loaded) return active;
  return { ...active, loaded: true, failed: false, waitingRetry: false };
}

// 표지 <img> 래퍼 — 계약(S3-16, BLUEPRINT §6.2 (4)):
// - 로드 전 상태는 투명한 빈 타일이 아니라 "즉시 보이는 폴백"이다. fallback은 첫
//   페인트부터 <img> 아래에 렌더되고, 이미지가 로드되면 그 위로 페이드-인한다.
//   실패(error·상한 초과·킬스위치·알려진 만료 URL)면 <img>만 걷어내고 폴백이 그대로 남는다 —
//   실패 판정을 기다리는 구간이 없다.
// - priority(LCP) 표지는 페이드 없이 즉시 표시해 LCP에 영향 없음.
export function CoverImage({
  src,
  alt,
  fallback,
  className,
  priority,
  sizes,
  srcSet,
}: {
  src: string;
  alt: string;
  fallback?: React.ReactNode;
  className?: string;
  priority?: boolean; // above-the-fold 커버는 즉시 로드(LCP 개선)
  sizes?: string;
  srcSet?: string;
}) {
  const [state, setState] = useState<CoverLoadState>(() => initialCoverLoadState(src));
  const [inViewForSrc, setInViewForSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const current = state.forSrc === src ? state : initialCoverLoadState(src);
  // 표지 킬스위치(관리자) — 저작권 리스크 시 즉시 자체 타이포 커버로 대체. 로드 실패도 동일 폴백.
  // (환경변수 COVER_IMAGE_POLICY=off 는 빌드·프록시 단의 하드 킬로 병행 존재한다.)
  const config = useAppConfig();

  const renderable = isRenderableCoverUrl(src);
  const baseProxiedSrc = renderable ? proxiedCoverSrc(src) : "";
  const canTransientRetry = isProxiedCoverUrl(baseProxiedSrc);
  // 백엔드가 없는 화면은 이름과 장르로 그린 표지를 유지한다. 로컬 원화에는 이 제한을 적용하지 않는다.
  const showCovers = config.showCovers && !(canTransientRetry && (config.loading || config.offlineFallback));
  const supportsIntersectionObserver = typeof IntersectionObserver !== "undefined";
  const timerArmed = Boolean(priority) || !supportsIntersectionObserver || inViewForSrc === src;

  // src가 바뀌면 이전 표지의 실패·로드·재시도 상태를 명시적으로 초기화한다.
  useEffect(() => {
    setState((prev) => (prev.forSrc === src ? prev : initialCoverLoadState(src)));
  }, [src]);

  // loading="lazy" 표지는 뷰포트(±300px)에 진입한 뒤에야 로드 상한 타이머를 시작한다.
  useEffect(() => {
    if (
      !showCovers
      || !renderable
      || priority
      || !supportsIntersectionObserver
      || current.loaded
      || current.failed
      || current.waitingRetry
      || inViewForSrc === src
    ) {
      return;
    }
    const node = imgRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInViewForSrc(src);
          observer.disconnect();
        }
      },
      { rootMargin: "360px 320px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [
    showCovers,
    renderable,
    priority,
    supportsIntersectionObserver,
    current.loaded,
    current.failed,
    current.waitingRetry,
    current.retryAttempt,
    inViewForSrc,
    src,
  ]);

  // 일시 오류 백오프 재시도 — 대기 동안 깨진 <img>를 DOM에서 걷어 두고,
  // 재시도 요청은 off-DOM new window.Image() 프리로드 프로브로 수행해 실제 onload(naturalWidth > 0)
  // 성공 시에만 live <img>로 전환한다(실패한 &retry=1 <img>가 DOM에 남아 naturalWidth===0이 되지 않도록).
  useEffect(() => {
    if (!current.waitingRetry || !showCovers || !renderable) return;
    let cancelled = false;
    let probe: HTMLImageElement | null = null;
    let probeTimeout: number | undefined;

    const markProbeFailed = (nextAttempt: number) => {
      if (cancelled) return;
      setState((prev) => {
        const active = prev.forSrc === src ? prev : initialCoverLoadState(src);
        if (!active.waitingRetry) return active;
        return {
          ...active,
          loaded: false,
          failed: true,
          waitingRetry: false,
          retryAttempt: nextAttempt,
        };
      });
    };

    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;
      const nextAttempt = current.retryAttempt + 1;
      if (typeof window.Image !== "function") {
        markProbeFailed(nextAttempt);
        return;
      }
      const probeSrc = withCoverRetryParam(baseProxiedSrc, nextAttempt);
      const probeSrcSet = srcSet
        ? withCoverSrcSetRetryParam(proxiedCoverSrcSet(srcSet), nextAttempt)
        : undefined;
      const resolvedSizes = resolveCoverSizes(sizes, probeSrcSet);

      probe = new window.Image();
      probe.decoding = "async";
      let settled = false;

      const clearProbe = () => {
        if (probeTimeout !== undefined) {
          window.clearTimeout(probeTimeout);
          probeTimeout = undefined;
        }
        if (probe) {
          probe.onload = null;
          probe.onerror = null;
        }
      };

      const finishFailure = () => {
        if (settled || cancelled) return;
        settled = true;
        clearProbe();
        markProbeFailed(nextAttempt);
      };

      const finishSuccess = () => {
        if (settled || cancelled) return;
        settled = true;
        clearProbe();
        setState((prev) => {
          const active = prev.forSrc === src ? prev : initialCoverLoadState(src);
          if (!active.waitingRetry) return active;
          return {
            ...active,
            loaded: true,
            failed: false,
            waitingRetry: false,
            retryAttempt: nextAttempt,
          };
        });
      };

      probe.onload = () => {
        if (probe && probe.complete && probe.naturalWidth === 0) {
          finishFailure();
          return;
        }
        finishSuccess();
      };
      probe.onerror = () => {
        finishFailure();
      };

      probeTimeout = window.setTimeout(() => {
        if (probe?.complete && probe.naturalWidth > 0) {
          finishSuccess();
          return;
        }
        finishFailure();
      }, COVER_LOAD_TIMEOUT_MS);

      if (resolvedSizes) probe.sizes = resolvedSizes;
      if (probeSrcSet) probe.srcset = probeSrcSet;
      probe.src = probeSrc;
    }, COVER_TRANSIENT_RETRY_DELAY_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      if (probeTimeout !== undefined) window.clearTimeout(probeTimeout);
      if (probe) {
        probe.onload = null;
        probe.onerror = null;
      }
    };
  }, [
    current.waitingRetry,
    current.retryAttempt,
    showCovers,
    renderable,
    baseProxiedSrc,
    srcSet,
    sizes,
    src,
  ]);

  // 로드 상한 — src 또는 재시도 회차가 바뀌면 다시 잰다. lazy 표지는 뷰포트 진입 뒤에만 시작하며,
  // 만료 직전 이미 디코딩 완료(complete && naturalWidth > 0)됐으면 실패 대신 성공으로 확정한다.
  useEffect(() => {
    if (
      !showCovers
      || !renderable
      || !timerArmed
      || current.loaded
      || current.failed
      || current.waitingRetry
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const node = imgRef.current;
      if (node?.complete && node.naturalWidth > 0) {
        setState((prev) => {
          const active = prev.forSrc === src ? prev : initialCoverLoadState(src);
          return { ...active, loaded: true, failed: false, waitingRetry: false };
        });
        return;
      }
      setState((prev) => {
        const active = prev.forSrc === src ? prev : initialCoverLoadState(src);
        return { ...active, failed: true, waitingRetry: false };
      });
    }, COVER_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [
    showCovers,
    renderable,
    timerArmed,
    current.loaded,
    current.failed,
    current.waitingRetry,
    current.retryAttempt,
    src,
  ]);

  const handleLoadFailure = () => {
    setState((prev) => applyCoverFailureState(prev, src, canTransientRetry));
  };

  const handleLoadSuccess = (event?: React.SyntheticEvent<HTMLImageElement>) => {
    if (event && event.currentTarget.complete && event.currentTarget.naturalWidth === 0) {
      handleLoadFailure();
      return;
    }
    setState((prev) => applyCoverSuccessState(prev, src));
  };

  const effectiveSrc = withCoverRetryParam(baseProxiedSrc, current.retryAttempt);
  const effectiveSrcSet = srcSet
    ? withCoverSrcSetRetryParam(proxiedCoverSrcSet(srcSet), current.retryAttempt)
    : undefined;
  const hideUntilLoaded = (!priority || current.retryAttempt > 0) && !current.loaded;

  // 캐시된 이미지는 onLoad/onError가 핸들러 부착 전에 끝나 있을 수 있다 → 커밋 직후
  // 완료 상태를 확인해 성공(naturalWidth>0)은 즉시 표시하고 깨진 표지(naturalWidth=0)는 폴백한다.
  useEffect(() => {
    if (!showCovers || !renderable) return;
    const node = imgRef.current;
    if (!node?.complete || current.loaded || current.failed || current.waitingRetry) return;
    if (node.naturalWidth > 0) {
      setState((prev) => applyCoverSuccessState(prev, src));
    } else {
      setState((prev) => applyCoverFailureState(prev, src, canTransientRetry));
    }
  }, [
    showCovers,
    renderable,
    effectiveSrc,
    canTransientRetry,
    src,
    current.loaded,
    current.failed,
    current.waitingRetry,
  ]);

  if (!showCovers || !renderable || current.failed) return <>{fallback ?? null}</>;
  if (current.waitingRetry) return <>{fallback ?? null}</>;

  return (
    <>
      {/* 즉시 보이는 폴백 — 로드가 끝나기 전(첫 페인트 포함)에는 이미지 아래에 서 있고,
          로드 완료 시점에 걷어낸다. priority 표지도 같은 규칙이라 첫 행도 빈 타일이 없다. */}
      {!current.loaded && (fallback ?? null)}
      <img
        key={`${src}#${current.retryAttempt}`}
        ref={imgRef}
        src={effectiveSrc}
        srcSet={effectiveSrcSet}
        sizes={resolveCoverSizes(sizes, effectiveSrcSet)}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding={priority ? "sync" : "async"}
        onError={handleLoadFailure}
        onLoad={handleLoadSuccess}
        className={cx(
          className,
          !priority && "transition-opacity duration-300 ease-[var(--ink-ease)] motion-reduce:transition-none",
          hideUntilLoaded && "opacity-0",
        )}
      />
    </>
  );
}
