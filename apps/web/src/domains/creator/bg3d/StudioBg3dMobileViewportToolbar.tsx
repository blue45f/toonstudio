import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_3D_ACTION_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioBg3dMobileViewportToolbarProps {
  readonly transformMode: "translate" | "rotate" | "scale";
  readonly transformSpace: "local" | "world";
  readonly lineArtPreview: boolean;
  readonly snapEnabled: boolean;
  readonly compositionGuideActive: boolean;
  readonly isQuadView: boolean;
  readonly controlsDisabled: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly groundDisabledReason: string | null;
  readonly focusDisabledReason: string | null;
  readonly onSelectTransformMode: (mode: "translate" | "rotate" | "scale") => void;
  readonly onToggleTransformSpace: () => void;
  readonly onResetCamera: () => void;
  readonly onToggleLineArtPreview: () => void;
  readonly onGroundSelected: () => void;
  readonly onFocusSelected: () => void;
  readonly onToggleSnap: () => void;
  readonly onCycleCompositionGuide: () => void;
  readonly onToggleQuadView: () => void;
}

const MODE_OPTIONS: readonly { readonly id: "translate" | "rotate" | "scale"; readonly label: string }[] = [
  { id: "translate", label: "이동" },
  { id: "rotate", label: "회전" },
  { id: "scale", label: "크기" },
];

/**
 * 640px 미만 모바일 뷰포트 전용 캔버스 외부 1행 컴팩트 툴바 + 장면 이력을 포함한 최대 8개 보조 도구.
 */
export function StudioBg3dMobileViewportToolbar({
  transformMode,
  transformSpace,
  lineArtPreview,
  snapEnabled,
  compositionGuideActive,
  isQuadView,
  controlsDisabled,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  groundDisabledReason,
  focusDisabledReason,
  onSelectTransformMode,
  onToggleTransformSpace,
  onResetCamera,
  onToggleLineArtPreview,
  onGroundSelected,
  onFocusSelected,
  onToggleSnap,
  onCycleCompositionGuide,
  onToggleQuadView,
}: StudioBg3dMobileViewportToolbarProps) {
  const bt = useBilingual("StudioBg3dMobileViewportToolbar");
  const [moreOpen, setMoreOpen] = useState(false);
  const popoverId = useId();
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => {
    setMoreOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);
  const run = (action: () => void) => () => {
    action();
    close();
  };

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const popover = popoverRef.current;
    if (!moreOpen || !anchor || !popover) return;
    const workspace = anchor.closest("[data-bg3d-professional-workspace]");
    const pane = anchor.closest("[data-bg3d-professional-viewport]");
    const frame = anchor.closest('[data-mobile-scene-pin="true"]')?.querySelector("[data-bg3d-viewport-frame]");
    const screen = window.visualViewport;
    // 고정 장면에서는 뷰포트가 display: contents가 되어 바깥 작업 영역만 메뉴를 자른다.
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const outer = workspace?.getBoundingClientRect();
      const inner = pane?.getBoundingClientRect();
      const top = Math.max(screen?.offsetTop ?? 0, outer?.top ?? 0, inner?.height ? inner.top : 0);
      const bottom = Math.min(screen ? screen.offsetTop + screen.height : window.innerHeight,
        outer?.height ? outer.bottom : Infinity, inner?.height ? inner.bottom : Infinity);
      // 메뉴는 장면 위에 열리지만, 여는 버튼까지 장면 뒤로 넘어가면 스크롤을 따라가지 않는다.
      const covered = Math.max(top, frame?.getBoundingClientRect().bottom ?? 0);
      if (rect.height ? rect.bottom <= covered || rect.top >= bottom : getComputedStyle(anchor).display === "none") {
        setMoreOpen(false);
        return;
      }
      const above = rect.top - top - 8;
      const below = bottom - rect.bottom - 8;
      const flip = above < popover.scrollHeight + 2 && below > above;
      popover.dataset.side = flip ? "below" : "above";
      popover.style.maxHeight = `${Math.max(0, Math.floor(flip ? below : above))}px`;
    };
    position();
    const first = popover.querySelector<HTMLButtonElement>("button:enabled");
    (first ?? popover).focus({ preventScroll: true });
    if (first && first.offsetTop + first.offsetHeight > popover.clientHeight) popover.scrollTop = first.offsetTop;
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const closeOutside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && (popover.contains(target) || triggerRef.current?.contains(target))) return;
      setMoreOpen(false);
    };
    document.addEventListener("keydown", onKeyDownCapture, true);
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("focusin", closeOutside, true);
    workspace?.addEventListener("scroll", position);
    window.addEventListener("resize", position);
    screen?.addEventListener("resize", position);
    screen?.addEventListener("scroll", position);
    return () => {
      document.removeEventListener("keydown", onKeyDownCapture, true);
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside, true);
      workspace?.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
      screen?.removeEventListener("resize", position);
      screen?.removeEventListener("scroll", position);
    };
  }, [moreOpen, close]);

  const btnBase =
    "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-card px-2.5 max-[360px]:px-1 text-xs font-semibold text-fg-2 [word-break:keep-all] transition-colors duration-150 hover:border-accent/60 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

  return (
    <div
      ref={anchorRef}
      role="toolbar"
      aria-label="모바일 3D 뷰포트 도구"
      data-testid="bg3d-mobile-viewport-toolbar"
      className="relative mx-2 mb-2 flex shrink-0 items-center justify-between gap-1 rounded-xl border border-line bg-panel p-1 shadow-sm max-[360px]:mx-0 sm:hidden"
    >
      <div className="flex min-w-0 items-center gap-1" role="group" aria-label="변형 도구">
        {MODE_OPTIONS.map((option) => {
          const active = transformMode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              disabled={controlsDisabled}
              onClick={() => onSelectTransformMode(option.id)}
              className={cn(
                btnBase,
                "px-2",
                active && "border-accent bg-accent text-on-accent hover:text-on-accent",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label="시점 초기화"
          disabled={controlsDisabled}
          onClick={onResetCamera}
          className={cn(btnBase, "px-2")}
        >
          초기화
        </button>
        <button
          type="button"
          aria-label={STUDIO_3D_ACTION_LABELS.extractLineTone}
          aria-pressed={lineArtPreview}
          disabled={controlsDisabled}
          onClick={onToggleLineArtPreview}
          className={cn(
            btnBase,
            "px-2",
            lineArtPreview && "border-accent bg-accent text-on-accent hover:text-on-accent",
          )}
        >
          선화
        </button>
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? popoverId : undefined}
          data-studio-escape-scope={moreOpen || undefined}
          aria-label="뷰포트 추가 도구"
          data-testid="bg3d-mobile-viewport-more-btn"
          disabled={controlsDisabled}
          onClick={moreOpen ? close : () => setMoreOpen(true)}
          className={cn(
            btnBase,
            "px-2",
            moreOpen && "border-accent bg-accent-soft text-accent",
          )}
        >
          더보기
        </button>
      </div>

      {moreOpen ? (
        <div
          ref={popoverRef}
          id={popoverId}
          tabIndex={-1}
          role="group"
          aria-label="모바일 3D 뷰포트 추가 도구"
          data-studio-escape-scope="true"
          data-studio-shortcut-boundary="true"
          data-testid="bg3d-mobile-viewport-more-popover"
          className="absolute right-0 z-[48] grid w-[min(90vw,18rem)] max-w-full grid-cols-2 gap-1.5 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel p-2 shadow-xl focus:outline-none data-[side=above]:bottom-[calc(100%+6px)] data-[side=below]:top-[calc(100%+6px)]"
        >
          {[
            { id: "undo", label: bt("장면 실행 취소", "Undo scene change"), available: canUndo, run: onUndo },
            { id: "redo", label: bt("장면 다시 실행", "Redo scene change"), available: canRedo, run: onRedo },
          ].map((action) => (
            <button
              key={action.id}
              type="button"
              aria-label={action.label}
              data-testid={`bg3d-mobile-scene-${action.id}`}
              disabled={controlsDisabled || !action.available}
              className={btnBase}
              onClick={run(action.run)}
            >
              {action.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={transformSpace === "local"}
            disabled={controlsDisabled}
            onClick={run(onToggleTransformSpace)}
            className={cn(btnBase, transformSpace === "local" && "border-accent bg-accent-soft text-accent")}
          >
            {transformSpace === "local" ? STUDIO_3D_ACTION_LABELS.objectAxis : STUDIO_3D_ACTION_LABELS.worldAxis}
          </button>
          <button
            type="button"
            disabled={controlsDisabled || Boolean(groundDisabledReason)}
            onClick={run(onGroundSelected)}
            className={btnBase}
          >
            {STUDIO_3D_ACTION_LABELS.groundToFloor}
          </button>
          <button
            type="button"
            disabled={controlsDisabled || Boolean(focusDisabledReason)}
            onClick={run(onFocusSelected)}
            className={btnBase}
          >
            선택 맞춤
          </button>
          <button
            type="button"
            aria-pressed={snapEnabled}
            disabled={controlsDisabled}
            onClick={run(onToggleSnap)}
            className={cn(btnBase, snapEnabled && "border-accent bg-accent-soft text-accent")}
          >
            스냅 {snapEnabled ? "켜짐" : "꺼짐"}
          </button>
          <button
            type="button"
            aria-pressed={compositionGuideActive}
            disabled={controlsDisabled}
            onClick={run(onCycleCompositionGuide)}
            className={cn(btnBase, compositionGuideActive && "border-accent bg-accent-soft text-accent")}
          >
            구도 가이드
          </button>
          <button
            type="button"
            aria-pressed={isQuadView}
            disabled={controlsDisabled}
            onClick={run(onToggleQuadView)}
            className={cn(btnBase, isQuadView && "border-accent bg-accent-soft text-accent")}
          >
            4분할 뷰
          </button>
        </div>
      ) : null}
    </div>
  );
}
