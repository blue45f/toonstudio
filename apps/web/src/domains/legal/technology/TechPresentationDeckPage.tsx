import { ArrowUpRight, ChevronLeft, ChevronRight, Download, FileText, Film, Minimize2, Pause, Play, Presentation, Printer } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { DocumentToneSurface } from "../document-tone-surface";
import { copyAddressItem, neighborItems, relatedItems } from "./engineering-page-menu";
import { TechSlideVisualDiagram } from "./TechSlideVisualDiagram";
import { downloadTechPresentationDeckCsv, parseInitialPptSlideIndex } from "./tech-presentation-deck-csv";
import {
  TECH_PRESENTATION_DECK_SLIDES,
  pickDeckText,
  type TechDeckSlide,
} from "./tech-presentation-deck-data";
import "./tech-presentation-deck.css";

import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { Container } from "@/shared/components/section";
import { cx } from "@/shared/lib/cx";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const TechPresentationRemotionPreview = lazyRetry(
  () => import("./TechPresentationRemotionPreview"),
  "TechPresentationRemotionPreview",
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

function buildSlideLinkPath(pathname: string, searchParams: URLSearchParams, index: number): string {
  const next = new URLSearchParams(searchParams);
  if (index <= 0) next.delete("slide");
  else next.set("slide", String(index + 1));
  const query = next.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function SlideCardBody({
  slide,
  total,
  locale,
  isPrint = false,
  detailsOpen = false,
}: {
  readonly slide: TechDeckSlide;
  readonly total: number;
  readonly locale: "ko" | "en";
  readonly isPrint?: boolean;
  /** 발표(전체 화면) 중에는 지표와 설명을 펼쳐 둔다. */
  readonly detailsOpen?: boolean;
}) {
  const ko = locale === "ko";
  const progressPercent = Math.round((slide.slideNumber / total) * 100);

  return (
    <article
      data-tech-ppt-slide={isPrint ? undefined : slide.id}
      data-slide-number={slide.slideNumber}
      className="tech-ppt-stage flex flex-col justify-between gap-4 rounded-3xl p-5 sm:p-7"
    >
      <div className="flex items-center justify-end border-b border-line pb-3">
        <span
          data-testid={isPrint ? undefined : "tech-ppt-slide-counter"}
          className="tech-ppt-forest font-display text-sm font-bold tabular-nums sm:text-base"
        >
          {SlideCounterLabel(slide.slideNumber, total)}
        </span>
      </div>

      <div className="grid flex-1 items-center gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <TechSlideVisualDiagram
          visualKind={slide.visualKind}
          title={pickDeckText(slide.title, locale)}
          locale={locale}
        />

        <div className="flex flex-col justify-between gap-4">
          <div className="grid gap-2">
            <h2 className="tech-ppt-ink text-balance break-keep text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
              {pickDeckText(slide.title, locale)}
            </h2>
          </div>

          {/* 한 화면에는 제목과 그림만 두고, 지표와 설명은 접어 둔다(인쇄본과 전체 화면은 펼친다). */}
          <details key={detailsOpen ? "open" : "closed"} open={isPrint || detailsOpen || undefined} className="tech-ppt-surface-linen rounded-xl px-3.5 py-2.5">
            <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-extrabold">
              {ko ? "상세 보기" : "Details"}
            </summary>
            <div className="grid gap-2 pb-1.5 text-xs leading-5">
            <p className="tech-ppt-ink-2 break-keep text-sm leading-6">
              {pickDeckText(slide.subtitle, locale)}
            </p>
            <ul
              aria-label={ko ? "슬라이드 핵심 지표" : "Slide key metrics"}
              className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3"
            >
              {slide.keyMetrics.map((metric) => (
                <li
                  key={metric.label.ko}
                  className="tech-ppt-surface-card flex flex-col justify-between gap-1.5 rounded-2xl p-3"
                >
                  <span className="tech-ppt-forest font-display text-2xl font-bold tabular-nums">
                    {metric.value}
                  </span>
                  <span className="tech-ppt-ink-2 flex items-center gap-1.5 break-keep text-xs font-bold leading-4">
                    <span
                      aria-hidden="true"
                      title={metric.status === "target" ? (ko ? "향후 목표" : "Target") : (ko ? "현재 구현" : "Current")}
                      className={cx(
                        "size-2.5 shrink-0 rounded-full",
                        metric.status === "target" ? "tech-ppt-badge-target" : "tech-ppt-badge-current",
                      )}
                    />
                    {pickDeckText(metric.label, locale)}
                    <span className="sr-only">
                      {metric.status === "target" ? (ko ? "(향후 목표)" : "(Target)") : (ko ? "(현재 구현)" : "(Current)")}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
              <p className="break-keep">
                <span className="tech-ppt-badge-current mr-2 inline-flex rounded-full px-2 py-0.5 font-extrabold">
                  {ko ? "현재 구현" : "Current"}
                </span>
                <span className="tech-ppt-ink-2 font-medium">
                  {pickDeckText(slide.implementationScope.current, locale)}
                </span>
              </p>
              <p className="break-keep">
                <span className="tech-ppt-badge-target mr-2 inline-flex rounded-full px-2 py-0.5 font-extrabold">
                  {ko ? "향후 목표" : "Target"}
                </span>
                <span className="tech-ppt-ink-2 font-medium">
                  {pickDeckText(slide.implementationScope.target, locale)}
                </span>
              </p>
              <ul className="grid gap-1.5">
                {slide.takeaways.map((item) => (
                  <li key={item.ko} className="flex items-start gap-2.5">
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
            </div>
          </details>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Link
              href={slide.deepLink.href}
              data-testid={isPrint ? undefined : "tech-ppt-slide-deeplink"}
              className="tech-ppt-forest inline-flex min-h-11 items-center gap-2 text-sm font-bold hover:underline transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
            >
              <span>{pickDeckText(slide.deepLink.label, locale)}</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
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
  /** 초점을 받은 도구 단추는 꺼도 이 방문 동안 남긴다. 누른 단추가 사라지면 초점이 갈 곳을 잃는다. */
  const [keptTools, setKeptTools] = useState({ auto: false, film: false, notes: false });
  const [statusNotice, setStatusNotice] = useState("");

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const currentSlide = TECH_PRESENTATION_DECK_SLIDES[currentIndex] ?? TECH_PRESENTATION_DECK_SLIDES[0];
  const isFullscreen = nativeFullscreen || fallbackFullscreen;

  useDocumentTitle(
    ko
      ? `${SlideCounterLabel(currentSlide.slideNumber, totalSlides)} · ${currentSlide.title.ko} · ToonStudio PPT 발표 모드`
      : `${SlideCounterLabel(currentSlide.slideNumber, totalSlides)} · ${currentSlide.title.en} · ToonStudio PPT Deck`,
  );

  const lastSyncedIndexRef = useRef(currentIndex);

  useEffect(() => {
    if (lastSyncedIndexRef.current === currentIndex) return;
    lastSyncedIndexRef.current = currentIndex;
    const next = new URLSearchParams(searchParams);
    if (currentIndex <= 0) next.delete("slide");
    else next.set("slide", String(currentIndex + 1));
    setSearchParams(next, { replace: true });
  }, [currentIndex, searchParams, setSearchParams]);

  const goToSlide = useCallback(
    (nextIndex: number) => {
      setCurrentIndex(Math.max(0, Math.min(totalSlides - 1, nextIndex)));
    },
    [totalSlides],
  );

  const goPrevious = useCallback(() => {
    setCurrentIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goNext = useCallback(() => {
    setCurrentIndex((prev) => Math.min(totalSlides - 1, prev + 1));
  }, [totalSlides]);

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
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className="py-4 sm:py-6">
      <div className="tech-ppt-root mx-auto grid min-w-0 max-w-5xl gap-5 pb-12">
        <div className="tech-ppt-screen-only">
          <SceneHead
            scene="cinema"
            size="strip"
            title={ko ? "PPT 발표" : "PPT deck"}
            corner={(
              <SceneSwitch
                label={ko ? "기술 문서" : "Engineering documents"}
                items={[
                  { label: ko ? "PPT 발표" : "PPT deck", icon: Presentation, to: "/about/technology/deck/ppt", active: true },
                  ...neighborItems("deck", ""),
                ]}
              />
            )}
            action={{ label: ko ? "발표 시작" : "Start presenting", icon: Play, onSelect: toggleFullscreen }}
            moreLabel={ko ? "더보기" : "More"}
            more={[
              { id: "auto", label: ko ? "자동 넘김" : "Auto-advance", icon: Play, active: autoAdvance, onSelect: toggleAutoAdvance },
              { id: "film", label: ko ? "영상으로 보기" : "Play as film", icon: Film, active: remotionMode, onSelect: () => setRemotionMode((value) => !value) },
              { id: "notes", label: ko ? "발표자 노트" : "Speaker notes", icon: FileText, active: notesOpen, onSelect: () => setNotesOpen((open) => !open) },
              { ...copyAddressItem(buildSlideLinkPath(location.pathname, searchParams, currentIndex)), label: ko ? "슬라이드 링크" : "Slide link" },
              { label: ko ? "덱 요약 CSV" : "Deck CSV", icon: Download, onSelect: () => downloadTechPresentationDeckCsv(TECH_PRESENTATION_DECK_SLIDES, locale) },
              { label: ko ? "인쇄·PDF" : "Print · PDF", icon: Printer, onSelect: handlePrint },
              ...relatedItems(),
            ]}
          />
          <PageExtra>
            <p className="text-sm leading-7 text-fg-2">
              {ko ? "ToonStudio의 구조와 직군별 작업 흐름을 10장으로 발표합니다." : "Ten slides on ToonStudio's architecture and role workflows."}
            </p>
            <p className="text-xs font-semibold text-fg-3">
              {ko ? "←/→ 이동 · Space 자동 넘김 · F 전체 화면 · N 노트" : "←/→ Step · Space Auto · F Fullscreen · N Notes"}
            </p>
          </PageExtra>
        </div>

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
            className="flex flex-wrap items-center justify-between gap-2"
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
                              </button>

              <button
                type="button"
                onClick={goNext}
                disabled={currentIndex === totalSlides - 1}
                aria-label={ko ? "다음 슬라이드" : "Next slide"}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg transition-colors duration-150 hover:border-accent disabled:cursor-not-allowed disabled:opacity-40 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
              >
                                <ChevronRight size={16} aria-hidden="true" />
              </button>

              {isFullscreen || autoAdvance || keptTools.auto ? (
                <button
                  type="button"
                  aria-pressed={autoAdvance}
                  onFocus={() => setKeptTools((kept) => ({ ...kept, auto: true }))}
                  onClick={toggleAutoAdvance}
                  className={cx(
                    "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                    autoAdvance
                      ? "tech-ppt-primary-btn"
                      : "border-line bg-card text-fg hover:border-accent",
                  )}
                >
                  {autoAdvance ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                  <span className="sr-only">
                    {autoAdvance
                      ? (ko ? "자동 넘김 일시정지" : "Pause advance")
                      : (ko ? "자동 넘김 재생" : "Auto-advance")}
                  </span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isFullscreen || remotionMode || keptTools.film ? (
                <button
                  type="button"
                  aria-pressed={remotionMode}
                  onFocus={() => setKeptTools((kept) => ({ ...kept, film: true }))}
                  onClick={() => setRemotionMode((value) => !value)}
                  className={cx(
                    "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                    remotionMode
                      ? "tech-ppt-primary-btn"
                      : "border-line bg-card text-fg hover:border-accent",
                  )}
                >
                  <Film size={15} aria-hidden="true" />
                  <span className="sr-only">{remotionMode ? (ko ? "SVG 슬라이드 보기" : "SVG slide view") : (ko ? "Remotion 16:9 영상" : "Remotion 16:9 player")}</span>
                </button>
              ) : null}

              {isFullscreen || notesOpen || keptTools.notes ? (
                <button
                  type="button"
                  aria-pressed={notesOpen}
                  onFocus={() => setKeptTools((kept) => ({ ...kept, notes: true }))}
                  onClick={() => setNotesOpen((open) => !open)}
                  className={cx(
                    "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                    notesOpen
                      ? "tech-ppt-primary-btn"
                      : "border-line bg-card text-fg hover:border-accent",
                  )}
                >
                  <FileText size={15} aria-hidden="true" />
                  <span className="sr-only">{ko ? "발표자 노트" : "Speaker notes"}</span>
                </button>
              ) : null}

              {isFullscreen ? (
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
                >
                  <Minimize2 size={15} aria-hidden="true" />
                  <span>{ko ? "전체 화면 닫기" : "Exit fullscreen"}</span>
                </button>
              ) : null}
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
            <SlideCardBody slide={currentSlide} total={totalSlides} locale={locale} detailsOpen={isFullscreen} />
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
            className="grid grid-cols-5 gap-2 sm:grid-cols-10"
          >
            {TECH_PRESENTATION_DECK_SLIDES.map((slide, idx) => {
              const active = idx === currentIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  aria-current={active ? "step" : undefined}
                  title={pickDeckText(slide.title, locale)}
                  onClick={() => goToSlide(idx)}
                  className={cx(
                    "grid min-h-11 place-items-center rounded-xl border transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                    active ? "tech-ppt-filmstrip-active" : "tech-ppt-filmstrip-idle",
                  )}
                >
                  <span className="font-display text-xs font-bold tabular-nums">
                    {String(slide.slideNumber).padStart(2, "0")}
                  </span>
                  <span className="sr-only">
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
      </Container>
    </DocumentToneSurface>
  );
}
