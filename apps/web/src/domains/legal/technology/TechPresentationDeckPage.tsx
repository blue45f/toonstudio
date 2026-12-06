import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, Download, FileText, Film, Maximize2, Minimize2, Pause, Play, Presentation, Printer } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { TechSlideVisualDiagram } from "./TechSlideVisualDiagram";
import { downloadTechPresentationDeckCsv, parseInitialPptSlideIndex } from "./tech-presentation-deck-csv";
import {
  TECH_PRESENTATION_DECK_SLIDES,
  pickDeckText,
  type TechDeckSlide,
} from "./tech-presentation-deck-data";
import "./tech-presentation-deck.css";

import { PageShell } from "@/shared/components/layout/PageShell";
import { cx } from "@/shared/lib/cx";
import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const TechPresentationRemotionPreview = lazy(
  () => import("./TechPresentationRemotionPreview"),
);

const AUTO_ADVANCE_INTERVAL_MS = 8000;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = (event: MediaQueryListEvent): void => setReduced(event.matches);
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, []);

  return reduced;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function SlideCounterLabel(slideNumber: number, total: number): string {
  return `${String(slideNumber).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;
}

function SlideCardBody({
  slide,
  total,
  locale,
  isPrint = false,
}: {
  readonly slide: TechDeckSlide;
  readonly total: number;
  readonly locale: "ko" | "en";
  readonly isPrint?: boolean;
}) {
  const ko = locale === "ko";
  const progressPercent = Math.round((slide.slideNumber / total) * 100);

  return (
    <article
      data-tech-ppt-slide={isPrint ? undefined : slide.id}
      data-slide-number={slide.slideNumber}
      className="tech-ppt-stage flex flex-col justify-between gap-4 rounded-3xl p-5 sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tech-ppt-badge-current inline-flex items-center rounded-full px-3 py-1 text-xs font-extrabold tracking-wider">
            {pickDeckText(slide.kicker, locale)}
          </span>
          <span className="tech-ppt-ink-3 text-xs font-bold tracking-wide">
            TOONSTUDIO ARCHITECTURE DECK
          </span>
        </div>
        <span
          data-testid={isPrint ? undefined : "tech-ppt-slide-counter"}
          className="tech-ppt-forest font-display text-sm font-bold tabular-nums sm:text-base"
        >
          {SlideCounterLabel(slide.slideNumber, total)}
        </span>
      </div>

      <div className="grid flex-1 items-center gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="grid gap-3">
          <TechSlideVisualDiagram
            visualKind={slide.visualKind}
            title={pickDeckText(slide.title, locale)}
            locale={locale}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="tech-ppt-surface-card rounded-xl px-3.5 py-2.5 text-xs leading-5">
              <span className="tech-ppt-badge-current mr-2 inline-flex rounded-full px-2 py-0.5 text-xs font-extrabold">
                {ko ? "현재 구현" : "Current"}
              </span>
              <span className="tech-ppt-ink-2 break-keep font-medium">
                {pickDeckText(slide.implementationScope.current, locale)}
              </span>
            </div>
            <div className="tech-ppt-surface-linen rounded-xl px-3.5 py-2.5 text-xs leading-5">
              <span className="tech-ppt-badge-target mr-2 inline-flex rounded-full px-2 py-0.5 text-xs font-extrabold">
                {ko ? "향후 목표" : "Target"}
              </span>
              <span className="tech-ppt-ink-2 break-keep font-medium">
                {pickDeckText(slide.implementationScope.target, locale)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4">
          <div className="grid gap-2">
            <h2 className="tech-ppt-ink text-balance break-keep text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
              {pickDeckText(slide.title, locale)}
            </h2>
            <p className="tech-ppt-ink-2 break-keep text-sm leading-6">
              {pickDeckText(slide.subtitle, locale)}
            </p>
          </div>

          <ul
            aria-label={ko ? "슬라이드 핵심 지표" : "Slide key metrics"}
            className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3"
          >
            {slide.keyMetrics.map((metric) => (
              <li
                key={metric.label.ko}
                className="tech-ppt-surface-card flex flex-col justify-between gap-1.5 rounded-2xl p-3"
              >
                <span className="tech-ppt-forest font-display text-base font-bold tabular-nums">
                  {metric.value}
                </span>
                <span className="tech-ppt-ink-2 break-keep text-xs font-bold leading-4">
                  {pickDeckText(metric.label, locale)}
                </span>
                <span
                  className={cx(
                    "mt-1 inline-flex w-fit rounded-full px-2 py-0.5 text-xs font-extrabold",
                    metric.status === "target" ? "tech-ppt-badge-target" : "tech-ppt-badge-current",
                  )}
                >
                  {metric.status === "target"
                    ? (ko ? "향후 목표" : "Target")
                    : (ko ? "현재 구현" : "Current")}
                </span>
              </li>
            ))}
          </ul>

          <ul className="grid gap-2">
            {slide.takeaways.map((item) => (
              <li
                key={item.ko}
                className="tech-ppt-surface-linen flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs leading-5 sm:text-[0.82rem]"
              >
                <span
                  aria-hidden="true"
                  className="tech-ppt-forest mt-1.5 size-1.5 shrink-0 rounded-full bg-current"
                />
                <span className="tech-ppt-ink break-keep font-medium">
                  {pickDeckText(item, locale)}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Link
              href={slide.deepLink.href}
              data-testid={isPrint ? undefined : "tech-ppt-slide-deeplink"}
              className="tech-ppt-primary-btn inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
            >
              <span>{pickDeckText(slide.deepLink.label, locale)}</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
            <span className="tech-ppt-ink-3 font-mono text-xs">{slide.deepLink.href}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-1.5 pt-1">
        <div className="tech-ppt-progress-track h-1.5 w-full overflow-hidden rounded-full">
          <div
            className="tech-ppt-progress-fill h-full rounded-full"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    </article>
  );
}

export function TechPresentationDeckPage() {
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const ko = locale === "ko";
  const reducedMotion = usePrefersReducedMotion();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const totalSlides = TECH_PRESENTATION_DECK_SLIDES.length;
  const [currentIndex, setCurrentIndex] = useState(() => parseInitialPptSlideIndex(searchParams.get("slide"), totalSlides));
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [remotionMode, setRemotionMode] = useState(false);
  const [statusNotice, setStatusNotice] = useState("");
  const [copiedSlide, setCopiedSlide] = useState(false);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const currentSlide = TECH_PRESENTATION_DECK_SLIDES[currentIndex] ?? TECH_PRESENTATION_DECK_SLIDES[0];
  const isFullscreen = nativeFullscreen || fallbackFullscreen;

  useDocumentTitle(
    ko
      ? `${SlideCounterLabel(currentSlide.slideNumber, totalSlides)} · ${currentSlide.title.ko} · ToonStudio PPT 발표 모드`
      : `${SlideCounterLabel(currentSlide.slideNumber, totalSlides)} · ${currentSlide.title.en} · ToonStudio PPT Deck`,
  );

  const syncSlideParam = useCallback(
    (nextIndex: number) => {
      const next = new URLSearchParams(searchParams);
      if (nextIndex <= 0) next.delete("slide");
      else next.set("slide", String(nextIndex + 1));
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const goToSlide = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(totalSlides - 1, nextIndex));
      setCurrentIndex(clamped);
      syncSlideParam(clamped);
    },
    [syncSlideParam, totalSlides],
  );

  const goPrevious = useCallback(() => {
    setCurrentIndex((prev) => {
      const clamped = Math.max(0, prev - 1);
      syncSlideParam(clamped);
      return clamped;
    });
  }, [syncSlideParam]);

  const goNext = useCallback(() => {
    setCurrentIndex((prev) => {
      const clamped = Math.min(totalSlides - 1, prev + 1);
      syncSlideParam(clamped);
      return clamped;
    });
  }, [syncSlideParam, totalSlides]);

  const copySlideLink = async () => {
    await navigator.clipboard?.writeText(`${window.location.origin}${location.pathname}${location.search}`);
    setCopiedSlide(true);
  };

  const toggleAutoAdvance = useCallback(() => {
    setAutoAdvance((prev) => {
      const next = !prev;
      if (next && reducedMotion) {
        setStatusNotice(
          ko
            ? "동작 줄이기(prefers-reduced-motion) 설정이 켜져 있어 자동 전환 대신 수동 이동을 권장합니다. 원하시면 계속 재생됩니다."
            : "Reduced motion is active; manual stepping is recommended, though timed slide advance is now active.",
        );
      } else {
        setStatusNotice("");
      }
      return next;
    });
  }, [ko, reducedMotion]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      if (typeof document.exitFullscreen === "function") {
        void document.exitFullscreen().catch(() => {
          setNativeFullscreen(false);
          setFallbackFullscreen(false);
        });
      }
      return;
    }
    if (fallbackFullscreen) {
      setFallbackFullscreen(false);
      setStatusNotice("");
      return;
    }
    const target = stageWrapRef.current;
    if (target && typeof target.requestFullscreen === "function") {
      void target
        .requestFullscreen()
        .then(() => {
          setNativeFullscreen(true);
          setStatusNotice("");
        })
        .catch(() => {
          setFallbackFullscreen(true);
          setStatusNotice(
            ko
              ? "브라우저 전체 화면 API를 쓸 수 없어 창 안 전체 발표 모드로 전환했습니다. Esc로 닫을 수 있습니다."
              : "Native fullscreen is unavailable; switched to in-window presentation mode. Press Esc to exit.",
          );
        });
      return;
    }
    setFallbackFullscreen(true);
    setStatusNotice(
      ko
        ? "브라우저 전체 화면 API를 쓸 수 없어 창 안 전체 발표 모드로 전환했습니다. Esc로 닫을 수 있습니다."
        : "Native fullscreen is unavailable; switched to in-window presentation mode. Press Esc to exit.",
    );
  }, [fallbackFullscreen, ko]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!autoAdvance) return;
    const timerId = window.setInterval(() => {
      setCurrentIndex((prev) => {
        if (prev >= totalSlides - 1) {
          setAutoAdvance(false);
          return prev;
        }
        return prev + 1;
      });
    }, AUTO_ADVANCE_INTERVAL_MS);
    return () => window.clearInterval(timerId);
  }, [autoAdvance, totalSlides]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditableTarget(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrevious();
        return;
      }
      if (event.key === " ") {
        if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) {
          return;
        }
        event.preventDefault();
        toggleAutoAdvance();
        return;
      }
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        toggleFullscreen();
        return;
      }
      if (event.key === "n" || event.key === "N") {
        event.preventDefault();
        setNotesOpen((open) => !open);
        return;
      }
      if (event.key === "Escape" && fallbackFullscreen) {
        event.preventDefault();
        setFallbackFullscreen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [fallbackFullscreen, goNext, goPrevious, toggleAutoAdvance, toggleFullscreen]);

  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  return (
    <PageShell surfaceKind="explanation">
      <div className="tech-ppt-root grid gap-5 pb-12">
        <header className="tech-ppt-screen-only flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-line bg-panel/75 p-5 sm:p-6">
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-extrabold text-accent">
                <Presentation size={14} aria-hidden="true" />
                {ko ? "10슬라이드 비주얼 PPT 발표 모드" : "10-Slide Visual PPT Deck Mode"}
              </span>
              <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-bold text-fg-2">
                {ko ? "16:9 편집 캔버스 · Remotion 동기화" : "16:9 Editorial Canvas · Remotion Ready"}
              </span>
            </div>
            <h1 className="text-balance break-keep text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              {ko
                ? "ToonStudio 아키텍처 · 직군별 워크플로우 PPT 발표 덱"
                : "ToonStudio Architecture & Role Workflow PPT Deck"}
            </h1>
            <p className="max-w-3xl break-keep text-sm leading-6 text-fg-2">
              {ko
                ? "화살표(←/→)로 슬라이드를 넘기고, Space로 자동 넘김, F로 전체 화면, N으로 발표자 노트를 열 수 있습니다. 현재 구현과 향후 목표를 정직하게 분리해 기록했습니다."
                : "Step with ←/→ arrows, press Space for timed advance, F for fullscreen, and N for speaker notes. Current implementation and future targets stay strictly separated."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/about/technology"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-bold text-fg-2 transition-colors duration-150 hover:border-accent/50 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              {ko ? "기술 허브" : "Tech hub"}
            </Link>
            <Link
              href="/about/technology/deck"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-bold text-fg-2 transition-colors duration-150 hover:border-accent/50 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
            >
              {ko ? "세미나 4트랙 발표 모드" : "4-track seminar deck"}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <div
          ref={stageWrapRef}
          data-tech-ppt-fullscreen={isFullscreen ? "true" : "false"}
          className={cx(
            "tech-ppt-screen-only grid gap-4",
            fallbackFullscreen && "tech-ppt-stage--fullscreen fixed inset-0 z-50 overflow-y-auto",
          )}
        >
          <div
            role="toolbar"
            aria-label={ko ? "PPT 발표 제어 도구" : "Presentation controls"}
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-panel/85 p-2.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={goPrevious}
                disabled={currentIndex === 0}
                aria-label={ko ? "이전 슬라이드" : "Previous slide"}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg transition-colors duration-150 hover:border-accent disabled:cursor-not-allowed disabled:opacity-40 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
              >
                <ChevronLeft size={16} aria-hidden="true" />
                <span>{ko ? "이전" : "Prev"}</span>
              </button>

              <button
                type="button"
                onClick={goNext}
                disabled={currentIndex === totalSlides - 1}
                aria-label={ko ? "다음 슬라이드" : "Next slide"}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg transition-colors duration-150 hover:border-accent disabled:cursor-not-allowed disabled:opacity-40 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
              >
                <span>{ko ? "다음" : "Next"}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-pressed={autoAdvance}
                onClick={toggleAutoAdvance}
                className={cx(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                  autoAdvance
                    ? "tech-ppt-primary-btn"
                    : "border-line bg-card text-fg hover:border-accent",
                )}
              >
                {autoAdvance ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                <span>
                  {autoAdvance
                    ? (ko ? "자동 넘김 일시정지" : "Pause advance")
                    : (ko ? "자동 넘김 재생" : "Auto-advance")}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={remotionMode}
                onClick={() => setRemotionMode((value) => !value)}
                className={cx(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                  remotionMode
                    ? "tech-ppt-primary-btn"
                    : "border-line bg-card text-fg hover:border-accent",
                )}
              >
                <Film size={15} aria-hidden="true" />
                <span>{remotionMode ? (ko ? "SVG 슬라이드 보기" : "SVG slide view") : (ko ? "Remotion 16:9 영상" : "Remotion 16:9 player")}</span>
              </button>

              <button
                type="button"
                aria-pressed={notesOpen}
                onClick={() => setNotesOpen((open) => !open)}
                className={cx(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                  notesOpen
                    ? "tech-ppt-primary-btn"
                    : "border-line bg-card text-fg hover:border-accent",
                )}
              >
                <FileText size={15} aria-hidden="true" />
                <span>{ko ? "발표자 노트" : "Speaker notes"}</span>
              </button>

              <button
                type="button"
                data-testid="tech-ppt-copy-link"
                onClick={() => void copySlideLink()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg transition-colors duration-150 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {copiedSlide ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                <span>{copiedSlide ? (ko ? "슬라이드 복사됨" : "Slide copied") : (ko ? "슬라이드 링크" : "Slide link")}</span>
              </button>

              <button
                type="button"
                data-testid="tech-ppt-export-csv"
                onClick={() => downloadTechPresentationDeckCsv(TECH_PRESENTATION_DECK_SLIDES, locale)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg transition-colors duration-150 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Download size={15} aria-hidden="true" />
                <span>{ko ? "덱 요약 CSV" : "Deck CSV"}</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg transition-colors duration-150 hover:border-accent enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
              >
                <Printer size={15} aria-hidden="true" />
                <span>{ko ? "인쇄 · PDF" : "Print · PDF"}</span>
              </button>

              <button
                type="button"
                aria-pressed={isFullscreen}
                onClick={toggleFullscreen}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg transition-colors duration-150 hover:border-accent enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
              >
                {isFullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
                <span>{isFullscreen ? (ko ? "전체 화면 닫기" : "Exit fullscreen") : (ko ? "전체 화면" : "Fullscreen")}</span>
              </button>
            </div>
          </div>

          {statusNotice ? (
            <p
              role="status"
              className="rounded-xl border border-line bg-panel px-4 py-2.5 text-xs font-semibold text-fg-2"
            >
              {statusNotice}
            </p>
          ) : null}

          {remotionMode ? (
            <Suspense
              fallback={(
                <div className="tech-ppt-stage grid place-items-center rounded-3xl p-8 text-sm font-bold" aria-busy="true">
                  {ko ? "Remotion 16:9 프레젠테이션 플레이어를 불러오는 중입니다…" : "Loading Remotion 16:9 player…"}
                </div>
              )}
            >
              <TechPresentationRemotionPreview
                slideIndex={currentIndex}
                reducedMotion={reducedMotion}
                onSlideIndexChange={goToSlide}
              />
            </Suspense>
          ) : (
            <SlideCardBody slide={currentSlide} total={totalSlides} locale={locale} />
          )}

          {notesOpen ? (
            <section
              aria-label={ko ? "발표자 노트" : "Speaker notes"}
              data-testid="tech-ppt-speaker-notes"
              className="tech-ppt-surface-card rounded-2xl p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                <h3 className="tech-ppt-forest text-sm font-bold">
                  {ko
                    ? `발표자 노트 · 슬라이드 ${SlideCounterLabel(currentSlide.slideNumber, totalSlides)}`
                    : `Speaker Notes · Slide ${SlideCounterLabel(currentSlide.slideNumber, totalSlides)}`}
                </h3>
                <span className="tech-ppt-ink-3 text-xs font-semibold">
                  {ko ? "단축키: ←/→ 이동 · Space 자동 넘김 · F 전체 화면 · N 노트" : "Shortcuts: ←/→ Step · Space Auto · F Fullscreen · N Notes"}
                </span>
              </div>
              <p className="tech-ppt-ink mt-3 break-keep text-sm leading-7">
                {pickDeckText(currentSlide.speakerNotes, locale)}
              </p>
            </section>
          ) : null}

          <nav
            aria-label={ko ? "슬라이드 필름스트립 이동" : "Slide filmstrip navigation"}
            className="grid grid-cols-2 gap-2 sm:grid-cols-5 lg:grid-cols-10"
          >
            {TECH_PRESENTATION_DECK_SLIDES.map((slide, idx) => {
              const active = idx === currentIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  aria-current={active ? "step" : undefined}
                  onClick={() => goToSlide(idx)}
                  className={cx(
                    "flex min-h-14 flex-col items-start justify-between rounded-xl border p-2.5 text-left transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                    active ? "tech-ppt-filmstrip-active" : "tech-ppt-filmstrip-idle",
                  )}
                >
                  <span className="font-display text-xs font-bold tabular-nums opacity-85">
                    {String(slide.slideNumber).padStart(2, "0")}
                  </span>
                  <span className="line-clamp-2 break-keep text-xs font-bold leading-snug">
                    {pickDeckText(slide.title, locale)}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div
          aria-hidden="true"
          data-tech-ppt-print-deck="true"
          className="tech-ppt-print-deck"
        >
          {TECH_PRESENTATION_DECK_SLIDES.map((slide) => (
            <div key={slide.id} className="tech-ppt-print-slide">
              <SlideCardBody slide={slide} total={totalSlides} locale={locale} isPrint />
            </div>
          ))}
        </div>
      </div>
    </PageShell>
  );
}
