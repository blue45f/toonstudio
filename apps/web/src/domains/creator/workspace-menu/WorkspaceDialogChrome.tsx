import { ChevronLeft, ChevronRight, LayoutPanelTop, Settings2, X } from "lucide-react";
import type { RefObject } from "react";

import {
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  studioChromeIconClass,
} from "../workspace/chrome-ui";
import { cn } from "@/shared/lib/utils";
import {
  focusClass,
  type StudioWorkspacePersistenceSnapshot,
} from "./workspace-menu-constants";

export function WorkspaceDialogHeader({
  titleId,
  descriptionId,
  view,
  dirty,
  activeWorkspaceName,
  manageBackRef,
  onReturnToSwitcher,
  onCloseMenu,
}: {
  readonly titleId: string;
  readonly descriptionId: string;
  readonly view: "switch" | "manage";
  readonly dirty: boolean;
  readonly activeWorkspaceName: string | undefined;
  readonly manageBackRef: RefObject<HTMLButtonElement | null>;
  readonly onReturnToSwitcher: () => void;
  readonly onCloseMenu: () => void;
}) {
  return (
    <header className="flex shrink-0 items-start gap-2 border-b border-line px-3 py-3">
      <button
        ref={manageBackRef}
        type="button"
        hidden={view !== "manage"}
        onClick={onReturnToSwitcher}
        aria-label="빠른 작업공간 전환으로 돌아가기"
        className={cn(
          "grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg",
          focusClass,
        )}
      >
        <ChevronLeft
          size={STUDIO_ICON_SIZE.rail}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={studioChromeIconClass({ tone: "default" })}
        />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id={titleId} className="truncate text-sm font-bold text-fg">
            {view === "manage" ? "작업공간 관리" : "작업공간"}
          </h2>
          <span
            aria-label={dirty ? "저장된 작업공간 배치와 다름" : "저장된 작업공간 배치와 일치"}
            className={cn(
              "shrink-0 rounded-full px-1.5 py-0.5 text-xs font-bold",
              dirty ? "bg-warn/15 text-warn" : "bg-good/15 text-good",
            )}
          >
            {dirty ? "변경됨" : "배치 일치"}
          </span>
        </div>
        <p id={descriptionId} className="mt-1 truncate text-xs text-fg-3">
          {view === "manage"
            ? "저장·복제·순서·기기 설정"
            : `${activeWorkspaceName ?? "작업공간"} · 패널과 주요 도구 배치`}
        </p>
      </div>
      <button
        type="button"
        onClick={onCloseMenu}
        aria-label="작업공간 메뉴 닫기"
        className={cn(
          "grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg",
          focusClass,
        )}
      >
        <X
          size={STUDIO_ICON_SIZE.nav}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={studioChromeIconClass({ tone: "default" })}
        />
      </button>
    </header>
  );
}

export function WorkspaceManageTabs({
  dialogId,
  view,
  manageTab,
  onSelectManageTab,
}: {
  readonly dialogId: string;
  readonly view: "switch" | "manage";
  readonly manageTab: "catalog" | "preferences";
  readonly onSelectManageTab: (tab: "catalog" | "preferences") => void;
}) {
  return (
    <div
      id={`${dialogId}-management-tabs`}
      role="group"
      aria-label="작업공간 관리 보기"
      hidden={view !== "manage"}
      className="grid shrink-0 grid-cols-2 gap-1.5 border-b border-line bg-card/50 px-3 py-2"
    >
      {([
        ["catalog", "내 작업공간", LayoutPanelTop],
        ["preferences", "전환 설정", Settings2],
      ] as const).map(([tab, label, Icon]) => {
        const selected = manageTab === tab;
        return (
          <button
            key={tab}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelectManageTab(tab)}
            className={cn(
              "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-bold",
              selected
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-panel text-fg-2 hover:bg-raised",
              focusClass,
            )}
          >
            <Icon
              size={STUDIO_ICON_SIZE.subtab}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function WorkspaceDialogFooter({
  dialogId,
  view,
  manageEntryRef,
  effectivePersistence,
  failureReasonText,
  onOpenManage,
}: {
  readonly dialogId: string;
  readonly view: "switch" | "manage";
  readonly manageEntryRef: RefObject<HTMLButtonElement | null>;
  readonly effectivePersistence: StudioWorkspacePersistenceSnapshot;
  readonly failureReasonText: string | null;
  readonly onOpenManage: () => void;
}) {
  return (
    <footer
      className={cn(
        "shrink-0 space-y-2 border-t px-3 py-2.5",
        effectivePersistence.status === "persisted"
          ? "border-line bg-card/70"
          : effectivePersistence.failure
            ? "border-warn/30 bg-warn/5"
            : "border-line bg-card/70",
      )}
    >
      <button
        ref={manageEntryRef}
        type="button"
        hidden={view !== "switch"}
        onClick={onOpenManage}
        aria-controls={`${dialogId}-management-tabs`}
        className={cn(
          "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-left text-xs font-bold text-fg-2 hover:border-accent/40 hover:bg-raised hover:text-fg",
          focusClass,
        )}
      >
        <Settings2
          size={STUDIO_ICON_SIZE.toolCompact}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={studioChromeIconClass({ tone: "default" })}
        />
        <span className="min-w-0 flex-1 truncate">작업공간 관리</span>
        <ChevronRight
          size={STUDIO_ICON_SIZE.contextMenu}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={studioChromeIconClass({ tone: "default" })}
        />
      </button>
      <p
        role="status"
        className={cn(
          "text-xs leading-relaxed",
          effectivePersistence.status === "session-only" && effectivePersistence.failure
            ? "text-warn"
            : "text-fg-3",
        )}
      >
        {effectivePersistence.status === "persisted"
          ? "이 기기 저장 확인됨"
          : failureReasonText
            ? `${failureReasonText} 이 세션에서만 유지`
            : "아직 이 기기에 저장되지 않음 · 변경하면 저장 여부 확인"}
        {" · "}현재 브라우저와 계정 범위 · 원고와 AI 설정은 포함하지 않아요.
      </p>
    </footer>
  );
}
