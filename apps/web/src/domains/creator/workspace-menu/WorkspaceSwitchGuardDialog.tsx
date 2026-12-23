import { Save } from "lucide-react";
import type { RefObject } from "react";

import type { StudioWorkspaceId } from "../studio-workspaces";
import {
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  studioChromeIconClass,
} from "../workspace/chrome-ui";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  createStudioWorkspaceCopyName,
  focusClass,
  type StudioResolvedWorkspace,
} from "./workspace-menu-constants";

export interface WorkspaceSwitchGuardDialogProps {
  readonly switchGuardRef: RefObject<HTMLDivElement | null>;
  readonly switchGuardCancelRef: RefObject<HTMLButtonElement | null>;
  readonly switchGuardTitleId: string;
  readonly switchGuardDescriptionId: string;
  readonly pendingWorkspaceId: StudioWorkspaceId | null;
  readonly activeWorkspace: StudioResolvedWorkspace | null;
  readonly pendingWorkspace: StudioResolvedWorkspace | null;
  readonly activeIsCustom: boolean;
  readonly atCustomLimit: boolean;
  readonly limitReachedMessage: string;
  readonly onCancelPendingSwitch: () => void;
  readonly onDiscardAndSwitch: () => void;
  readonly onSaveAndSwitch: () => void;
}

export function WorkspaceSwitchGuardDialog({
  switchGuardRef,
  switchGuardCancelRef,
  switchGuardTitleId,
  switchGuardDescriptionId,
  pendingWorkspaceId,
  activeWorkspace,
  pendingWorkspace,
  activeIsCustom,
  atCustomLimit,
  limitReachedMessage,
  onCancelPendingSwitch,
  onDiscardAndSwitch,
  onSaveAndSwitch,
}: WorkspaceSwitchGuardDialogProps) {
  return (
    <div
      ref={switchGuardRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={switchGuardTitleId}
      aria-describedby={switchGuardDescriptionId}
      tabIndex={-1}
      hidden={!pendingWorkspaceId}
      className="absolute inset-0 z-10 grid place-items-center overflow-y-auto overscroll-contain bg-canvas/85 p-3"
      data-testid="studio-workspace-switch-guard"
    >
      <div className="w-full max-w-sm rounded-lg border border-line-strong bg-panel p-4 shadow-xl">
        <span className="grid size-9 place-items-center rounded-lg bg-warn/15 text-warn">
          <Save
            size={STUDIO_ICON_SIZE.nav}
            strokeWidth={STUDIO_ICON_STROKE}
            aria-hidden
            className={studioChromeIconClass({ tone: "danger" })}
          />
        </span>
        <h3 id={switchGuardTitleId} className="mt-3 text-sm font-bold text-fg">
          변경을 저장하고 전환할까요?
        </h3>
        <p id={switchGuardDescriptionId} className="mt-1.5 text-xs leading-relaxed text-fg-2">
          {resolveJosa(`“${activeWorkspace?.name ?? "현재 작업공간"}”의 배치가 바뀌었어요. “${pendingWorkspace?.name ?? "선택한 작업공간"}”(으)로 바꾸기 전에 저장 방법을 고르세요.`)}
        </p>
        {!activeIsCustom ? (
          <p className="mt-2 text-xs leading-relaxed text-fg-3">
            기본 작업공간은 고칠 수 없어서 “{createStudioWorkspaceCopyName(activeWorkspace?.name ?? "작업공간")}”으로 저장해요.
          </p>
        ) : null}
        <div className="mt-4 grid min-w-0 gap-1.5">
          <button
            ref={switchGuardCancelRef}
            type="button"
            onClick={onCancelPendingSwitch}
            className={cn("min-h-11 min-w-0 rounded-lg border border-line text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg", focusClass)}
          >
            취소
          </button>
          <button
            type="button"
            onClick={onDiscardAndSwitch}
            className={cn("min-h-11 min-w-0 rounded-lg border border-warn/40 bg-warn/10 px-3 text-xs font-bold text-warn hover:bg-warn/15", focusClass)}
          >
            저장하지 않고 전환
          </button>
          <button
            type="button"
            onClick={onSaveAndSwitch}
            disabled={!activeIsCustom && atCustomLimit}
            aria-describedby={!activeIsCustom && atCustomLimit ? `${switchGuardDescriptionId}-limit` : undefined}
            className={cn("min-h-11 min-w-0 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-45", focusClass)}
          >
            {activeIsCustom ? "변경 저장 후 전환" : "사본 저장 후 전환"}
          </button>
        </div>
        {!activeIsCustom && atCustomLimit ? (
          <p id={`${switchGuardDescriptionId}-limit`} className="mt-2 text-xs leading-relaxed text-warn">
            {limitReachedMessage}
          </p>
        ) : null}
        <p className="mt-3 text-xs text-fg-3">Esc를 누르면 전환을 취소해요.</p>
      </div>
    </div>
  );
}
