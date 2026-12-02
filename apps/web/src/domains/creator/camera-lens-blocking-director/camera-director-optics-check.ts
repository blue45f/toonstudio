/**
 * 카메라 연출 광학·관절·조명·역경직 점검 지연 번들 헬퍼.
 * - 단일 동적 청크로 연출 광학 점검 모듈 5종을 묶어 로드한다.
 */
import * as jointGuard from "../wasm64-wave7-sovereign";
import * as shakeQa from "../wasm64-wave28-panel-composition-motion-qa";
import * as propLock from "../wasm64-wave48-perspective-proportion-lock";
import * as lightDir from "../wasm64-wave57-kinematic-tension-lighting-director";
import * as camDir from "../wasm64-wave58-virtual-narrative-camera-director";

export interface DirectorOpticsCheckInput {
  readonly dutchTensionScore: number;
  readonly focalLengthMm: number;
}

export interface DirectorOpticsCheckResult {
  readonly canonValid: boolean;
  readonly swingClamped: boolean;
  readonly keyKelvin: number;
  readonly horizontalFovDeg: number;
  readonly hitStopCount: number;
}

export function runDirectorOpticsCheck(
  input: DirectorOpticsCheckInput,
): DirectorOpticsCheckResult {
  const knee = jointGuard.guardJointPoseQuaternion("knee", [-0.35, 0, 0, 0.936]);
  const canon = propLock.verifyProportionCanonInvariants(
    propLock.createProportionCanonFromPreset("rofan-modern-7.5-head"),
  );
  const cadence = lightDir.analyzeCreativeCadenceAndMood({
    strokes: [{ speedPxPerSec: 720, pressure: 0.7, durationMs: 160, curvatureJitter: 0.3 }],
    narrative: { actionIntensity: input.dutchTensionScore / 100 },
  });
  const rig = lightDir.solveDynamicCutLightingRig(cadence);
  const fov = camDir.computeCameraFovDegrees(input.focalLengthMm, 16 / 9);
  const shake = shakeQa.synthesizeSafeCameraShake({
    totalFrames: 30,
    fps: 60,
    seed: 7,
    impacts: [{ frameIndex: 6, traumaDelta: 0.5 }],
  });
  return {
    canonValid: canon.valid,
    swingClamped: knee.swingClamped,
    keyKelvin: rig.key.kelvin,
    horizontalFovDeg: fov.horizontalFovDeg,
    hitStopCount: shake.hitStopWindows.length,
  };
}
