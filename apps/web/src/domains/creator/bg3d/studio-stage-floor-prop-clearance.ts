import type { VRM } from "@pixiv/three-vrm";
import { Bone, Box3, Mesh, SkinnedMesh, Vector3, type Object3D } from "three";

import { isStudioBg3dRendererHelper } from "./studio-bg3d-capture-exclusion";
import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { studioSixPassActorForObject } from "./studio-bg3d-six-pass-cast";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { resolveStageHumanoidJointMap, type StageHumanoidBoneSlot } from "./studio-stage-pose-presets";

// 배역의 보조 골격이나 손에 든 모델에서 같은 이름의 관절을 가져오지 않는다.
function skinJoints(root: Object3D, feet: NonNullable<ReturnType<typeof stageContactFootprint>>["feet"]) {
  const bones = new Map<string, Bone>();
  root.traverseVisible(node => {
    if (!(node instanceof SkinnedMesh) || !node.skeleton) return;
    const joints = node.skeleton.bones;
    if (feet && (!joints.includes(feet.left.ankle) || !joints.includes(feet.right.ankle))) return;
    for (const bone of joints) bones.set(bone.uuid, bone);
  });
  const slots = resolveStageHumanoidJointMap(Array.from(bones, ([key, { name }]) => ({ key, name })));
  return (slot: StageHumanoidBoneSlot) => {
    const joint = slots.get(slot);
    return joint && bones.get(joint.key);
  };
}

/** 가구를 넣을 때만 월드 좌표로 측정한다. 스킨 정점을 변형하거나 배역 전체의 경계를 구하지 않는다. */
export function stageFloorPropBodyBounds(body: Object3D) {
  const footprint = stageContactFootprint(body);
  const root = footprint?.root ?? body;
  const rig: Partial<Pick<VRM["humanoid"], "getRawBoneNode" | "getNormalizedBoneNode">> | undefined =
    readStagePortraitRig(body) ?? readStagePortraitRig(root);
  const joint = rig?.getRawBoneNode ? rig.getRawBoneNode.bind(rig) : skinJoints(root, footprint?.feet ?? null);
  const bounds: Box3[] = [];
  const point = (node: Object3D | null | undefined) => node?.getWorldPosition(new Vector3());
  // 기울어진 팔다리 아래의 빈 공간을 살리도록 한 구간씩 나눠 높이와 폭을 함께 검사한다.
  function protect(a: Vector3, b: Vector3, radius: number) {
    const count = Math.max(1, Math.min(12, Math.ceil(a.distanceTo(b) / radius)));
    let start = a;
    for (let i = 1; i <= count; i++) {
      const end = new Vector3().lerpVectors(a, b, i / count);
      bounds.push(new Box3().expandByPoint(start).expandByPoint(end).expandByScalar(radius));
      start = end;
    }
  }
  function attachment(node: Object3D) {
    if (!node.visible || isStudioBg3dRendererHelper(node) || node instanceof SkinnedMesh) return;
    if (node instanceof Mesh) {
      node.updateWorldMatrix(true, false);
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      const box = node.geometry.boundingBox;
      if (box && !box.isEmpty()) bounds.push(box.clone().applyMatrix4(node.matrixWorld));
    }
    for (const child of node.children) attachment(child);
  }
  // 발이 바닥에 닿지 않는 발차기와 상체를 기울인 자세도 지지점과 별도로 살핀다.
  const hips = point(joint("hips")), neck = point(joint("neck") ?? joint("chest")), head = point(joint("head"));
  const trunk = hips && neck ? Math.min(0.22, Math.max(0.09, hips.distanceTo(neck) * 0.32)) : 0.17;
  if (hips && neck) protect(hips, neck, trunk);
  if (head) protect(neck ?? head, head, trunk);
  for (const side of ["left", "right"] as const) {
    const thigh = point(joint(`${side}UpperLeg`)), knee = point(joint(`${side}LowerLeg`));
    const ankle = point(joint(`${side}Foot`) ?? footprint?.feet?.[side].ankle);
    const toe = point(rig?.getRawBoneNode?.(`${side}Toes`) ?? footprint?.feet?.[side].toe);
    const shin = knee && ankle ? knee.distanceTo(ankle) : 0.42;
    const legRadius = Math.min(0.13, Math.max(0.045, shin * 0.18));
    if (thigh && knee) protect(thigh, knee, legRadius * 1.35);
    if (ankle) protect(knee ?? thigh ?? ankle, ankle, legRadius);
    if (toe) protect(ankle ?? toe, toe, legRadius);

    const shoulder = point(joint(`${side}UpperArm`)), elbow = point(joint(`${side}LowerArm`));
    const hand = joint(`${side}Hand`), wrist = point(hand);
    const length = elbow && wrist ? elbow.distanceTo(wrist) : 0.26;
    const radius = Math.max(0.035, Math.min(0.12, length * 0.22));
    if (shoulder && elbow) protect(shoulder, elbow, radius * 1.25);
    if (!hand || !wrist) continue;
    protect(elbow ?? shoulder ?? wrist, wrist, radius);
    if (rig) {
      for (const finger of ["Thumb", "Index", "Middle", "Ring", "Little"] as const) {
        const tip = point(rig.getRawBoneNode?.(`${side}${finger}Distal`));
        if (tip) protect(wrist, tip, radius * 0.75);
      }
      const normalized = rig.getNormalizedBoneNode?.(`${side}Hand`);
      if (normalized && normalized !== hand) attachment(normalized);
    } else {
      hand.traverseVisible(node => {
        if (node instanceof Bone && !node.children.some(child => child instanceof Bone)) {
          protect(wrist, node.getWorldPosition(new Vector3()), radius * 0.75);
        }
      });
    }
    attachment(hand);
  }
  // 스마트 부착물은 손목의 자식이 아니라 등록된 원고 인물 그룹 안에서 VRM과 나란히 움직인다.
  if (body.parent && studioSixPassActorForObject(body.parent)) {
    for (const child of body.parent.children) if (child !== body) attachment(child);
  }
  return bounds;
}
