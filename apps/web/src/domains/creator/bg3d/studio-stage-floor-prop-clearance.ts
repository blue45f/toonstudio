import type { VRM } from "@pixiv/three-vrm";
import { Bone, Box3, InstancedMesh, Mesh, SkinnedMesh, Vector3, type Object3D } from "three";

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

// 높이 띠와 만나는 삼각형 변의 교점만 포함한다. 긴 옷의 위쪽 끝이 아래쪽 띠까지 넓어지지 않는다.
function includeBandEdge(a: Vector3, b: Vector3, low: number, high: number, box: Box3, cut: Vector3) {
  const min = Math.min(a.y, b.y), max = Math.max(a.y, b.y);
  if (low > min && low < max) box.expandByPoint(cut.copy(a).lerp(b, (low - a.y) / (b.y - a.y)).setY(low));
  if (high > min && high < max) box.expandByPoint(cut.copy(a).lerp(b, (high - a.y) / (b.y - a.y)).setY(high));
}

function triangleBandBounds(a: Vector3, b: Vector3, c: Vector3, low: number, high: number, box: Box3, cut: Vector3) {
  box.makeEmpty();
  if (a.y >= low && a.y <= high) box.expandByPoint(a);
  if (b.y >= low && b.y <= high) box.expandByPoint(b);
  if (c.y >= low && c.y <= high) box.expandByPoint(c);
  includeBandEdge(a, b, low, high, box, cut);
  includeBandEdge(b, c, low, high, box, cut);
  includeBandEdge(c, a, low, high, box, cut);
}

/** 배치 요청·반영 전에만 보이는 실제 변형 표면을 읽는다. 10cm 높이 띠로 나누어 팔 아래 공간을 보존한다. */
function visibleSurfaceBounds(body: Object3D): Box3[] | null {
  const owner = body.parent && studioSixPassActorForObject(body.parent) ? body.parent : body;
  owner.updateWorldMatrix(true, true);
  // updateMatrixWorld also refreshes SkinnedMesh's attached bind inverse.
  owner.updateMatrixWorld(true);
  const pending = [owner], result: Box3[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const triangle = new Box3(), band = new Box3(), cut = new Vector3();
  let nodes = 4096, triangles = 400_000, vertices = 300_000, bandUpdates = 1_000_000;
  const step = 0.1;
  while (pending.length) {
    const node = pending.pop()!;
    if (--nodes < 0) return null;
    if (!node.visible || isStudioBg3dRendererHelper(node)) continue;
    if (pending.length + node.children.length > nodes) return null;
    pending.push(...node.children);
    if (!(node instanceof Mesh)) continue;
    const { geometry, material } = node;
    const materials = Array.isArray(material) ? material : [material];
    const drawn = (m: (typeof materials)[number] | undefined) => Boolean(m?.visible && m.opacity > 0);
    if (!materials.some(drawn)) continue;
    const position = geometry.getAttribute("position"), index = geometry.index;
    const count = index?.count ?? position?.count ?? 0;
    if (!count) continue;
    if (!position || position.itemSize < 3 || node instanceof InstancedMesh
      || !node.matrixWorld.elements.every(Number.isFinite) || position.count > vertices
      || geometry.groups.length > 128) return null;
    if (node instanceof SkinnedMesh && (!node.skeleton || !geometry.getAttribute("skinIndex")
      || !geometry.getAttribute("skinWeight"))) return null;
    vertices -= position.count;
    const coordinates = new Float64Array(position.count * 3), seen = new Uint8Array(position.count);
    const read = (i: number, point: Vector3) => {
      const v = index ? index.getX(i) : i;
      if (!Number.isInteger(v) || v < 0 || v >= position.count) return false;
      const offset = v * 3;
      if (!seen[v]) {
        try { node.getVertexPosition(v, point).applyMatrix4(node.matrixWorld); }
        catch { return false; }
        if (!Number.isFinite(point.lengthSq())) return false;
        coordinates[offset] = point.x; coordinates[offset + 1] = point.y; coordinates[offset + 2] = point.z;
        seen[v] = 1;
      } else point.set(coordinates[offset]!, coordinates[offset + 1]!, coordinates[offset + 2]!);
      return true;
    };
    const groups = Array.isArray(material) ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const group of groups) {
      if (!drawn(materials[group.materialIndex ?? 0])) continue;
      const start = Math.max(group.start, geometry.drawRange.start);
      const end = Math.min(group.start + group.count, count, geometry.drawRange.start + geometry.drawRange.count);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > count) return null;
      const bands = new Map<number, Box3>();
      for (let i = start; i + 2 < end; i += 3) {
        if (--triangles < 0 || !read(i, a) || !read(i + 1, b) || !read(i + 2, c)) return null;
        triangle.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
        const first = Math.floor(triangle.min.y / step), last = Math.floor(triangle.max.y / step);
        if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first > 128) return null;
        for (let level = first; level <= last; level++) {
          if (--bandUpdates < 0) return null;
          if (first === last) band.copy(triangle);
          else triangleBandBounds(a, b, c, level * step, (level + 1) * step, band, cut);
          if (band.isEmpty()) continue;
          const previous = bands.get(level);
          if (previous) previous.union(band);
          else bands.set(level, band.clone());
        }
      }
      if (result.length + bands.size > 4096) return null;
      // Bounds include every clipped triangle, including edge intersections with both band planes.
      result.push(...bands.values());
    }
  }
  return result;
}

/** 가구 요청·반영 직전에 관절과 현재 보이는 의상·몸 표면을 함께 측정한다. */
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
    if (node instanceof Mesh && (Array.isArray(node.material) ? node.material : [node.material])
      .some(material => material.visible && material.opacity > 0)) {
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
  const surfaces = visibleSurfaceBounds(body);
  return surfaces && bounds.concat(surfaces);
}
