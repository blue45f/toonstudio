/** 세로 도구 줄과 그 안의 단추. 편집기의 뼈대는 `chrome-ui.tsx`에 있다. */

import { toolbarViewWidth } from "../inspector/toolbar-configuration";
import { isStudioRailToolId, type StudioToolbarView } from "../studio-app-settings";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { studioRailArtwork } from "../tool-artwork/studio-rail-artwork";
import { ArrowUpRight } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  localizeStudioRailShellText,
  localizeStudioRailToolLabel,
  studioRailShortcutSuffix,
} from "../studio-rail-tool-localization";
import { studioToolHintFromLabel } from "../studio-tool-hints";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";
import type { StudioToolHintConsumerPreviewFields } from "../inspector/tool-hint-preview-kind";
import type { LucideIcon } from "lucide-react";
import { useI18n, useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { STUDIO_ICON_SIZE, STUDIO_ICON_STROKE, studioChromeIconClass } from "./chrome-ui";
import { StudioKbdBadge } from "./chrome-tool-buttons";
import { railToolHint, railToolText } from "./rail-tool-text";

/**
 * Collapsed edge rail (Figma/CSP style) — thin vertical strip that re-opens a dock.
 * Prefer over wide rounded cards when panels are collapsed so canvas stays wide.
 */
export function StudioEdgeRailButton({
  label,
  side,
  onClick,
  icon: Icon,
  className,
  title,
}: {
  label: string;
  side: "left" | "right";
  onClick: () => void;
  icon?: LucideIcon;
  className?: string;
  title?: string;
}): ReactElement {
  const expand = formatI18nTemplate(useBilingual("studio.edgeRail")("{label} 펼치기", "Expand {label}"), { label });
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? expand}
      aria-label={expand}
      data-studio-edge-rail={side}
      className={cn(
        "group hidden w-10 min-w-10 shrink-0 flex-col items-center gap-2.5 border-line bg-panel py-4 text-fg-3",
        "transition-colors duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-raised hover:text-fg",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
        side === "left" && "border-r",
        side === "right" && "border-l",
        "lg:flex",
        className
      )}
    >
      {Icon ? (
        <Icon
          size={STUDIO_ICON_SIZE.edge}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={studioChromeIconClass({ tone: "muted", disabled: false })}
        />
      ) : null}
      <span className="text-xs font-semibold tracking-wide text-fg-3 [writing-mode:vertical-rl] group-hover:text-fg-2">
        {label}
      </span>
    </button>
  );
}

/**
 * Krita/Ibis-style left vertical Toolbar — icon-first tools left of the canvas.
 * Grouped tools can show a flyout chevron (triangle affordance signals alternate tools).
 */
export function StudioVerticalToolRail({
  children,
  className,
  footer,
  view = "single",
  id = "studio-tool-rail",
  "aria-label": ariaLabel = "그리기 도구",
}: {
  children: ReactNode;
  className?: string;
  footer?: ReactNode;
  view?: StudioToolbarView;
  id?: string;
  "aria-label"?: string;
}): ReactElement {
  const lang = useI18n((state) => state.lang);
  const t = useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLButtonElement | null>(null);
  const syncTabStops = () => {
    const root = rootRef.current;
    if (!root) return;
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button:not([disabled])'))
      .filter((button) => button.closest('[role="toolbar"]') === root);
    const focused = lastFocusedRef.current;
    const entry = focused && buttons.includes(focused) ? focused
      : buttons.find((button) => button.getAttribute("aria-pressed") === "true") ?? buttons[0];
    buttons.forEach((button) => { button.tabIndex = button === entry ? 0 : -1; });
  };
  useLayoutEffect(() => {
    syncTabStops();
    const root = rootRef.current;
    if (!root) return;
    const observer = new MutationObserver(syncTabStops);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => observer.disconnect();
  });
  return (
    <div
      ref={rootRef}
      id={id}
      data-studio-tool-rail-view={view}
      style={{ width: toolbarViewWidth(view) }}
      role="toolbar"
      tabIndex={-1}
      aria-orientation="vertical"
      aria-label={localizeStudioRailShellText(ariaLabel, lang, t)}
      data-studio-tool-rail="true"
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLButtonElement && event.target.closest('[role="toolbar"]') === event.currentTarget) {
          lastFocusedRef.current = event.target;
          syncTabStops();
        }
      }}
      onKeyDown={(event) => {
        if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
          || !(event.target instanceof HTMLButtonElement)
          || event.target.closest('[role="toolbar"]') !== event.currentTarget) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
        const index = buttons.indexOf(event.target);
        if (index < 0 || buttons.length === 0) return;
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
          : Math.max(0, Math.min(buttons.length - 1, index + (
            event.key === "ArrowDown" ? view === "double" ? 2 : 1
              : event.key === "ArrowUp" ? view === "double" ? -2 : -1
                : event.key === "ArrowRight" ? 1 : -1)));
        event.preventDefault();
        event.stopPropagation();
        buttons[next]?.focus({ preventScroll: true });
        buttons[next]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      }}
      className={cn(
        "relative z-[20] hidden min-h-0 shrink-0 flex-col overflow-hidden border-r border-line",
        "lg:flex",
        className
      )}
    >
      <div
        data-studio-tool-rail-scroll="true"
        className={cn(
          "min-h-0 flex-1 gap-1 overflow-y-auto overscroll-contain px-1 py-2",
          view === "double" ? "grid grid-cols-2 content-start justify-items-center" : "flex flex-col items-center",
          "[scrollbar-width:thin] [scrollbar-color:var(--color-line)_transparent]"
        )}
      >
        {children}
      </div>
      {footer ? (
        <div
          data-studio-tool-rail-footer="true"
          className="relative z-[1] flex shrink-0 justify-center border-t border-line/70 bg-panel px-1 py-1.5 shadow-[0_-10px_20px_-16px_oklch(0.08_0.015_70/0.9)]"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-3 h-3 bg-gradient-to-t from-panel/90 to-transparent"
          />
          {footer}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Krita/Pixlr tool-options identity — “what am I using right now?”
 * Lives at the start of the draw options strip (not marketing copy).
 */
export function StudioToolIdentity({
  icon: Icon,
  title,
  detail,
  shortcut,
  /** Icon + metrics only — tool name lives in title tooltip (CSP/Krita dense chrome). */
  iconFirst = true,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  detail?: string;
  shortcut?: string;
  iconFirst?: boolean;
  className?: string;
}): ReactElement {
  return (
    <div
      data-studio-tool-identity="true"
      data-studio-tool-identity-icon-first={iconFirst ? "true" : undefined}
      className={cn("inline-flex shrink-0 items-center gap-1.5", className)}
      title={detail ? `${title} — ${detail}` : title}
      aria-label={detail ? `${title}, ${detail}` : title}
    >
      {Icon ? (
        <span className="grid size-8 place-items-center rounded-lg bg-canvas/60 text-accent shadow-[inset_0_0_0_1px_oklch(0.72_0.185_42/0.18)]">
          <Icon
            size={STUDIO_ICON_SIZE.identity}
            strokeWidth={STUDIO_ICON_STROKE}
            aria-hidden
            className={studioChromeIconClass({ tone: "accent" })}
          />
        </span>
      ) : null}
      {iconFirst ? (
        detail ? (
          <span className="hidden min-w-0 tabular-nums text-xs font-bold tracking-tight text-fg-2 sm:block">
            {detail}
          </span>
        ) : null
      ) : (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-xs font-bold tracking-tight text-fg">{title}</span>
          {detail ? (
            <span className="block truncate text-xs font-medium text-fg-3">{detail}</span>
          ) : null}
        </span>
      )}
      {shortcut ? (
        <StudioKbdBadge className="ml-0.5 hidden sm:inline-flex">{shortcut}</StudioKbdBadge>
      ) : null}
    </div>
  );
}

type StudioRailToolButtonBaseProps =
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  active?: boolean;
  showLabel?: boolean;
  icon: LucideIcon;
  label: string;
  /** Longer body for the rich hover tooltip (shown with StudioToolHintTarget). */
  description?: string;
  /** Group indicator (long-press / alternate tools exist). */
  grouped?: boolean;
  /**
   * The button opens a panel or workspace instead of changing the canvas tool
   * (3D 인형·캐릭터·배경, Hybrid DCC, 참고 이미지, 프레임 애니메이션). UX 감사 2026-09-02
   * §4.3: direct tools and launchers shared one button grammar, so the artist could not
   * predict whether a press would change the cursor or open a surface. Launchers get a
   * corner ↗ glyph, a softer corner radius and `aria-haspopup="dialog"`.
   */
  launcher?: boolean;
  accented?: boolean;
  /** Why the underlying tool is unavailable; remains discoverable from the disabled coach. */
  unavailableReason?: string;
};

export type StudioRailToolButtonProps = StudioRailToolButtonBaseProps
  & StudioToolHintConsumerPreviewFields;

/** Icon-only tool on the left Ibis-style rail. */
export function StudioRailToolButton({
  active = false,
  showLabel = false,
  icon: Icon,
  label,
  description,
  hintPreview,
  hintPreviewVariant,
  grouped = false,
  launcher = false,
  accented = false,
  unavailableReason,
  className,
  disabled,
  "aria-keyshortcuts": ariaKeyShortcuts,
  type = "button",
  title,
  ...rest
}: StudioRailToolButtonProps): ReactElement {
  const railId = (rest as Record<string, unknown>)["data-studio-rail-tool-id"];
  const lang = useI18n((state) => state.lang);
  const t = useT();
  const toolId = typeof railId === "string" ? railId : undefined;
  // 고정하지 않은 «현재» 도구에는 id가 없고 번역 묶음에 이름이 없는 도구도 있다. 남은 한국어 이름은 여기서 옮긴다.
  const localizedLabel = railToolText(localizeStudioRailToolLabel({ toolId, authoredLabel: label, lang, t }), lang, t);
  // When a rich description is provided, leave title empty so the rich hint bubble is the only hover UI.
  const nativeTitle = description ? undefined : (title ?? localizedLabel);
  const button = (
    <button
      type={type}
      disabled={disabled}
      aria-label={localizedLabel}
      aria-keyshortcuts={ariaKeyShortcuts}
      title={nativeTitle}
      data-studio-tool-description={description ? "true" : undefined}
      data-studio-rail-launcher={launcher ? "true" : undefined}
      aria-haspopup={launcher ? "dialog" : undefined}
      aria-pressed={active}
      className={cn(
        // Fresco-style: slightly larger hit, soft radius, no hard bevel.
        "relative grid size-10 place-items-center border border-transparent xl:size-11",
        // Direct tools stay pill-round; launchers square off so the two kinds read apart at a glance.
        launcher ? "rounded-lg border-dashed border-line/60" : "rounded-2xl",
        STUDIO_EASE,
        STUDIO_FOCUS_RING,
        active
          ? "bg-accent-soft text-fg shadow-[inset_0_0_0_1px_oklch(0.72_0.185_42/0.32),0_2px_8px_oklch(0.72_0.185_42/0.14)]"
          : accented
            ? "text-accent hover:bg-accent-soft/50"
            : "text-fg-2 hover:bg-raised/90 hover:text-fg hover:shadow-[inset_0_0_0_1px_oklch(0.4_0.012_64/0.35)]",
        disabled && "cursor-not-allowed opacity-35",
        showLabel && "!flex !h-auto min-h-11 !w-full items-center justify-start gap-2 rounded-lg px-2 py-2 text-left",
        className
      )}
      {...rest}
    >
      <span className="studio-premium-tool-glyph" aria-hidden="true">
        {isStudioRailToolId(railId) ? <StudioToolArtwork tool={studioRailArtwork[railId]} /> : (
          <Icon size={STUDIO_ICON_SIZE.rail} strokeWidth={STUDIO_ICON_STROKE}
            className={studioChromeIconClass({ tone: active ? "accent" : "default", active, disabled })} />
        )}
      </span>
      {showLabel ? <span className="min-w-0 flex-1 text-[13px] leading-snug">{localizedLabel}</span> : null}
      {grouped ? (
        <span
          aria-hidden
          className="absolute bottom-0.5 right-0.5 size-0 border-b-[4px] border-r-[4px] border-b-current border-r-transparent opacity-55"
        />
      ) : null}
      {launcher ? (
        <ArrowUpRight
          size={10}
          strokeWidth={2.5}
          aria-hidden
          className="absolute right-0.5 top-0.5 opacity-60"
        />
      ) : null}
    </button>
  );

  if (!description) return button;
  const shortcut = studioRailShortcutSuffix(label) ?? undefined;
  const hint = railToolHint(hintPreview === undefined
    ? studioToolHintFromLabel(label, description, shortcut)
    : studioToolHintFromLabel(label, description, shortcut, hintPreview, hintPreviewVariant), lang, t);
  return (
    <StudioToolHintTarget
      disabled={disabled}
      unavailableReason={
        disabled
          ? railToolText(unavailableReason ?? (typeof title === "string" ? title : "선택 항목과 편집 권한 조건을 확인하세요."), lang, t)
          : undefined
      }
      hint={hint}
      // Vertical-rail coaches must not cover the neighboring tools above the footer.
      preferredSide="right"
      className={showLabel ? "w-full" : undefined}
    >
      {button}
    </StudioToolHintTarget>
  );
}

/** Thin hairline inside the vertical tool rail. */
export function StudioRailDivider({
  className,
  label,
  ...rest
}: {
  className?: string;
  /** Short CSP-style group caption under the hairline (scannable tool belt). */
  label?: string;
} & Record<string, string | number | undefined>): ReactElement {
  const lang = useI18n((state) => state.lang);
  const t = useT();
  const localizedLabel = label === undefined ? undefined : localizeStudioRailShellText(label, lang, t);
  if (localizedLabel) {
    return (
      <span
        role="separator"
        aria-label={localizedLabel}
        className={cn(
          "my-1 flex w-full max-w-[2.75rem] flex-col items-center gap-0.5 px-0.5",
          className,
        )}
        {...rest}
      >
        <span aria-hidden className="h-px w-6 shrink-0 bg-line/80" />
        <span className="select-none text-center text-xs font-semibold leading-tight tracking-tight text-fg-3">
          {localizedLabel}
        </span>
      </span>
    );
  }
  return (
    <span
      role="separator"
      aria-hidden
      className={cn("my-1 h-px w-6 shrink-0 bg-line/80", className)}
      {...rest}
    />
  );
}
