import { PerspectiveCamera, Vector3, type Camera } from "three";

import type { StudioMannequinJointId } from "../studio-mannequin-model";
import type { StudioMannequinSceneFigure } from "../studio-mannequin-scene-figure";
import {
  DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE, normalizeStudioMannequinPerspective, studioMannequinPerspectiveGain,
  type StudioMannequinPerspectiveSettings,
} from "./studio-mannequin-perspective-settings";

const NO_GAINS: ReadonlyMap<StudioMannequinJointId, number> = new Map();

/** 포즈·원본 자산은 보존하고 현재 표시 그래프에만 카메라 기준 비례를 적용한다. */
export function createStudioMannequinPerspectiveController(input: {
  readonly getFigures: () => readonly StudioMannequinSceneFigure[];
  readonly getCamera: () => Camera;
  readonly initial?: StudioMannequinPerspectiveSettings;
}) {
  let settings = normalizeStudioMannequinPerspective(input.initial);
  let applied = false;
  let disposed = false;

  function sync(): void {
    if (disposed || (settings.strength === 0 && !applied)) return;
    const figures = input.getFigures();
    for (const figure of figures) figure.setPerspectiveScales?.(NO_GAINS);
    applied = false;
    if (settings.strength === 0) return;
    const camera = input.getCamera();
    camera.updateMatrixWorld(true);
    const fovDeg = camera instanceof PerspectiveCamera ? camera.fov : undefined;
    const planned = figures.map(figure => {
      figure.root.updateWorldMatrix(true, true);
      const joints = figure.joints();
      const center = joints.get("chest") ?? joints.get("pelvis");
      const gains = new Map<StudioMannequinJointId, number>();
      if (!center) return { figure, gains };
      const centerDepth = -center.getWorldPosition(new Vector3()).applyMatrix4(camera.matrixWorldInverse).z;
      const height = figure.spec().heightM * Math.abs(figure.root.getWorldScale(new Vector3()).y);
      for (const [jointId, joint] of joints) {
        const depth = -joint.getWorldPosition(new Vector3()).applyMatrix4(camera.matrixWorldInverse).z;
        gains.set(jointId, studioMannequinPerspectiveGain({
          jointId, depth, centerDepth, bodyHeight: height, fovDeg, settings,
        }));
      }
      return { figure, gains };
    });
    for (const plan of planned) plan.figure.setPerspectiveScales?.(plan.gains);
    applied = true;
  }

  return {
    sync,
    get: (): StudioMannequinPerspectiveSettings => ({ ...settings }),
    set(next: StudioMannequinPerspectiveSettings): void {
      if (disposed) return;
      settings = normalizeStudioMannequinPerspective(next);
      sync();
    },
    dispose(): void {
      if (disposed) return;
      settings = DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE;
      sync();
      disposed = true;
    },
  };
}
