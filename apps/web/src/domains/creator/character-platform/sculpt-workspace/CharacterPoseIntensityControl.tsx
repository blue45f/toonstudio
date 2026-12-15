import { useMemo, useRef, useState } from "react";
import { Euler, Quaternion, Vector3 } from "three";

import { getStudioHumanoidBoneDescriptor, isStudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { studioVrmPoseControlOrder } from "../../vrm/studio-vrm-pose-bake";
import { CharacterPrecisionRange } from "./CharacterPrecisionRange";
import { CharacterRangeControl } from "./CharacterSculptControls";

import type { DirectionTarget, PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Props = Pick<CharacterShaperInspectorProps, "h" | "binding"> & { readonly locked: boolean };

interface HostAdjustment {
  readonly model: unknown;
  readonly modelId: unknown;
  readonly locks: string;
  readonly poseId: unknown;
  readonly start: PoseBoneMap;
  readonly result: PoseBoneMap;
  readonly percent: number;
}

function easeDirection(direction: DirectionTarget, factor: number): DirectionTarget {
  const target = "sideX" in direction
    ? new Vector3(direction.sideX, direction.y, direction.z ?? 0)
    : new Vector3(...direction);
  if (target.lengthSq() < 1e-10) return direction;
  const down = new Vector3(0, -1, 0);
  const arc = new Quaternion().setFromUnitVectors(down, target.normalize());
  const point = down.applyQuaternion(new Quaternion().slerp(arc, factor));
  return "sideX" in direction ? { sideX: point.x, y: point.y, z: point.z } : point.toArray();
}

/** 독립 포저는 목표 방향과 회전이 섞인 원본을 갖는다. 양쪽 형식을 유지하고 끝값에서 원본을 그대로 쓴다. */
function easeHostPose(start: PoseBoneMap, percent: number, locked: readonly string[]): PoseBoneMap {
  if (percent === 100) return start;
  const result = { ...start };
  for (const [name, entry] of Object.entries(start)) {
    if (!entry || !isStudioHumanoidBoneName(name) || locked.includes(name)) continue;
    const { region } = getStudioHumanoidBoneDescriptor(name);
    if (region === "finger" || region === "hand" || region === "face") continue;
    if (entry.direction) {
      result[name] = { ...entry, direction: easeDirection(entry.direction, percent / 100) };
    } else if (entry.rotation) {
      const order = studioVrmPoseControlOrder(name);
      const target = new Quaternion().setFromEuler(new Euler(...entry.rotation, order));
      const euler = new Euler().setFromQuaternion(new Quaternion().slerp(target, percent / 100), order);
      result[name] = { ...entry, rotation: [euler.x, euler.y, euler.z] };
    }
  }
  return result;
}

export function CharacterPoseIntensityControl({ h, binding, locked }: Props) {
  const bt = useBilingual("CharacterPoseIntensity");
  const label = bt("포즈 강도", "Pose strength");
  const [edit, setEdit] = useState<HostAdjustment | null>(null);
  const range = {
    label, format: (value: number) => `${value}%`, min: 0, max: 100, step: 1, defaultValue: 100,
    hint: bt("0%는 편하게 선 자세, 100%는 선택한 포즈예요.", "Blend from a relaxed stance to the selected pose."),
    disabled: locked || binding.compareActive || Boolean(binding.previewEntryId),
  };
  const bones: PoseBoneMap | undefined = h.customBones;
  const locks = JSON.stringify(h.lockedPoseBones ?? []);
  const current = edit && edit.model === h.vrm && edit.modelId === h.activeModelId && edit.poseId === h.activePoseId
    && edit.locks === locks && edit.result === bones ? edit : null;
  const start = current?.start ?? bones;
  const owner = useMemo(() => ({ model: h.vrm, id: h.activeModelId, pose: h.activePoseId, start, locks }),
    [h.vrm, h.activeModelId, h.activePoseId, start, locks]);
  const before = useRef<{ owner: object; bones: PoseBoneMap; edit: HostAdjustment | null } | null>(null);
  const intensity = binding.poseEditor;
  if (intensity) return <CharacterPrecisionRange {...range} binding={binding} editLabel={label}
    value={intensity.percent} disabled={range.disabled || !intensity.available}
    stepForValue={percent => ({ kind: "pose-intensity", percent })}
    onCommit={value => intensity.commit(value, label)} />;

  const adjust = (percent: number) => {
    if (range.disabled || typeof h.setCustomBones !== "function" || !start || current?.percent === percent) return;
    const result = easeHostPose(start, percent, h.lockedPoseBones ?? []);
    setEdit({ model: h.vrm, modelId: h.activeModelId, poseId: h.activePoseId, start, result, percent, locks });
    h.setCustomBones(result);
    h.invalidateViewport?.();
  };
  return <CharacterRangeControl {...range} disabled={range.disabled || !bones || typeof h.setCustomBones !== "function"}
    value={current?.percent ?? 100} editOwner={owner}
    onPreview={percent => {
      if (bones && !before.current) before.current = { owner, bones, edit: current };
      adjust(percent);
    }}
    onCancel={() => {
      const previous = before.current;
      before.current = null;
      if (previous?.owner !== owner || typeof h.setCustomBones !== "function") return;
      setEdit(previous.edit);
      h.setCustomBones(previous.bones);
      h.invalidateViewport?.();
    }}
    onCommit={percent => { before.current = null; adjust(percent); }} />;
}
