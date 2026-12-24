import { ChevronDown, LayoutPanelTop } from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import type { CreatorRoleId } from "@/shared/lib/creator-role-contract";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { resolveStudioWorkspaceRecommendation } from "./project/workspace-recommendation";
import { frozenStatus3Text } from "./studio-authoring-tools-status-i18n";
import {
  STUDIO_DEFAULT_WORKSPACES,
  STUDIO_WORKSPACE_MAX_CUSTOM,
  deleteStudioWorkspace,
  isStudioWorkspaceDirty,
  overwriteStudioWorkspace,
  reloadStudioWorkspace,
  resolveStudioWorkspace,
  saveStudioWorkspace,
  switchStudioWorkspace,
  updateStudioWorkspaceLiveLayout,
  type StudioWorkspaceDeviceKind,
  type StudioWorkspaceId,
  type StudioWorkspaceLayout,
  type StudioWorkspacePersistenceFailure,
  type StudioWorkspaceState,
} from "./studio-workspaces";
import {
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  studioChromeIconClass,
} from "./workspace/chrome-ui";
import {
  RECENT_WORKSPACE_LIMIT,
  StudioWorkspaceOwnerChangedError,
  WORKSPACE_SEARCH_THRESHOLD,
  createStudioWorkspaceCopyName,
  focusClass,
  matchesStudioWorkspaceQuery,
  trapTabKey,
  type StudioWorkspacePersistenceSnapshot,
  type StudioWorkspaceSearchEntry,
  type WorkspaceMenuMessages,
} from "./workspace-menu/workspace-menu-constants";
import { WorkspaceCurrentAndPresetsSection } from "./workspace-menu/WorkspaceCurrentAndPresetsSection";
import {
  WorkspaceDialogFooter,
  WorkspaceDialogHeader,
  WorkspaceManageTabs,
} from "./workspace-menu/WorkspaceDialogChrome";
import { WorkspaceManageCatalogSection } from "./workspace-menu/WorkspaceManageCatalogSection";
import { WorkspacePreferencesSection } from "./workspace-menu/WorkspacePreferencesSection";
import { StudioWorkspaceOverlayLayer } from "./workspace-menu/WorkspacePreviewCards";
import { WorkspaceSwitchGuardDialog } from "./workspace-menu/WorkspaceSwitchGuardDialog";
import {
  createWorkspaceCatalogActions,
  useWorkspaceMenuInteractionEffects,
} from "./workspace-menu/useWorkspaceCatalogActions";

export type { StudioWorkspacePersistenceSnapshot, StudioWorkspaceSearchEntry };

export interface StudioWorkspaceMenuProps {
  /** Opens the dialog on the first mount. Used by the intent-gated lazy launcher. */
  initialOpen?: boolean;
  /** Notifies the lazy launcher atomically when the initial dialog receives focus. */
  onInitialOpenReady?: (ready: true) => void;
  /** Persisted workspace catalog and preferences. */
  state: StudioWorkspaceState;
  /** 현재 인증 세대의 개인 직무이며 프로젝트 권한과는 분리한다. */
  readonly creatorRole?: CreatorRoleId | null;
  /**
   * Authoritative layout currently rendered by StudioPage, in authored form.
   *
   * StudioPage folds device adaptation back into `deviceOverrides` before handing it over, so this
   * is safe to store into the catalog directly — it is never one device's geometry in disguise.
   */
  liveLayout: StudioWorkspaceLayout;
  /**
   * 메뉴를 열 때 최근 입력 기기를 한 번 읽는다. 적용된 화면 기기와 다를 수 있으며,
   * 관리 중 표시와 편집 대상은 처음 읽은 값을 유지한다.
   */
  resolveDeviceKind?: () => StudioWorkspaceDeviceKind | null;
  /** 표시 배치의 기기. null은 저자 배치이며 undefined일 때만 기존 관측값을 쓴다. */
  appliedDeviceKind?: StudioWorkspaceDeviceKind | null;
  /** Result of loading or most recently persisting this owner's workspace state. */
  persistence: StudioWorkspacePersistenceSnapshot;
  /** Persists catalog, active selection, and device preferences. */
  onStateChange: (state: StudioWorkspaceState) => StudioWorkspacePersistenceSnapshot;
  /** Applies a switched or reloaded layout to the actual Studio controls. */
  onApplyLayout: (
    layout: StudioWorkspaceLayout,
    workspaceId?: StudioWorkspaceId,
  ) => void;
}

function errorText(error: unknown): string {
  if (error instanceof StudioWorkspaceOwnerChangedError) {
    return frozenStatus3Text("studio.frozenStatus3.wsMenu.errorOwnerChanged", "로그인 상태가 바뀌어 이전 계정의 작업공간 변경을 적용하지 않았어요. 메뉴를 다시 열어 주세요.");
  }
  if (error instanceof RangeError) {
    return error.message.includes("at most")
      ? frozenStatus3Text("studio.frozenStatus3.wsMenu.errorMaxWorkspaces", "내 작업공간은 최대 24개까지 저장할 수 있어요.")
      : frozenStatus3Text("studio.frozenStatus3.wsMenu.errorNotFound", "선택한 작업공간을 찾을 수 없어요. 목록을 다시 확인해 주세요.");
  }
  if (error instanceof TypeError) return frozenStatus3Text("studio.frozenStatus3.wsMenu.errorNameLength", "이름을 1~48자로 입력해 주세요.");
  return frozenStatus3Text("studio.frozenStatus3.wsMenu.errorChangeFailed", "작업공간을 변경하지 못했어요. 다시 시도해 주세요.");
}

function persistenceFailureText(
  failure: StudioWorkspacePersistenceFailure | null,
): string {
  switch (failure) {
    case "storage-unavailable":
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragStorageUnavailable", "브라우저 저장소를 사용할 수 없어");
    case "ownership-busy":
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragOwnershipBusy", "다른 Studio 탭이 로컬 저장소를 사용 중이라");
    case "read-failed":
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragReadFailed", "기존 저장 상태를 확인하지 못해");
    case "write-failed":
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragWriteFailed", "브라우저 저장에 실패해");
    case "verification-failed":
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragVerificationFailed", "저장 결과를 확인하지 못해");
    case "owner-mismatch":
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragOwnerMismatch", "사용자 전환 중 다른 계정의 저장을 막아");
    case "invalid-payload":
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragInvalidPayload", "저장 데이터가 올바르지 않아");
    case "payload-too-large":
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragPayloadTooLarge", "작업공간 설정 용량이 너무 커");
    default:
      return frozenStatus3Text("studio.frozenStatus3.wsMenu.fragNotSavedYet", "아직 브라우저에 저장하지 않아");
  }
}

function persistenceNotice(
  actionMessage: string,
  result: StudioWorkspacePersistenceSnapshot,
): string {
  const action = actionMessage.replace(/[.!?]+$/u, "");
  if (result.status === "persisted") {
    return frozenStatus3Text("studio.frozenStatus3.wsMenu.noticePersisted", { action }, "{action} · 이 기기 저장을 확인했어요.");
  }
  return frozenStatus3Text("studio.frozenStatus3.wsMenu.noticeSessionOnly", { action, reason: persistenceFailureText(result.failure) }, "{action} · {reason} 이 세션에서만 유지돼요.");
}

function readWorkspaceMenuMessages(): WorkspaceMenuMessages {
  return {
    emptyNoBuiltinMatch: frozenStatus3Text("studio.frozenStatus3.wsMenu.emptyNoBuiltinMatch", "일치하는 기본 작업공간이 없어요."),
    emptyNoSavedGuide: frozenStatus3Text("studio.frozenStatus3.wsMenu.emptyNoSavedGuide", "저장한 작업공간이 없어요. 관리에서 현재 배치를 저장할 수 있어요."),
    emptyNoSavedTitle: frozenStatus3Text("studio.frozenStatus3.wsMenu.emptyNoSavedTitle", "저장한 작업공간이 없어요."),
    emptyNoCustomMatch: frozenStatus3Text("studio.frozenStatus3.wsMenu.emptyNoCustomMatch", "일치하는 내 작업공간이 없어요."),
    builtinCannotEdit: frozenStatus3Text("studio.frozenStatus3.wsMenu.builtinCannotEdit", "기본 작업공간은 고칠 수 없어요. 복사본을 저장한 뒤 조정하세요."),
    limitReached: frozenStatus3Text("studio.frozenStatus3.wsMenu.limitReached", "내 작업공간이 24개라 사본을 만들 수 없어요. 취소한 뒤 하나를 삭제하거나 저장하지 않고 전환하세요."),
  };
}

export function StudioWorkspaceMenu({
  initialOpen = false,
  onInitialOpenReady,
  state,
  creatorRole,
  liveLayout,
  resolveDeviceKind,
  appliedDeviceKind,
  persistence,
  onStateChange,
  onApplyLayout,
}: StudioWorkspaceMenuProps) {
  const dialogId = useId();
  const titleId = useId();
  const descriptionId = useId();
  const switchGuardTitleId = useId();
  const switchGuardDescriptionId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const switchGuardRef = useRef<HTMLDivElement>(null);
  const switchGuardCancelRef = useRef<HTMLButtonElement>(null);
  const switchGuardReturnFocusRef = useRef<HTMLElement | null>(null);
  const newNameInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const manageEntryRef = useRef<HTMLButtonElement>(null);
  const manageBackRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(initialOpen);
  const [view, setView] = useState<"switch" | "manage">("switch");
  const [manageTab, setManageTab] = useState<"catalog" | "preferences">("catalog");
  const [query, setQuery] = useState("");
  const [builtinsExpanded, setBuiltinsExpanded] = useState(false);
  const [customExpanded, setCustomExpanded] = useState(() => state.customWorkspaces.length <= 4);
  const [saveFormOpen, setSaveFormOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [actionsWorkspaceId, setActionsWorkspaceId] = useState<string | null>(null);
  const [renameWorkspaceId, setRenameWorkspaceId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pendingWorkspaceId, setPendingWorkspaceId] = useState<StudioWorkspaceId | null>(null);
  const [recentWorkspaceIds, setRecentWorkspaceIds] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<"neutral" | "success" | "warning">("neutral");
  const [error, setError] = useState<string | null>(null);

  // Studio controls are authoritative. Fold them into the pure model before every action so an
  // autosaved catalog can never overwrite a more recent panel or quick-action change.
  const syncedState = updateStudioWorkspaceLiveLayout(state, liveLayout);
  const activeWorkspace = resolveStudioWorkspace(syncedState, syncedState.activeWorkspaceId);
  const activeIsCustom = syncedState.customWorkspaces.some((w) => w.id === syncedState.activeWorkspaceId);
  const [deviceKind] = useState<StudioWorkspaceDeviceKind | null>(() => resolveDeviceKind?.() ?? null);
  const [overrideDevice, setOverrideDevice] = useState<StudioWorkspaceDeviceKind>(() => deviceKind ?? "pen-display");
  const activeDeviceOverride = activeWorkspace?.layout.deviceOverrides[overrideDevice];
  const dirty = isStudioWorkspaceDirty(syncedState);
  const atCustomLimit = syncedState.customWorkspaces.length >= STUDIO_WORKSPACE_MAX_CUSTOM;
  const showSearch = STUDIO_DEFAULT_WORKSPACES.length + syncedState.customWorkspaces.length >= WORKSPACE_SEARCH_THRESHOLD;
  const filteredBuiltins = STUDIO_DEFAULT_WORKSPACES.filter((w) => matchesStudioWorkspaceQuery(w, query));
  const filteredCustom = syncedState.customWorkspaces.filter((w) => matchesStudioWorkspaceQuery(w, query));
  const normalizedRecentIds = [
    ...recentWorkspaceIds,
    ...syncedState.customWorkspaces.map((w) => w.id).reverse(),
  ].filter(
    (id, index, ids) =>
      id !== syncedState.activeWorkspaceId &&
      ids.indexOf(id) === index &&
      syncedState.customWorkspaces.some((w) => w.id === id),
  );
  const recentWorkspaces = normalizedRecentIds
    .slice(0, RECENT_WORKSPACE_LIMIT)
    .map((id) => resolveStudioWorkspace(syncedState, id))
    .filter((w) => w !== null);
  const pendingWorkspace = pendingWorkspaceId ? resolveStudioWorkspace(syncedState, pendingWorkspaceId) : null;
  const workspaceRecommendation = query.trim().length === 0
    ? resolveStudioWorkspaceRecommendation(STUDIO_DEFAULT_WORKSPACES, syncedState.activeWorkspaceId, creatorRole)
    : null;
  const builtinListExpanded = query.trim().length > 0 || builtinsExpanded;
  const customListExpanded = query.trim().length > 0 || customExpanded;
  const reorderBlockedBySearch = query.trim().length > 0;
  const searchResultCount = view === "manage" ? filteredCustom.length : filteredBuiltins.length + filteredCustom.length;
  const effectivePersistence = persistence;
  const messages = readWorkspaceMenuMessages();

  function commitState(next: StudioWorkspaceState): StudioWorkspacePersistenceSnapshot {
    const result = onStateChange(next);
    if (result.failure === "owner-mismatch") throw new StudioWorkspaceOwnerChangedError();
    return result;
  }

  function announceCommitted(successMessage: string, result: StudioWorkspacePersistenceSnapshot) {
    setNotice(persistenceNotice(successMessage, result));
    setNoticeTone(result.status === "persisted" ? "success" : "warning");
  }

  function resetTransientEditors() {
    setSaveFormOpen(false);
    setNewName("");
    setActionsWorkspaceId(null);
    setRenameWorkspaceId(null);
    setRenameName("");
    setConfirmDeleteId(null);
    setPendingWorkspaceId(null);
  }

  function closeMenu() {
    setOpen(false);
    setView("switch");
    setManageTab("catalog");
    setQuery("");
    resetTransientEditors();
    setError(null);
  }

  function navigateMenuView(targetView: "switch" | "manage") {
    setQuery("");
    resetTransientEditors();
    if (targetView === "manage") setCustomExpanded(true);
    setManageTab("catalog");
    setView(targetView);
    setNotice(null);
    setError(null);
    globalThis.requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: 0 });
      (targetView === "manage" ? manageBackRef : manageEntryRef).current?.focus({ preventScroll: true });
    });
  }

  useLayoutEffect(() => {
    if (!open || typeof globalThis.document === "undefined") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus =
      globalThis.document.activeElement instanceof HTMLElement
        ? globalThis.document.activeElement
        : null;
    const triggerAtOpen = triggerRef.current;
    const initial = dialog.querySelector<HTMLElement>(
      "[data-workspace-initial-focus]"
    );
    (initial ?? dialog).focus({ preventScroll: true });
    onInitialOpenReady?.(true);

    return () => {
      const returnTarget = triggerAtOpen?.isConnected
        ? triggerAtOpen
        : previousFocus?.isConnected
          ? previousFocus
          : null;
      returnTarget?.focus({ preventScroll: true });
    };
  }, [onInitialOpenReady, open]);

  useWorkspaceMenuInteractionEffects({
    open,
    pendingWorkspaceId,
    saveFormOpen,
    renameWorkspaceId,
    dialogRef,
    triggerRef,
    switchGuardCancelRef,
    renameInputRef,
    newNameInputRef,
    onOutsideDismiss: () => {
      setOpen(false);
      setQuery("");
      resetTransientEditors();
      setError(null);
    },
  });

  function handleTriggerClick() {
    if (open) {
      closeMenu();
      return;
    }
    setView("switch");
    setManageTab("catalog");
    setOpen(true);
    setNotice(null);
    setError(null);
  }

  function rememberRecentWorkspace(id: StudioWorkspaceId) {
    setRecentWorkspaceIds((current) =>
      [syncedState.activeWorkspaceId, ...current]
        .filter((candidate, index, ids) => candidate !== id && ids.indexOf(candidate) === index)
        .slice(0, RECENT_WORKSPACE_LIMIT),
    );
  }

  function completeWorkspaceSwitch(baseState: StudioWorkspaceState, id: StudioWorkspaceId) {
    const next = switchStudioWorkspace(baseState, id);
    rememberRecentWorkspace(id);
    commitState(next);
    onApplyLayout(next.liveLayout, next.activeWorkspaceId);
    closeMenu();
  }

  function requestWorkspaceSwitch(id: StudioWorkspaceId, returnFocus?: HTMLElement | null) {
    if (id === syncedState.activeWorkspaceId) {
      setNotice(dirty ? frozenStatus3Text("studio.frozenStatus3.wsMenu.noticeCurrentWorkspace", "현재 작업공간이에요. 변경을 버리려면 ‘저장된 배치 다시 불러오기’를 사용하세요.") : frozenStatus3Text("studio.frozenStatus3.wsMenu.noticeAlreadyActive", "이미 사용 중인 작업공간이에요."));
      setNoticeTone("neutral");
      setError(null);
      return;
    }
    if (dirty) {
      switchGuardReturnFocusRef.current = returnFocus ?? null;
      setPendingWorkspaceId(id);
      setSaveFormOpen(false);
      setActionsWorkspaceId(null);
      setRenameWorkspaceId(null);
      setConfirmDeleteId(null);
      setError(null);
      return;
    }
    try {
      completeWorkspaceSwitch(syncedState, id);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function cancelPendingSwitch() {
    setPendingWorkspaceId(null);
    const returnTarget = switchGuardReturnFocusRef.current;
    switchGuardReturnFocusRef.current = null;
    globalThis.requestAnimationFrame(() => {
      if (returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
      else dialogRef.current?.focus({ preventScroll: true });
    });
  }

  function discardAndSwitch() {
    if (!pendingWorkspaceId) return;
    try {
      completeWorkspaceSwitch(syncedState, pendingWorkspaceId);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function saveAndSwitch() {
    if (!pendingWorkspaceId || !activeWorkspace) return;
    try {
      const saved = activeIsCustom
        ? overwriteStudioWorkspace(syncedState, syncedState.activeWorkspaceId, liveLayout)
        : saveStudioWorkspace(syncedState, createStudioWorkspaceCopyName(activeWorkspace.name), liveLayout);
      completeWorkspaceSwitch(saved, pendingWorkspaceId);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function saveCurrentChanges() {
    if (!activeWorkspace) return;
    try {
      const next = activeIsCustom
        ? overwriteStudioWorkspace(syncedState, syncedState.activeWorkspaceId, liveLayout)
        : saveStudioWorkspace(syncedState, createStudioWorkspaceCopyName(activeWorkspace.name), liveLayout);
      const result = commitState(next);
      announceCommitted(
        activeIsCustom
          ? `“${activeWorkspace.name}”의 배치를 업데이트했어요.`
          : `“${createStudioWorkspaceCopyName(activeWorkspace.name)}” 작업공간을 만들었어요.`,
        result,
      );
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function reloadActiveWorkspace() {
    try {
      const next = reloadStudioWorkspace(syncedState);
      const result = commitState(next);
      onApplyLayout(next.liveLayout, next.activeWorkspaceId);
      announceCommitted(`“${activeWorkspace?.name ?? "현재 작업공간"}”의 저장된 배치를 다시 적용했어요.`, result);
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function handleEscape() {
    if (pendingWorkspaceId) return cancelPendingSwitch();
    if (renameWorkspaceId) {
      setRenameWorkspaceId(null);
      setRenameName("");
      setError(null);
      return;
    }
    if (confirmDeleteId) return setConfirmDeleteId(null);
    if (saveFormOpen) {
      setSaveFormOpen(false);
      setNewName("");
      setError(null);
      return;
    }
    if (actionsWorkspaceId) return setActionsWorkspaceId(null);
    if (query) return setQuery("");
    if (view === "manage") return navigateMenuView("switch");
    closeMenu();
  }

  function handleDialogKeyDownCapture(event: ReactKeyboardEvent<HTMLElement>) {
    const shortcutTarget = event.target instanceof Element
      ? event.target.closest<HTMLElement>("[data-workspace-manage-trigger]")
      : null;
    if (
      shortcutTarget?.dataset.workspaceManageTrigger &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      event.preventDefault();
      event.stopPropagation();
      moveWorkspaceInCatalog(shortcutTarget.dataset.workspaceManageTrigger, event.key === "ArrowUp" ? "up" : "down");
      return;
    }
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      handleEscape();
      return;
    }
    trapTabKey(event, pendingWorkspaceId ? switchGuardRef.current : dialogRef.current);
  }

  function stopNonDialogShortcutPropagation(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof Node) || !dialogRef.current?.contains(target)) event.stopPropagation();
  }

  function confirmDeleteWorkspace(id: string) {
    try {
      const deletingActive = syncedState.activeWorkspaceId === id;
      const workspace = resolveStudioWorkspace(syncedState, id);
      const next = deleteStudioWorkspace(syncedState, id);
      const result = commitState(next);
      if (deletingActive) onApplyLayout(next.liveLayout, next.activeWorkspaceId);
      setActionsWorkspaceId(null);
      setConfirmDeleteId(null);
      setRenameWorkspaceId(null);
      announceCommitted(resolveJosa(`“${workspace?.name ?? "내 작업공간"}”을(를) 삭제했어요.`), result);
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function commitActiveWorkspaceLayout(layout: StudioWorkspaceLayout, message: string) {
    try {
      const next = overwriteStudioWorkspace(syncedState, syncedState.activeWorkspaceId, layout);
      const result = commitState(next);
      onApplyLayout(next.liveLayout, next.activeWorkspaceId);
      announceCommitted(message, result);
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  const {
    submitNewWorkspace,
    overwriteWorkspace,
    reloadWorkspace,
    beginRename,
    submitRename,
    duplicateWorkspace,
    moveWorkspaceInCatalog,
    updateDevicePreferences,
    changeDeviceOverride,
  } = createWorkspaceCatalogActions({
    dialogRef,
    syncedState,
    activeWorkspace,
    liveLayout,
    overrideDevice,
    newName,
    renameWorkspaceId,
    renameName,
    reorderBlockedBySearch,
    reorderBlockedNotice: frozenStatus3Text("studio.frozenStatus3.wsMenu.noticeReorderSearch", "순서를 바꾸려면 검색어를 먼저 지워 주세요."),
    commitState,
    announceCommitted,
    errorText,
    setError,
    setNotice,
    setNoticeTone,
    setNewName,
    setSaveFormOpen,
    setRenameWorkspaceId,
    setRenameName,
    setConfirmDeleteId,
    setActionsWorkspaceId,
    requestWorkspaceSwitch,
    reloadActiveWorkspace,
    commitActiveWorkspaceLayout,
  });

  return (
    <div
      className={cn("relative inline-flex", open && "z-[100] isolate")}
      data-testid="studio-workspace-menu"
      data-studio-shortcut-boundary="true"
      onKeyDownCapture={stopNonDialogShortcutPropagation}
      onKeyUpCapture={stopNonDialogShortcutPropagation}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={handleTriggerClick}
        data-testid="studio-workspace-menu-toggle"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dialogId}
        aria-label={`작업공간: ${activeWorkspace?.name ?? "알 수 없음"}${dirty ? " 변경됨" : ""}${effectivePersistence.status === "session-only" ? " 세션" : ""}${dirty ? ", 저장되지 않은 배치 변경 있음" : ""}${effectivePersistence.status === "session-only" ? ", 변경은 이 세션에서만 유지" : ", 이 기기 저장 확인됨"}`}
        className={cn(
          // StudioWorkspaceMenuGate 트리거와 같은 칩 박스 규약(이름만 shrink, 배지는 shrink-0).
          // `overflow-hidden` 을 더하지 않는 이유는 그쪽 주석 참고 — 배지를 잘리게 만든다.
          "inline-flex min-h-11 max-w-52 items-center gap-2 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg pointer-coarse:min-h-11",
          open && "border-accent/60 bg-accent-soft text-fg",
          focusClass,
        )}
      >
        <LayoutPanelTop
          size={STUDIO_ICON_SIZE.toolCompact}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={studioChromeIconClass({ tone: "default" })}
        />
        <span className="min-w-0 truncate">{activeWorkspace?.name ?? "작업공간"}</span>
        {" "}
        {dirty ? (
          <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-xs font-bold", activeIsCustom ? "bg-warn/15 text-warn" : "bg-accent-soft text-fg-2")}>
            {activeIsCustom ? "변경됨" : "배치 변경됨"}
          </span>
        ) : null}
        {" "}
        {effectivePersistence.status === "session-only" ? (
          <span className="shrink-0 rounded-full bg-cool/15 px-1.5 py-0.5 text-xs font-bold text-cool">
            세션
          </span>
        ) : null}
        <ChevronDown
          size={STUDIO_ICON_SIZE.contextMenu}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={cn("ml-auto shrink-0 transition-transform", open && "rotate-180", studioChromeIconClass({ tone: "default" }))}
        />
      </button>

      {/* Always portal: desktop menubar scroll/stacking must not clip the dialog. */}
      <StudioWorkspaceOverlayLayer portal>
        <button
          type="button"
          aria-label="작업공간 메뉴 닫기"
          tabIndex={-1}
          hidden={!open}
          onClick={() => { if (!pendingWorkspaceId) closeMenu(); }}
          className="fixed inset-0 z-[99] cursor-default bg-canvas/75 lg:hidden"
        />

        <section
          ref={dialogRef}
          id={dialogId}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          tabIndex={-1}
          hidden={!open}
          onKeyDownCapture={handleDialogKeyDownCapture}
          onKeyUpCapture={(event) => event.stopPropagation()}
          className={cn(
            "fixed z-[100] flex max-h-[calc(100dvh-1rem)] min-h-0 flex-col overflow-hidden rounded-lg border border-line-strong bg-panel shadow-xl",
            "inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))] bottom-[max(0.5rem,env(safe-area-inset-bottom))]",
            "lg:inset-x-auto lg:bottom-auto lg:right-3 lg:top-14 lg:h-auto lg:max-h-[min(42rem,calc(100dvh-5rem))] lg:w-96",
          )}
          data-testid="studio-workspace-dialog"
          data-studio-shortcut-boundary="true"
        >
          <div
            className={cn("flex min-h-0 flex-1 flex-col", pendingWorkspaceId && "pointer-events-none select-none")}
            aria-hidden={pendingWorkspaceId ? true : undefined}
          >
            <WorkspaceDialogHeader
              titleId={titleId}
              descriptionId={descriptionId}
              view={view}
              dirty={dirty}
              activeWorkspaceName={activeWorkspace?.name}
              manageBackRef={manageBackRef}
              onReturnToSwitcher={() => navigateMenuView("switch")}
              onCloseMenu={closeMenu}
            />
            <WorkspaceManageTabs
              dialogId={dialogId}
              view={view}
              manageTab={manageTab}
              onSelectManageTab={(tab) => {
                setManageTab(tab);
                setQuery("");
                resetTransientEditors();
                globalThis.requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }));
              }}
            />
            <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3 [scrollbar-gutter:stable]">
              <div aria-live="polite" aria-atomic="true">
                {error ? <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">{error}</p> : null}
                {notice && !error ? (
                  <p role="status" className={cn("rounded-lg border px-3 py-2 text-xs", noticeTone === "success" && "border-good/30 bg-good/10 text-good", noticeTone === "warning" && "border-warn/35 bg-warn/10 text-warn", noticeTone === "neutral" && "border-line bg-raised text-fg-2")}>
                    {notice}
                  </p>
                ) : null}
              </div>
              <WorkspaceCurrentAndPresetsSection
                dialogId={dialogId}
                titleId={titleId}
                view={view}
                manageTab={manageTab}
                syncedState={syncedState}
                activeWorkspace={activeWorkspace}
                activeIsCustom={activeIsCustom}
                dirty={dirty}
                atCustomLimit={atCustomLimit}
                recentWorkspaces={recentWorkspaces}
                workspaceRecommendation={workspaceRecommendation}
                showSearch={showSearch}
                query={query}
                searchResultCount={searchResultCount}
                builtinListExpanded={builtinListExpanded}
                customListExpanded={customListExpanded}
                filteredBuiltins={filteredBuiltins}
                filteredCustom={filteredCustom}
                messages={messages}
                onSaveCurrentChanges={saveCurrentChanges}
                onReloadActiveWorkspace={reloadActiveWorkspace}
                onRequestWorkspaceSwitch={requestWorkspaceSwitch}
                onQueryChange={setQuery}
                onToggleBuiltinsExpanded={() => setBuiltinsExpanded((current) => !current)}
                onToggleCustomExpanded={() => setCustomExpanded((current) => !current)}
              />
              <WorkspaceManageCatalogSection
                dialogId={dialogId}
                titleId={titleId}
                view={view}
                manageTab={manageTab}
                syncedState={syncedState}
                dirty={dirty}
                atCustomLimit={atCustomLimit}
                query={query}
                reorderBlockedBySearch={reorderBlockedBySearch}
                customListExpanded={customListExpanded}
                filteredCustom={filteredCustom}
                saveFormOpen={saveFormOpen}
                newName={newName}
                newNameInputRef={newNameInputRef}
                actionsWorkspaceId={actionsWorkspaceId}
                renameWorkspaceId={renameWorkspaceId}
                renameName={renameName}
                renameInputRef={renameInputRef}
                confirmDeleteId={confirmDeleteId}
                messages={messages}
                onToggleCustomExpanded={() => setCustomExpanded((current) => !current)}
                onToggleSaveForm={() => { setSaveFormOpen((c) => !c); setRenameWorkspaceId(null); setConfirmDeleteId(null); setError(null); }}
                onCancelSaveForm={() => { setSaveFormOpen(false); setNewName(""); setError(null); }}
                onNewNameChange={setNewName}
                onSubmitNewWorkspace={submitNewWorkspace}
                onRequestWorkspaceSwitch={requestWorkspaceSwitch}
                onToggleActionsWorkspace={(id, currentlyOpen) => { setActionsWorkspaceId(currentlyOpen ? null : id); setRenameWorkspaceId(null); setConfirmDeleteId(null); setError(null); }}
                onOverwriteWorkspace={overwriteWorkspace}
                onReloadWorkspace={reloadWorkspace}
                onBeginRename={beginRename}
                onRenameNameChange={setRenameName}
                onCancelRename={() => { setRenameWorkspaceId(null); setRenameName(""); setError(null); }}
                onSubmitRename={submitRename}
                onDuplicateWorkspace={duplicateWorkspace}
                onMoveWorkspaceInCatalog={moveWorkspaceInCatalog}
                onStartDeleteConfirm={(id) => { setConfirmDeleteId(id); setRenameWorkspaceId(null); setError(null); }}
                onCancelDeleteConfirm={() => setConfirmDeleteId(null)}
                onConfirmDeleteWorkspace={confirmDeleteWorkspace}
              />
              <WorkspacePreferencesSection
                titleId={titleId}
                view={view}
                manageTab={manageTab}
                syncedState={syncedState}
                activeWorkspace={activeWorkspace}
                activeIsCustom={activeIsCustom}
                liveLayout={liveLayout}
                deviceKind={deviceKind}
                appliedDeviceKind={appliedDeviceKind}
                overrideDevice={overrideDevice}
                activeDeviceOverride={activeDeviceOverride}
                builtinCannotEditMessage={messages.builtinCannotEdit}
                onSelectOverrideDevice={setOverrideDevice}
                onUpdateDevicePreferences={updateDevicePreferences}
                onChangeDeviceOverride={changeDeviceOverride}
              />
            </div>
            <WorkspaceDialogFooter
              dialogId={dialogId}
              view={view}
              manageEntryRef={manageEntryRef}
              effectivePersistence={effectivePersistence}
              failureReasonText={effectivePersistence.failure ? persistenceFailureText(effectivePersistence.failure) : null}
              onOpenManage={() => navigateMenuView("manage")}
            />
          </div>
          <WorkspaceSwitchGuardDialog
            switchGuardRef={switchGuardRef}
            switchGuardCancelRef={switchGuardCancelRef}
            switchGuardTitleId={switchGuardTitleId}
            switchGuardDescriptionId={switchGuardDescriptionId}
            pendingWorkspaceId={pendingWorkspaceId}
            activeWorkspace={activeWorkspace}
            pendingWorkspace={pendingWorkspace}
            activeIsCustom={activeIsCustom}
            atCustomLimit={atCustomLimit}
            limitReachedMessage={messages.limitReached}
            onCancelPendingSwitch={cancelPendingSwitch}
            onDiscardAndSwitch={discardAndSwitch}
            onSaveAndSwitch={saveAndSwitch}
          />
        </section>
      </StudioWorkspaceOverlayLayer>
    </div>
  );
}
