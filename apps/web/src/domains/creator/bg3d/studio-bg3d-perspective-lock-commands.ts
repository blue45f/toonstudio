import { computeStudioBg3dTwoPointPerspective } from "./studio-bg3d-lens";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";

interface Ports {
  blocked(): boolean;
  finish(): void;
  read(): StudioBg3dCameraSettings;
  update(patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>): boolean;
  report(message: string): void;
}

/** 기존 렌즈 명령 하나를 사용한다. 끄기는 구도를 바꾸지 않고 수직 회전만 다시 허용한다. */
export function createStudioBg3dPerspectiveLockCommands(ports: Ports) {
  return {
    apply(): void {
      if (ports.blocked()) return;
      ports.finish();
      const view = ports.read();
      if (view.twoPointLocked) return;
      if (view.projection === "orthographic") { ports.report("2점 투시 잠금은 원근 카메라에서 사용해 주세요."); return; }
      const corrected = computeStudioBg3dTwoPointPerspective(view);
      if (!corrected || Math.hypot(view.position[0] - view.target[0], view.position[2] - view.target[2]) < 0.01) {
        ports.report("정수직 시점에서는 2점 투시를 정의할 수 없어요. 카메라를 조금 기울여 주세요."); return;
      }
      ports.update(() => ({ twoPointLocked: true, target: corrected.target, lensShift: [view.lensShift?.[0] ?? 0, corrected.lensShiftY], up: [0, 1, 0] }));
    },
    reset(): void {
      if (ports.blocked()) return;
      ports.update(() => ({ twoPointLocked: false }));
    },
  };
}
