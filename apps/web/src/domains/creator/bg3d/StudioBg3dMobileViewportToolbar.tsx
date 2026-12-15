import { useEffect, useRef, useState } from "react";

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
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    popoverRef.current?.focus();
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setMoreOpen(false);
      triggerRef.current?.focus();
    };
    const onPointerDownCapture = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && anchorRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    document.addEventListener("keydown", onKeyDownCapture, true);
    document.addEventListener("pointerdown", onPointerDownCapture, true);
    return () => {
      document.removeEventListener("keydown", onKeyDownCapture, true);
      document.removeEventListener("pointerdown", onPointerDownCapture, true);
    };
  }, [moreOpen]);

  const btnBase =
    "inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 [word-break:keep-all] transition-colors duration-150 hover:border-accent/60 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

  return (
    <div
      ref={anchorRef}
      role="toolbar"
      aria-label="모바일 3D 뷰포트 도구"
      data-testid="bg3d-mobile-viewport-toolbar"
      className="relative mx-2 mb-2 flex shrink-0 items-center justify-between gap-1 rounded-xl border border-line bg-panel p-1 shadow-sm sm:hidden"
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
          aria-label="뷰포트 추가 도구"
          data-testid="bg3d-mobile-viewport-more-btn"
          disabled={controlsDisabled}
          onClick={() => setMoreOpen((prev) => !prev)}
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
          tabIndex={-1}
          role="group"
          aria-label="모바일 3D 뷰포트 추가 도구"
          data-studio-escape-scope="true"
          data-testid="bg3d-mobile-viewport-more-popover"
          className="absolute right-0 bottom-[calc(100%+0.4rem)] z-40 grid w-[min(90vw,18rem)] grid-cols-2 gap-1.5 rounded-2xl border border-line bg-panel p-2 shadow-xl focus:outline-none"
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
              className={cn(btnBase, "min-w-11")}
              onClick={() => {
                action.run();
                setMoreOpen(false);
                triggerRef.current?.focus();
              }}
            >
              {action.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={transformSpace === "local"}
            disabled={controlsDisabled}
            onClick={() => {
              onToggleTransformSpace();
              setMoreOpen(false);
            }}
            className={cn(btnBase, transformSpace === "local" && "border-accent bg-accent-soft text-accent")}
          >
            {transformSpace === "local" ? STUDIO_3D_ACTION_LABELS.objectAxis : STUDIO_3D_ACTION_LABELS.worldAxis}
          </button>
          <button
            type="button"
            disabled={controlsDisabled || Boolean(groundDisabledReason)}
            onClick={() => {
              onGroundSelected();
              setMoreOpen(false);
            }}
            className={btnBase}
          >
            {STUDIO_3D_ACTION_LABELS.groundToFloor}
          </button>
          <button
            type="button"
            disabled={controlsDisabled || Boolean(focusDisabledReason)}
            onClick={() => {
              onFocusSelected();
              setMoreOpen(false);
            }}
            className={btnBase}
          >
            선택 맞춤
          </button>
          <button
            type="button"
            aria-pressed={snapEnabled}
            disabled={controlsDisabled}
            onClick={() => {
              onToggleSnap();
              setMoreOpen(false);
            }}
            className={cn(btnBase, snapEnabled && "border-accent bg-accent-soft text-accent")}
          >
            스냅 {snapEnabled ? "켜짐" : "꺼짐"}
          </button>
          <button
            type="button"
            aria-pressed={compositionGuideActive}
            disabled={controlsDisabled}
            onClick={() => {
              onCycleCompositionGuide();
              setMoreOpen(false);
            }}
            className={cn(btnBase, compositionGuideActive && "border-accent bg-accent-soft text-accent")}
          >
            구도 가이드
          </button>
          <button
            type="button"
            aria-pressed={isQuadView}
            disabled={controlsDisabled}
            onClick={() => {
              onToggleQuadView();
              setMoreOpen(false);
            }}
            className={cn(btnBase, isQuadView && "border-accent bg-accent-soft text-accent")}
          >
            4분할 뷰
          </button>
        </div>
      ) : null}
    </div>
  );
}
