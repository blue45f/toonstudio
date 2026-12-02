import { ArrowRight, ChevronDown, Film, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useInRouterContext } from "react-router-dom";

import Link from "@/shared/navigation/router-link";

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

function tryPlayVideo(video: HTMLVideoElement | null, onUnsupported?: () => void): void {
  if (!video || typeof video.play !== "function") return;
  try {
    const result = video.play();
    if (result && typeof result.catch === "function") {
      void result.catch((cause: unknown) => {
        const name = cause && typeof cause === "object" && "name" in cause ? String((cause as { name?: unknown }).name) : "";
        if (name === "NotSupportedError" || name === "MediaError") {
          onUnsupported?.();
        }
      });
    }
  } catch {
    // JSDOM 또는 자동재생 제한 환경에서는 정적 포스터 상태를 유지한다.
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
 * 핵심 허브 페이지 상단용 2열 Calm Atelier 4초 모션 가이드 배너.
 * - `main.tsx`·`AppShell.tsx`에서 절대 import하지 않고 지연 라우트 페이지에서만 사용한다.
 * - `preload="none"` + 경량 WebP 포스터 + `IntersectionObserver` 뷰포트 지연 재생으로 LCP 회귀 0을 보장한다.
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

  const [expanded, setExpanded] = useState(() => !useCollapsedShell);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [inView, setInView] = useState(false);
  const [videoError, setVideoError] = useState(false);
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

  const shouldPlay =
    !videoError
    && expanded
    && (userPlaybackOverride === "playing"
      ? true
      : userPlaybackOverride === "paused"
        ? false
        : !reducedMotion && inView);

  const isStaticPosterMode = videoError || (reducedMotion && userPlaybackOverride !== "playing");

  useEffect(() => {
    if (shouldPlay) {
      wasPlayingRef.current = true;
      tryPlayVideo(videoRef.current, () => setVideoError(true));
    } else if (wasPlayingRef.current) {
      wasPlayingRef.current = false;
      tryPauseVideo(videoRef.current);
    }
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
  const resolvedKicker = kicker ?? (ko ? "이 화면에서 할 수 있는 일" : "What you can do here");
  const playToggleAriaLabel = shouldPlay
    ? (ko ? "안내 영상 일시정지" : "Pause guide video")
    : (ko ? "안내 영상 재생" : "Play guide video");
  const playToggleText = shouldPlay
    ? (ko ? "일시정지" : "Pause")
    : (ko ? "재생" : "Play");
  const stateBadgeLabel = videoError
    ? (ko ? "정적 가이드 미리보기" : "Static visual preview")
    : isStaticPosterMode
      ? (ko ? "정지 포스터 모드" : "Static poster mode")
      : shouldPlay
        ? (ko ? "4초 모션 가이드 재생 중" : "4s guide playing")
        : (ko ? "모션 가이드 대기 중" : "Motion guide paused");
  const isHashHref = cta.href.startsWith("#");
  const ctaClassName = "pme-cta min-h-11";

  const bannerSection = (
    <section
      ref={hostRef}
      id={id}
      aria-labelledby={headingId}
      data-page-motion-explainer="true"
      data-motion-state={videoError ? "fallback-static" : isStaticPosterMode ? "reduced-static" : shouldPlay ? "playing" : "paused"}
      data-spectrum-domain={domain}
      className={className ? `pme-banner ${className}` : "pme-banner"}
    >
      <div className="pme-copy">
        <div className="pme-kicker-row">
          <span className="pme-kicker">
            <span className="pme-kicker-dot" aria-hidden="true" />
            <span>{resolvedKicker}</span>
          </span>
          <span className="pme-duration-tag">
            <Film size={13} aria-hidden="true" />
            <span>{ko ? `${durationSeconds}초 요약 가이드` : `${durationSeconds}s visual guide`}</span>
          </span>
        </div>

        <h2 id={headingId} className="pme-heading">
          {heading}
        </h2>
        <p className="pme-summary">{summary}</p>

        <div
          className="pme-step-chips"
          role="group"
          aria-label={ko ? "단계별 핵심 기능 미리보기" : "Preview workflow steps"}
        >
          {steps.map((step, index) => (
            <button
              key={step.id}
              type="button"
              className="pme-step-chip min-h-11"
              aria-pressed={activeStepIndex === index}
              data-explainer-step={step.id}
              onClick={() => handleSelectStep(index)}
            >
              <span className="pme-step-chip-num">0{index + 1}</span>
              <span className="pme-step-chip-label">{step.label}</span>
            </button>
          ))}
        </div>

        <p className="pme-step-detail" data-testid="pme-active-step-detail">
          <strong>0{activeStepIndex + 1} · {activeStep.label}:</strong> {activeStep.detail}
        </p>

        <div className="pme-actions">
          {isHashHref || !inRouter ? (
            <a href={cta.href} className={ctaClassName}>
              <span>{cta.label}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          ) : (
            <Link href={cta.href} className={ctaClassName}>
              <span>{cta.label}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      <div className="pme-stage">
        <div className="pme-media-frame">
          {isStaticPosterMode ? (
            posterSrc ? (
              <img
                src={posterSrc}
                alt={posterAlt}
                width={960}
                height={540}
                loading="lazy"
                decoding="async"
                className="pme-poster-img"
                data-testid="pme-static-poster"
              />
            ) : null
          ) : (
            <video
              ref={videoRef}
              src={videoSrc}
              poster={posterSrc}
              muted
              loop
              playsInline
              preload="none"
              aria-label={posterAlt}
              className="pme-video"
              data-testid="pme-guide-video"
              onTimeUpdate={handleTimeUpdate}
              onError={() => {
                setVideoError(true);
                setUserPlaybackOverride("paused");
              }}
            />
          )}

          <div className="pme-media-overlay">
            <span className="pme-state-pill" data-testid="pme-state-pill">
              {stateBadgeLabel}
            </span>
            {!videoError ? (
              <button
                type="button"
                className="pme-play-toggle min-h-11 min-w-11"
                aria-label={playToggleAriaLabel}
                aria-pressed={shouldPlay}
                data-testid="pme-play-toggle"
                onClick={handleTogglePlay}
              >
                {shouldPlay ? (
                  <Pause size={15} aria-hidden="true" />
                ) : (
                  <Play size={15} aria-hidden="true" />
                )}
                <span>{playToggleText}</span>
              </button>
            ) : null}
          </div>

          <div className="pme-media-caption" aria-hidden="true">
            <span>
              0{activeStepIndex + 1} · {activeStep.label}
            </span>
            <span className="pme-media-caption-time">
              {activeStep.previewTimeSec.toFixed(1)}s / {durationSeconds.toFixed(1)}s
            </span>
          </div>
        </div>

        <div
          className="pme-scrub-bar"
          role="group"
          aria-label={ko ? "영상 구간 바로 이동" : "Jump to guide timestamp"}
        >
          {steps.map((step, index) => (
            <button
              key={`scrub-${step.id}`}
              type="button"
              className="pme-scrub-segment min-h-11"
              aria-pressed={activeStepIndex === index}
              aria-label={
                ko
                  ? `${index + 1}단계 ${step.label} (${step.previewTimeSec.toFixed(1)}초) 미리보기`
                  : `Step ${index + 1}: ${step.label} (${step.previewTimeSec.toFixed(1)}s)`
              }
              data-explainer-scrub={step.id}
              onClick={() => handleSelectStep(index)}
            >
              <span>0{index + 1} · {step.label}</span>
              <span className="pme-scrub-track" aria-hidden="true">
                <span className="pme-scrub-fill" />
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );

  if (!useCollapsedShell) {
    return bannerSection;
  }

  return (
    <details
      className={className ? `pme-disclosure ${className}` : "pme-disclosure"}
      data-page-motion-explainer-disclosure="true"
      data-spectrum-domain={domain}
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="pme-disclosure-summary min-h-11">
        <span className="pme-disclosure-summary__meta">
          {posterSrc ? (
            <img
              src={posterSrc}
              alt=""
              aria-hidden="true"
              width={96}
              height={60}
              loading="lazy"
              decoding="async"
              className="pme-disclosure__thumb"
            />
          ) : null}
          <span className="pme-kicker">
            <span className="pme-kicker-dot" aria-hidden="true" />
            <span>{resolvedKicker}</span>
          </span>
          <span className="pme-disclosure-summary__title">{heading}</span>
        </span>
        <span className="pme-disclosure-summary__action">
          <span>{expanded ? (ko ? "가이드 접기" : "Hide guide") : (ko ? "가이드 펼치기" : "Show guide")}</span>
          <ChevronDown size={15} aria-hidden="true" className="pme-disclosure-summary__chevron" />
        </span>
      </summary>
      <div className="pme-disclosure-body">{bannerSection}</div>
    </details>
  );
}
