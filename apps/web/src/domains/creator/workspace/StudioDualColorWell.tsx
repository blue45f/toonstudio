import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useId, useRef, useState, type KeyboardEvent } from "react";

import { ArrowLeftRight, Check, Eraser, Palette, Pipette } from "lucide-react";

import { useStudioColorWorkspace } from "../color/StudioColorWorkspaceContext";
import { useStudioSharedColorHistory } from "../color/useStudioSharedColorHistory";
import { LazyStudioColorPopover } from "./StudioLazyColorPopover";
import { StudioTransparentColorChipMark, StudioTransparentColorToggle } from "./StudioTransparentColorToggle";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { studioToolHintFromLabel } from "../studio-tool-hints";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";

import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./studio-color-trigger.css";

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
  const hintFor = (key: keyof typeof HINTS_EN) => {
    const hint = STUDIO_DUAL_COLOR_WELL_HINTS[key];
    return { ...hint, title: bt(hint.title, HINTS_EN[key][0]), description: bt(hint.description, HINTS_EN[key][1]) };
  };
  const history = useStudioSharedColorHistory(recent);
  const workspace = useStudioColorWorkspace();
  const [recentOverflowOpen, setRecentOverflowOpen] = useState(false);
  const more = useRef<HTMLElement>(null);
  const closeRecent = () => {
    setRecentOverflowOpen(false);
    more.current?.focus();
  };
  const showSecondary = secondary !== undefined && onSecondaryChange !== undefined;
  const valuesId = useId();
  const mainLabel = bt("주 색", "Main color");
  const secondLabel = bt("보조 색", "Second color");
  const toolClass = cn("grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg hover:bg-raised", STUDIO_FOCUS_RING);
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

  const onRecentKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!recentOverflowOpen || event.key !== "Escape") return;
    event.stopPropagation();
    event.preventDefault();
    closeRecent();
  };
  const recentButton = (color: string) => {
    const selected = primary.toLowerCase() === color.toLowerCase();
    return (
      <button
        key={color}
        type="button"
        data-studio-recent-color="true"
        onKeyDown={overflowRecentColors.includes(color) ? onRecentKeyDown : undefined}
        aria-label={say("최근 선택 색 {color} 적용", "Use recent color {color}", { color })}
        aria-pressed={selected}
        onClick={() => {
          onPrimaryChange(color);
          history.rememberColor(color);
          if (recentOverflowOpen && overflowRecentColors.includes(color)) closeRecent();
        }}
        className={cn("grid size-11 shrink-0 place-items-center rounded-lg", STUDIO_FOCUS_RING)}
        style={{ background: color }}
      >
        {selected && <Check size={19} className="rounded-full bg-panel p-0.5 text-fg" strokeWidth={3} aria-hidden />}
      </button>
    );
  };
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

  const colorSlot = (target: "primary" | "secondary", value: string, change: (hex: string) => void) => {
    const main = target === "primary";
    return (
      <div className="relative flex">
        <LazyStudioColorPopover
          {...common}
          value={value}
          onChange={change}
          label={main ? mainLabel : secondLabel}
          targetKey={target}
          triggerVariant={main && !compact ? "labeled" : "swatch"}
          onRequestOpen={() => workspace?.requestDock(target) ?? false}
          onPinToWorkspace={workspace ? () => workspace.pinDock(target) : undefined}
          onRequestCanvasEyedropper={main ? samplePrimary : sampleSecondary}
        />
        {compact && main && brushEraseAvailable && <StudioTransparentColorChipMark className="inset-px rounded-lg" />}
        {compact && (
          <span className="studio-color-caption" aria-hidden>
            {main ? bt("주 색", "Main") : bt("보조 색", "Second")}
          </span>
        )}
      </div>
    );
  };

  return (
    <div
      data-studio-dual-color-well="true"
      data-studio-primary-color={primary.toLowerCase()}
      data-studio-secondary-color={secondary?.toLowerCase()}
      role="group"
      aria-label={bt("색상", "Color")}
      aria-describedby={valuesId}
      className={cn("flex shrink-0 items-center gap-1", className)}
    >
      <span role="status" id={valuesId} className="sr-only">
        {mainLabel} {primary.toUpperCase()}{showSecondary && `, ${secondLabel} ${secondary.toUpperCase()}`}
      </span>
      <div data-studio-color-stack="true" className="flex shrink-0 items-center gap-1">
        {colorSlot("primary", primary, onPrimaryChange)}
        {showSecondary && colorSlot("secondary", secondary, onSecondaryChange)}
      </div>

      {showSecondary && onSwap ? (
        <StudioToolHintTarget preferredSide="bottom" hint={hintFor("swap")}>
          <button
            type="button"
            onClick={onSwap}
            aria-label={bt("주 색과 보조 색 교체", "Swap the main and second colors")}
            aria-keyshortcuts="X"
            data-studio-color-swap="true"
            aria-describedby={valuesId}
            className={toolClass}
          >
            <ArrowLeftRight size={18} aria-hidden />
            {compact && <span className="text-xs" aria-hidden>{bt("교체", "Swap")}</span>}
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
          className={toolClass}
        >
          <ActionIcon icon={Pipette} glyph="dropper" size={20} />
          {compact && <span className="text-xs" aria-hidden>{bt("색 따기", "Pick")}</span>}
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
            className={toolClass}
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
          {pinnedRecentColors.map(recentButton)}
          {overflowRecentColors.length > 0 ? (
            <details
              open={recentOverflowOpen}
              className="group relative"
              data-studio-recent-color-overflow="true"
            >
              <summary
                ref={more}
                onKeyDown={onRecentKeyDown}
                role="button"
                aria-label={say("최근 선택 색 {count}개 더 보기", "More recent colors: {count}", { count: overflowRecentColors.length })}
                aria-expanded={recentOverflowOpen}
                onClick={(event) => {
                  event.preventDefault();
                  setRecentOverflowOpen((open) => !open);
                }}
                className={cn(
                  "grid size-11 cursor-pointer list-none place-items-center rounded-md border border-line bg-card text-fg-2 hover:bg-raised [&::-webkit-details-marker]:hidden",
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
                {overflowRecentColors.map(recentButton)}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
