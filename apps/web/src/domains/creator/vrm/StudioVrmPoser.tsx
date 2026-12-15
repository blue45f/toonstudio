import { StudioSurfaceErrorBoundary } from "../workspace/StudioSurfaceErrorBoundary";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CharacterGraphicsGate } from "../character-platform/sculpt-workspace/CharacterGraphicsGate";

import { StudioVrmPoserDialog } from "./StudioVrmPoserDialog";
import { useStudioVrmPoserController } from "./useStudioVrmPoserController";

import type { StudioVrmPoserProps } from "./StudioVrmPoserTypes";
import type { StudioVrmPoserInsertResult } from "../scene-3d/studio-3d-insert-contract";

export type { StudioVrmPoserInsertResult } from "../scene-3d/studio-3d-insert-contract";

export type {
  CaptureState,
  CustomPose,
  LibraryStatus,
  LoadStatus,
  OrbitLike,
  PendingStudioVrmPersistentIkCommand,
  StudioVrmBroadcastCameraLease,
  StudioVrmIkTransaction,
  StudioVrmPoserProps,
  StudioVrmTexturePaintSettingsUpdate,
  TexturePaintPersistenceStatus,
  ViewportApi,
  VrmCreativePersistenceStatus,
} from "./StudioVrmPoserTypes";

function StudioVrmPoserSurface(props: StudioVrmPoserProps) {
  const { open } = props;
  const h = useStudioVrmPoserController(props);
  if (!open) return null;
  return <StudioVrmPoserDialog h={h} />;
}

export function StudioVrmPoser(props: StudioVrmPoserProps) {
  const bt = useBilingual("StudioVrmPoser");
  return (
    <StudioSurfaceErrorBoundary
      surfaceLabel={bt("3D VRM 포저", "3D VRM Poser")}
      detail={bt(
        "3D 화면을 그리는 중 문제가 생겨 VRM 포저만 안전하게 닫았어요. 그래픽 가속(WebGL)이 꺼져 있거나 메모리가 부족하면 이렇게 될 수 있어요. 현재 원고와 편집 기록은 그대로 보존되어 있어요.",
        "Something went wrong while drawing the 3D view, so only the VRM Poser was closed. This can happen when WebGL is off or memory is low. Your page and edit history are untouched.",
      )}
      exitLabel={bt("원고로 돌아가기", "Back to the page")}
      retryLabel={bt("다시 시도", "Try again")}
      onExit={props.onClose}
      resetKey={`vrm-poser:${props.open ? "open" : "closed"}`}
    >
      <CharacterGraphicsGate open={props.open} onClose={props.onClose}>
        {(admittedOpen) => <StudioVrmPoserSurface {...props} open={admittedOpen} />}
      </CharacterGraphicsGate>
    </StudioSurfaceErrorBoundary>
  );
}
