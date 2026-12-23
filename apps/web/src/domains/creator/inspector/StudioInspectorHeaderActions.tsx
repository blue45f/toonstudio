import { PanelRightOpen, Pin, Search } from "lucide-react";

import { setStudioInspectorPanelContextPinned } from "./inspector-panel-preferences";
import { useInspectorCopy } from "./studio-inspector-copy";
import { requestStudioCommandSearch } from "../studio-help-center-channel";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { SwitchIndicator } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils";

const ICON_CLASS = "size-11 shrink-0 rounded-lg border transition-colors duration-150";
const ICON_IDLE = "border-transparent text-fg-3 hover:border-line hover:bg-raised hover:text-fg";
const ROW_CLASS = "flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 text-start text-sm font-medium text-fg transition-colors hover:bg-raised";

/**
 * 작업 패널 머리의 지금 도구 설정·찾기·고정. 붙은 패널은 아이콘으로, 폰 시트는 `…` 안에서
 * 그림과 이름이 함께 보이는 줄로 그린다. 두 모양이 같은 처리기를 쓴다.
 */
export function StudioInspectorHeaderActions({ variant, descriptionId, settingsTarget, contextPinned, onOpenSettings, onDone }: {
  readonly variant: "icons" | "rows";
  readonly descriptionId: string;
  readonly settingsTarget: { readonly name: string; readonly description: string } | null;
  readonly contextPinned: boolean;
  readonly onOpenSettings: () => void;
  /** 줄을 고른 뒤 목록을 닫는다. */
  readonly onDone?: () => void;
}) {
  const copy = useInspectorCopy();
  const rows = variant === "rows";
  const settingsLabel = settingsTarget ? `${settingsTarget.name} · ${copy("openTarget")}` : "";
  const pinLabel = contextPinned ? copy("unpin") : copy("pin");
  const actions = (
    <>
      {settingsTarget ? (
        <button
          type="button"
          onClick={() => { onOpenSettings(); onDone?.(); }}
          aria-label={settingsLabel}
          aria-describedby={descriptionId}
          title={settingsLabel}
          data-inspector-priority="chrome"
          data-inspector-control-id="panel.chrome.open-current-settings"
          data-studio-inspector-context-cta="compact"
          className={cn(rows ? ROW_CLASS : ["grid place-items-center", ICON_CLASS, ICON_IDLE], STUDIO_FOCUS_RING)}
        >
          <PanelRightOpen size={rows ? 18 : 15} className="shrink-0" aria-hidden />
          {rows ? <span className="min-w-0 truncate">{settingsTarget.name}</span> : null}
          <span id={descriptionId} className="sr-only">{settingsTarget.description}</span>
        </button>
      ) : null}
      {/* 붙은 패널은 데스크톱에서 공용 찾기 줄을 쓴다. 좁은 화면은 같은 창을 이 패널 범위로 연다. */}
      <button
        type="button"
        onClick={() => { onDone?.(); requestStudioCommandSearch({ scope: "inspector" }); }}
        aria-label={copy("searchLabel")}
        title={`${copy("searchLabel")} (F1)`}
        data-inspector-priority="chrome"
        data-inspector-control-id="panel.chrome.search"
        data-studio-inspector-search-trigger="true"
        className={cn(rows ? ROW_CLASS : ["inline-flex items-center justify-center lg:hidden", ICON_CLASS, ICON_IDLE], STUDIO_FOCUS_RING)}
      >
        <Search size={rows ? 18 : 15} strokeWidth={1.75} className="shrink-0" aria-hidden />
        <span className={rows ? "min-w-0 truncate" : "sr-only"}>{rows ? copy("searchLabel") : copy("search")}</span>
      </button>
      <button
        type="button"
        onClick={() => setStudioInspectorPanelContextPinned(!contextPinned)}
        aria-label={pinLabel}
        aria-pressed={contextPinned}
        title={pinLabel}
        data-inspector-priority="chrome"
        data-inspector-control-id="panel.chrome.pin"
        data-testid="studio-inspector-context-pin"
        className={cn(
          rows ? ROW_CLASS : ["grid place-items-center", ICON_CLASS, contextPinned ? "border-line-strong bg-raised text-fg" : ICON_IDLE],
          STUDIO_FOCUS_RING,
        )}
      >
        <Pin size={rows ? 18 : 15} strokeWidth={1.75} fill={contextPinned ? "currentColor" : "none"} className="shrink-0" aria-hidden />
        {rows ? <><span className="min-w-0 flex-1 truncate">{copy("pin")}</span><SwitchIndicator checked={contextPinned} /></> : null}
      </button>
    </>
  );
  return rows ? <div data-studio-inspector-header-rows="true" className="flex flex-col">{actions}</div> : actions;
}
