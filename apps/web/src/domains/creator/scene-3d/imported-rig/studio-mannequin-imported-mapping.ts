import { Bone, Object3D, SkinnedMesh } from "three";

import { STUDIO_MANNEQUIN_JOINT_IDS, type StudioMannequinJointId } from "../studio-mannequin-model";
import { admitStudioMannequinImportedRig, resolveStudioImportedRigBone, StudioImportedRigError } from "./studio-mannequin-imported-rig-map";
import { parseStudioMannequinImportedJointPaths, type StudioMannequinImportedJointPaths } from "./studio-mannequin-imported-paths";

export interface StudioMannequinImportedBoneChoice { readonly path: string; readonly name: string }

/** 정본 admission 이후에도 실제 skin에 연결된 Bone만 선택 목록에 넣는다. */
export function listStudioMannequinImportedBones(root: Object3D): readonly StudioMannequinImportedBoneChoice[] {
  const nodes: { node: Object3D; path: string }[] = [], visited = new Set<Object3D>();
  const pending = [{ node: root, path: "" }];
  while (pending.length) {
    const item = pending.pop(); if (!item) break;
    if (visited.has(item.node)) throw new StudioImportedRigError("invalid-tree");
    visited.add(item.node); nodes.push(item);
    for (let index = item.node.children.length - 1; index >= 0; index -= 1) {
      const child = item.node.children[index];
      if (!child || child.parent !== item.node) throw new StudioImportedRigError("invalid-tree");
      pending.push({ node: child, path: item.path ? item.path + "/" + index : String(index) });
    }
  }
  const bound = new Set(nodes.flatMap(({ node }) => node instanceof SkinnedMesh ? node.skeleton.bones : []));
  if (!bound.size) throw new StudioImportedRigError("missing-skin");
  return nodes.filter(({ node, path }) => path && node instanceof Bone && bound.has(node))
    .map(({ node, path }) => ({ path, name: node.name.slice(0, 160) || "Bone " + path }));
}

export function resolveStudioMannequinImportedMapping(root: Object3D, value: unknown) {
  const paths = parseStudioMannequinImportedJointPaths(value);
  if (!paths) throw new StudioImportedRigError("missing-joint");
  const mapping = new Map<StudioMannequinJointId, Bone>();
  for (const id of STUDIO_MANNEQUIN_JOINT_IDS) {
    const path = paths[id]; if (!path) continue;
    const bone = resolveStudioImportedRigBone(root, path);
    if (!bone) throw new StudioImportedRigError("unbound-joint", id);
    mapping.set(id, bone);
  }
  return admitStudioMannequinImportedRig(root, mapping);
}

const ALIASES: Readonly<Record<StudioMannequinJointId, readonly string[]>> = {
  pelvis: ["pelvis", "hips"], spine: ["spine"], chest: ["chest", "spine2", "spine1"], neck: ["neck"], head: ["head"],
  leftShoulder: ["leftshoulder", "leftclavicle"], rightShoulder: ["rightshoulder", "rightclavicle"],
  leftUpperArm: ["leftupperarm", "leftarm"], leftLowerArm: ["leftlowerarm", "leftforearm"], leftHand: ["lefthand"],
  rightUpperArm: ["rightupperarm", "rightarm"], rightLowerArm: ["rightlowerarm", "rightforearm"], rightHand: ["righthand"],
  leftUpperLeg: ["leftupperleg", "leftupleg", "leftthigh"], leftLowerLeg: ["leftlowerleg", "leftleg", "leftcalf"], leftFoot: ["leftfoot"],
  rightUpperLeg: ["rightupperleg", "rightupleg", "rightthigh"], rightLowerLeg: ["rightlowerleg", "rightleg", "rightcalf"], rightFoot: ["rightfoot"],
};

/** 이름은 선택 초안만 제안한다. 실제 적용 때 위상·bind 축·skin 검사를 반드시 다시 거친다. */
export function suggestStudioMannequinImportedJointPaths(choices: readonly StudioMannequinImportedBoneChoice[]): StudioMannequinImportedJointPaths {
  const result: Partial<Record<StudioMannequinJointId, string>> = {};
  for (const id of STUDIO_MANNEQUIN_JOINT_IDS) {
    for (const alias of ALIASES[id]) {
      const matches = choices.filter(choice => choice.name.toLowerCase().replace(/[^a-z0-9]/gu, "").replace(/^mixamorig\d*/u, "") === alias);
      if (matches.length !== 1) continue;
      const match = matches[0]; if (match) { result[id] = match.path; break; }
    }
  }
  return result;
}
