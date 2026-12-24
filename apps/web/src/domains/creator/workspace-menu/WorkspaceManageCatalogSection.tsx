import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  LayoutPanelTop,
  MoreHorizontal,
  PencilLine,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import type { FormEvent, RefObject } from "react";

import {
  STUDIO_WORKSPACE_MAX_CUSTOM,
  STUDIO_WORKSPACE_NAME_MAX_LENGTH,
  type StudioCustomWorkspace,
  type StudioWorkspaceId,
  type StudioWorkspaceMoveDirection,
  type StudioWorkspaceState,
} from "../studio-workspaces";
import {
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  studioChromeIconClass,
} from "../workspace/chrome-ui";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  AUXILIARY_TEXT_CLASS,
  focusClass,
  type WorkspaceMenuMessages,
} from "./workspace-menu-constants";

export interface WorkspaceManageCatalogProps {
  readonly dialogId: string;
  readonly titleId: string;
  readonly view: "switch" | "manage";
  readonly manageTab: "catalog" | "preferences";
  readonly syncedState: StudioWorkspaceState;
  readonly dirty: boolean;
  readonly atCustomLimit: boolean;
  readonly query: string;
  readonly reorderBlockedBySearch: boolean;
  readonly customListExpanded: boolean;
  readonly filteredCustom: readonly StudioCustomWorkspace[];
  readonly saveFormOpen: boolean;
  readonly newName: string;
  readonly newNameInputRef: RefObject<HTMLInputElement | null>;
  readonly actionsWorkspaceId: string | null;
  readonly renameWorkspaceId: string | null;
  readonly renameName: string;
  readonly renameInputRef: RefObject<HTMLInputElement | null>;
  readonly confirmDeleteId: string | null;
  readonly messages: Pick<WorkspaceMenuMessages, "emptyNoSavedTitle" | "emptyNoCustomMatch">;
  readonly onToggleCustomExpanded: () => void;
  readonly onToggleSaveForm: () => void;
  readonly onCancelSaveForm: () => void;
  readonly onNewNameChange: (value: string) => void;
  readonly onSubmitNewWorkspace: (event: FormEvent<HTMLFormElement>) => void;
  readonly onRequestWorkspaceSwitch: (
    id: StudioWorkspaceId,
    returnFocus?: HTMLElement | null,
  ) => void;
  readonly onToggleActionsWorkspace: (id: string, currentlyOpen: boolean) => void;
  readonly onOverwriteWorkspace: (id: string) => void;
  readonly onReloadWorkspace: (id: string, returnFocus?: HTMLElement | null) => void;
  readonly onBeginRename: (id: string, name: string) => void;
  readonly onRenameNameChange: (value: string) => void;
  readonly onCancelRename: () => void;
  readonly onSubmitRename: (event: FormEvent<HTMLFormElement>) => void;
  readonly onDuplicateWorkspace: (id: string) => void;
  readonly onMoveWorkspaceInCatalog: (id: string, direction: StudioWorkspaceMoveDirection) => void;
  readonly onStartDeleteConfirm: (id: string) => void;
  readonly onCancelDeleteConfirm: () => void;
  readonly onConfirmDeleteWorkspace: (id: string) => void;
}

export function WorkspaceManageCatalogSection({
  dialogId,
  titleId,
  view,
  manageTab,
  syncedState,
  dirty,
  atCustomLimit,
  query,
  reorderBlockedBySearch,
  customListExpanded,
  filteredCustom,
  saveFormOpen,
  newName,
  newNameInputRef,
  actionsWorkspaceId,
  renameWorkspaceId,
  renameName,
  renameInputRef,
  confirmDeleteId,
  messages,
  onToggleCustomExpanded,
  onToggleSaveForm,
  onCancelSaveForm,
  onNewNameChange,
  onSubmitNewWorkspace,
  onRequestWorkspaceSwitch,
  onToggleActionsWorkspace,
  onOverwriteWorkspace,
  onReloadWorkspace,
  onBeginRename,
  onRenameNameChange,
  onCancelRename,
  onSubmitRename,
  onDuplicateWorkspace,
  onMoveWorkspaceInCatalog,
  onStartDeleteConfirm,
  onCancelDeleteConfirm,
  onConfirmDeleteWorkspace,
}: WorkspaceManageCatalogProps) {
  return (
    <section
      hidden={view !== "manage" || manageTab !== "catalog"}
      aria-labelledby={`${titleId}-custom`}
      data-workspace-view="manage-catalog"
    >
      <h3 id={`${titleId}-custom`}>
        <button
          type="button"
          onClick={onToggleCustomExpanded}
          aria-expanded={customListExpanded}
          aria-controls={`${dialogId}-custom-list`}
          className={cn(
            "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg",
            focusClass,
          )}
        >
          {customListExpanded ? (
            <ChevronDown
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
          ) : (
            <ChevronRight
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
          )}
          <span className="min-w-0 flex-1 truncate">내 작업공간</span>
          <span className={cn("shrink-0 tabular-nums font-normal text-fg-3", AUXILIARY_TEXT_CLASS)}>
            {query
              ? `${filteredCustom.length}/${syncedState.customWorkspaces.length}개`
              : `${syncedState.customWorkspaces.length}/${STUDIO_WORKSPACE_MAX_CUSTOM}`}
          </span>
        </button>
      </h3>

      <div id={`${dialogId}-custom-list`} hidden={!customListExpanded} className="mt-1.5">
        {reorderBlockedBySearch && syncedState.customWorkspaces.length > 1 ? (
          <p role="status" className="mb-1.5 rounded-lg border border-line bg-raised px-3 py-2 text-xs text-fg-2">
            전체 순서를 바꾸려면 검색어를 지워 주세요.
          </p>
        ) : null}
        <button
          type="button"
          onClick={onToggleSaveForm}
          aria-expanded={saveFormOpen}
          aria-controls={`${dialogId}-save-form`}
          disabled={atCustomLimit}
          className={cn(
            "inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line px-3 text-xs font-bold text-fg-2 transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 lg:min-h-9",
            focusClass,
          )}
        >
          <Save
            size={STUDIO_ICON_SIZE.toolCompact}
            strokeWidth={STUDIO_ICON_STROKE}
            aria-hidden
            className={studioChromeIconClass({ tone: "default" })}
          /> 현재 배치를 새 작업공간으로 저장
        </button>

        <form
          id={`${dialogId}-save-form`}
          hidden={!saveFormOpen}
          onSubmit={onSubmitNewWorkspace}
          className="mt-1.5 rounded-lg border border-accent/35 bg-accent-soft/40 p-2"
        >
          <label htmlFor={`${dialogId}-new-name`} className="text-xs font-bold text-fg-2">
            새 작업공간 이름
          </label>
          <input
            ref={newNameInputRef}
            id={`${dialogId}-new-name`}
            value={newName}
            onChange={(event) => onNewNameChange(event.currentTarget.value)}
            maxLength={STUDIO_WORKSPACE_NAME_MAX_LENGTH}
            autoComplete="off"
            placeholder="예: 야간 채색"
            className={cn(
              "mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none placeholder:text-fg-3",
              focusClass,
            )}
          />
          <div className="mt-2 grid min-w-0 grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onCancelSaveForm}
              className={cn("min-h-11 min-w-0 rounded-lg text-xs font-bold text-fg-2 hover:bg-raised", focusClass)}
            >
              취소
            </button>
            <button
              type="submit"
              className={cn("min-h-11 min-w-0 rounded-lg bg-accent text-xs font-bold text-on-accent hover:bg-accent-2", focusClass)}
            >
              저장
            </button>
          </div>
        </form>

        {syncedState.customWorkspaces.length === 0 ? (
          <div className="mt-1.5 rounded-lg border border-dashed border-line px-3 py-4 text-center">
            <p className="text-xs font-semibold text-fg-2">{messages.emptyNoSavedTitle}</p>
            <p className="mt-1 text-xs leading-relaxed text-fg-3">
              현재 패널과 주요 도구 배치를 이름 붙여 다시 사용할 수 있어요.
            </p>
          </div>
        ) : filteredCustom.length === 0 ? (
          <p className="mt-1.5 rounded-lg border border-dashed border-line px-3 py-3 text-center text-xs text-fg-3">
            {messages.emptyNoCustomMatch}
          </p>
        ) : (
          <div className="mt-1.5 space-y-1.5">
            {filteredCustom.map((workspace) => {
              const active = syncedState.activeWorkspaceId === workspace.id;
              const actionsOpen = actionsWorkspaceId === workspace.id;
              const renaming = renameWorkspaceId === workspace.id;
              const confirmingDelete = confirmDeleteId === workspace.id;
              const catalogIndex = syncedState.customWorkspaces.findIndex(
                (candidate) => candidate.id === workspace.id,
              );
              const canMoveUp = catalogIndex > 0;
              const canMoveDown =
                catalogIndex >= 0 &&
                catalogIndex < syncedState.customWorkspaces.length - 1;
              return (
                <article
                  key={workspace.id}
                  className="min-w-0 rounded-lg border border-line bg-card"
                  data-workspace-kind="custom"
                  data-workspace-id={workspace.id}
                >
                  <div className="flex min-w-0 items-stretch">
                    <button
                      type="button"
                      onClick={(event) => onRequestWorkspaceSwitch(workspace.id, event.currentTarget)}
                      disabled={active}
                      aria-current={active ? "true" : undefined}
                      aria-label={`${workspace.name}${active ? ", 현재 작업공간" : ", 작업공간으로 전환"}`}
                      className={cn(
                        "flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-l-lg px-3 py-2 text-left transition-colors hover:bg-raised pointer-coarse:min-h-11",
                        active && "bg-accent-soft/60 text-fg",
                        "disabled:cursor-default disabled:opacity-100",
                        focusClass,
                      )}
                    >
                      <LayoutPanelTop
                        size={STUDIO_ICON_SIZE.toolCompact}
                        strokeWidth={STUDIO_ICON_STROKE}
                        aria-hidden
                        className={studioChromeIconClass({ tone: "default", active })}
                      />
                      <span className="min-w-0 flex-1 truncate text-xs font-bold text-fg-2">
                        {workspace.name}
                      </span>
                      {active ? (
                        <span className="shrink-0 text-xs font-bold text-accent">
                          {dirty ? "현재 · 변경됨" : "현재"}
                        </span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleActionsWorkspace(workspace.id, actionsOpen)}
                      aria-label={`${workspace.name} 관리`}
                      aria-expanded={actionsOpen}
                      aria-controls={`${dialogId}-${workspace.id}-actions`}
                      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                      data-workspace-manage-trigger={workspace.id}
                      className={cn(
                        "grid size-11 shrink-0 place-items-center rounded-r-lg border-l border-line text-fg-3 transition-colors hover:bg-raised hover:text-fg",
                        actionsOpen && "bg-raised text-fg",
                        focusClass,
                      )}
                    >
                      <MoreHorizontal
                        size={STUDIO_ICON_SIZE.nav}
                        strokeWidth={STUDIO_ICON_STROKE}
                        aria-hidden
                        className={studioChromeIconClass({ tone: "default" })}
                      />
                    </button>
                  </div>

                  <div
                    id={`${dialogId}-${workspace.id}-actions`}
                    hidden={!actionsOpen}
                    className="min-w-0 border-t border-line p-2"
                  >
                    <div className="grid min-w-0 grid-cols-2 gap-1.5">
                      {active ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onOverwriteWorkspace(workspace.id)}
                            className={cn("inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-normal rounded-lg bg-raised px-2 text-center text-xs font-bold leading-tight text-fg-2 hover:text-fg", focusClass)}
                          >
                            <Save
                              size={STUDIO_ICON_SIZE.contextMenu}
                              strokeWidth={STUDIO_ICON_STROKE}
                              aria-hidden
                              className={studioChromeIconClass({ tone: "default" })}
                            /> 변경 저장
                          </button>
                          <button
                            type="button"
                            onClick={(event) => onReloadWorkspace(workspace.id, event.currentTarget)}
                            className={cn("inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-normal rounded-lg bg-raised px-2 text-center text-xs font-bold leading-tight text-fg-2 hover:text-fg", focusClass)}
                          >
                            <RotateCcw
                              size={STUDIO_ICON_SIZE.contextMenu}
                              strokeWidth={STUDIO_ICON_STROKE}
                              aria-hidden
                              className={studioChromeIconClass({ tone: "default" })}
                            /> 다시 불러오기
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={(event) => onRequestWorkspaceSwitch(workspace.id, event.currentTarget)}
                          className={cn("col-span-2 inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-normal rounded-lg bg-raised px-2 text-center text-xs font-bold leading-tight text-fg-2 hover:text-fg", focusClass)}
                        >
                          <LayoutPanelTop
                            size={STUDIO_ICON_SIZE.contextMenu}
                            strokeWidth={STUDIO_ICON_STROKE}
                            aria-hidden
                            className={studioChromeIconClass({ tone: "default" })}
                          /> 이 배치로 전환
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onBeginRename(workspace.id, workspace.name)}
                        className={cn("inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-normal rounded-lg bg-raised px-2 text-center text-xs font-bold leading-tight text-fg-2 hover:text-fg", focusClass)}
                      >
                        <PencilLine
                          size={STUDIO_ICON_SIZE.contextMenu}
                          strokeWidth={STUDIO_ICON_STROKE}
                          aria-hidden
                          className={studioChromeIconClass({ tone: "default" })}
                        /> 이름 변경
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateWorkspace(workspace.id)}
                        disabled={atCustomLimit}
                        aria-label={`${workspace.name} 저장된 배치 복제`}
                        className={cn(
                          "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-normal rounded-lg bg-raised px-2 text-center text-xs font-bold leading-tight text-fg-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45",
                          focusClass,
                        )}
                      >
                        <Copy
                          size={STUDIO_ICON_SIZE.contextMenu}
                          strokeWidth={STUDIO_ICON_STROKE}
                          aria-hidden
                          className={studioChromeIconClass({ tone: "default" })}
                        /> 저장 배치 복제
                      </button>
                      <button
                        type="button"
                        onClick={() => onMoveWorkspaceInCatalog(workspace.id, "up")}
                        disabled={!canMoveUp || reorderBlockedBySearch}
                        aria-label={`${workspace.name} 위로 이동`}
                        aria-keyshortcuts="Alt+ArrowUp"
                        className={cn(
                          "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-raised px-2 text-xs font-bold text-fg-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-35",
                          focusClass,
                        )}
                      >
                        <ArrowUp
                          size={STUDIO_ICON_SIZE.contextMenu}
                          strokeWidth={STUDIO_ICON_STROKE}
                          aria-hidden
                          className={studioChromeIconClass({ tone: "default" })}
                        /> 위로
                      </button>
                      <button
                        type="button"
                        onClick={() => onMoveWorkspaceInCatalog(workspace.id, "down")}
                        disabled={!canMoveDown || reorderBlockedBySearch}
                        aria-label={`${workspace.name} 아래로 이동`}
                        aria-keyshortcuts="Alt+ArrowDown"
                        className={cn(
                          "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-raised px-2 text-xs font-bold text-fg-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-35",
                          focusClass,
                        )}
                      >
                        <ArrowDown
                          size={STUDIO_ICON_SIZE.contextMenu}
                          strokeWidth={STUDIO_ICON_STROKE}
                          aria-hidden
                          className={studioChromeIconClass({ tone: "default" })}
                        /> 아래로
                      </button>
                      <button
                        type="button"
                        onClick={() => onStartDeleteConfirm(workspace.id)}
                        className={cn("col-span-2 inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-normal rounded-lg bg-bad/10 px-2 text-center text-xs font-bold leading-tight text-bad hover:bg-bad/15", focusClass)}
                      >
                        <Trash2
                          size={STUDIO_ICON_SIZE.contextMenu}
                          strokeWidth={STUDIO_ICON_STROKE}
                          aria-hidden
                          className={studioChromeIconClass({ tone: "danger" })}
                        /> 삭제
                      </button>
                    </div>

                    <form
                      hidden={!renaming}
                      onSubmit={onSubmitRename}
                      className="mt-2 border-t border-line pt-2"
                    >
                      <label htmlFor={`${dialogId}-${workspace.id}-rename`} className="text-xs font-bold text-fg-2">
                        작업공간 이름 변경
                      </label>
                      <input
                        ref={renaming ? renameInputRef : undefined}
                        id={`${dialogId}-${workspace.id}-rename`}
                        value={renaming ? renameName : workspace.name}
                        onChange={(event) => onRenameNameChange(event.currentTarget.value)}
                        maxLength={STUDIO_WORKSPACE_NAME_MAX_LENGTH}
                        autoComplete="off"
                        className={cn("mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg outline-none", focusClass)}
                      />
                      <div className="mt-1.5 grid min-w-0 grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={onCancelRename}
                          className={cn("min-h-11 min-w-0 rounded-lg text-xs font-bold text-fg-2 hover:bg-raised", focusClass)}
                        >
                          취소
                        </button>
                        <button
                          type="submit"
                          className={cn("min-h-11 min-w-0 rounded-lg bg-accent text-xs font-bold text-on-accent hover:bg-accent-2", focusClass)}
                        >
                          이름 저장
                        </button>
                      </div>
                    </form>

                    <div
                      role="alert"
                      hidden={!confirmingDelete}
                      className="mt-2 border-t border-bad/25 pt-2"
                    >
                      <p className="text-xs leading-relaxed text-fg-2">
                        {resolveJosa(`“${workspace.name}”을(를) 삭제할까요? 원고 내용은 삭제되지 않아요.`)}
                        {active && dirty ? " 저장하지 않은 배치 변경도 사라져요." : ""}
                      </p>
                      <div className="mt-1.5 grid min-w-0 grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={onCancelDeleteConfirm}
                          className={cn("min-h-11 min-w-0 rounded-lg text-xs font-bold text-fg-2 hover:bg-raised", focusClass)}
                        >
                          유지
                        </button>
                        <button
                          type="button"
                          onClick={() => onConfirmDeleteWorkspace(workspace.id)}
                          className={cn("min-h-11 min-w-0 rounded-lg bg-bad text-xs font-bold text-fg hover:brightness-110", focusClass)}
                        >
                          작업공간 삭제
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
