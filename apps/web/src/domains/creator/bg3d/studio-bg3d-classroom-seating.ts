import { Box3, Mesh, Triangle, Vector3, type Object3D } from "three";

import type { BgPrimitive } from "../studio-background-3d-primitives";
import { computePrimitiveWorldHalfExtents } from "./studio-bg3d-background-object-cluster";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dCatalogTemplateSwitchPlan, StudioBg3dTemplateSources } from "./studio-bg3d-template-switch-plan";
import { stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { stageContactFootprint } from "./studio-stage-model-contact";

export type ClassroomPlacementSources = Partial<Pick<StudioBg3dEditorHostBag,
  "primitiveObjectsRef" | "effectivelyVisibleLayerIds"
>>;

type Host = StudioBg3dTemplateSources & ClassroomPlacementSources;
type Retained = Pick<StudioBg3dCatalogTemplateSwitchPlan, "retainedCustomModels" | "retainedPrimitives">;

function primitiveBox(part: BgPrimitive) {
  const half = new Vector3(...computePrimitiveWorldHalfExtents(part.kind, part.rotation, part.scale));
  return new Box3().setFromCenterAndSize(new Vector3(...part.position), half.multiplyScalar(2));
}

// classroomDesk의 상판·다리 5개와 의자 6개를 한 자리로 다룬다. 다른 구성은 임의로 나누지 않는다.
function classroomSeats(parts: readonly BgPrimitive[]) {
  if (parts.length !== 111 || parts[0].kind !== "plane" || parts[0].scale[0] !== 8) return [];
  const seats = [];
  for (let start = 12; start < parts.length; start += 11) {
    const group = parts.slice(start, start + 11);
    const [x, y, z] = group[0].position;
    if (y !== 0.732 || group[5].position[1] !== 0.434 || group.some(part =>
      part.kind !== "box" || part.rotation.some(Boolean)
      || Math.abs(part.position[0] - x) > 0.31 || Math.abs(part.position[2] - z) > 0.69)) return [];
    const boxes = group.map(primitiveBox);
    const bounds = boxes.reduce((box, next) => box.union(next), new Box3());
    seats.push({ start, x, z, boxes, bounds, blocked: false });
  }
  return seats;
}

// 빈 선반·두 다리 사이의 공간을 충돌로 오인하지 않는다. 외곽이 겹친 소품에서만 정적 표면의
// 일부를 검사한다. 겹치는 삼각형을 확인하지 못하면 원래 좌석을 유지한다.
function checkProp(root: Object3D, bounds: Box3, seats: ReturnType<typeof classroomSeats>, budget: { remaining: number }) {
  // 상판에 소품을 얹는 접촉은 허용한다. 실측 경계가 2mm 이상 들어온 부품만 면을 대조한다.
  const inside = bounds.clone().expandByScalar(-0.002);
  const targets = seats.flatMap(seat => {
    if (seat.blocked || !seat.bounds.intersectsBox(inside)) return [];
    const boxes = seat.boxes.filter(box => box.intersectsBox(inside)).map(box => box.clone().expandByScalar(0.0001));
    return boxes.length ? [{ seat, boxes }] : [];
  });
  if (!targets.length) return;
  const pending = [root];
  const triangle = new Triangle();
  for (let nodes = 0; pending.length && nodes < 64 && budget.remaining > 0; nodes++) {
    const node = pending.pop();
    if (!node?.visible || node.userData.studioBg3dRendererOverlay || node.userData.studioBg3dSelectionHighlightFor) continue;
    if (node !== root && node.userData.studioBg3dEntityId && node.userData.studioBg3dEntityId !== root.userData.studioBg3dEntityId) continue;
    if (node.children.length <= 64) pending.push(...node.children);
    if (!(node instanceof Mesh) || "isSkinnedMesh" in node || "isInstancedMesh" in node
      || node.geometry.morphAttributes.position?.length || Array.isArray(node.material) || !node.material.visible
      || !node.material.colorWrite || (node.material.transparent && node.material.opacity <= 0)) continue;
    const { index, drawRange } = node.geometry;
    const position = node.geometry.getAttribute("position");
    if (!position) continue;
    const end = Math.min(index?.count ?? position.count, drawRange.start + drawRange.count);
    const stride = 3 * Math.max(1, Math.ceil((end - drawRange.start) / (3 * 256)));
    node.updateWorldMatrix(true, false);
    const point = (i: number, out: Vector3) => out.fromBufferAttribute(position, index ? index.getX(i) : i)
      .applyMatrix4(node.matrixWorld);
    for (let i = drawRange.start; i + 2 < end && budget.remaining > 0; i += stride) {
      budget.remaining--;
      point(i, triangle.a);
      point(i + 1, triangle.b);
      point(i + 2, triangle.c);
      if (!Number.isFinite(triangle.a.lengthSq() + triangle.b.lengthSq() + triangle.c.lengthSq())) continue;
      for (const { seat, boxes } of targets) {
        if (!seat.blocked && boxes.some(box => box.intersectsTriangle(triangle))) seat.blocked = true;
      }
      if (targets.every(({ seat }) => seat.blocked)) return;
    }
  }
}

/** 교실에 들어오는 책걸상만 같은 줄의 바깥쪽부터 옮긴다. 기존 모델과 카메라, 부품 순서는 보존한다. */
export function arrangeClassroomDesks(parts: readonly BgPrimitive[], kept: Retained, h: Host) {
  const objects = h.primitiveObjectsRef?.current;
  if (!objects || !kept.retainedCustomModels.length) return parts;
  const seats = classroomSeats(parts);
  if (!seats.length) return parts;
  const occupied: Box3[] = [];
  const budget = { remaining: 2048 };
  for (const model of kept.retainedCustomModels) {
    if (model.visible === false || h.effectivelyVisibleLayerIds?.has(model.id) === false) continue;
    const group = objects.get(model.id);
    const footprint = group && stageContactFootprint(group);
    if (!group || !footprint || h.failedCloneIds?.has(model.id) || h.readyCloneIds?.has(model.id) === false
      || !stageModelTransformCurrent(model, group)) return parts;
    group.updateWorldMatrix(true, false);
    const { center, width, height, depth, root } = footprint;
    const middle = center.clone();
    middle.y += height / 2;
    const bounds = new Box3().setFromCenterAndSize(middle, new Vector3(width, height, depth)).applyMatrix4(group.matrixWorld);
    if (bounds.max.y <= 0.01 || bounds.min.y > 0.85) continue;
    occupied.push(bounds);
    if (!root || footprint.feet || model.parentId || model.handGrip || model.animation
      || h.genericModelClassifications?.get(model.modelId) !== "prop") continue;
    if (budget.remaining) checkProp(root, bounds, seats, budget);
  }
  const blocked = seats.filter(seat => seat.blocked);
  if (!blocked.length) return parts;
  for (const actor of h.sharedCharacters ?? []) {
    occupied.push(new Box3().setFromCenterAndSize(new Vector3(...actor.stageTransform.position), new Vector3(0.8, 2, 0.8)));
  }
  for (const part of kept.retainedPrimitives) {
    if (part.visible === false || h.effectivelyVisibleLayerIds?.has(part.id) === false) continue;
    if (part.parentId) return parts;
    const bounds = primitiveBox(part);
    if (bounds.max.y > 0.01) occupied.push(bounds);
  }
  // 폭 8m 교실의 양옆에 한 줄씩, 벽에서 1m 떨어진 자리만 쓴다. 중앙 통로는 비워 둔다.
  const center = parts[0].position[0];
  for (const seat of seats) if (!seat.blocked) occupied.push(seat.bounds);
  const rows = [...new Set(seats.map(seat => seat.z))];
  const places = rows.flatMap(z => [center + 3, center - 3].map(x => ({ x, z })));
  const result = parts.slice();
  for (const seat of blocked) {
    const distance = (p: { x: number; z: number }) => (p.x - seat.x) ** 2 + (p.z - seat.z) ** 2;
    const spot = places.sort((a, b) => distance(a) - distance(b)).find(({ x, z }) => {
      const next = seat.bounds.clone().translate(new Vector3(x - seat.x, 0, z - seat.z)).expandByScalar(0.08);
      if (occupied.some(box => box.intersectsBox(next))) return false;
      occupied.push(next);
      return true;
    });
    if (!spot) return null;
    for (let i = seat.start; i < seat.start + seat.boxes.length; i++) {
      const part = parts[i];
      const [x, y, z] = part.position;
      result[i] = { ...part, position: [x + (spot.x - seat.x), y, z + (spot.z - seat.z)] };
    }
  }
  return result;
}
