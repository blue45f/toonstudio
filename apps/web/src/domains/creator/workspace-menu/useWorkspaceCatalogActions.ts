import { useEffect, useRef, type FormEvent, type RefObject } from "react";

import {
  duplicateStudioWorkspace,
  moveStudioWorkspace,
  overwriteStudioWorkspace,
  renameStudioWorkspace,
  resolveStudioWorkspace,
  saveStudioWorkspace,
  setStudioWorkspaceDeviceOverride,
  updateStudioWorkspacePreferences,
  type StudioWorkspaceDeviceKind,
  type StudioWorkspaceId,
  type StudioWorkspaceLayout,
  type StudioWorkspaceMoveDirection,
  type StudioWorkspaceState,
} from "../studio-workspaces";
import type {
  StudioResolvedWorkspace,
  StudioWorkspacePersistenceSnapshot,
} from "./workspace-menu-constants";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface UseWorkspaceCatalogActionsInput {
  readonly dialogRef: RefObject<HTMLElement | null>;
  readonly syncedState: StudioWorkspaceState;
  readonly activeWorkspace: StudioResolvedWorkspace | null;
  readonly liveLayout: StudioWorkspaceLayout;
  readonly overrideDevice: StudioWorkspaceDeviceKind;
  readonly newName: string;
  readonly renameWorkspaceId: string | null;
  readonly renameName: string;
  readonly reorderBlockedBySearch: boolean;
  readonly reorderBlockedNotice: string;
  readonly commitState: (next: StudioWorkspaceState) => StudioWorkspacePersistenceSnapshot;
  readonly announceCommitted: (message: string, result: StudioWorkspacePersistenceSnapshot) => void;
  readonly errorText: (error: unknown) => string;
  readonly setError: (message: string | null) => void;
  readonly setNotice: (message: string | null) => void;
  readonly setNoticeTone: (tone: "neutral" | "success" | "warning") => void;
  readonly setNewName: (value: string) => void;
  readonly setSaveFormOpen: (open: boolean) => void;
  readonly setRenameWorkspaceId: (id: string | null) => void;
  readonly setRenameName: (value: string) => void;
  readonly setConfirmDeleteId: (id: string | null) => void;
  readonly setActionsWorkspaceId: (id: string | null) => void;
  readonly requestWorkspaceSwitch: (id: StudioWorkspaceId, returnFocus?: HTMLElement | null) => void;
  readonly reloadActiveWorkspace: () => void;
  readonly commitActiveWorkspaceLayout: (layout: StudioWorkspaceLayout, message: string) => void;
}

export function createWorkspaceCatalogActions({
  dialogRef,
  syncedState,
  activeWorkspace,
  liveLayout,
  overrideDevice,
  newName,
  renameWorkspaceId,
  renameName,
  reorderBlockedBySearch,
  reorderBlockedNotice,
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
}: UseWorkspaceCatalogActionsInput) {
  function submitNewWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const next = saveStudioWorkspace(syncedState, newName, liveLayout);
      const result = commitState(next);
      setNewName("");
      setSaveFormOpen(false);
      announceCommitted(`“${next.customWorkspaces.at(-1)?.name ?? "내 작업공간"}” 작업공간을 만들었어요.`, result);
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function overwriteWorkspace(id: string) {
    if (id !== syncedState.activeWorkspaceId) return;
    try {
      const next = overwriteStudioWorkspace(syncedState, id, liveLayout);
      const workspace = resolveStudioWorkspace(next, id);
      const result = commitState(next);
      announceCommitted(`“${workspace?.name ?? "내 작업공간"}”의 배치를 업데이트했어요.`, result);
      setError(null);
      setConfirmDeleteId(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function reloadWorkspace(id: string, returnFocus?: HTMLElement | null) {
    if (id !== syncedState.activeWorkspaceId) return requestWorkspaceSwitch(id, returnFocus);
    reloadActiveWorkspace();
    setActionsWorkspaceId(null);
  }

  function beginRename(id: string, name: string) {
    setRenameWorkspaceId(id);
    setRenameName(name);
    setConfirmDeleteId(null);
    setError(null);
  }

  function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renameWorkspaceId) return;
    try {
      const result = commitState(renameStudioWorkspace(syncedState, renameWorkspaceId, renameName));
      setRenameWorkspaceId(null);
      setRenameName("");
      announceCommitted("작업공간 이름을 변경했어요.", result);
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function focusWorkspaceManagement(id: string) {
    globalThis.requestAnimationFrame(() => {
      const target = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>("[data-workspace-manage-trigger]") ?? [],
      ).find((element) => element.dataset.workspaceManageTrigger === id);
      target?.focus({ preventScroll: true });
    });
  }

  function duplicateWorkspace(id: string) {
    try {
      const previousIds = new Set(syncedState.customWorkspaces.map((w) => w.id));
      const next = duplicateStudioWorkspace(syncedState, id);
      const duplicate = next.customWorkspaces.find((w) => !previousIds.has(w.id));
      const result = commitState(next);
      announceCommitted(resolveJosa(`“${duplicate?.name ?? "작업공간 복사본"}”을(를) 만들었어요.`), result);
      if (duplicate) {
        setActionsWorkspaceId(duplicate.id);
        focusWorkspaceManagement(duplicate.id);
      }
      setConfirmDeleteId(null);
      setRenameWorkspaceId(null);
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function moveWorkspaceInCatalog(id: string, direction: StudioWorkspaceMoveDirection) {
    if (reorderBlockedBySearch) {
      setNotice(reorderBlockedNotice);
      setNoticeTone("neutral");
      return;
    }
    try {
      const workspace = resolveStudioWorkspace(syncedState, id);
      const result = commitState(moveStudioWorkspace(syncedState, id, direction));
      announceCommitted(resolveJosa(`“${workspace?.name ?? "내 작업공간"}”을(를) ${direction === "up" ? "위" : "아래"}로 옮겼어요.`), result);
      focusWorkspaceManagement(id);
      setConfirmDeleteId(null);
      setRenameWorkspaceId(null);
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function updateDevicePreferences(preferences: Parameters<typeof updateStudioWorkspacePreferences>[1]) {
    try {
      const result = commitState(updateStudioWorkspacePreferences(syncedState, preferences));
      announceCommitted("작업공간 전환 설정을 변경했어요.", result);
      setError(null);
    } catch (actionError) {
      setError(errorText(actionError));
    }
  }

  function changeDeviceOverride(
    override: Parameters<typeof setStudioWorkspaceDeviceOverride>[2],
    message: string,
  ) {
    if (!activeWorkspace) return;
    commitActiveWorkspaceLayout(
      setStudioWorkspaceDeviceOverride(activeWorkspace.layout, overrideDevice, override),
      message,
    );
  }

  return {
    submitNewWorkspace,
    overwriteWorkspace,
    reloadWorkspace,
    beginRename,
    submitRename,
    duplicateWorkspace,
    moveWorkspaceInCatalog,
    updateDevicePreferences,
    changeDeviceOverride,
  };
}

export function useWorkspaceMenuInteractionEffects({
  open,
  pendingWorkspaceId,
  saveFormOpen,
  renameWorkspaceId,
  dialogRef,
  triggerRef,
  switchGuardCancelRef,
  renameInputRef,
  newNameInputRef,
  onOutsideDismiss,
}: {
  readonly open: boolean;
  readonly pendingWorkspaceId: StudioWorkspaceId | null;
  readonly saveFormOpen: boolean;
  readonly renameWorkspaceId: string | null;
  readonly dialogRef: RefObject<HTMLElement | null>;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly switchGuardCancelRef: RefObject<HTMLButtonElement | null>;
  readonly renameInputRef: RefObject<HTMLInputElement | null>;
  readonly newNameInputRef: RefObject<HTMLInputElement | null>;
  readonly onOutsideDismiss: () => void;
}) {
  const dismissRef = useRef(onOutsideDismiss);
  dismissRef.current = onOutsideDismiss;

  useEffect(() => {
    if (!open || typeof globalThis.document === "undefined") return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (dialogRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      if (pendingWorkspaceId) return;
      dismissRef.current();
    }
    globalThis.document.addEventListener("pointerdown", handlePointerDown);
    return () => globalThis.document.removeEventListener("pointerdown", handlePointerDown);
  }, [dialogRef, open, pendingWorkspaceId, triggerRef]);

  useEffect(() => {
    if (!open || !pendingWorkspaceId) return;
    const frame = globalThis.requestAnimationFrame(() => {
      switchGuardCancelRef.current?.focus({ preventScroll: true });
    });
    return () => globalThis.cancelAnimationFrame(frame);
  }, [open, pendingWorkspaceId, switchGuardCancelRef]);

  useEffect(() => {
    if (!open || (!saveFormOpen && !renameWorkspaceId)) return;
    const frame = globalThis.requestAnimationFrame(() => {
      if (renameWorkspaceId) renameInputRef.current?.focus({ preventScroll: true });
      else newNameInputRef.current?.focus({ preventScroll: true });
    });
    return () => globalThis.cancelAnimationFrame(frame);
  }, [newNameInputRef, open, renameInputRef, renameWorkspaceId, saveFormOpen]);
}
