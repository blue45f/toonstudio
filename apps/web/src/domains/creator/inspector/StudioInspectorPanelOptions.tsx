import { ChevronDown, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { useSyncExternalStore, type ReactNode, type RefObject } from "react";

import {
  resetStudioInspectorDockSide,
  setStudioInspectorDockSide,
  useStudioInspectorDockSide,
} from "./inspector-dock";
import {
  getServerStudioInspectorPanelState,
  getStudioInspectorPanelState,
  resetStudioInspectorPanelState,
  setStudioInspectorPanelCompactPrimaryTabs,
  setStudioInspectorPanelPrimaryTabVisible,
  subscribeStudioInspectorPanelState,
} from "./inspector-panel-preferences";
import { PRIMARY_TAB_COPY, PRIMARY_TAB_ICONS, useInspectorCopy } from "./studio-inspector-copy";
import { STUDIO_INSPECTOR_PRIMARY_TABS, type StudioInspectorLayout } from "../studio-inspector-layout";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { SwitchIndicator } from "@/shared/components/ui/switch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 작업 패널 머리의 `…`. 폰 시트에서는 머리에서 옮겨 온 줄이 먼저 오고 구성은 접기 안에 있다. */
export function StudioInspectorPanelOptions({ id, panelRef, activeTab, onClose, sheetActions }: {
  readonly id: string;
  readonly panelRef: RefObject<HTMLDivElement | null>;
  readonly activeTab: StudioInspectorLayout["primary"];
  readonly onClose: () => void;
  readonly sheetActions?: ReactNode;
}) {
  const copy = useInspectorCopy(), bt = useBilingual("studio.inspector");
  const dockSide = useStudioInspectorDockSide();
  const panelState = useSyncExternalStore(
    subscribeStudioInspectorPanelState,
    getStudioInspectorPanelState,
    getServerStudioInspectorPanelState,
  );
  const tabCount = `${panelState.visiblePrimaryTabs.length}/${STUDIO_INSPECTOR_PRIMARY_TABS.length}`;
  const body = (
    <>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="mb-1 text-xs font-semibold text-fg-2">
          {copy("visibleTabs")}
        </legend>
        <div className="grid grid-cols-3 gap-1">
          {STUDIO_INSPECTOR_PRIMARY_TABS.map((tabId) => {
            const Icon = PRIMARY_TAB_ICONS[tabId];
            const visible = panelState.visiblePrimaryTabs.includes(tabId);
            const active = activeTab === tabId;
            const cannotHide = visible
              && (active || panelState.visiblePrimaryTabs.length === 1);
            const disabledReason = active
              ? bt("지금 열려 있는 탭은 다른 탭으로 옮긴 뒤 숨길 수 있어요.", "Switch to another tab before hiding this one.")
              : bt("작업 패널에는 탭이 하나 이상 있어야 해요.", "The panel needs at least one tab.");
            return (
              <button
                key={tabId}
                type="button"
                aria-label={visible
                  ? bt(`${copy(PRIMARY_TAB_COPY[tabId])} 탭 숨기기`, `Hide ${copy(PRIMARY_TAB_COPY[tabId])} tab`)
                  : bt(`${copy(PRIMARY_TAB_COPY[tabId])} 탭 표시하기`, `Show ${copy(PRIMARY_TAB_COPY[tabId])} tab`)}
                aria-pressed={visible}
                disabled={cannotHide}
                title={cannotHide ? disabledReason : undefined}
                onClick={() =>
                  setStudioInspectorPanelPrimaryTabVisible(tabId, !visible)
                }
                data-inspector-priority="chrome"
                data-inspector-control-id={`panel.chrome.visible.${tabId}`}
                data-studio-inspector-tab-visibility={tabId}
                className={cn(
                  "flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-md border px-1 text-xs font-semibold transition-colors",
                  visible
                    ? "border-accent/45 bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-3 hover:bg-raised hover:text-fg",
                  cannotHide && "cursor-not-allowed opacity-55",
                  STUDIO_FOCUS_RING,
                )}
              >
                <Icon size={13} aria-hidden />
                <span className="truncate">{copy(PRIMARY_TAB_COPY[tabId])}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <button
        type="button"
        aria-pressed={panelState.compactPrimaryTabs}
        onClick={() =>
          setStudioInspectorPanelCompactPrimaryTabs(
            !panelState.compactPrimaryTabs,
          )
        }
        data-inspector-priority="chrome"
        data-inspector-control-id="panel.chrome.compact-tabs"
        className={cn(
          "mt-2 flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5 text-left transition-colors",
          panelState.compactPrimaryTabs
            ? "border-accent/45 bg-accent-soft text-accent"
            : "border-line bg-panel text-fg-2 hover:bg-raised",
          STUDIO_FOCUS_RING,
        )}
      >
        <span className="min-w-0">
          <span className="block truncate text-xs font-semibold">{copy("compactTabs")}</span>
          <span className="block truncate text-xs text-fg-3">
            {copy("compactTabsHint")}
          </span>
        </span>
        <SwitchIndicator checked={panelState.compactPrimaryTabs} />
      </button>
      <button
        type="button"
        aria-pressed={dockSide === "left"}
        onClick={() =>
          setStudioInspectorDockSide(dockSide === "left" ? "right" : "left")
        }
        data-inspector-priority="chrome"
        data-inspector-control-id="panel.chrome.dock-side"
        data-studio-inspector-dock-side={dockSide}
        className={cn(
          "mt-2 flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5 text-left transition-colors",
          dockSide === "left"
            ? "border-accent/45 bg-accent-soft text-accent"
            : "border-line bg-panel text-fg-2 hover:bg-raised",
          STUDIO_FOCUS_RING,
        )}
      >
        <span className="min-w-0">
          <span className="block truncate text-xs font-semibold">{copy("dockSide")}</span>
          <span className="block truncate text-xs text-fg-3">
            {copy("dockSideHint")}
          </span>
        </span>
        <SwitchIndicator checked={dockSide === "left"} />
      </button>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-line/60 pt-2">
        <p className="min-w-0 text-xs leading-relaxed text-fg-3">
          {copy("hiddenSearchHint")}
        </p>
        <button
          type="button"
          onClick={() => {
            resetStudioInspectorPanelState();
            resetStudioInspectorDockSide();
          }}
          data-inspector-priority="chrome"
          data-inspector-control-id="panel.chrome.reset"
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-line bg-panel px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg",
            STUDIO_FOCUS_RING,
          )}
        >
          <RotateCcw size={13} aria-hidden />
          {copy("resetPanel")}
        </button>
      </div>
    </>
  );
  return (
    <div
      ref={panelRef}
      id={id}
      role="dialog"
      aria-modal="false"
      aria-label={copy("options")}
      data-testid="studio-inspector-panel-options"
      data-studio-inspector-panel-options-surface="popover"
      className="absolute inset-x-1 top-[calc(100%+0.375rem)] z-50 max-h-[65dvh] overflow-y-auto overscroll-contain rounded-lg border border-line bg-card p-2 shadow-[var(--elevation-2)]"
    >
      {sheetActions ? (
        <>
          {sheetActions}
          <details className="group border-t border-line/60 pt-1">
            <summary className={cn("flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-lg px-2.5 text-sm font-medium text-fg hover:bg-raised [&::-webkit-details-marker]:hidden", STUDIO_FOCUS_RING)}>
              <SlidersHorizontal size={18} strokeWidth={1.75} className="shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{copy("options")}</span>
              <span className="text-xs tabular-nums text-fg-3">{tabCount}</span>
              <ChevronDown size={16} className="shrink-0 text-fg-3 transition-transform duration-[var(--motion-fast)] ease-[var(--ease-out)] group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
            </summary>
            <div className="pt-2">{body}</div>
          </details>
        </>
      ) : (
        <>
          <div className="mb-2 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-fg">{copy("options")}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{copy("optionsHint")}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <span className="px-1.5 py-0.5 text-xs font-semibold tabular-nums text-fg-3">{tabCount}</span>
              <button
                type="button"
                onClick={onClose}
                aria-label={copy("closeOptions")}
                className={cn("grid size-11 shrink-0 place-items-center rounded-md text-fg-3 transition-colors hover:bg-raised hover:text-fg", STUDIO_FOCUS_RING)}
              >
                <X size={14} strokeWidth={1.75} aria-hidden />
              </button>
            </div>
          </div>
          {body}
        </>
      )}
    </div>
  );
}
