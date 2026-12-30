/** 도크와 메뉴, 문맥 막대의 단추. 편집기의 뼈대는 `chrome-ui.tsx`에 있다. */

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import type { ArtworkGlyph } from "@/shared/components/icons/IconArtwork";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
  STUDIO_TOUCH_TARGET,
  studioSegmentChipClass,
  studioToolButtonClass,
} from "../studio-panel-ui";
import { studioToolHintFromLabel } from "../studio-tool-hints";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";
import type { StudioToolHintConsumerPreviewFields } from "../inspector/tool-hint-preview-kind";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { STUDIO_ICON_SIZE, STUDIO_ICON_STROKE, studioChromeIconClass } from "./chrome-ui";

export interface StudioToolButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  active?: boolean;
  icon: LucideIcon;
  label: string;
  /** Show label next to icon (default true). Icon-only keeps aria-label. */
  showLabel?: boolean;
  chevron?: "up" | "down" | false;
  accented?: boolean;
}

/** Primary toolbar control — icon + short label, competitor-style affordance. */
export function StudioToolButton({
  active = false,
  icon: Icon,
  label,
  showLabel = true,
  chevron = false,
  accented = false,
  className,
  disabled,
  type = "button",
  ...rest
}: StudioToolButtonProps): ReactElement {
  return (
    <button
      type={type}
      disabled={disabled}
      aria-label={showLabel ? undefined : label}
      title={showLabel ? undefined : label}
      className={cn(
        studioToolButtonClass(active, { dense: true }),
        !showLabel && "justify-center px-2",
        accented && !active && "border-accent/25 bg-accent-soft/25 text-accent hover:bg-accent-soft/40",
        disabled && "cursor-not-allowed opacity-40",
        className
      )}
      {...rest}
    >
      <Icon
        size={showLabel ? STUDIO_ICON_SIZE.toolCompact : STUDIO_ICON_SIZE.tool}
        strokeWidth={STUDIO_ICON_STROKE}
        aria-hidden
        className={studioChromeIconClass({ tone: "default", active, disabled })}
      />
      {showLabel ? <span className="truncate">{label}</span> : null}
      {chevron ? (
        <span
          aria-hidden
          className={cn(
            "inline-block size-0 border-x-[3.5px] border-x-transparent border-t-[4px] border-t-current opacity-70 transition-transform duration-150",
            chevron === "up" && "rotate-180"
          )}
        />
      ) : null}
    </button>
  );
}

/** Sticky header inside a toolbar group popover (CSP-style subtool panel). */
export function StudioMenuPopoverHeader({
  title,
  description,
  icon: Icon,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  className?: string;
}): ReactElement {
  return (
    <div
      className={cn(
        "mb-1.5 flex min-w-0 items-start gap-2 rounded-lg border border-line/80 bg-canvas/45 px-2 py-1.5",
        className
      )}
    >
      {Icon ? (
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-accent-soft text-accent ring-1 ring-accent/15">
          <Icon
            size={STUDIO_ICON_SIZE.header}
            strokeWidth={STUDIO_ICON_STROKE}
            aria-hidden
            className={studioChromeIconClass({ tone: "accent" })}
          />
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-bold tracking-tight text-fg">{title}</p>
        {description ? (
          <p className="mt-0.5 text-xs leading-snug text-fg-3 text-pretty">{description}</p>
        ) : null}
      </div>
    </div>
  );
}

export interface StudioMenuSubtabItem {
  id: string;
  label: string;
  icon: LucideIcon;
  title?: string;
  disabled?: boolean;
}

/** Segmented subtabs for group menus — sticky above scrollable content. */
export function StudioMenuSubtabs({
  items,
  activeId,
  onSelect,
  className,
  "aria-label": ariaLabel = "메뉴 구역",
}: {
  items: readonly StudioMenuSubtabItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
  className?: string;
  "aria-label"?: string;
}): ReactElement {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "sticky top-0 z-10 -mx-0.5 mb-1.5 flex flex-wrap gap-1 border-b border-line/70 bg-panel pb-1.5",
        className
      )}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            title={item.title ?? item.label}
            onClick={() => onSelect(item.id)}
            className={cn(
              studioSegmentChipClass(active),
              // 8탭 이상 에셋 메뉴에서도 라벨이 잘리지 않게 최소 터치·가독 폭 확보
              "min-h-8 px-2 text-xs max-lg:min-h-11 lg:min-h-9",
              item.disabled && "cursor-not-allowed opacity-40"
            )}
          >
            <Icon
              size={STUDIO_ICON_SIZE.subtab}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Mobile dock / contextual toolbar control — icon over caption. */
type StudioDockButtonBaseProps = {
    active?: boolean;
    icon?: LucideIcon;
    label: string;
    danger?: boolean;
    swatch?: ReactNode;
    className?: string;
    hintDescription?: string;
    hintShortcut?: string;
    hintUnavailableReason?: string;
  } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">;

export type StudioDockButtonProps = StudioDockButtonBaseProps
  & StudioToolHintConsumerPreviewFields;

export const StudioDockButton = forwardRef<
  HTMLButtonElement,
  StudioDockButtonProps
>(function StudioDockButton(
  {
    active = false,
    icon: Icon,
    label,
    danger = false,
    className,
    disabled,
    type = "button",
    style,
    swatch,
    hintDescription,
    hintPreview,
    hintPreviewVariant,
    hintShortcut,
    hintUnavailableReason,
    title,
    ...rest
  },
  ref
): ReactElement {
  const button = (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      title={hintDescription ? undefined : title}
      style={{ minWidth: 44, ...style }}
      className={cn(
        "flex min-w-[44px] flex-none flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-xs font-semibold leading-none",
        STUDIO_EASE,
        STUDIO_FOCUS_RING,
        STUDIO_TOUCH_TARGET,
        active
          ? "bg-accent text-on-accent shadow-sm"
          : danger
            ? "text-bad hover:bg-bad/10"
            : "text-fg-2 hover:bg-raised active:bg-raised",
        disabled && "cursor-not-allowed opacity-35",
        className
      )}
      {...rest}
    >
      {swatch ??
        (Icon ? (
          <ActionIcon icon={Icon}
            size={STUDIO_ICON_SIZE.dock}
            strokeWidth={STUDIO_ICON_STROKE}
            className={cn(
              studioChromeIconClass({
                tone: danger ? "danger" : "default",
                disabled,
              }),
              active && "text-on-accent"
            )}
          />
        ) : null)}
      <span>{label}</span>
    </button>
  );

  if (!hintDescription) return button;
  const hint = hintPreview === undefined
    ? studioToolHintFromLabel(label, hintDescription, hintShortcut)
    : studioToolHintFromLabel(
        label,
        hintDescription,
        hintShortcut,
        hintPreview,
        hintPreviewVariant
      );
  return (
    <StudioToolHintTarget
      disabled={disabled}
      unavailableReason={
        disabled ? hintUnavailableReason ?? (typeof title === "string" ? title : frozenStatus5Text("studio.frozenStatus5.chrome.toolUnavailable", "현재 작업 상태에서는 이 도구를 사용할 수 없어요.")) : undefined
      }
      preferredSide="top"
      className="min-w-11 flex-none"
      hint={hint}
    >
      {button}
    </StudioToolHintTarget>
  );
});

/** Secondary mobile bar (pages / props / zoom). */
export function StudioDockNavButton({
  active = false,
  icon: Icon,
  label,
  className,
  disabled,
  type = "button",
  style,
  ...rest
}: {
  active?: boolean;
  icon: LucideIcon;
  label: string;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">): ReactElement {
  return (
    <button
      type={type}
      disabled={disabled}
      style={{ minWidth: 44, ...style }}
      className={cn(
        "flex min-h-11 min-w-[44px] flex-none flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-xs font-medium",
        STUDIO_EASE,
        STUDIO_FOCUS_RING,
        active ? "bg-accent-soft/70 text-accent" : "text-fg-2 hover:bg-raised",
        disabled && "opacity-40",
        className
      )}
      {...rest}
    >
      <Icon
        size={STUDIO_ICON_SIZE.nav}
        strokeWidth={STUDIO_ICON_STROKE}
        aria-hidden
        className={studioChromeIconClass({ tone: active ? "accent" : "default", active })}
      />
      <span>{label}</span>
    </button>
  );
}

/** Contextual selection bar chip (Photoshop Mobile style). */
export function StudioContextActionButton({
  icon: Icon,
  label,
  caption = label,
  glyph,
  danger = false,
  active = false,
  className,
  onKeyDown,
  type = "button",
  ...rest
}: {
  icon: LucideIcon;
  label: string;
  caption?: string;
  glyph?: ArtworkGlyph;
  danger?: boolean;
  active?: boolean;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">): ReactElement {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(
        "flex min-h-11 min-w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-xs font-semibold disabled:opacity-40",
        STUDIO_EASE,
        STUDIO_FOCUS_RING,
        active && "bg-accent text-on-accent",
        !active && danger && "text-bad hover:bg-bad/10",
        !active && !danger && "text-fg-2 hover:bg-raised",
        className
      )}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        // The Studio canvas owns Space/Enter shortcuts at the window boundary. Native context
        // buttons must consume their activation keys first so reopening a sheet after focus
        // restoration behaves exactly like a pointer click.
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      }}
      {...rest}
    >
      <ActionIcon
        icon={Icon}
        glyph={glyph}
        size={22}
        strokeWidth={STUDIO_ICON_STROKE}
        className={cn(
          studioChromeIconClass({ tone: danger ? "danger" : "default" }),
          active && "text-on-accent"
        )}
      />
      <span className="max-w-full whitespace-normal text-center leading-tight [overflow-wrap:anywhere]">{caption}</span>
    </button>
  );
}

/** Photopea/CSP-style keyboard chip — menus, identity, HUD. */
export function StudioKbdBadge({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <kbd
      data-studio-kbd="true"
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border border-line/70 bg-canvas/55 px-1.5 py-0.5",
        "text-xs font-semibold tabular-nums tracking-wide text-fg-3",
        className
      )}
    >
      {children}
    </kbd>
  );
}
