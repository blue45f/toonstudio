/**
 * 드로잉 에디터 내 통합 미리보기 · 실시간 내비게이터 · 8px 모바일 독자 리듬 · 비파괴 조명 DNA 오버레이.
 *
 * `lazyRetry` 지연 경계 뒤에 마운트되므로 초기 진입 그래프에 부담을 주지 않으며,
 * 원본 픽셀 배열을 변경하지 않고 에디터 핸들러(`openScrollPreview`, `openReaderPreview` 등)를 직접 호출한다.
 */

import {
  BookOpenText,
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  FlipHorizontal2,
  LayoutGrid,
  Maximize2,
  ScanEye,
  Smartphone,
  SunMedium,
  Video,
  X,
  ZoomIn,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";
import { cn } from "@/shared/lib/utils";

import { StudioToolArtwork } from "../studio-tool-art/StudioToolArtwork";
import {
  LIGHTING_DNA_LOOKBOOK_PRESETS,
  buildLightingDnaCssAndShaderUniforms,
  getLightingDnaPreset,
  type LightingDnaPresetId,
} from "../toolchain/studio-lighting-dna-lookbook";
import {
  analyzeMobileReaderRhythm,
  type ReaderRhythmCutInput,
  type ReaderRhythmStatus,
} from "../toolchain/studio-reader-rhythm-analyzer";
import type { StudioCanvasPreviewOverlaySession } from "./studio-drawing-preview-context";
import {
  resolveStudioIntentContextPresets,
  type IntentContextPreset,
} from "./studio-intent-context-presets";

export interface StudioCanvasPreviewAndRhythmOverlayProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly session?: StudioCanvasPreviewOverlaySession | null;
  readonly activeLightingPresetId?: LightingDnaPresetId | null;
  readonly onChangeLightingPreset?: (next: LightingDnaPresetId | null) => void;
  readonly returnFocus?: () => HTMLElement | null;
}

const CHIP_BTN =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg [word-break:keep-all] transition-[background-color,border-color,color] duration-150 hover:border-accent/60 hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function ecgBarColorClass(status: ReaderRhythmStatus): string {
  if (status === "balanced") return "bg-good";
  if (status === "too-sparse") return "bg-cool";
  if (status === "crowded") return "bg-warn";
  return "bg-bad";
}

function buildRhythmCutsFromSession(
  session: StudioCanvasPreviewOverlaySession | null | undefined,
): readonly ReaderRhythmCutInput[] {
  const pages = session?.pages;
  if (pages && pages.length > 0) {
    return pages.map((page, index) => {
      const textChars = page.elements.reduce((acc, el) => {
        if ("text" in el && typeof el.text === "string") {
          return acc + el.text.trim().length;
        }
        return acc;
      }, 0);
      const bubbleCount = page.elements.filter((el) => el.type === "bubble" || el.type === "text").length;
      return {
        id: page.id || `page-${index + 1}`,
        cutNumber: index + 1,
        title: page.name?.trim() || `${index + 1}페이지`,
        heightPx: Math.max(240, page.canvasH || 960),
        blankSpaceAfterPx: index === pages.length - 1 ? 140 : 120,
        dialogueText: textChars > 0 ? "가".repeat(textChars) : "",
        speechBubbleCount: bubbleCount,
        visualDensity: Math.min(1, 0.25 + page.elements.length * 0.08),
      };
    });
  }
  return [
    { id: "sample-1", cutNumber: 1, title: "1컷", heightPx: 520, blankSpaceAfterPx: 140, dialogueText: "장면 도입 대사", speechBubbleCount: 1, visualDensity: 0.45 },
    { id: "sample-2", cutNumber: 2, title: "2컷", heightPx: 440, blankSpaceAfterPx: 120, dialogueText: "인물 클로즈업", speechBubbleCount: 1, visualDensity: 0.65 },
    { id: "sample-3", cutNumber: 3, title: "3컷", heightPx: 560, blankSpaceAfterPx: 160, dialogueText: "", speechBubbleCount: 0, visualDensity: 0.5 },
  ];
}

export function StudioCanvasPreviewAndRhythmOverlay({
  open,
  onClose,
  session,
  activeLightingPresetId: controlledPresetId,
  onChangeLightingPreset,
  returnFocus,
}: StudioCanvasPreviewAndRhythmOverlayProps): ReactElement | null {
  const bt = useBilingual("StudioCanvasPreviewAndRhythmOverlay");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [localPresetId, setLocalPresetId] = useState<LightingDnaPresetId | null>(null);
  const activePresetId = controlledPresetId !== undefined ? controlledPresetId : localPresetId;

  const setPreset = (next: LightingDnaPresetId | null) => {
    setLocalPresetId(next);
    onChangeLightingPreset?.(next);
  };

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    closeBtnRef.current?.focus({ preventScroll: true });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || isImeKeyboardEvent(event)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      returnFocus?.()?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [open, onClose, returnFocus]);

  // 비파괴 조명 DNA 미리보기 속성을 캔버스 작업영역에 CSS 커스텀 속성으로만 연결한다.
  const activeShader = useMemo(() => {
    if (!activePresetId) return null;
    return buildLightingDnaCssAndShaderUniforms(getLightingDnaPreset(activePresetId));
  }, [activePresetId]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const workspace = document.getElementById("studio-canvas-workspace");
    if (!workspace) return;
    if (activePresetId && activeShader) {
      workspace.setAttribute("data-studio-lighting-dna", activePresetId);
      workspace.style.setProperty("--studio-lighting-dna-filter", activeShader.cssFilter);
    } else {
      workspace.removeAttribute("data-studio-lighting-dna");
      workspace.style.removeProperty("--studio-lighting-dna-filter");
    }
  }, [activePresetId, activeShader]);

  const rhythm = useMemo(() => {
    const cuts = buildRhythmCutsFromSession(session);
    return analyzeMobileReaderRhythm(cuts, 390, 844);
  }, [session]);

  const contextPresets = useMemo(
    () =>
      resolveStudioIntentContextPresets({
        tool: session?.tool,
        drawMode: session?.drawMode,
        bg3dOpen: session?.bg3dOpen,
        menu: session?.menu,
      }),
    [session?.bg3dOpen, session?.drawMode, session?.menu, session?.tool],
  );

  if (!open) return null;

  const handlers = session?.studioMenubarContentHandlers;
  const pageIndex = Math.max(0, session?.activePageIndex ?? 0);
  const totalPages = Math.max(1, session?.pages?.length ?? 1);
  const activePage = session?.pages?.[pageIndex];
  const activeElements = activePage?.elements ?? session?.elements ?? [];
  const rawScale = session?.effScale ?? session?.zoom ?? 1;
  const zoomPercent = Math.max(1, Math.round((Number.isFinite(rawScale) ? rawScale : 1) * 100));

  const runZoomFit = () => {
    if (handlers?.zoomToFit) handlers.zoomToFit();
    else if (session?.studioToolBeltContentHandlers?.fitCanvasToWidth) {
      session.studioToolBeltContentHandlers.fitCanvasToWidth();
    } else session?.setZoom?.(0.85);
  };

  const runZoom100 = () => {
    if (session?.studioToolBeltContentHandlers?.setActualPixelView) {
      session.studioToolBeltContentHandlers.setActualPixelView();
    } else session?.setZoom?.(1);
  };

  const runFlipX = () => {
    if (session?.studioOptionsBarsHandlers?.flipCanvasHorizontal) {
      session.studioOptionsBarsHandlers.flipCanvasHorizontal();
    } else session?.toggleCanvasFlipX?.();
  };

  const runIntentPreset = (preset: IntentContextPreset) => {
    if (preset.kind === "scroll-preview") {
      handlers?.openScrollPreview?.();
      onClose();
    } else if (preset.kind === "reader-preview") {
      handlers?.openReaderPreview?.();
      onClose();
    } else if (preset.kind === "storyboard-grid") {
      handlers?.openStoryboardGrid?.();
      onClose();
    } else if (preset.kind === "continuity-check") {
      handlers?.openContinuityCheck?.();
      onClose();
    } else if (preset.kind === "timelapse") {
      handlers?.openTimelapse?.();
      onClose();
    } else if (preset.kind === "flip-canvas") {
      runFlipX();
    } else if (preset.kind === "zoom-100") {
      runZoom100();
    }
  };

  const previewLaunchers = [
    {
      id: "scroll",
      label: bt("세로 스크롤 미리보기", "Vertical scroll preview"),
      icon: Smartphone,
      art: "frame" as const,
      run: handlers?.openScrollPreview,
    },
    {
      id: "reader",
      label: bt("독자 뷰 미리보기", "Mobile reader preview"),
      icon: BookOpenText,
      art: "storyboard" as const,
      run: handlers?.openReaderPreview,
    },
    {
      id: "storyboard",
      label: bt("스토리보드 그리드", "Storyboard grid"),
      icon: LayoutGrid,
      art: "storyboard" as const,
      run: handlers?.openStoryboardGrid,
    },
    {
      id: "continuity",
      label: bt("마감·품질 검사", "Continuity QA"),
      icon: CheckCircle2,
      art: "search" as const,
      run: handlers?.openContinuityCheck,
    },
    {
      id: "timelapse",
      label: bt("타임랩스", "Timelapse"),
      icon: Video,
      art: "animation" as const,
      run: handlers?.openTimelapse,
    },
  ] as const;

  const panelContent = (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="false"
      aria-label={bt("캔버스 미리보기·조명·독자 리듬 허브", "Canvas preview, lighting & reader rhythm hub")}
      data-testid="studio-canvas-preview-rhythm-overlay"
      data-studio-shortcut-boundary="true"
      className="studio-preview-rhythm-overlay fixed z-[62] flex max-h-[calc(100dvh-7.5rem-env(safe-area-inset-bottom))] w-[min(25rem,calc(100vw-1rem))] flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl border border-line-strong p-3.5 text-xs text-fg [word-break:keep-all] shadow-xl"
    >
      <header className="flex items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <ScanEye className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <h2 className="truncate text-sm font-semibold text-fg">
            {bt("미리보기 · 조명 · 독자 리듬", "Previews · Lighting · Rhythm")}
          </h2>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={() => {
            onClose();
            returnFocus?.()?.focus({ preventScroll: true });
          }}
          aria-label={bt("미리보기 허브 닫기", "Close preview hub")}
          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg border border-line bg-card text-fg-2 hover:border-accent/60 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      {/* 1. 원클릭 웹툰 5대 미리보기 런처 */}
      <section aria-label={bt("웹툰 5대 미리보기", "5 webtoon preview launchers")} className="space-y-1.5">
        <p className="font-semibold text-fg-2">{bt("원클릭 웹툰 5대 미리보기", "One-click comic previews")}</p>
        <div data-testid="studio-preview-five-launchers" className="grid grid-cols-2 gap-1.5">
          {previewLaunchers.map((item) => {
            const Icon = item.icon;
            const available = typeof item.run === "function";
            return (
              <button
                key={item.id}
                type="button"
                data-studio-preview-launcher={item.id}
                disabled={!available}
                onClick={() => {
                  item.run?.();
                  onClose();
                }}
                title={available ? item.label : bt("이 화면에서는 사용할 수 없어요", "Unavailable in this view")}
                className={cn(CHIP_BTN, "justify-start px-2.5")}
              >
                <StudioToolArtwork tool={item.art} className="[--studio-tool-art-size:18px]" />
                <Icon className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
          {typeof handlers?.toggleAnimationTimeline === "function" ? (
            <button
              type="button"
              data-studio-preview-launcher="timeline"
              onClick={() => {
                handlers.toggleAnimationTimeline?.();
                onClose();
              }}
              className={cn(CHIP_BTN, "justify-start px-2.5")}
            >
              <Clapperboard className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span className="truncate">{bt("애니메이션 타임라인", "Timeline")}</span>
            </button>
          ) : null}
        </div>
      </section>

      {/* 2. 실시간 캔버스 내비게이터 + 100% 루페 + 좌우 반전 + 우측 8px 모바일 독자 리듬 ECG 스트립 */}
      <section aria-label={bt("실시간 내비게이터 및 모바일 독자 리듬", "Live canvas navigator and reader rhythm")} className="space-y-2 rounded-xl border border-line bg-panel/75 p-2.5">
        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
          <span className="font-semibold text-fg">
            {bt("페이지", "Page")} {pageIndex + 1} / {totalPages}
          </span>
          <span className="rounded-md border border-line bg-card px-2 py-0.5 font-semibold text-accent">
            {zoomPercent}%
          </span>
        </div>

        <div className="flex items-stretch gap-2">
          {/* 라이브 캔버스 미니어처 프레임 */}
          <div
            data-testid="studio-live-mini-navigator"
            className="relative flex min-h-24 flex-1 items-center justify-center overflow-hidden rounded-lg border border-line bg-canvas p-2"
          >
            <div
              className="relative flex h-20 w-24 items-center justify-center rounded border border-line-strong bg-card"
              style={{
                transform: session?.canvasFlipH ? "scaleX(-1)" : undefined,
                filter: activeShader?.cssFilter,
              }}
            >
              <span className="text-xs font-medium text-fg-3 tabular-nums">
                {activeElements.length > 0
                  ? bt(`요소 ${activeElements.length}개`, `${activeElements.length} items`)
                  : bt("빈 캔버스", "Blank page")}
              </span>
            </div>
            {activePresetId ? (
              <span className="absolute bottom-1 left-1 rounded border border-line bg-panel/90 px-1.5 py-0.5 text-xs font-medium text-fg-2">
                {getLightingDnaPreset(activePresetId).nameKo}
              </span>
            ) : null}
          </div>

          {/* 우측 8px 모바일 독자 리듬(390×844) 심전도 스트립 */}
          <div
            data-studio-rhythm-ecg-strip="true"
            aria-label={bt(`390×844 독자 리듬 ${rhythm.overallScore}점`, `390×844 reader rhythm score ${rhythm.overallScore}`)}
            className="flex w-2 shrink-0 flex-col justify-between gap-0.5 rounded-full border border-line bg-card p-0.5"
            title={bt(`모바일 독자 리듬 ${rhythm.overallScore}점 · 절단선 주의 ${rhythm.seamRiskCount}건`, `Reader rhythm ${rhythm.overallScore} · ${rhythm.seamRiskCount} seam alerts`)}
          >
            {rhythm.points.slice(0, 8).map((point) => (
              <span
                key={point.cutId}
                className={cn("w-full flex-1 rounded-full", ecgBarColorClass(point.status))}
                style={{ opacity: Math.max(0.45, point.pacingAmplitude / 100) }}
              />
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button type="button" data-testid="studio-preview-zoom-fit" onClick={runZoomFit} className={cn(CHIP_BTN, "flex-1 px-2")}>
            <Maximize2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{bt("화면 맞춤", "Fit")}</span>
          </button>
          <button type="button" data-testid="studio-preview-zoom-100" onClick={runZoom100} className={cn(CHIP_BTN, "flex-1 px-2")}>
            <ZoomIn className="size-3.5 shrink-0" aria-hidden="true" />
            <span>100%</span>
          </button>
          <button
            type="button"
            data-testid="studio-preview-flip-x"
            aria-pressed={Boolean(session?.canvasFlipH)}
            onClick={runFlipX}
            className={cn(CHIP_BTN, "flex-1 px-2", session?.canvasFlipH && "border-accent bg-accent-soft text-accent")}
          >
            <FlipHorizontal2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{bt("좌우 반전", "Flip")}</span>
          </button>
        </div>
      </section>

      {/* 3. 비파괴 조명 DNA 룩북 5종 live switcher */}
      <section aria-label={bt("비파괴 조명 DNA 룩북", "Non-destructive lighting DNA lookbook")} className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-semibold text-fg-2">
            <SunMedium className="size-3.5 text-accent" aria-hidden="true" />
            {bt("비파괴 조명 DNA 룩북", "Non-destructive Lighting DNA")}
          </span>
          <span className="rounded border border-line bg-panel px-1.5 py-0.5 text-xs text-fg-3">
            {bt("원본 유지", "Non-destructive")}
          </span>
        </div>
        <div data-testid="studio-preview-lighting-switcher" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-pressed={activePresetId === null}
            onClick={() => setPreset(null)}
            className={cn(
              "min-h-11 min-w-11 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold",
              activePresetId === null ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:text-fg",
            )}
          >
            {bt("원본", "Original")}
          </button>
          {LIGHTING_DNA_LOOKBOOK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-studio-lighting-preset={preset.id}
              aria-pressed={activePresetId === preset.id}
              onClick={() => setPreset(activePresetId === preset.id ? null : preset.id)}
              className={cn(
                "min-h-11 min-w-11 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold",
                activePresetId === preset.id ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:text-fg",
              )}
            >
              {preset.nameKo}
            </button>
          ))}
        </div>
      </section>

      {/* 4. 의도 예측 Context 칩 + /studio/toolchain?tab=visual-qa-lighting-rhythm 링크 */}
      <section aria-label={bt("작업 맥락 빠른 실행", "Context-aware quick actions")} className="space-y-1.5 border-t border-line pt-2.5">
        <div className="flex flex-wrap gap-1.5">
          {contextPresets.slice(0, 4).map((preset) =>
            preset.href ? (
              <a
                key={preset.id}
                href={preset.href}
                className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-accent hover:border-accent"
              >
                <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{bt(preset.labelKo, preset.labelEn)}</span>
              </a>
            ) : (
              <button
                key={preset.id}
                type="button"
                onClick={() => runIntentPreset(preset)}
                className={cn(CHIP_BTN, "px-2.5 py-1")}
              >
                {bt(preset.labelKo, preset.labelEn)}
              </button>
            ),
          )}
        </div>
        <a
          href="/studio/toolchain?tab=visual-qa-lighting-rhythm"
          data-testid="studio-preview-toolchain-link"
          className="inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent-soft/65 px-3 py-2 text-xs font-semibold text-fg hover:border-accent"
        >
          <span>{bt("7대 비교 검수·조명 DNA·60컷 노선도 열기", "Open 7-axis Visual QA · Lighting · Radar")}</span>
          <ExternalLink className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
        </a>
      </section>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(panelContent, document.body)
    : panelContent;
}
