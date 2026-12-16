import { PanelLeft, PanelRight, Smartphone } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { QUICK_ACTION_SLOTS } from "../studio-quick-actions";
import {
  STUDIO_PRO_COMIC_PALETTE_PRIORITY,
  type StudioWorkspaceLayout,
  type StudioWorkspaceState,
} from "../studio-workspaces";
import {
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  studioChromeIconClass,
} from "../workspace/chrome-ui";
import { cn } from "@/shared/lib/utils";
import {
  INSPECTOR_PRIMARY_LABELS,
  PRO_COMIC_PALETTE_LABELS,
  QUICK_ACTION_PREVIEW,
} from "./workspace-menu-constants";

export function StudioWorkspaceQuickAccessPreview({
  layout,
  compact = false,
}: {
  readonly layout: StudioWorkspaceLayout;
  readonly compact?: boolean;
}) {
  return (
    <span
      className={cn("flex min-w-0 flex-wrap gap-1", compact ? "mt-1.5" : "mt-2")}
      data-quick-access-density="responsive-icon-name"
      aria-label="주요 도구 순서"
    >
      {QUICK_ACTION_SLOTS.map((slot, index) => {
        const action = layout.quickActions.slots[slot];
        const presentation = QUICK_ACTION_PREVIEW[action];
        const Icon = presentation.Icon;
        return (
          <span
            key={slot}
            className={cn(
              "inline-flex min-h-8 min-w-8 items-center justify-center gap-1 rounded-md border border-line bg-raised px-1.5 text-xs font-semibold text-fg-2",
              compact && "min-[360px]:min-h-7",
            )}
            title={`${index + 1}. ${presentation.label}`}
            aria-label={`${index + 1}. ${presentation.label}`}
          >
            <Icon
              size={STUDIO_ICON_SIZE.subtab}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            <span className="max-[359px]:sr-only">{presentation.label}</span>
          </span>
        );
      })}
    </span>
  );
}

export function StudioWorkspaceLayoutPreview({
  layout,
  mobileControlSide,
}: {
  readonly layout: StudioWorkspaceLayout;
  readonly mobileControlSide: StudioWorkspaceState["mobileControlSide"];
}) {
  const desktop = layout.desktop;
  const mobileSide = mobileControlSide === "left" ? "왼손" : "오른손";
  return (
    <span
      className="mt-2 block border-t border-line pt-2"
      data-testid="studio-workspace-layout-preview"
      data-mobile-fallback="canvas-first-sheets"
    >
      <span className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-1 text-xs text-fg-3">
        <span className="inline-flex min-w-0 items-center gap-1">
          <PanelLeft
            size={STUDIO_ICON_SIZE.subtab}
            strokeWidth={STUDIO_ICON_STROKE}
            aria-hidden
            className={studioChromeIconClass({ tone: "default" })}
          />
          <span className="truncate">
            페이지 {desktop.leftPanelOpen ? `${desktop.leftPanelWidth}px` : "접힘"}
          </span>
        </span>
        <span className="inline-flex min-w-0 items-center gap-1">
          <PanelRight
            size={STUDIO_ICON_SIZE.subtab}
            strokeWidth={STUDIO_ICON_STROKE}
            aria-hidden
            className={studioChromeIconClass({ tone: "default" })}
          />
          <span className="truncate">
            {INSPECTOR_PRIMARY_LABELS[layout.inspector.primary]}{" "}
            {desktop.rightPanelOpen ? `${desktop.rightPanelWidth}px` : "접힘"}
          </span>
        </span>
        <span className="col-span-2 inline-flex min-w-0 items-center gap-1">
          <Smartphone
            size={STUDIO_ICON_SIZE.subtab}
            strokeWidth={STUDIO_ICON_STROKE}
            aria-hidden
            className={studioChromeIconClass({ tone: "default" })}
          />
          <span className="truncate">
            모바일은 캔버스 우선 · 페이지/속성 시트 · {mobileSide} 주요 도구
          </span>
        </span>
      </span>
      <span className="mt-2 block text-xs font-bold text-fg-3">
        주요 도구 순서
      </span>
      <StudioWorkspaceQuickAccessPreview layout={layout} />
    </span>
  );
}

export function StudioProComicPresetPreview({
  layout,
}: {
  readonly layout: StudioWorkspaceLayout;
}) {
  const desktop = layout.desktop;
  return (
    <span
      className="mt-2 block border-t border-accent/25 pt-2"
      data-testid="studio-pro-comic-palette-plan"
    >
      <span className="flex flex-wrap items-center gap-1">
        <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-xs font-bold text-accent">
          권장 시작
        </span>
        <span className="text-xs font-bold text-fg-2">
          팔레트 우선순위
        </span>
      </span>
      <span
        className="mt-1.5 flex flex-wrap gap-1"
        aria-label="프로 만화 팔레트 우선순위"
      >
        {STUDIO_PRO_COMIC_PALETTE_PRIORITY.map((priority, index) => (
          <span
            key={priority}
            className="rounded-md bg-raised px-1.5 py-1 text-xs font-semibold text-fg-2"
          >
            {index + 1} {PRO_COMIC_PALETTE_LABELS[priority]}
          </span>
        ))}
      </span>
      <span className="mt-1.5 block text-xs leading-relaxed text-fg-3">
        {`왼쪽 페이지 ${desktop.leftPanelWidth}px · 오른쪽 ${INSPECTOR_PRIMARY_LABELS[layout.inspector.primary]} ${desktop.rightPanelWidth}px · 모바일은 캔버스 우선 시트`}
      </span>
      <StudioWorkspaceQuickAccessPreview layout={layout} compact />
    </span>
  );
}

export function StudioWorkspaceOverlayLayer({
  portal,
  children,
}: {
  portal: boolean;
  children: ReactNode;
}) {
  return portal && typeof document !== "undefined"
    ? createPortal(children, document.body)
    : children;
}
