import { memo } from "react";
import { StudioHandPresetSilhouette } from "./StudioHandPresetSilhouette";
import { computeStudioMannequinJointFrames, studioMannequinMat3Apply, studioMannequinVecAdd } from "./studio-mannequin-forward-kinematics";
import { buildStudioMannequinSpec, type StudioMannequinJointId } from "./studio-mannequin-model";
import { createStudioMannequinRestPose } from "./studio-mannequin-poses";
import { shaperPoseEdit } from "./studio-sculpt-mannequin";
import { resolveStudioMannequinLibraryHandPreset } from "./use-studio-mannequin-hand-pose";

/** 현재 편집값이 아닌 프리셋의 관절을 투영한다. 카드 버튼이 접근성 이름을 제공한다. */
export const StudioSculptPosePreview = memo(function StudioSculptPosePreview({ category, presetId }: {
  readonly category: "bodypose" | "handpose";
  readonly presetId: string;
}) {
  if (category === "handpose") {
    const hand = resolveStudioMannequinLibraryHandPreset(presetId);
    return hand ? <span aria-hidden="true" className="w-full"><StudioHandPresetSilhouette preset={hand} /></span> : null;
  }
  const spec = buildStudioMannequinSpec(undefined);
  const pose = shaperPoseEdit({ bodypose: presetId })?.resolve(spec.params, createStudioMannequinRestPose());
  if (!pose) return null;
  const side = presetId === "pose-run" || presetId === "pose-sit";
  const frames = computeStudioMannequinJointFrames(spec, pose, [0, 0, 0], side ? 1.09 : 0.3);
  const point = (joint: StudioMannequinJointId) => {
    const frame = frames.get(joint);
    if (!frame) throw new Error("누락된 프리셋 관절: " + joint);
    const [x, y, z] = joint === "head"
      ? studioMannequinVecAdd(frame.position, studioMannequinMat3Apply(frame.rotation, [0, spec.headUnit * 0.5, 0]))
      : frame.position;
    return [x, -y + 0.09 * z] as const;
  };
  const points = (...ids: StudioMannequinJointId[]) => ids.map((id) => point(id).join(",")).join(" ");
  const projected = spec.joints.map(({ id }) => point(id));
  const xs = projected.map(([x]) => x), ys = projected.map(([, y]) => y);
  const left = Math.min(...xs) - 0.16, top = Math.min(...ys) - 0.18;
  const viewBox = [left, top, Math.max(...xs) - left + 0.16, Math.max(...ys) - top + 0.09].join(" ");
  const [x, y] = point("head");
  return (
    <svg viewBox={viewBox} aria-hidden="true" className="h-[4.5rem] w-full" stroke="currentColor" strokeWidth={0.07}
      fill="none" strokeLinecap="round" strokeLinejoin="round">
      <g opacity={0.5}>
        <polyline points={points("neck", "leftUpperArm", "leftLowerArm", "leftHand")} />
        <polyline points={points("pelvis", "leftUpperLeg", "leftLowerLeg", "leftFoot")} />
      </g>
      <polyline points={points("pelvis", "spine", "chest", "neck")} strokeWidth={0.11} />
      <ellipse cx={x} cy={y} rx={0.094} ry={0.112} strokeWidth={0.045} />
      <polyline points={points("neck", "rightUpperArm", "rightLowerArm", "rightHand")} />
      <polyline points={points("pelvis", "rightUpperLeg", "rightLowerLeg", "rightFoot")} />
    </svg>
  );
});
