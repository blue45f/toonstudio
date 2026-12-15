import type {
  StudioShared3dCharacterCompatibility,
  StudioShared3dCharacterRuntimeStatus,
  StudioShared3dCharacterSource,
  StudioShared3dPreviewOmission,
} from "../workspace/shared-3d-scene-bridge";

export type StageCaptureActor = Pick<StudioShared3dCharacterSource, "elementId" | "label"> & {
  readonly runtimeKey?: string;
  readonly compatibility?: Pick<StudioShared3dCharacterCompatibility, "previewOmissions">;
};

const omissionNames: Record<StudioShared3dPreviewOmission["code"], string> = {
  "avatar-forge": "Avatar shaping",
  costume: "Costume assembly",
  "mannequin-material": "Mannequin material",
  physics: "Hair and clothing physics",
  props: "Hand props",
  "rig-constraints": "Live IK pins",
  "scene-props": "Pose editor props",
  "surface-paint": "Surface paint",
  wardrobe: "Wardrobe layers",
};

/** 연결하지 않은 인물과 현재 설정으로는 연결할 수 없는 인물을 구분한다. 이름은 번역에 보내지 않는다. */
export function stageCharacterIssue(
  actor: StageCaptureActor,
  statuses: Readonly<Record<string, StudioShared3dCharacterRuntimeStatus | undefined>> | undefined,
  bt: (ko: string, en: string) => string,
): string | null {
  const unavailable = actor.runtimeKey && statuses?.[actor.runtimeKey] === "unavailable";
  const omissions = actor.compatibility?.previewOmissions ?? [];
  if (!unavailable && !omissions.length) return null;
  const issues = omissions.map(({ code, label }) => bt(label, omissionNames[code]));
  if (unavailable) issues.unshift(bt("모델을 불러올 수 없음", "Model unavailable"));
  const next = unavailable
    ? bt("원고에서 모델과 설정을 확인한 뒤 배경을 다시 여세요.", "Check the model and settings on the page, then reopen the scene.")
    : bt("미리보기 전용이에요. 원고에서 이 설정을 끄거나 기본값으로 돌린 뒤 배경을 다시 여세요.",
      "Preview only. Turn off or reset these settings on the page, then reopen the scene.");
  return [actor.label, issues.join(", "), next].join(" · ");
}
