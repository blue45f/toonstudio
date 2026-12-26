import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { CheckCircle2, MonitorCog, Save, Trash2, TriangleAlert } from "lucide-react";
import { useId } from "react";

import type { StudioCompanionWindowLayoutSurface } from "./workspace/companion-window-layout";
import {
  DEFAULT_PANEL_SNAP_OPTIONS,
  inspectRuntimeResilienceReadiness,
  snapAndClampPanelToDisplay,
  type DisplayMonitorBounds,
  type PanelClampResolution,
  type PinnedPanelRect,
} from "./runtime-resilience";

import { SwitchIndicator } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils";

export type StudioCompanionWindowSurface = StudioCompanionWindowLayoutSurface;
export type StudioCompanionWindowLayoutPersistenceStatus =
  | "persistent"
  | "session-only"
  | "unsupported";

export interface StudioCompanionWindowLayoutControlsProps {
  surface: StudioCompanionWindowSurface;
  enabled: boolean;
  disabled: boolean;
  hasSavedLayout: boolean;
  persistenceStatus: StudioCompanionWindowLayoutPersistenceStatus;
  onEnabledChange: (enabled: boolean) => void;
  /** Optional until the companion page wires manual capture into its placement runtime. */
  onCapture?: () => void;
  onClear: () => void;
  /** Optional multi-monitor bounds used to snap and clamp detached panel positions on capture. */
  displayBounds?: readonly DisplayMonitorBounds[];
  /** Optional current panel rectangle to guard against off-screen escape across monitors. */
  panelRect?: PinnedPanelRect;
  /** Optional callback receiving the clamped multi-monitor panel resolution on capture. */
  onResolvePinnedLayout?: (resolution: PanelClampResolution) => void;
}

const SURFACE_LABELS: Readonly<Record<StudioCompanionWindowSurface, string>> = {
  workspace: "작업공간",
  navigator: "Navigator",
  review: "검수",
  reference: "레퍼런스",
};

function describePersistence(
  status: StudioCompanionWindowLayoutPersistenceStatus,
  enabled: boolean,
  hasSavedLayout: boolean
): { label: string; detail: string; warning: boolean } {
  if (status === "unsupported") {
    return {
      label: "자동 배치 미지원",
      detail: r3c07StatusText("studio.panelStatus.r3c07.companionLayout.restoreUnsupported", "이 브라우저에서는 창 위치 자동 복원을 지원하지 않아요."),
      warning: true,
    };
  }

  if (status === "session-only") {
    return {
      label: "현재 세션만",
      detail: enabled
        ? "브라우저 저장이 제한돼서 창을 닫기 전까지만 기억해요."
        : "브라우저 저장이 제한돼서 켜더라도 지금 세션에서만 유지돼요.",
      warning: true,
    };
  }

  if (!enabled) {
    return {
      label: "기억 꺼짐",
      detail: "켜면 이 역할의 창 위치와 크기를 자동으로 기억해요.",
      warning: false,
    };
  }

  if (hasSavedLayout) {
    return {
      label: "배치 저장됨",
      detail: "다음에 같은 역할의 창을 열면 저장된 배치로 되살려요.",
      warning: false,
    };
  }

  return {
    label: "이동 후 저장",
    detail: "창을 옮기거나 크기를 바꾸면 이 역할의 배치를 기억해요.",
    warning: false,
  };
}

export function StudioCompanionWindowLayoutControls({
  surface,
  enabled,
  disabled,
  hasSavedLayout,
  persistenceStatus,
  onEnabledChange,
  onCapture,
  onClear,
  displayBounds,
  panelRect,
  onResolvePinnedLayout,
}: StudioCompanionWindowLayoutControlsProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;
  const statusId = `${id}-status`;
  const privacyId = `${id}-privacy`;
  const surfaceLabel = SURFACE_LABELS[surface];
  const persistence = describePersistence(persistenceStatus, enabled, hasSavedLayout);
  const resilienceReadiness = inspectRuntimeResilienceReadiness();
  const pinnedResolution =
    panelRect && displayBounds && displayBounds.length > 0
      ? snapAndClampPanelToDisplay(panelRect, displayBounds, DEFAULT_PANEL_SNAP_OPTIONS)
      : null;
  const displayPinGuardState = pinnedResolution
    ? pinnedResolution.wasClamped
      ? "clamped"
      : "aligned"
    : resilienceReadiness.layoutPinGuard;
  const switchDisabled = disabled || persistenceStatus === "unsupported";
  const captureDisabled = disabled
    || !enabled
    || persistenceStatus === "unsupported"
    || !onCapture;
  const clearDisabled = disabled || !hasSavedLayout;
  const handleCapture = () => {
    if (pinnedResolution) {
      onResolvePinnedLayout?.(pinnedResolution);
    }
    onCapture?.();
  };

  return (
    <section
      aria-labelledby={titleId}
      data-display-pin-guard={displayPinGuardState}
      className="min-w-0 rounded-lg border border-line/70 bg-card/70 p-2.5 [word-break:keep-all]"
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-raised text-fg-2"
        >
          <MonitorCog className="size-4" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id={titleId} className="min-w-0 text-xs font-semibold text-fg-2">
              {surfaceLabel} 창 배치
            </h2>
            <span
              className={cn(
                "inline-flex max-w-full items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs font-semibold leading-none",
                persistence.warning
                  ? "border-warn/35 bg-warn/10 text-warn"
                  : "border-good/35 bg-good/10 text-good"
              )}
            >
              {persistence.warning ? (
                <TriangleAlert className="size-2.5 shrink-0" aria-hidden />
              ) : (
                <CheckCircle2 className="size-2.5 shrink-0" aria-hidden />
              )}
              {persistence.label}
            </span>
          </div>
          <p id={descriptionId} className="mt-0.5 text-xs leading-relaxed text-fg-3">
            역할마다 위치와 크기를 따로 되살려요.
          </p>
        </div>
      </div>

      <div data-layout-controls className="mt-2 grid min-w-0 grid-cols-2 gap-1.5">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-describedby={`${descriptionId} ${statusId} ${privacyId}`}
          disabled={switchDisabled}
          onClick={() => onEnabledChange(!enabled)}
          className={cn(
            "col-span-2 flex min-h-11 min-w-0 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left outline-none",
            "transition-[border-color,background-color,color] duration-150 motion-reduce:transition-none",
            "focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-panel",
            "disabled:cursor-not-allowed disabled:border-line/80 disabled:bg-card",
            enabled
              ? "border-accent/45 bg-accent-soft text-fg"
              : "border-line bg-raised text-fg-2 hover:border-line-strong hover:text-fg"
          )}
        >
          <span className={cn("min-w-0 text-xs font-semibold leading-tight", enabled && !switchDisabled ? "text-fg" : "text-fg-2")}>
            위치·크기 기억
          </span>
          <SwitchIndicator checked={enabled} />
        </button>

        <button
          type="button"
          aria-describedby={`${descriptionId} ${statusId} ${privacyId}`}
          disabled={captureDisabled}
          onClick={handleCapture}
          className={cn(
            "inline-flex min-h-11 min-w-0 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-2",
            "text-xs font-semibold text-fg-2 outline-none transition-[border-color,background-color,color] duration-150",
            "hover:border-accent/40 hover:bg-accent-soft hover:text-fg motion-reduce:transition-none",
            "focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-panel",
            "disabled:cursor-not-allowed disabled:bg-card disabled:text-fg-2 disabled:hover:border-line disabled:hover:bg-card disabled:hover:text-fg-2"
          )}
        >
          <Save className="size-3.5 shrink-0" aria-hidden />
          현재 위치 저장
        </button>

        <button
          type="button"
          aria-describedby={`${statusId} ${privacyId}`}
          disabled={clearDisabled}
          onClick={onClear}
          className={cn(
            "inline-flex min-h-11 min-w-0 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-2",
            "text-xs font-semibold text-fg-2 outline-none transition-[border-color,background-color,color] duration-150",
            "hover:border-danger/40 hover:bg-danger/10 hover:text-danger motion-reduce:transition-none",
            "focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-panel",
            "disabled:cursor-not-allowed disabled:bg-card disabled:text-fg-2 disabled:hover:border-line disabled:hover:bg-card disabled:hover:text-fg-2"
          )}
        >
          <Trash2 className="size-3.5 shrink-0" aria-hidden />
          저장 배치 삭제
        </button>
      </div>

      <p
        id={statusId}
        role="status"
        aria-live="polite"
        className={cn(
          "mt-1.5 break-words text-xs leading-relaxed",
          persistence.warning ? "text-warn" : "text-fg-3"
        )}
      >
        {persistence.detail}
      </p>
      <p id={privacyId} className="mt-0.5 break-words text-xs leading-relaxed text-fg-3">
        창 위치와 크기, 그리고 되살리는 데 꼭 필요한 모니터 크기, 배율, 상대 배치 정보만 이 기기에 저장해요.
        모니터 이름과 ID, 작품, 세션, 계정 정보는 저장하지 않아요.
      </p>
    </section>
  );
}

export default StudioCompanionWindowLayoutControls;
