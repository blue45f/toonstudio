import type { StudioMannequinJointId } from "../studio-mannequin-model";

export interface StudioMannequinPerspectiveSettings {
  readonly profile: "simple" | "comic";
  readonly strength: number;
}

export const DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE: StudioMannequinPerspectiveSettings =
  Object.freeze({ profile: "simple", strength: 0 });

/** 저장 문서와 UI의 같은 입력 경계. 기존 문서는 0%로 열어 원래 체형을 유지한다. */
export function normalizeStudioMannequinPerspective(input: unknown): StudioMannequinPerspectiveSettings {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE;
  const profile = "profile" in input && input.profile === "comic" ? "comic" : "simple";
  const raw = "strength" in input ? input.strength : undefined;
  const strength = typeof raw === "number" && Number.isFinite(raw) ? Math.round(Math.min(200, Math.max(0, raw))) : 0;
  return { profile, strength };
}

const PART_WEIGHT: Readonly<Partial<Record<StudioMannequinJointId, number>>> = {
  pelvis: 0, spine: 0.18, chest: 0.24, neck: 0.6, head: 1,
  leftShoulder: 0.35, rightShoulder: 0.35,
  leftUpperArm: 0.55, rightUpperArm: 0.55, leftLowerArm: 0.9, rightLowerArm: 0.9,
  leftHand: 1.25, rightHand: 1.25,
  leftUpperLeg: 0.45, rightUpperLeg: 0.45, leftLowerLeg: 0.8, rightLowerLeg: 0.8,
  leftFoot: 1.1, rightFoot: 1.1,
};

/** 카메라 쪽 부위는 키우고 먼 부위는 줄이는 독립적인 작화용 비례 변형이다. */
export function studioMannequinPerspectiveGain(input: {
  readonly jointId: StudioMannequinJointId;
  readonly depth: number;
  readonly centerDepth: number;
  readonly bodyHeight: number;
  readonly fovDeg?: number;
  readonly settings: StudioMannequinPerspectiveSettings;
}): number {
  const settings = normalizeStudioMannequinPerspective(input.settings);
  if (settings.strength === 0 || !Number.isFinite(input.depth) || !Number.isFinite(input.centerDepth)
    || input.depth <= 0.05 || input.centerDepth <= 0.05 || !Number.isFinite(input.bodyHeight) || input.bodyHeight <= 0) return 1;
  const span = Math.max(input.bodyHeight * 0.5, input.centerDepth * 0.2, 0.15);
  const depth = Math.max(-1, Math.min(1, (input.centerDepth - input.depth) / span));
  const fov = typeof input.fovDeg === "number" && Number.isFinite(input.fovDeg) && input.fovDeg > 0 ? input.fovDeg : 50;
  const lens = Math.max(0.6, Math.min(1.5, Math.sqrt(50 / fov)));
  const profile = settings.profile === "comic" ? 0.42 : 0.22;
  const weight = PART_WEIGHT[input.jointId] ?? 0;
  return Math.exp(Math.max(-0.8, Math.min(0.8, depth * lens * profile * weight * settings.strength / 100)));
}
