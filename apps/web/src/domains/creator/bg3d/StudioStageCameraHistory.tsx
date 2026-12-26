import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dEditorModalHost } from "./StudioBg3dEditorModal";
import type { StudioBg3dCameraNavigationController } from "./studio-bg3d-camera-navigation-controller";

interface Props {
  readonly h: StudioBg3dEditorModalHost;
  readonly controller: StudioBg3dCameraNavigationController;
  readonly activeShotId: string | null;
  readonly busy: boolean;
}

/** 장면 실행 취소와 분리한다. 실제 뷰가 안정돼야 제어기가 이전·다음 시점을 확정한다. */
export function StudioStageCameraHistory({ h, controller, activeShotId, busy }: Props) {
  "use no memo";
  const bt = useBilingual("StudioStageCameraHistory");
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const locked = bt("구도 고정을 풀면 시점을 바꿀 수 있어요.", "Unlock framing to change the view.");
  const available = (direction: -1 | 1) => {
    const navigation = h.cameraNavigation;
    return !busy && h.open && !h.frozenCut && !h.cameraFrameLocked && !h.isTransforming
      && !h.placementActive && h.placementSession?.phase !== "preview"
      && !h.renderingThumbnail && !h.isUploadingModel && !h.isRestoringScene && !h.isCapturing
      && !h.isBatchRenderingShots && !h.captureInFlightRef?.current
      && !h.framingPreviews?.isCaptureOwner?.() && !h.outputPreview?.isCaptureOwner?.()
      && navigation?.controller === controller && !navigation.busy && !navigation.unavailableReason
      && state.activeShotId === activeShotId && state.ready && !state.restoring
      && (direction === -1 ? state.canBack : state.canForward);
  };
  const button = (direction: -1 | 1) => {
    const back = direction === -1;
    const label = back ? bt("이전 시점", "Prev. view") : bt("다음 시점", "Next view");
    const hint = back ? bt("편집 내용은 유지하고 카메라만 이전 시점으로 옮깁니다.", "Go back one view and keep your edits.")
      : bt("카메라만 다음 시점으로 옮깁니다.", "Go forward one view and keep your edits.");
    const enabled = available(direction);
    // 복구가 끝날 때까지 키보드 포커스를 유지한다.
    return <button type="button" aria-label={label} aria-keyshortcuts={back ? "Alt+X" : "Alt+Shift+X"}
      aria-disabled={!enabled} tabIndex={enabled ? 0 : -1} title={h.cameraFrameLocked ? locked : hint}
      className="flex min-h-11 min-w-11 touch-manipulation items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent aria-disabled:cursor-default aria-disabled:text-fg-3 aria-disabled:hover:bg-transparent"
      onClick={() => {
        // 촬영·잠금과 컷 변경은 헤더가 다시 그려지기 전에도 시작될 수 있다.
        if (!available(direction) || controller.getSnapshot() !== state) return;
        controller.step(direction);
      }}>
      {back && <ChevronLeft aria-hidden size={15} />}
      <span>{label}</span>
      {!back && <ChevronRight aria-hidden size={15} />}
    </button>;
  };
  return <div data-stage-camera-history role="group" aria-label={bt("카메라 시점 기록", "Camera view history")}
    aria-busy={state.restoring} className="flex shrink-0 items-center rounded-lg border border-line bg-card">
    {button(-1)}
    {button(1)}
  </div>;
}
