import { Matrix4, Quaternion, type SkinnedMesh, Vector3, type Object3D } from "three";

import { isStudioAuthoredAttachment } from "./studio-vrm-authored-attachment";
import type { Quat4 } from "./studio-vrm-prop-sockets";
import type { PropAnchorDef, PropDef, PropInstance, Vec3 } from "./studio-vrm-props";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 가슴 본 로컬의 어깨 높이·등판 접점과 정면. 가방 자체의 크기는 월드 미터로 유지한다. */
export interface VrmBackpackFit {
  readonly position: Vec3;
  readonly rotationQuaternion: Quat4;
  readonly metresPerUnit: Vec3;
  readonly armSpanM: number;
  readonly source: "measured" | "derived";
}

// everyday_backpack.glb의 패드 중심은 ±92mm다. 패드가 양쪽 팔뿌리보다 안쪽에 오도록 맞춘다.
export const BACKPACK_ARM_SPAN_M = 0.25;
const SAMPLE_BUDGET = 6_144;

function isSkinnedMesh(node: Object3D): node is SkinnedMesh {
  return "isSkinnedMesh" in node && node.isSkinnedMesh === true;
}

function backDepth(
  vrm: VRM, toChest: Matrix4, shoulder: Vector3, left: Vector3, up: Vector3, forward: Vector3, span: number,
) {
  const torso = new Set<Object3D>();
  for (const name of ["hips", "spine", "chest", "upperChest"] as const) {
    const node = vrm.humanoid.getRawBoneNode?.(name);
    if (node) torso.add(node);
  }
  if (!torso.size) return null;
  const meshes: { mesh: SkinnedMesh; eligible: boolean[] }[] = [];
  let total = 0;
  vrm.scene.traverse(node => {
    if (!isSkinnedMesh(node) || isStudioAuthoredAttachment(node)) return;
    const { position, skinIndex, skinWeight } = node.geometry.attributes;
    if (!position || skinIndex?.count !== position.count || skinWeight?.count !== position.count
      || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4) return;
    const eligible = node.skeleton.bones.map(bone => torso.has(bone));
    if (!eligible.includes(true)) return;
    meshes.push({ mesh: node, eligible });
    total += position.count;
  });

  // 팔과 긴 머리는 제외하고, 견갑골부터 허리 위까지 등 중앙의 뒤쪽 표면을 잰다.
  const stride = Math.max(1, Math.ceil(total / SAMPLE_BUDGET));
  const vertex = new Vector3(), transform = new Matrix4();
  const depths: number[] = [];
  let cursor = 0;
  for (const { mesh, eligible } of meshes) {
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    transform.multiplyMatrices(toChest, mesh.matrixWorld);
    for (; cursor < position.count; cursor += stride) {
      let influence = 0;
      for (let slot = 0; slot < 4; slot++) {
        if (eligible[skinIndex.getComponent(cursor, slot)]) influence += skinWeight.getComponent(cursor, slot);
      }
      if (influence < 0.5) continue;
      mesh.getVertexPosition(cursor, vertex).applyMatrix4(transform).sub(shoulder);
      const below = -vertex.dot(up), depth = -vertex.dot(forward);
      if (below < span * 0.08 || below > span * 1.25 || Math.abs(vertex.dot(left)) > span * 0.42) continue;
      if (depth > span * 0.04 && depth < span) depths.push(depth);
    }
    cursor -= position.count;
  }
  if (depths.length < 8) return null;
  depths.sort((a, b) => a - b);
  return depths[Math.floor((depths.length - 1) * 0.95)];
}

/** 정규화된 휴머노이드의 기준 자세에서만 실행한다. VRM 0의 반대 방향도 양쪽 팔뿌리로 판별한다. */
export function measureVrmBackpackFit(vrm: VRM): VrmBackpackFit | undefined {
  try {
    const chest = vrm.humanoid.getNormalizedBoneNode("chest");
    if (!chest || Math.abs(chest.matrixWorld.determinant()) < 1e-10) return;
    const toChest = chest.matrixWorld.clone().invert();
    const local = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)
      ?.getWorldPosition(new Vector3()).applyMatrix4(toChest);
    const a = local("leftUpperArm"), b = local("rightUpperArm");
    const neck = local("neck"), hips = local("hips");
    if (!a || !b || !neck || !hips) return;
    const shoulder = a.clone().lerp(b, 0.5);
    const left = a.clone().sub(b), span = left.length();
    const armSpanM = a.applyMatrix4(chest.matrixWorld).distanceTo(b.applyMatrix4(chest.matrixWorld));
    if (!(armSpanM >= 0.08 && armSpanM <= 0.85 && span > 1e-6)) return;
    left.normalize();
    const forward = new Vector3().crossVectors(left, neck.sub(hips)).normalize();
    if (forward.lengthSq() < 0.99) return;
    const up = new Vector3().crossVectors(forward, left).normalize();
    const clavicleL = local("leftShoulder"), clavicleR = local("rightShoulder");
    if (clavicleL && clavicleR) {
      const rise = clavicleL.lerp(clavicleR, 0.5).sub(shoulder).dot(up);
      shoulder.addScaledVector(up, Math.min(span * 0.12, Math.max(0, rise)));
    }
    const depth = backDepth(vrm, toChest, shoulder, left, up, forward, span);
    // 등판 실측에 겉옷 여유를 더한다. 스킨이 없는 리그도 몸통 안쪽에 가방을 매지 않는다.
    const ease = Math.min(0.05, armSpanM * 0.2) * span / armSpanM;
    const contact = shoulder.addScaledVector(forward, -((depth ?? span * 0.38) + ease));
    return {
      position: contact.toArray(),
      rotationQuaternion: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(left, up, forward)).toArray(),
      metresPerUnit: chest.getWorldScale(new Vector3()).toArray(),
      armSpanM,
      source: depth === null ? "derived" : "measured",
    };
  } catch {
    // 손상된 외부 리그는 기존 카탈로그 위치를 유지한다. 손과 머리 피팅에는 영향을 주지 않는다.
    return undefined;
  }
}

export function activeBackpackFit(def: PropDef, instance: PropInstance, fit?: VrmBackpackFit) {
  return def.id === "backpack" && instance.propId === def.id && instance.bone === "chest"
    && instance.rig?.mode === "auto" && instance.rig.anchorId === "surface"
    && def.geometrySource.kind === "gltf" && def.geometrySource.url === "/assets/3d/everyday_backpack.glb"
    ? fit : undefined;
}

export function backpackSocket(fit: VrmBackpackFit, anchor: PropAnchorDef, scale: number) {
  // GLB에서 실제 끈 꼭대기는 +150.9mm, 몸에 가장 가까운 본체는 -67mm다.
  // 표식(+60mm)과 본체 사이의 거리는 가방 배율을 따르고, 소켓은 가슴 본 로컬 좌표를 쓴다.
  const position = new Vector3(0, -0.1509, -0.067 - anchor.position[2])
    .multiplyScalar(scale).applyQuaternion(new Quaternion(...fit.rotationQuaternion))
    .divide(new Vector3(...fit.metresPerUnit)).add(new Vector3(...fit.position));
  return { position: position.toArray(), rotationQuaternion: fit.rotationQuaternion, source: fit.source };
}
