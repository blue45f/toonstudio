import { Group, Vector3 } from "three";

import { STUDIO_MANNEQUIN_CHAIN_IDS, clampStudioMannequinJointRotation, type StudioMannequinJointId, type StudioMannequinSpec, type StudioMannequinVec3 } from "../studio-mannequin-model";
import { normalizeStudioMannequinPose, type StudioMannequinPose } from "../studio-mannequin-poses";
import { StudioImportedRigError } from "./studio-mannequin-imported-rig-map";

/** 실제로 보정된 관절 위치와 길이를 기존 포저/IK spec에 연결한다. */
export function buildStudioMannequinImportedControlSpec(
  base: StudioMannequinSpec, measured: ReadonlyMap<StudioMannequinJointId, Vector3>,
): StudioMannequinSpec {
  const positions = new Map([...measured].map(([id, position]) => [id, position.clone()]));
  // 쇄골이 없는 모델의 가상 제어점은 상완 원점과 겹친다. 해당 관절은 편집 능력에서 제외한다.
  for (const [shoulder, arm] of [["leftShoulder", "leftUpperArm"], ["rightShoulder", "rightUpperArm"]] as const) {
    if (positions.has(shoulder)) continue;
    const position = positions.get(arm);
    if (!position) throw new StudioImportedRigError("missing-joint", arm);
    positions.set(shoulder, position.clone());
  }
  const at = (id: StudioMannequinJointId) => {
    const value = positions.get(id);
    if (!value || ![value.x, value.y, value.z].every(Number.isFinite)) throw new StudioImportedRigError("missing-joint", id);
    return value;
  };
  const joints = base.joints.map((joint) => {
    const offset = at(joint.id).clone().sub(joint.parentId ? at(joint.parentId) : new Vector3());
    const tuple: StudioMannequinVec3 = [offset.x, offset.y, offset.z];
    return { ...joint, offset: tuple };
  });
  const chains = { ...base.chains };
  for (const id of STUDIO_MANNEQUIN_CHAIN_IDS) {
    const chain = chains[id];
    const upperLength = at(chain.rootJointId).distanceTo(at(chain.midJointId));
    const lowerLength = at(chain.midJointId).distanceTo(at(chain.effectorJointId));
    if (!Number.isFinite(upperLength + lowerLength) || Math.min(upperLength, lowerLength) <= 1e-7) {
      throw new StudioImportedRigError("degenerate-rest", chain.rootJointId);
    }
    chains[id] = { ...chain, upperLength, lowerLength };
  }
  // 외부 머리에 기본 데생 인형의 눈·코·귀 좌표를 적용하지 않는다.
  return { ...base, joints, chains, primitives: [] };
}

/** 기존 pose 문서의 Euler/골반 이동을 보존하는 제어용 관절이다. 화면 메시와는 분리한다. */
export function createStudioMannequinImportedControls(spec: StudioMannequinSpec) {
  const root = new Group(), joints = new Map<StudioMannequinJointId, Group>();
  for (const joint of spec.joints) {
    const group = new Group(); group.name = "studio-mannequin-joint:" + joint.id;
    group.position.fromArray(joint.offset);
    const parent = joint.parentId ? joints.get(joint.parentId) : root;
    if (!parent) throw new StudioImportedRigError("invalid-hierarchy", joint.id);
    parent.add(group); joints.set(joint.id, group);
  }
  const pelvisCandidate = joints.get("pelvis");
  if (!pelvisCandidate) throw new StudioImportedRigError("missing-joint", "pelvis");
  const pelvis = pelvisCandidate;
  const restPelvis = pelvis.position.clone();
  function applyPose(value: StudioMannequinPose) {
    const pose = normalizeStudioMannequinPose(value);
    for (const joint of spec.joints) {
      const group = joints.get(joint.id);
      if (!group) throw new StudioImportedRigError("missing-joint", joint.id);
      const rotation = clampStudioMannequinJointRotation(joint.id, pose.joints[joint.id] ?? [0, 0, 0]);
      group.rotation.set(rotation[0], rotation[1], rotation[2]);
    }
    pelvis.position.copy(restPelvis).add(new Vector3().fromArray(pose.pelvisOffset));
    root.updateWorldMatrix(true, true);
  }
  function readPose(): StudioMannequinPose {
    const rotations: Partial<Record<StudioMannequinJointId, StudioMannequinVec3>> = {};
    for (const [id, group] of joints) rotations[id] = [group.rotation.x, group.rotation.y, group.rotation.z];
    return normalizeStudioMannequinPose({ joints: rotations,
      pelvisOffset: [pelvis.position.x - restPelvis.x, pelvis.position.y - restPelvis.y, pelvis.position.z - restPelvis.z] });
  }
  root.updateWorldMatrix(true, true);
  return { root, joints, applyPose, readPose };
}
