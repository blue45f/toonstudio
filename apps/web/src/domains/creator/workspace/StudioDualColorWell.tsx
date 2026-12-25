import { useState } from "react";

import { ArrowLeftRight, Eraser, Palette, Pipette } from "lucide-react";

import { useStudioColorWorkspace } from "../color/StudioColorWorkspaceContext";
import { useStudioSharedColorHistory } from "../color/useStudioSharedColorHistory";
import { LazyStudioColorPopover } from "./StudioLazyColorPopover";
import { StudioTransparentColorToggle } from "./StudioTransparentColorToggle";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { studioToolHintFromLabel } from "../studio-tool-hints";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";

import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/* eslint-disable react-refresh/only-export-components -- shared typed hints are tested with their controls */
export const STUDIO_DUAL_COLOR_WELL_HINTS = {
  primary: studioToolHintFromLabel("주 색", "펜, 도형, 채우기에 쓸 주 색을 고쳐요.", undefined, "color-palette", "primary-color"),
  secondary: studioToolHintFromLabel("보조 색", "주 색과 맞바꿀 보조 색을 같은 색상 편집기에서 골라요.", undefined, "color-palette", "secondary-color"),
  swap: studioToolHintFromLabel("주·보조 색 교체", "두 색의 역할을 한 번에 맞바꿔요.", "X", "color-palette", "swap-colors"),
  transparent: studioToolHintFromLabel("지우개로 전환", "마지막으로 쓴 지우개로 바꿔요. 지금 브러시로 투명색을 칠하는 기능과는 달라요.", "E", "color-palette"),
} as const;
const HINTS_EN = {
  swap: ["Swap the two colors", "Switches the main and second colors in one step."],
  transparent: ["Switch to the eraser", "Goes to the eraser you used last. This isn't the same as painting with transparency in the current brush."],
} as const;

const TOOLBAR_RECENT_COLOR_LIMIT = 12;
const PINNED_RECENT_COLOR_LIMIT = 3;

export function StudioDualColorWell({
  primary,
  secondary,
  recent,
  onPrimaryChange,
  onSecondaryChange,
  onSwap,
  className,
  isTransparent,
  onTransparentToggle,
  brushEraseAvailable = false,
  onRequestCanvasEyedropper,
  onCanvasSampleStart,
  compact = false,
}: {
  primary: string;
  secondary?: string;
  recent?: readonly string[];
  onPrimaryChange: (hex: string) => void;
  onSecondaryChange?: (hex: string) => void;
  onSwap?: () => void;
  className?: string;
  isTransparent?: boolean;
  onTransparentToggle?: () => void;
  /** 지금 브러시로 지울 수 있을 때(펜) 투명색으로 칠하기 단추를 보인다. */
  brushEraseAvailable?: boolean;
  onRequestCanvasEyedropper?: () => void;
  /** 스포이드를 켰을 때. 캔버스를 가리던 창은 여기서 닫아야 첫 누름에 색이 뽑힌다. */
  onCanvasSampleStart?: () => void;
  compact?: boolean;
}) {
  const bt = useBilingual("studio.colorWell");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  // 도움말 그림은 표의 한국어 이름으로 정해지므로, 글자만 화면 언어로 바꾼다.
  const hintFor = (key: keyof typeof HINTS_EN) => {
    const hint = STUDIO_DUAL_COLOR_WELL_HINTS[key];
    return { ...hint, title: bt(hint.title, HINTS_EN[key][0]), description: bt(hint.description, HINTS_EN[key][1]) };
  };
  const history = useStudioSharedColorHistory(recent);
  const workspace = useStudioColorWorkspace();
  const [recentOverflowOpen, setRecentOverflowOpen] = useState(false);
  const showSecondary = Boolean(secondary !== undefined && onSecondaryChange);
  const toolbarRecentColors = history.colors.slice(0, TOOLBAR_RECENT_COLOR_LIMIT);
  const pinnedRecentColors = toolbarRecentColors.slice(0, PINNED_RECENT_COLOR_LIMIT);
  const overflowRecentColors = toolbarRecentColors.slice(PINNED_RECENT_COLOR_LIMIT);
  const common = {
    recentColors: history.colors,
    documentColors: workspace?.documentColors,
    onUseColor: history.rememberColor,
    onLoadRecentColors: history.ensureLoaded,
    historyStatus: history.status,
    onRetryHistory: history.retry,
    purpose: "brush-shape" as const,
    initialTab: "quick" as const,
    onBeforeOpen: workspace?.onBeforePopupOpen,
  };

  const applyRecentColor = (color: string) => {
    onPrimaryChange(color);
    history.rememberColor(color);
  };
  // 캔버스를 가리던 창은 스포이드를 켤 때 함께 닫는다.
  const sampling = (start: (() => void) | undefined) =>
    start &&
    (() => {
      start();
      onCanvasSampleStart?.();
    });
  const samplePrimary = sampling(
    workspace?.onRequestSample ? () => workspace.sampleColor("primary") : onRequestCanvasEyedropper,
  );
  const sampleSecondary = sampling(
    workspace?.onRequestSample ? () => workspace.sampleColor("secondary") : undefined,
  );

  return (
    <div
      data-studio-dual-color-well="true"
      data-studio-primary-color={primary.toLowerCase()}
      data-studio-secondary-color={secondary?.toLowerCase()}
      role="group"
      aria-label={bt("색상", "Color")}
      className={cn("flex shrink-0 items-center gap-1.5", className)}
    >
      <div data-studio-color-stack="true" className="flex shrink-0 items-center gap-1.5">
        <LazyStudioColorPopover
          {...common}
          value={primary}
          onChange={onPrimaryChange}
          label={bt("주 색", "Main color")}
          targetKey="primary"
          triggerVariant={compact ? "swatch" : "labeled"}
          onRequestOpen={() => workspace?.requestDock("primary") ?? false}
          onPinToWorkspace={workspace ? () => workspace.pinDock("primary") : undefined}
          onRequestCanvasEyedropper={samplePrimary}
        />
        {showSecondary ? (
          <LazyStudioColorPopover
            {...common}
            value={secondary!}
            onChange={onSecondaryChange!}
            label={bt("보조 색", "Second color")}
            targetKey="secondary"
            triggerVariant="swatch"
            onRequestOpen={() => workspace?.requestDock("secondary") ?? false}
            onPinToWorkspace={workspace ? () => workspace.pinDock("secondary") : undefined}
            onRequestCanvasEyedropper={sampleSecondary}
          />
        ) : null}
      </div>

      {showSecondary && onSwap ? (
        <StudioToolHintTarget preferredSide="bottom" hint={hintFor("swap")}>
          <button
            type="button"
            onClick={onSwap}
            aria-label={bt("주 색과 보조 색 교체", "Swap the main and second colors")}
            aria-keyshortcuts="X"
            data-studio-color-swap="true"
            className={cn(
              "grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg-2 pointer-coarse:size-11",
              STUDIO_FOCUS_RING,
            )}
          >
            <ArrowLeftRight size={18} aria-hidden />
          </button>
        </StudioToolHintTarget>
      ) : null}

      {samplePrimary ? (
        <button
          type="button"
          aria-label={bt("캔버스 스포이드", "Pick a color from the canvas")}
          onClick={() => {
            workspace?.onBeforePopupOpen();
            samplePrimary();
          }}
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-lg border border-line text-fg-2 pointer-coarse:size-11",
            STUDIO_FOCUS_RING,
          )}
        >
          <Pipette size={18} aria-hidden />
        </button>
      ) : null}

      {brushEraseAvailable ? <StudioTransparentColorToggle /> : null}

      {!compact && onTransparentToggle ? (
        <StudioToolHintTarget preferredSide="bottom" hint={hintFor("transparent")}>
          <button
            type="button"
            onClick={onTransparentToggle}
            aria-label={bt("지우개로 전환", "Switch to the eraser")}
            aria-pressed={isTransparent || undefined}
            data-studio-transparent-color-well="true"
            className={cn(
              "grid size-10 shrink-0 place-items-center rounded-lg border border-line text-fg-2 pointer-coarse:size-11",
              STUDIO_FOCUS_RING,
            )}
          >
            <Eraser size={18} aria-hidden />
          </button>
        </StudioToolHintTarget>
      ) : null}

      {!compact && toolbarRecentColors.length > 0 ? (
        <div
          className="hidden items-center gap-1 xl:flex"
          role="group"
          aria-label={bt("최근 선택 색 목록", "Recent colors")}
        >
          {pinnedRecentColors.map((color) => (
            <button
              key={color}
              type="button"
              data-studio-recent-color="true"
              aria-label={say("최근 선택 색 {color} 적용", "Use recent color {color}", { color })}
              aria-pressed={primary.toLowerCase() === color.toLowerCase()}
              onClick={() => applyRecentColor(color)}
              className={cn(
                "size-9 shrink-0 rounded-md border border-line-strong pointer-coarse:size-11",
                STUDIO_FOCUS_RING,
              )}
              style={{ background: color }}
            />
          ))}
          {overflowRecentColors.length > 0 ? (
            <details
              open={recentOverflowOpen}
              className="group relative"
              data-studio-recent-color-overflow="true"
            >
              <summary
                role="button"
                aria-label={say("최근 선택 색 {count}개 더 보기", "More recent colors: {count}", { count: overflowRecentColors.length })}
                aria-expanded={recentOverflowOpen}
                onClick={(event) => {
                  event.preventDefault();
                  setRecentOverflowOpen((open) => !open);
                }}
                className={cn(
                  "grid size-9 cursor-pointer list-none place-items-center rounded-md border border-line bg-card text-fg-2 hover:bg-raised [&::-webkit-details-marker]:hidden",
                  STUDIO_FOCUS_RING,
                )}
              >
                <Palette size={15} aria-hidden />
              </summary>
              <div
                role="group"
                aria-label={bt("최근 선택 색 더 보기", "More recent colors")}
                hidden={!recentOverflowOpen}
                className="absolute bottom-[calc(100%+0.5rem)] right-0 z-[70] grid grid-cols-3 gap-2 rounded-xl border border-line bg-panel p-2 shadow-xl"
              >
                {overflowRecentColors.map((color) => (
                  <button
                    key={color}
                    type="button"
                    data-studio-recent-color="true"
                    aria-label={say("최근 선택 색 {color} 적용", "Use recent color {color}", { color })}
                    aria-pressed={primary.toLowerCase() === color.toLowerCase()}
                    onClick={() => {
                      applyRecentColor(color);
                      setRecentOverflowOpen(false);
                    }}
                    className={cn(
                      "size-9 rounded-md border border-line-strong",
                      STUDIO_FOCUS_RING,
                    )}
                    style={{ background: color }}
                  />
                ))}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
