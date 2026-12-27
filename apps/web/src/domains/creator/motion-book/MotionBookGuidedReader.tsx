/**
 * 페이지 원고 컷 단위 줌 가이드 뷰 리더 (lazyRetry 전용).
 *
 * epub3-guided-view-packager.ts의 순수 함수(sortPanelsForDirection, clampPanelAndComputeMagnification)를
 * 재사용해 좌철(LTR)/우철(RTL) 컷 순서와 확대 배율을 계산하고, 키보드·터치·reduced-motion을 지원한다.
 */

import { ArrowLeft, ArrowRight, Layers, Maximize2, Minimize2, X } from "lucide-react";
import type { JSX, TouchEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/shared/lib/utils";
import {
  clampPanelAndComputeMagnification,
  sortPanelsForDirection,
  type EpubProgressionDirection,
  type EpubRawPanelRegionInput,
  type GuidedViewRegionDescriptor,
} from "../wasm64/balloon-dag-epub-stylus-haptic/epub3-guided-view-packager";

export interface MotionBookGuidedReaderProps {
  readonly title?: string;
  readonly imageUrl: string;
  readonly cutImageUrls?: Readonly<Record<string, string>>;
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly panels: readonly EpubRawPanelRegionInput[];
  readonly progressionDirection?: EpubProgressionDirection;
  /** -1이면 전체 쪽 보기, 0 이상이면 해당 순번 컷으로 시작. */
  readonly initialRegionIndex?: number;
  readonly onOpenParallax?: (panelId: string | null) => void;
  readonly onClose?: () => void;
}

const SWIPE_THRESHOLD_PX = 40;

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function buildRegions(
  panels: readonly EpubRawPanelRegionInput[],
  viewportWidthPx: number,
  viewportHeightPx: number,
  direction: EpubProgressionDirection,
): readonly GuidedViewRegionDescriptor[] {
  const safeW = Math.max(16, Math.round(viewportWidthPx));
  const safeH = Math.max(16, Math.round(viewportHeightPx));
  const ordered = sortPanelsForDirection(panels, direction);
  return ordered.map((panel, index) => {
    const { viewportBox, targetMagnification } = clampPanelAndComputeMagnification(
      panel,
      safeW,
      safeH,
    );
    const pctX = Math.round((viewportBox.x / safeW) * 100000) / 1000;
    const pctY = Math.round((viewportBox.y / safeH) * 100000) / 1000;
    const pctW = Math.round((viewportBox.width / safeW) * 100000) / 1000;
    const pctH = Math.round((viewportBox.height / safeH) * 100000) / 1000;
    return {
      ordinal: index + 1,
      pageRegionOrdinal: index + 1,
      pageItemId: "page",
      pageXhtmlHref: "page.xhtml",
      panelId: panel.id,
      viewportBox,
      mediaFragmentHref: `page.xhtml#xywh=percent:${pctX},${pctY},${pctW},${pctH}`,
      targetMagnification,
      altSummaryKo: panel.altSummaryKo ?? `${index + 1}번 컷`,
    };
  });
}

function computeRegionTransform(
  region: GuidedViewRegionDescriptor | null,
  viewportWidthPx: number,
  viewportHeightPx: number,
): string {
  if (!region) return "translate3d(0%, 0%, 0px) scale(1)";
  const safeW = Math.max(16, viewportWidthPx);
  const safeH = Math.max(16, viewportHeightPx);
  const cx = (region.viewportBox.x + region.viewportBox.width * 0.5) / safeW;
  const cy = (region.viewportBox.y + region.viewportBox.height * 0.5) / safeH;
  const scale = region.targetMagnification;
  const txPct = Math.round((50 - cx * 100 * scale) * 100) / 100;
  const tyPct = Math.round((50 - cy * 100 * scale) * 100) / 100;
  return `translate3d(${txPct}%, ${tyPct}%, 0px) scale(${scale})`;
}

export function MotionBookGuidedReader({
  title = "모션북 가이드 뷰 리더",
  imageUrl,
  cutImageUrls,
  viewportWidthPx,
  viewportHeightPx,
  panels,
  progressionDirection = "ltr",
  initialRegionIndex = 0,
  onOpenParallax,
  onClose,
}: MotionBookGuidedReaderProps): JSX.Element {
  const [direction, setDirection] = useState<EpubProgressionDirection>(progressionDirection);
  const [reducedMotion, setReducedMotion] = useState<boolean>(readReducedMotion);
  const touchStartXRef = useRef<number | null>(null);

  const regions = useMemo(
    () => buildRegions(panels, viewportWidthPx, viewportHeightPx, direction),
    [panels, viewportWidthPx, viewportHeightPx, direction],
  );

  const [activeIndex, setActiveIndex] = useState<number>(() => {
    if (panels.length === 0) return -1;
    if (initialRegionIndex < 0) return -1;
    return Math.min(Math.max(0, initialRegionIndex), panels.length - 1);
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (regions.length === 0) return -1;
      if (prev < 0) return -1;
      return Math.min(prev, regions.length - 1);
    });
  }, [regions.length]);

  const activeRegion = activeIndex >= 0 ? regions[activeIndex] ?? null : null;
  const usingPerCutImage = Boolean(activeRegion && cutImageUrls?.[activeRegion.panelId]);
  const activeImageSrc = (activeRegion && cutImageUrls?.[activeRegion.panelId]) || imageUrl;

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => {
      if (regions.length === 0) return -1;
      if (prev < 0) return 0;
      return Math.max(0, prev - 1);
    });
  }, [regions.length]);

  const goNext = useCallback(() => {
    setActiveIndex((prev) => {
      if (regions.length === 0) return -1;
      if (prev < 0) return 0;
      return Math.min(regions.length - 1, prev + 1);
    });
  }, [regions.length]);

  const toggleFullPage = useCallback(() => {
    setActiveIndex((prev) => (prev < 0 ? (regions.length > 0 ? 0 : -1) : -1));
  }, [regions.length]);

  const toggleDirection = useCallback(() => {
    setDirection((prev) => (prev === "ltr" ? "rtl" : "ltr"));
    setActiveIndex((prev) => (prev < 0 ? -1 : 0));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        if (direction === "rtl") goPrev();
        else goNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        if (direction === "rtl") goNext();
        else goPrev();
      } else if (event.key === " ") {
        event.preventDefault();
        goNext();
      } else if (event.key === "Escape") {
        event.preventDefault();
        if (onClose) onClose();
        else setActiveIndex(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [direction, goNext, goPrev, onClose]);

  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = event.changedTouches[0]?.clientX ?? null;
  };

  const onTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const startX = touchStartXRef.current;
    const endX = event.changedTouches[0]?.clientX ?? null;
    touchStartXRef.current = null;
    if (startX === null || endX === null) return;
    const deltaX = endX - startX;
    if (Math.abs(deltaX) < SWIPE_THRESHOLD_PX) return;
    const movedLeft = deltaX < 0;
    if (direction === "rtl") {
      if (movedLeft) goPrev();
      else goNext();
    } else if (movedLeft) {
      goNext();
    } else {
      goPrev();
    }
  };

  const stageTransform = usingPerCutImage
    ? "translate3d(0%, 0%, 0px) scale(1)"
    : computeRegionTransform(activeRegion, viewportWidthPx, viewportHeightPx);
  const directionLabel = direction === "rtl" ? "우철" : "좌철";
  const counterLabel =
    regions.length === 0
      ? "컷 없음"
      : activeRegion
      ? `${activeRegion.ordinal} / ${regions.length} · ${directionLabel}`
      : `전체 쪽 · ${regions.length}컷 · ${directionLabel}`;

  return (
    <section
      aria-label={title}
      data-testid="motion-book-guided-reader"
      className="relative flex h-full min-h-[72dvh] w-full flex-col overflow-hidden bg-canvas text-fg"
    >
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden bg-raised/60 p-2 sm:p-4"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div
          className="relative max-h-full w-full overflow-hidden rounded-lg border border-line bg-canvas shadow-sm"
          style={{
            aspectRatio: `${Math.max(16, viewportWidthPx)} / ${Math.max(16, viewportHeightPx)}`,
            maxWidth: "min(100%, 720px)",
          }}
        >
          <div
            data-testid="guided-reader-camera"
            data-reduced-motion={reducedMotion ? "true" : "false"}
            data-direction={direction}
            data-active-panel={activeRegion?.panelId ?? "full-page"}
            className="relative h-full w-full origin-top-left will-change-transform motion-reduce:transition-none"
            style={{
              transform: stageTransform,
              transformOrigin: "0 0",
              transitionProperty: reducedMotion ? "none" : "transform",
              transitionDuration: reducedMotion ? "0ms" : "360ms",
              transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            {activeImageSrc ? (
              <img
                src={activeImageSrc}
                alt={activeRegion?.altSummaryKo ?? title}
                className="block h-full w-full select-none object-contain"
                draggable={false}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-6 text-center text-sm text-fg-2 [word-break:keep-all]">
                {activeRegion?.altSummaryKo ?? "표시할 페이지 이미지가 아직 없어요."}
              </div>
            )}

            {usingPerCutImage ? null : regions.map((region) => {
              const isCurrent = activeRegion?.panelId === region.panelId;
              const leftPct = (region.viewportBox.x / Math.max(16, viewportWidthPx)) * 100;
              const topPct = (region.viewportBox.y / Math.max(16, viewportHeightPx)) * 100;
              const widthPct = (region.viewportBox.width / Math.max(16, viewportWidthPx)) * 100;
              const heightPct = (region.viewportBox.height / Math.max(16, viewportHeightPx)) * 100;
              return (
                <button
                  key={region.panelId}
                  type="button"
                  aria-label={`${region.ordinal}번 컷으로 이동: ${region.altSummaryKo}`}
                  onClick={() => setActiveIndex(region.ordinal - 1)}
                  className={cn(
                    "absolute rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                    isCurrent
                      ? "border-accent bg-transparent"
                      : activeIndex < 0
                      ? "border-line bg-accent/5 hover:border-accent"
                      : "border-transparent bg-transparent hover:border-accent/60",
                  )}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                >
                  {activeIndex < 0 ? (
                    <span className="absolute left-1 top-1 rounded bg-canvas/90 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-fg shadow-xs">
                      {region.ordinal}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 하단 단일 플로팅 컨트롤 바 (44px 고정) */}
      <nav
        aria-label="가이드 뷰 탐색"
        className="flex min-h-11 w-full flex-wrap items-center justify-center gap-1 border-t border-line bg-panel px-2 py-0.5 sm:flex-nowrap sm:gap-2"
      >
        <button
          type="button"
          onClick={goPrev}
          disabled={regions.length === 0 || activeIndex === 0}
          className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-fg [word-break:keep-all] hover:bg-raised disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>이전 컷</span>
        </button>

        <button
          type="button"
          onClick={toggleDirection}
          aria-label={`읽기 방향 전환 (현재 ${directionLabel})`}
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-canvas px-3 text-xs font-semibold tabular-nums text-fg [word-break:keep-all] hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {counterLabel}
        </button>

        <button
          type="button"
          onClick={goNext}
          disabled={regions.length === 0 || activeIndex >= regions.length - 1}
          className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-fg [word-break:keep-all] hover:bg-raised disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span>다음 컷</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={toggleFullPage}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-fg [word-break:keep-all] hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {activeIndex < 0 ? (
            <>
              <Minimize2 size={15} aria-hidden="true" />
              <span>컷 확대</span>
            </>
          ) : (
            <>
              <Maximize2 size={15} aria-hidden="true" />
              <span>전체 쪽 보기</span>
            </>
          )}
        </button>

        {onOpenParallax ? (
          <button
            type="button"
            onClick={() => onOpenParallax(activeRegion?.panelId ?? null)}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent [word-break:keep-all] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Layers size={15} aria-hidden="true" />
            <span>2.5D 미리보기</span>
          </button>
        ) : null}

        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="리더 닫기"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X size={16} aria-hidden="true" />
          </button>
        ) : null}
      </nav>
    </section>
  );
}

export default MotionBookGuidedReader;
