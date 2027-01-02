import { ArrowRight, Check, ChevronDown, Film, ImageOff, X } from "lucide-react";
import { Suspense, useCallback, useId, useState } from "react";
import { useInRouterContext } from "react-router-dom";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";

import { PageMotionStoryboard } from "./PageMotionStoryboard";
import { pageMotionStoryboardSource } from "./page-motion-storyboard-source";
import {
  GLOBAL_NOTICE_PRIORITY,
  useGlobalNoticeBudget,
} from "./site-experience/global-notice-budget";

import "./page-motion-explainer.css";

// 녹화 부품은 지연 청크로 — 배너를 정적으로 부르는 화면(BG3D 편집기 모달)의 활성화 묶음을 키우지 않는다.
const BannerFootage = lazyRetry(() => import("./PageMotionExplainerBannerFootage"), "PageMotionExplainerBannerFootage");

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

/** 생성형으로 만든 것으로 추정되는 안내 영상 — 실제 제품 화면이 아니므로 영상 대신 정지 그림과 단계만 남긴다. */
const STILL_ONLY_GUIDES = new Set(["multi-device-watch", "integrations-mcp", "benchmarks-verify"]);
/** 편집기 안에서 열리는 안내 — 스스로 재생하지 않고 누를 때만 영상을 붙인다. */
const PRESS_ONLY_GUIDES = new Set(["bg3d-staging"]);

type GuidePolicy = "still" | "press" | "in-view";

function guidePolicy(videoSrc: string): GuidePolicy {
  const name = /\/brand\/page-guides\/([a-z0-9-]+)\.mp4$/u.exec(videoSrc)?.[1] ?? "";
  if (STILL_ONLY_GUIDES.has(name)) return "still";
  return PRESS_ONLY_GUIDES.has(name) ? "press" : "in-view";
}

function shouldCollapseGuideByDefault(compact?: boolean, defaultCollapsed?: boolean): boolean {
  if (typeof defaultCollapsed === "boolean") return defaultCollapsed;
  if (compact) return true;
  if (typeof window === "undefined") return false;
  const pathname = window.location?.pathname ?? "/";
  return COMPACT_GUIDE_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * 실제 영상·정지 프레임과 단일 단계 선택으로 구성한 안내.
 * - `main.tsx`·`AppShell.tsx`에서 절대 import하지 않고 지연 라우트 페이지에서만 사용한다.
 * - 영상은 지연 청크의 `FootageLoop` 가 맡는다: 포스터 먼저, 한 번 재생 뒤 끝 프레임에 멈춤(반복 없음),
 *   모션 감소·데이터 절약·차분히에서는 누를 때만, 화면 밖·숨은 탭에서는 멈춤, 동시 재생 하나.
 * - 생성형 추정 안내 셋은 영상 없이 정지 그림과 단계만, BG3D 편집기 안 안내는 누를 때만 재생한다.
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
  const policy = guidePolicy(videoSrc);

  const [expanded, setExpanded] = useState(() => !useCollapsedShell);
  const [notesOpen, setNotesOpen] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [seekTo, setSeekTo] = useState<{ readonly at: number; readonly key: number } | null>(null);
  const [failedStoryboard, setFailedStoryboard] = useState<string | null>(null);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const noticeKey = `motion-guide:${id ?? heading}`;
  const budget = useGlobalNoticeBudget({
    id: noticeKey,
    priority: GLOBAL_NOTICE_PRIORITY.motionGuide,
    active: !useCollapsedShell || expanded,
    storageKey: noticeKey,
    storageScope: "local",
  });

  const handleSelectStep = useCallback(
    (index: number) => {
      const targetStep = steps[index];
      if (!targetStep) return;
      setActiveStepIndex(index);
      setSeekTo((previous) => ({ at: targetStep.previewTimeSec, key: (previous?.key ?? 0) + 1 }));
    },
    [steps],
  );

  const handleTimeChange = useCallback((time: number) => {
    if (!Number.isFinite(time)) return;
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
  const exampleLabel = ko ? "안내 예시" : "Illustrated guide";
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
    <section id={id} aria-labelledby={headingId}
      data-page-motion-explainer="true"
      data-motion-state={policy}
      data-spectrum-domain={domain}
      className={className && !useCollapsedShell ? "pme-banner " + className : "pme-banner"}>
      <header className={useCollapsedShell ? "pme-header sr-only" : "pme-header"}>
        {kicker ? <span className="sr-only">{kicker}</span> : null}
        <h2 id={headingId} className="pme-heading">{heading}</h2>
        <span className="flex shrink-0 items-center gap-2">
          <span className="pme-duration-tag"><Film size={14} aria-hidden="true" />
            {ko ? durationSeconds + "초" : durationSeconds + "s"}
          </span>
          {!useCollapsedShell ? (
            <button
              type="button"
              data-page-motion-explainer-dismiss="true"
              aria-label={ko ? "안내 닫기" : "Hide guide"}
              onClick={budget.dismiss}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </header>

      <div className="pme-stage">
        {policy === "still" || !expanded ? (
          <div className="pme-media-frame">
            {staticPreview}
            <div className="pme-media-overlay">
              <span className="pme-example-label">{exampleLabel}</span>
              {policy === "still" ? <span className="sr-only" data-testid="pme-state-pill">{ko ? "정지 그림 안내" : "Still guide"}</span> : null}
            </div>
          </div>
        ) : (
          <Suspense fallback={<div className="pme-media-frame">{staticPreview}</div>}>
            <BannerFootage videoSrc={videoSrc} posterSrc={posterSrc} posterAlt={posterAlt}
              durationSeconds={durationSeconds} domain={domain} steps={steps} mountPolicy={policy}
              still={staticPreview} badge={exampleLabel} seekTo={seekTo} onTimeChange={handleTimeChange} lang={ko ? "ko" : "en"} />
          </Suspense>
        )}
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

        {useCollapsedShell ? (
          <div className="pme-notes">
            <button
              type="button"
              aria-expanded={notesOpen}
              aria-controls={summaryId}
              onClick={() => setNotesOpen((open) => !open)}
              className="flex min-h-11 w-full items-center justify-between gap-2 text-xs font-semibold text-fg transition-colors hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <span>{ko ? "설명" : "Details"}</span>
              <ChevronDown size={16} aria-hidden="true" className={notesOpen ? "rotate-180" : undefined} />
            </button>
            <div id={summaryId} hidden={!notesOpen} className="pme-notes-body">
              <p className="pme-summary">{summary}</p>
              <p id={detailId} className="pme-step-detail" data-testid="pme-active-step-detail">
                <strong>{activeStep.label}</strong><span>{activeStep.detail}</span>
              </p>
            </div>
          </div>
        ) : (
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
        )}
      </div>
    </section>
  );

  if (budget.dismissed || budget.yieldedByHigherPriority) return null;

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
