import { StudioOffice2dCanvas } from "./office2d/StudioOffice2dCanvas";
import { StudioVirtualSpaceLegacyStage } from "./office2d/StudioVirtualSpaceStages";
import { normalizeStudioVirtualStageKind, type StudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";
import { studioVirtualDecorationStateForWorld } from "./studio-virtual-space-decoration-layout";
import type { StudioVirtualSpacePhaserCanvasProps } from "./studio-virtual-space-phaser-canvas-model";
import { WorkstationSpaceContext, type WorkstationSpace } from "./use-studio-workstation-notebook";

type LogicalStageProps = Pick<
  StudioVirtualSpacePhaserCanvasProps,
  | "manifest"
  | "snapshot"
  | "bridge"
  | "selfDisplayName"
  | "onRuntimeMetrics"
  | "onNpcInteract"
  | "onLocalState"
  | "onInteract"
  | "onInteractSheet"
  | "onNearbyInteractionChange"
  | "onPortal"
  | "onZoneChange"
  | "onNearbyNpcsChange"
  | "onEngineStatusChange"
>;

export interface StudioVirtualSpaceStageSurfaceProps {
  readonly workstationSpace?: WorkstationSpace;
  readonly stageKind: StudioVirtualStageKind;
  readonly logical: LogicalStageProps;
  readonly twoD: Omit<StudioVirtualSpacePhaserCanvasProps, keyof LogicalStageProps>;
}

/** 각 2D renderer에 명시적인 논리 입력과 표현 설정만 전달한다(3D 스테이지 경로는 비활성화). */
export function StudioVirtualSpaceStageSurface({ stageKind, logical, twoD, workstationSpace }: StudioVirtualSpaceStageSurfaceProps) {
  const normalizedStageKind = normalizeStudioVirtualStageKind(stageKind);
  // 저장·실행 취소 원본은 유지하고, 화면에는 이동 판정과 같은 월드 좌표를 전달한다.
  const decorations = twoD.decorations ? studioVirtualDecorationStateForWorld(twoD.decorations, logical.manifest) : undefined;
  return <WorkstationSpaceContext.Provider value={workstationSpace ?? null}>
    {normalizedStageKind === "legacy"
      ? <StudioVirtualSpaceLegacyStage {...twoD} {...logical} decorations={decorations} />
      : <StudioOffice2dCanvas {...twoD} {...logical} decorations={decorations} />}
  </WorkstationSpaceContext.Provider>;
}
