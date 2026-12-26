import { useEffect } from "react";

import type { StudioMannequinGuideVisibility, StudioMannequinJointLockMap } from "./studio-mannequin-kinematics";
import type { StudioMannequinSceneHandle } from "./studio-mannequin-scene";
import type { StudioMannequinFigureEcorcheState } from "./studio-mannequin-scene-figure";

interface SceneSettings extends StudioMannequinFigureEcorcheState {
  readonly jointLocks: StudioMannequinJointLockMap;
  readonly scapulohumeralRhythm: boolean;
  readonly guideVisibility: StudioMannequinGuideVisibility;
  readonly quadView: boolean;
  readonly cameraFovDeg: number;
}

export function useStudioMannequinSceneSettings(readyScene: StudioMannequinSceneHandle | null, {
  surfaceMode, expression, pectoralVolume, muscleDefinition, fingerPose, leftSplayDeg, rightSplayDeg,
  jointLocks, scapulohumeralRhythm, guideVisibility, quadView, cameraFovDeg,
}: SceneSettings) {
  // 같은 설정이어도 WebGL 재연결로 교체된 인형에는 다시 적용한다. 저장 상태나 포즈 이력은 건드리지 않는다.
  useEffect(() => {
    readyScene?.setEcorcheState?.({ surfaceMode, expression, pectoralVolume, muscleDefinition, fingerPose, leftSplayDeg, rightSplayDeg });
  }, [readyScene, surfaceMode, expression, pectoralVolume, muscleDefinition, fingerPose, leftSplayDeg, rightSplayDeg]);

  useEffect(() => { readyScene?.setJointLocks?.(jointLocks); }, [readyScene, jointLocks]);
  useEffect(() => {
    readyScene?.setScapulohumeralRhythm?.(scapulohumeralRhythm);
  }, [readyScene, scapulohumeralRhythm]);
  useEffect(() => { readyScene?.setGuideVisibility?.(guideVisibility); }, [readyScene, guideVisibility]);
  useEffect(() => { readyScene?.setQuadView?.(quadView); }, [readyScene, quadView]);
  useEffect(() => { readyScene?.setCameraFovDeg?.(cameraFovDeg); }, [readyScene, cameraFovDeg]);
}
