import { Box, Check, Columns2, Compass, FlipHorizontal2, LayoutPanelLeft, Lock, Magnet, Maximize2, Minimize2, Palette, PanelLeft, PanelRight, PenTool, ScanEye, Settings2, Shapes, SlidersHorizontal, Unlock, Upload } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { StudioDrawingClarityPanel } from "./StudioDrawingClarityContext";
import {
  useStudioDrawingPreviewContext,
  type StudioCanvasPreviewOverlaySession,
} from "./studio-drawing-preview-context";
import { drawingCommandShortcut } from "./studio-drawing-command-shortcut";
import { resolveNextSymmetryMode, type StudioDrawingHandedness } from "./studio-drawing-ergonomics-presets";
import type { StudioDrawingErgonomicsSession } from "./StudioDrawingQuickErgonomicsBar";

const LazyStudioCanvasPreviewAndRhythmOverlay = lazyRetry(
  () =>
    import("./StudioCanvasPreviewAndRhythmOverlay").then((module) => ({
      default: module.StudioCanvasPreviewAndRhythmOverlay,
    })),
  "StudioCanvasPreviewAndRhythmOverlay",
);

export interface StudioDrawingWorkflowStagePillsProps {
  readonly activePanel: StudioDrawingClarityPanel | null | undefined;
  readonly onOpenPanel?: (panel: StudioDrawingClarityPanel, trigger: HTMLElement) => void;
  readonly blocked: boolean;
  readonly blockedReason?: string;
  readonly blockedReasonId: string;
  readonly drawingLineActive: boolean;
  readonly onActivatePen: () => void;
  readonly bg3dOpen: boolean;
  readonly onToggleBg3d: () => void;
  readonly exportMenuOpen: boolean;
  readonly onOpenExportMenu: () => void;
}

/** 웹툰 제작 5단계(콘티·컷 → 마감·출고) 바로가기 묶음. 순서는 배치가 보여 준다. */
export function StudioDrawingWorkflowStagePills({
  activePanel,
  onOpenPanel,
  blocked,
  blockedReason,
  blockedReasonId,
  drawingLineActive,
  onActivatePen,
  bg3dOpen,
  onToggleBg3d,
  exportMenuOpen,
  onOpenExportMenu,
}: StudioDrawingWorkflowStagePillsProps) {
  const bt = useBilingual("studio.drawingClarity");

  return (
    <div
      className="studio-drawing-stage-pills"
      role="group"
      data-studio-aux-control="true"
      aria-label={bt("웹툰 제작 5단계 바로가기", "5-stage webtoon workflow shortcuts")}
    >
      <button
        type="button"
        className="studio-drawing-stage-pill"
        aria-pressed={activePanel === "pages"}
        onClick={(event) => onOpenPanel?.("pages", event.currentTarget)}
      >
        <LayoutPanelLeft size={18} strokeWidth={1.75} aria-hidden="true" />
        <span>{bt("콘티·컷", "Storyboard")}</span>
      </button>
      <button
        type="button"
        className="studio-drawing-stage-pill"
        disabled={blocked}
        aria-pressed={drawingLineActive}
        aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
        data-studio-disabled-reason={blocked && blockedReason ? blockedReason : undefined}
        onClick={onActivatePen}
      >
        <PenTool size={18} strokeWidth={1.75} aria-hidden="true" />
        <span>{bt("선화·펜터치", "Line & Ink")}</span>
      </button>
      <button
        type="button"
        className="studio-drawing-stage-pill"
        aria-pressed={activePanel === "brush"}
        onClick={(event) => onOpenPanel?.("brush", event.currentTarget)}
      >
        <Palette size={18} strokeWidth={1.75} aria-hidden="true" />
        <span>{bt("채색·톤", "Color & Tone")}</span>
      </button>
      <button
        type="button"
        className="studio-drawing-stage-pill studio-drawing-stage-pill--3d"
        aria-pressed={bg3dOpen}
        onClick={onToggleBg3d}
      >
        <Box size={18} strokeWidth={1.75} aria-hidden="true" />
        <span>{bt("3D 배경", "3D Stage")}</span>
      </button>
      <button
        type="button"
        className="studio-drawing-stage-pill"
        aria-pressed={exportMenuOpen}
        onClick={onOpenExportMenu}
      >
        <Upload size={18} strokeWidth={1.75} aria-hidden="true" />
        <span>{bt("마감·출고", "Publish")}</span>
      </button>
    </div>
  );
}

export interface StudioDrawingInputHudStripProps {
  /** inline: 전체 밀도의 지금 배치. options: 간단히·집중 — `옵션` 버튼 하나만 보이고 나머지는 검색·메뉴로. */
  readonly layout?: "inline" | "options";
  /** 손에 든 도구에 그리기 옵션이 없으면(선택 도구 등) `옵션` 버튼을 숨긴다. */
  readonly showOptions?: boolean;
  readonly optionsPanelId?: string;
  readonly activeAuxCount: number;
  readonly auxCollapsed: boolean;
  readonly onToggleAuxCollapsed: (trigger: HTMLElement) => void;
  readonly zenFocus: boolean;
  readonly onToggleZenFocus: () => void;
  /** «캔버스만 보기»의 실제 키. 작가가 비워 두었으면 빈 글자다. */
  readonly zenShortcut: string;
  readonly handedness: StudioDrawingHandedness;
  readonly onToggleHandedness: () => void;
  readonly tool: string;
  readonly blocked: boolean;
  readonly hidePreviewToggle?: boolean;
  readonly previewSession?: StudioCanvasPreviewOverlaySession | null;
}

/**
 * 데스크톱 멀티 입력(마우스·펜·왼손잡이) · 보조 도구 접이식 카운터 · 캔버스만 보기 토글 · 미리보기·조명 허브.
 * 그리기 중(#studio-canvas-workspace pointerdown)에는 passive 리스너로
 * `#studio-app-shell[data-studio-stroke-active="true"]`를 자동 동기화해 플로팅 바를 부드럽게 후퇴시킨다.
 */
export function StudioDrawingInputHudStrip({
  layout = "inline",
  showOptions = true,
  optionsPanelId,
  activeAuxCount,
  auxCollapsed,
  onToggleAuxCollapsed,
  zenFocus,
  zenShortcut,
  onToggleZenFocus,
  handedness,
  onToggleHandedness,
  tool,
  blocked,
  hidePreviewToggle = false,
  previewSession,
}: StudioDrawingInputHudStripProps) {
  const bt = useBilingual("studio.drawingClarity");
  const previewCtx = useStudioDrawingPreviewContext();
  const [localPreviewOpen, setLocalPreviewOpen] = useState(false);
  const previewBtnRef = useRef<HTMLButtonElement | null>(null);
  const previewOpen = previewCtx ? previewCtx.previewOverlayOpen : localPreviewOpen;
  const togglePreview = () => {
    if (previewCtx) {
      previewCtx.togglePreviewOverlay(previewBtnRef.current);
      return;
    }
    setLocalPreviewOpen((prev) => !prev);
  };

  // 그리기 중 Breathing Auto-Recede: 캔버스 포인터 드래그 동안만 data-studio-stroke-active="true" 동기화
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    const shell = document.getElementById("studio-app-shell");
    if (!shell) return;

    const clearStrokeActive = () => {
      shell.removeAttribute("data-studio-stroke-active");
    };

    if (blocked || tool !== "draw") {
      clearStrokeActive();
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest("#studio-canvas-workspace, [data-studio-canvas-viewport]")) return;
      if (target.closest("button, input, select, textarea, [role='toolbar'], [role='menu'], [role='dialog']")) {
        return;
      }
      shell.setAttribute("data-studio-stroke-active", "true");
    };

    document.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("pointerup", clearStrokeActive, { passive: true });
    window.addEventListener("pointercancel", clearStrokeActive, { passive: true });
    window.addEventListener("blur", clearStrokeActive, { passive: true });

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", clearStrokeActive);
      window.removeEventListener("pointercancel", clearStrokeActive);
      window.removeEventListener("blur", clearStrokeActive);
      clearStrokeActive();
    };
  }, [blocked, tool]);

  // 캔버스만 보기에서 Escape로 즉시 일반 드로잉 크롬 복귀
  useEffect(() => {
    if (!zenFocus || typeof window === "undefined") return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      onToggleZenFocus();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onToggleZenFocus, zenFocus]);

  const isLeftHanded = handedness === "left";
  const inline = layout === "inline";
  const optionsLabel = bt(`옵션 · ${activeAuxCount}개 켜짐`, `Options · ${activeAuxCount} on`);

  return (
    <div
      className="studio-drawing-input-hud-strip"
      role="group"
      aria-label={bt("집중 모드 및 입력 레이아웃", "Focus mode and input layout")}
      data-studio-input-hud-strip="true"
    >
      {showOptions ? <button
        type="button"
        className="studio-drawing-ergonomics-chip"
        aria-expanded={!auxCollapsed}
        aria-controls={optionsPanelId}
        data-studio-aux-tools-toggle="true"
        data-studio-options-trigger={inline ? undefined : "popover"}
        data-studio-aux-active-count={activeAuxCount}
        onClick={(event) => onToggleAuxCollapsed(event.currentTarget)}
        // 보이는 글자를 접근 이름 맨 앞에 둔다(WCAG 2.5.3). 예전 이름은 뒤에 남겨 둔다.
        aria-label={`${optionsLabel} · ${
          auxCollapsed
            ? bt(`보조 도구 펼치기 · 활성 ${activeAuxCount}개`, `Expand auxiliary tools · ${activeAuxCount} active`)
            : bt(`보조 도구 접기 · 활성 ${activeAuxCount}개`, `Collapse auxiliary tools · ${activeAuxCount} active`)
        }`}
        data-tooltip={optionsLabel}
        data-tooltip-description={bt("손떨림 보정·필압·스냅·대칭·가이드 같은 그리기 옵션이에요.", "Stabilizer, pressure, snapping, symmetry and guides.")}
      >
        <SlidersHorizontal size={16} aria-hidden />
        <span>{optionsLabel}</span>
        {inline ? <span className="studio-drawing-aux-badge" data-studio-aux-count-badge="true" aria-hidden="true">
          {activeAuxCount}
        </span> : null}
      </button> : null}
      {inline ? <>

      <button
        type="button"
        className="studio-drawing-ergonomics-chip studio-drawing-zen-chip"
        aria-pressed={zenFocus}
        data-studio-zen-focus-toggle="true"
        onClick={onToggleZenFocus}
        aria-label={
          zenFocus
            ? bt("캔버스만 보기 끄기", "Canvas only · Turn off")
            : bt("캔버스만 보기 켜기", "Canvas only · Turn on")
        }
        data-tooltip={bt("캔버스만 보기", "Canvas only")}
        data-tooltip-shortcut={zenShortcut || undefined}
        data-tooltip-description={zenFocus ? bt("도구를 다시 보여요.", "Shows the tools again.") : bt("도구를 숨기고 원고만 크게 봐요.", "Hides the tools to show only the draft.")}
      >
        {zenFocus ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
        <span>{bt("캔버스만 보기", "Canvas only")}</span>
      </button>

      {!hidePreviewToggle ? <button
        ref={previewBtnRef}
        type="button"
        className="studio-drawing-ergonomics-chip studio-drawing-preview-hub-chip"
        aria-expanded={previewOpen}
        aria-haspopup="dialog"
        data-studio-preview-hub-toggle="true"
        data-studio-rhythm-lighting-toggle="true"
        onClick={togglePreview}
        data-tooltip={bt("미리보기·조명", "Preview·Look")}
        data-tooltip-description={bt("세로 스크롤·독자 화면·조명을 미리 봐요.", "Preview scroll, reader view and lighting.")}
      >
        <ScanEye size={16} aria-hidden />
        <span>{bt("미리보기·조명", "Preview·Look")}</span>
      </button> : null}

      <button
        type="button"
        className="studio-drawing-ergonomics-chip"
        aria-pressed={isLeftHanded}
        data-studio-handedness-toggle="true"
        data-studio-handedness={handedness}
        onClick={onToggleHandedness}
        aria-label={
          isLeftHanded
            ? bt("왼손잡이 우측 레일 켜짐 · 오른손잡이 좌측 레일로 전환", "Left-handed right rail active · Switch to right-handed")
            : bt("오른손잡이 좌측 레일 · 왼손잡이 우측 레일로 전환", "Right-handed left rail · Switch to left-handed mirror")
        }
        data-tooltip={isLeftHanded ? bt("왼손", "Left") : bt("오른손", "Right")}
        data-tooltip-description={isLeftHanded ? bt("도구를 왼쪽으로 옮겨요.", "Moves the tools to the left.") : bt("도구를 오른쪽으로 옮겨요.", "Moves the tools to the right.")}
      >
        {isLeftHanded ? <PanelRight size={16} aria-hidden /> : <PanelLeft size={16} aria-hidden />}
        <span>{isLeftHanded ? bt("왼손", "Left") : bt("오른손", "Right")}</span>
      </button>
      </> : null}
      {!previewCtx && localPreviewOpen ? (
        <Suspense fallback={null}>
          <LazyStudioCanvasPreviewAndRhythmOverlay
            open={localPreviewOpen}
            onClose={() => setLocalPreviewOpen(false)}
            session={previewSession}
            returnFocus={() => previewBtnRef.current}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

export interface StudioDrawingAuxGuideChipsProps {
  readonly session: Pick<StudioDrawingErgonomicsSession,
    | "studioOptionsBarsHandlers" | "proDrawPrefs" | "canvasFlipH" | "appSettings" | "symmetryType" | "changeStudioSymmetryType"
    | "setPerspectiveRulerActive" | "perspectiveRulerActive" | "vanishingPoints" | "showWebtoonGuides" | "setShowWebtoonGuides">;
  readonly blocked: boolean;
  readonly blockedReason?: string;
  readonly blockedReasonId: string;
  readonly quickShapeEnabled: boolean;
  readonly quickMenuSlotCount: number;
  readonly onToggleQuickShape: () => void;
  /** 누를 때마다 값이 도는 칩(대칭). `옵션` 팝오버는 분절 단추로 따로 그리므로 끈다. 기본 켬. */
  readonly cyclingChips?: boolean;
}

/** 옵션 줄의 보조 토글: 도형 스냅·크기 고정·좌우 반전·대칭·원근 스냅·브러시 랩·모바일 폭 가이드. */
export function StudioDrawingAuxGuideChips({
  session: s,
  blocked,
  blockedReason,
  blockedReasonId,
  quickShapeEnabled: activeQuickShapeEnabled,
  quickMenuSlotCount: activeQuickMenuCount,
  onToggleQuickShape: toggleQuickShape,
  cyclingChips = true,
}: StudioDrawingAuxGuideChipsProps) {
  const bt = useBilingual("studio.drawingClarity");
  const sizeLocked = Boolean(s.proDrawPrefs?.sizeLocked);
  // 팝오버의 켬/끔은 색만으로 갈리지 않게 체크 모양을 함께 그린다. 줄에 놓인 칩은 자리가 좁아 그리지 않는다.
  const mark = (on: boolean) => cyclingChips ? null : (
    <span aria-hidden="true" className="studio-drawing-option-check" data-on={on ? "true" : "false"}>{on ? <Check size={12} strokeWidth={3} /> : null}</span>
  );
  return (
    <>
  <button
    type="button"
    className="studio-drawing-ergonomics-chip"
    disabled={blocked}
    aria-pressed={activeQuickShapeEnabled}
    aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
    data-studio-disabled-reason={blocked && blockedReason ? blockedReason : undefined}
    data-studio-quickshape-snap={activeQuickShapeEnabled ? "true" : "false"}
    data-studio-quickmenu-slot-count={activeQuickMenuCount}
    data-studio-aux-control="true" data-studio-compact-icon-chip="true"
    onClick={toggleQuickShape}
    data-tooltip={bt("도형 스냅", "QuickShape")}
    data-tooltip-description={blocked ? undefined : bt("그린 뒤 잠깐 멈추면 직선·사각형·타원으로 정리해요.", "Hold after drawing to snap into a line, box or ellipse.")}
  >
    <Shapes size={17} aria-hidden />
    <span>{bt("도형 스냅", "QuickShape")}</span>
    {mark(activeQuickShapeEnabled)}
  </button>

  {s.studioOptionsBarsHandlers?.toggleSizeLock ? (
    <button
      type="button"
      className="studio-drawing-ergonomics-chip"
      aria-pressed={sizeLocked}
      data-studio-aux-control="true" data-studio-compact-icon-chip="true"
      onClick={() => s.studioOptionsBarsHandlers?.toggleSizeLock?.()}
      data-tooltip={bt("크기 고정", "Lock size")}
      data-tooltip-description={bt("브러시를 바꿔도 지금 두께를 유지해요.", "Keeps the current size when you switch brushes.")}
    >
      {sizeLocked ? <Lock size={17} aria-hidden /> : <Unlock size={17} aria-hidden />}
      <span>{bt("크기 고정", "Lock size")}</span>
    {mark(sizeLocked)}
    </button>
  ) : null}

  <button
    type="button"
    className="studio-drawing-ergonomics-chip"
    aria-pressed={Boolean(s.canvasFlipH)}
    data-studio-aux-control="true" data-studio-compact-icon-chip="true"
    onClick={() => s.studioOptionsBarsHandlers?.toggleCanvasFlip?.()}
    data-tooltip={bt("좌우 반전", "Flip view")}
    data-tooltip-shortcut={drawingCommandShortcut(s.appSettings, "flip-canvas", "").display}
    data-tooltip-description={bt("데생 균형을 보려고 화면만 뒤집어요.", "Flips only the view to check balance.")}
  >
    <FlipHorizontal2 size={17} aria-hidden />
    <span>{bt("좌우 반전", "Flip view")}</span>
    {mark(Boolean(s.canvasFlipH))}
  </button>

  {cyclingChips ? <button
    type="button"
    className="studio-drawing-ergonomics-chip"
    aria-pressed={
      typeof s.symmetryType === "string" &&
      s.symmetryType !== "off" &&
      s.symmetryType !== "none"
    }
    data-studio-aux-control="true" data-studio-compact-icon-chip="true"
    onClick={() => {
      s.changeStudioSymmetryType?.(resolveNextSymmetryMode(s.symmetryType));
    }}
    data-tooltip={bt("대칭", "Symmetry")}
    data-tooltip-description={bt("누를 때마다 끔·좌우·상하·방사·만화경·실크로 바뀌어요.", "Each press steps Off, Left–right, Top–bottom, Radial, Kaleidoscope, Silk.")}
  >
    <Columns2 size={17} aria-hidden />
    <span>{bt("대칭", "Symmetry")}</span>
  </button> : null}

  {s.setPerspectiveRulerActive ? (
    <button
      type="button"
      className="studio-drawing-ergonomics-chip"
      disabled={blocked}
      aria-pressed={Boolean(s.perspectiveRulerActive)}
      aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
      data-studio-disabled-reason={blocked && blockedReason ? blockedReason : undefined}
      data-studio-perspective-snap-quick-toggle="true"
      data-studio-aux-control="true" data-studio-compact-icon-chip="true"
      onClick={() => s.setPerspectiveRulerActive?.((active) => !active)}
      data-tooltip={bt("원근 스냅", "Perspective snap")}
      data-tooltip-description={blocked ? undefined : bt("원근 안내선에 맞춰 그려요.", "Draws along the perspective guides.")}
    >
      <Magnet size={17} aria-hidden />
      <span>
        {s.perspectiveRulerActive
          ? `${bt("원근 스냅", "Perspective snap")} ${(s.vanishingPoints?.length ?? 0) > 0 ? bt(`${s.vanishingPoints?.length}점`, `${s.vanishingPoints?.length} pts`) : bt("켜짐", "On")}`
          : bt("원근 스냅", "Perspective snap")}
      </span>
      {mark(Boolean(s.perspectiveRulerActive))}
    </button>
  ) : null}

  <button
    type="button"
    className="studio-drawing-ergonomics-chip"
    data-studio-aux-control="true" data-studio-compact-icon-chip="true"
    onClick={(event) => s.studioOptionsBarsHandlers?.openBrushStudio?.(event.currentTarget)}
    data-tooltip={bt("브러시 랩", "Brush Lab")}
    data-tooltip-description={bt("브러시 세부 설정을 열어요.", "Opens detailed brush settings.")}
  >
    <Settings2 size={17} strokeWidth={1.75} aria-hidden />
    <span>{bt("브러시 랩", "Brush Lab")}</span>
  </button>

  <button
    type="button"
    className="studio-drawing-ergonomics-chip"
    aria-pressed={s.showWebtoonGuides}
    data-studio-aux-control="true" data-studio-compact-icon-chip="true"
    onClick={() => s.setShowWebtoonGuides((visible) => !visible)}
    data-tooltip={bt("모바일 폭 가이드", "Mobile width guide")}
    data-tooltip-description={bt("휴대폰에서 읽히는 폭(690·720px) 안내선을 보여요.", "Shows phone reading widths (690·720px).")}
  >
    <Compass size={17} aria-hidden />
    <span>{bt("모바일 폭 가이드", "Mobile width guide")}</span>
    {mark(s.showWebtoonGuides)}
  </button>
    </>
  );
}
