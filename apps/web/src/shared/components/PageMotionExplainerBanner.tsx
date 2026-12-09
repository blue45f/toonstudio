import { ArrowRight, Check, ChevronDown, Film, ImageOff, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useInRouterContext } from "react-router-dom";

import Link from "@/shared/navigation/router-link";

import { PageMotionStoryboard } from "./PageMotionStoryboard";
import { pageMotionStoryboardSource } from "./page-motion-storyboard-source";

import "./page-motion-explainer.css";

export interface PageMotionExplainerStep {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly previewTimeSec: number;
}

export interface PageMotionExplainerBannerProps {
  readonly id?: string;
  readonly locale?: "ko" | "en";
  readonly domain?: "draw" | "3d" | "character" | "collab" | "market";
  readonly kicker?: string;
  readonly heading: string;
  readonly summary: string;
  readonly steps: readonly [PageMotionExplainerStep, PageMotionExplainerStep, PageMotionExplainerStep];
  readonly cta: {
    readonly label: string;
    readonly href: string;
  };
  readonly videoSrc: string;
  readonly posterSrc: string;
  readonly posterAlt: string;
  readonly durationSeconds?: number;
  readonly compact?: boolean;
  readonly defaultCollapsed?: boolean;
  readonly className?: string;
}

const COMPACT_GUIDE_PATH_PREFIXES = [
  "/discover",
  "/ranking",
  "/market/browse",
  "/integrations",
  "/about/technology/benchmarks",
  "/devices",
  "/studio/manual",
  "/studio/bg3d",
] as const;

function shouldCollapseGuideByDefault(compact?: boolean, defaultCollapsed?: boolean): boolean {
  if (typeof defaultCollapsed === "boolean") return defaultCollapsed;
  if (compact) return true;
  if (typeof window === "undefined") return false;
  const pathname = window.location?.pathname ?? "/";
  return COMPACT_GUIDE_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function readReducedMotionPreference(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function tryPlayVideo(video: HTMLVideoElement | null, onUnsupported?: () => void, onPaused?: () => void): void {
  if (!video || typeof video.play !== "function") { onPaused?.(); return; }
  try {
    const result = video.play();
    if (result && typeof result.catch === "function") {
      void result.catch((cause: unknown) => {
        const name = cause && typeof cause === "object" && "name" in cause ? String((cause as { name?: unknown }).name) : "";
        if (name === "NotSupportedError" || name === "MediaError") {
          onUnsupported?.();
        } else {
          onPaused?.();
        }
      });
    }
  } catch {
    onPaused?.();
  }
}

function tryPauseVideo(video: HTMLVideoElement | null): void {
  if (!video || typeof video.pause !== "function") return;
  try {
    video.pause();
  } catch {
    // 무시
  }
}

/**
 * 실제 영상·정지 프레임과 단일 단계 선택으로 구성한 안내.
 * - `main.tsx`·`AppShell.tsx`에서 절대 import하지 않고 지연 라우트 페이지에서만 사용한다.
 * - `preload="none"`과 가시성 확인으로 접힌 화면·숨긴 탭의 재생을 중단한다.
 * - `prefers-reduced-motion: reduce`에서는 자동 재생을 중단하고 선명한 정적 포스터 모드로 동작한다.
 */
export function PageMotionExplainerBanner({
  id,
  locale = "ko",
  domain = "3d",
  kicker,
  heading,
  summary,
  steps,
  cta,
  videoSrc,
  posterSrc,
  posterAlt,
  durationSeconds = 4,
  compact,
  defaultCollapsed,
  className,
}: PageMotionExplainerBannerProps) {
  const ko = locale !== "en";
  const uid = useId();
  const headingId = id ? `${id}-heading` : `${uid}-heading`;
  const inRouter = useInRouterContext();
  const useCollapsedShell = shouldCollapseGuideByDefault(compact, defaultCollapsed);

  const hostRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wasPlayingRef = useRef(false);
  const requestedTimeRef = useRef(0);

  const [expanded, setExpanded] = useState(() => !useCollapsedShell);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [inView, setInView] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [failedStoryboard, setFailedStoryboard] = useState<string | null>(null);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const [pageVisible, setPageVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  const [reducedMotion, setReducedMotion] = useState<boolean>(readReducedMotionPreference);
  const [userPlaybackOverride, setUserPlaybackOverride] = useState<"playing" | "paused" | null>(null);

  useEffect(() => {
    setVideoError(false);
  }, [videoSrc]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = () => {
      setReducedMotion(mediaQuery.matches);
    };
    handleChange();
    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setInView(visible);
        if (!visible) {
          setUserPlaybackOverride((prev) => (prev === "playing" ? null : prev));
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const updateVisibility = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  const shouldPlay =
    pageVisible
    && !videoError
    && expanded
    && (userPlaybackOverride === "playing"
      ? true
      : userPlaybackOverride === "paused"
        ? false
        : !reducedMotion && inView);

  const isStaticPosterMode = videoError || (reducedMotion && userPlaybackOverride !== "playing");

  useEffect(() => {
    let currentAttempt = true;
    if (shouldPlay) {
      wasPlayingRef.current = true;
      tryPlayVideo(videoRef.current,
        () => { if (currentAttempt) setVideoError(true); },
        () => { if (currentAttempt) setUserPlaybackOverride("paused"); });
    } else if (wasPlayingRef.current) {
      wasPlayingRef.current = false;
      tryPauseVideo(videoRef.current);
    }
    return () => { currentAttempt = false; };
  }, [shouldPlay]);

  const handleTogglePlay = useCallback(() => {
    setUserPlaybackOverride((prev) => {
      const currentlyPlaying =
        prev === "playing" ? true : prev === "paused" ? false : !reducedMotion && inView;
      return currentlyPlaying ? "paused" : "playing";
    });
  }, [inView, reducedMotion]);

  const handleSelectStep = useCallback(
    (index: number) => {
      const targetStep = steps[index];
      if (!targetStep) return;
      setActiveStepIndex(index);
      requestedTimeRef.current = targetStep.previewTimeSec;
      const video = videoRef.current;
      if (video) {
        try {
          video.currentTime = targetStep.previewTimeSec;
        } catch {
          // JSDOM 등 미디어 미로드 상태에서도 단계 선택 UI는 즉시 갱신한다.
        }
      }
    },
    [steps],
  );

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.currentTime)) return;
    const time = video.currentTime;
    requestedTimeRef.current = time;
    let matchedIndex = 0;
    for (let index = steps.length - 1; index >= 0; index -= 1) {
      if (time >= steps[index]!.previewTimeSec) {
        matchedIndex = index;
        break;
      }
    }
    setActiveStepIndex((prev) => (prev === matchedIndex ? prev : matchedIndex));
  }, [steps]);

  const activeStep = steps[activeStepIndex] ?? steps[0];
  const storyboardSrc = pageMotionStoryboardSource(videoSrc);
  const showStoryboard = storyboardSrc !== null && failedStoryboard !== storyboardSrc;
  const detailId = headingId + "-detail";
  const summaryId = headingId + "-summary";
  const playToggleAriaLabel = shouldPlay
    ? (ko ? "안내 영상 일시정지" : "Pause guide video")
    : (ko ? "안내 영상 재생" : "Play guide video");
  const stateBadgeLabel = videoError
    ? (ko ? "정적 가이드 미리보기" : "Static visual preview")
    : isStaticPosterMode
      ? (ko ? "정지 포스터 모드" : "Static poster mode")
      : shouldPlay
        ? (ko ? "안내 영상 재생 중" : "Guide playing")
        : (ko ? "안내 영상 일시정지" : "Guide paused");
  const isHashHref = cta.href.startsWith("#");
  const ctaClassName = "pme-cta min-h-11";

  const staticPreview = showStoryboard ? (
    <PageMotionStoryboard src={storyboardSrc} frameIndex={activeStepIndex}
      label={posterAlt + " · " + activeStep.label}
      onError={() => setFailedStoryboard(storyboardSrc)} />
  ) : posterSrc && failedPoster !== posterSrc ? (
    <img src={posterSrc} alt={posterAlt} width={960} height={540}
      loading="lazy" decoding="async" className="pme-poster-img"
      data-testid="pme-static-poster" onError={() => setFailedPoster(posterSrc)} />
  ) : (
    <div className="pme-preview-unavailable" role="img" aria-label={posterAlt}>
      <ImageOff size={32} aria-hidden="true" />
      <span>{ko ? "미리보기 없음" : "Preview unavailable"}</span>
    </div>
  );

  const bannerSection = (
    <section ref={hostRef} id={id} aria-labelledby={headingId}
      data-page-motion-explainer="true"
      data-motion-state={videoError ? "fallback-static" : isStaticPosterMode ? "reduced-static" : shouldPlay ? "playing" : "paused"}
      data-spectrum-domain={domain}
      className={className && !useCollapsedShell ? "pme-banner " + className : "pme-banner"}>
      <header className={useCollapsedShell ? "pme-header sr-only" : "pme-header"}>
        {kicker ? <span className="sr-only">{kicker}</span> : null}
        <h2 id={headingId} className="pme-heading">{heading}</h2>
        <span className="pme-duration-tag"><Film size={14} aria-hidden="true" />
          {ko ? durationSeconds + "초" : durationSeconds + "s"}
        </span>
      </header>

      <div className="pme-stage">
        <div className="pme-media-frame">
          {isStaticPosterMode ? staticPreview : (
            <video ref={videoRef} src={videoSrc} poster={posterSrc}
              muted loop playsInline preload="none" aria-label={posterAlt}
              className="pme-video" data-testid="pme-guide-video"
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={() => {
                const video = videoRef.current;
                if (video && Number.isFinite(requestedTimeRef.current)) {
                  video.currentTime = requestedTimeRef.current;
                }
              }}
              onError={() => { setVideoError(true); setUserPlaybackOverride("paused"); }} />
          )}
          <div className="pme-media-overlay">
            <span className="pme-example-label">{ko ? "안내 예시" : "Illustrated guide"}</span>
            <span className="sr-only" data-testid="pme-state-pill">{stateBadgeLabel}</span>
            {!videoError ? (
              <button type="button" className="pme-play-toggle min-h-11 min-w-11"
                aria-label={playToggleAriaLabel} aria-pressed={shouldPlay}
                data-testid="pme-play-toggle" onClick={handleTogglePlay}>
                {shouldPlay ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
                <span>{shouldPlay ? (ko ? "일시정지" : "Pause") : (ko ? "재생" : "Play")}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="pme-controls">
        <div className="pme-scrub-bar" role="group" aria-label={ko ? "영상 단계 선택" : "Choose a guide step"}>
          {steps.map((step, index) => (
            <button key={step.id} type="button" className="pme-scrub-segment min-h-11"
              aria-pressed={activeStepIndex === index}
              aria-label={ko ? (index + 1) + "단계 " + step.label + " 미리보기" : "Step " + (index + 1) + ": " + step.label}
              data-explainer-step={step.id} data-explainer-scrub={step.id}
              onClick={() => handleSelectStep(index)}>
              {showStoryboard ? (
                <PageMotionStoryboard src={storyboardSrc} frameIndex={index} decorative
                  onError={() => setFailedStoryboard(storyboardSrc)} />
              ) : <span className="pme-step-shape" aria-hidden="true">{index + 1}</span>}
              <span className="pme-step-label"><span className="pme-step-number" aria-hidden="true">{index + 1}</span>{step.label}</span>
              {activeStepIndex === index ? <Check className="pme-step-selected" size={16} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>

        <div className="pme-actions">
          {isHashHref || !inRouter
            ? <a href={cta.href} className={ctaClassName}><span>{cta.label}</span><ArrowRight size={18} aria-hidden="true" /></a>
            : <Link href={cta.href} className={ctaClassName}><span>{cta.label}</span><ArrowRight size={18} aria-hidden="true" /></Link>}
        </div>

        <details className="pme-notes">
          <summary className="min-h-11" aria-controls={summaryId}>
            <span>{ko ? "설명" : "Details"}</span><ChevronDown size={16} aria-hidden="true" />
          </summary>
          <div id={summaryId} className="pme-notes-body">
            <p className="pme-summary">{summary}</p>
            <p id={detailId} className="pme-step-detail" data-testid="pme-active-step-detail">
              <strong>{activeStep.label}</strong><span>{activeStep.detail}</span>
            </p>
          </div>
        </details>
      </div>
    </section>
  );

  if (!useCollapsedShell) return bannerSection;

  return (
    <details className={className ? "pme-disclosure " + className : "pme-disclosure"}
      data-page-motion-explainer-disclosure="true" data-spectrum-domain={domain}
      open={expanded} onToggle={(event) => {
        if (event.target === event.currentTarget) setExpanded(event.currentTarget.open);
      }}>
      <summary className="pme-disclosure-summary min-h-11">
        <span className="pme-disclosure-summary__meta">
          {posterSrc && failedPoster !== posterSrc ? (
            <img src={posterSrc} alt="" aria-hidden="true" width={96} height={60}
              loading="lazy" decoding="async" className="pme-disclosure__thumb"
              onError={() => setFailedPoster(posterSrc)} />
          ) : <Film size={22} aria-hidden="true" />}
          <span className="pme-disclosure-summary__title">{heading}</span>
        </span>
        <span className="pme-disclosure-summary__action">
          <span>{expanded ? (ko ? "접기" : "Hide") : (ko ? "보기" : "View")}</span>
          <ChevronDown size={16} aria-hidden="true" className="pme-disclosure-summary__chevron" />
        </span>
      </summary>
      <div className="pme-disclosure-body">{bannerSection}</div>
    </details>
  );
}
