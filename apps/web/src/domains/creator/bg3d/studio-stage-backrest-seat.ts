import { InstancedMesh, Matrix4, Mesh, Raycaster, SkinnedMesh, Vector3, type Object3D } from "three";

import { isStudioBg3dRendererHelper } from "./studio-bg3d-capture-exclusion";

import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { stageSeatIsLevel } from "./studio-stage-seat-fixtures";
import { findStageContactSkin, measureStageSeatSupport, type StageSeatSupport } from "./studio-stage-seat-support";
import type { SupportRoom } from "./studio-stage-support-surface";
import { tableFrame } from "./studio-stage-tabletop-frame";

// 원본 GLB의 변환을 적용하고 잰 미터 단위 치수. +Z가 정면이고 등받이는 -Z 쪽이다.
// anchorZ는 골반보다 앞에 있는 StageSeatSupport.center가 놓이는 좌판 위의 지점이다.
const chairs = {
  "original-3d-chair": {
    size: [0.418, 0.96524, 0.420125], top: 0.478929, centerZ: -0.011513, anchorZ: 0.095,
    postFront: -0.15334, panelFront: -0.16219, panelBottom: 0.57919,
    footX: 0.172, footZ: [-0.165, 0.165],
  },
  "refined-v8-chair": {
    size: [0.418, 0.96578, 0.420365], top: 0.521079, centerZ: -0.011633, anchorZ: 0.102,
    postFront: -0.13509, panelFront: -0.15085, panelBottom: 0.75546,
    footX: 0.189355, footZ: [-0.168535, 0.179845],
  },
} as const;

export type StageBackrestChairId = keyof typeof chairs;
type Chair = typeof chairs[StageBackrestChairId];
type Point = StageSeatSupport["center"];

export function stageBackrestSeatId(hash: string | null | undefined): StageBackrestChairId | undefined {
  if (!hash) return undefined;
  for (const id of ["original-3d-chair", "refined-v8-chair"] as const) {
    const entry = findStageCatalogProp(id);
    if (entry && hash === "sha256:" + entry.sha256) return id;
  }
  return undefined;
}

/** position은 접점을 바닥에 내린 점, base는 가져오기에 쓰는 바닥 경계의 중심이다. */
function chairGeometry(chair: Chair, position: Point, rotationYRadians: number, scale: number) {
  const [x, y, z] = position;
  const sin = Math.sin(rotationYRadians) * scale, cos = Math.cos(rotationYRadians) * scale;
  const dz = chair.anchorZ - chair.centerZ;
  const feet = chair.footZ.flatMap(footZ => [-chair.footX, chair.footX].map(footX => ({
    x: cos * footX + sin * (footZ - chair.anchorZ),
    z: cos * (footZ - chair.anchorZ) - sin * footX,
  })));
  return {
    position, rotationYRadians, feet, heightMeters: scale * chair.top,
    base: [x - sin * dz, y, z - cos * dz] as const,
    totalHeightMeters: scale * chair.size[1], radius: scale * Math.hypot(chair.size[0], chair.size[2]) / 2,
  };
}

/** 복원·이동 후의 실제 좌판 위치. 기울거나 찌그러진 의자는 서로 다른 높이의 발을 추측하지 않는다. */
export function measureStageBackrestSeat(group: Object3D, catalogId: StageBackrestChairId) {
  const chair = chairs[catalogId];
  if (!group.visible || !chair) return null;
  const frame = tableFrame(stageContactFootprint(group)?.root ?? group, chair);
  if (!frame || Math.max(Math.abs(frame.scale.x - frame.scale.y), Math.abs(frame.scale.z - frame.scale.y)) > 0.0001) return null;
  const contact = new Vector3(0, 0, chair.anchorZ - chair.centerZ).applyMatrix4(frame.project.invert());
  const ray = new Raycaster(contact.clone().setY(contact.y + 0.01), new Vector3(0, -1, 0), 0, 0.02);
  const hit = ray.intersectObjects(frame.meshes, false)[0];
  if (!hit || Math.abs(hit.point.y - contact.y) > 0.002) return null;
  const position = contact.setY(contact.y - frame.scale.y * chair.top).toArray();
  return { kind: catalogId, ...chairGeometry(chair, position, frame.yaw, frame.scale.y) };
}

export type StageBackrestFixture = NonNullable<ReturnType<typeof measureStageBackrestSeat>>;

/** 좌판을 처음 맞춘 뒤 의상이나 자세가 달라질 수 있다. 실제 의자의 방향과 높이로 다시 검사한다. */
export function stageBackrestSupportsBody(body: Object3D, seat: StageSeatSupport, fixture: StageBackrestFixture) {
  const chair = chairs[fixture.kind];
  const [x, y, z] = fixture.position;
  return clearsChair(stageContactFootprint(body)?.root ?? body, {
    ...seat, center: [x, y + fixture.heightMeters, z], rotationY: fixture.rotationYRadians,
  }, chair, fixture.heightMeters / chair.top);
}

/** 이 포즈에서만 몸과 의상 정점을 좌판 좌표로 옮겨 본다. 인물과 뼈대는 움직이지 않는다. */
function clearsChair(root: Object3D, seat: StageSeatSupport, chair: Chair, scale: number) {
  const skin = findStageContactSkin(root);
  if (!skin) return false;
  root.parent?.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);
  const [x, y, z] = seat.center;
  const project = new Matrix4().makeTranslation(0, 0, chair.anchorZ)
    .multiply(new Matrix4().makeScale(1 / scale, 1 / scale, 1 / scale))
    .multiply(new Matrix4().makeRotationY(-seat.rotationY))
    .multiply(new Matrix4().makeTranslation(-x, -y, -z));
  const point = new Vector3();
  for (const leg of [skin.left, skin.right]) {
    point.setFromMatrixPosition(leg.hip.matrixWorld).applyMatrix4(project);
    if (Math.abs(point.x) > 0.165 || Math.abs(point.z) > 0.15 || !(point.y > 0)) return false;
    // 좌판 앞끝은 약 19cm다. 양쪽 무릎 모두 그보다 앞으로 나와야 한다.
    if (point.setFromMatrixPosition(leg.knee.matrixWorld).applyMatrix4(project).z < 0.225) return false;
  }
  const local = new Matrix4(), pending = [root];
  let left = false, right = false, nodes = 4096, vertices = 300_000, indices = 1_200_000;
  // Only drawn material ranges belong to the visible actor. A hidden fitted costume must not block its chair.
  while (pending.length) {
    const node = pending.pop();
    if (--nodes < 0) return false;
    if (!node?.visible || isStudioBg3dRendererHelper(node)) continue;
    if (node !== root && node.userData.studioBg3dEntityId && node.userData.studioBg3dEntityId !== root.userData.studioBg3dEntityId) continue;
    if (pending.length + node.children.length > nodes) return false;
    pending.push(...node.children);
    if (!(node instanceof Mesh)) continue;
    const { geometry, material } = node;
    const materials = Array.isArray(material) ? material : [material];
    const drawn = (m: (typeof materials)[number] | undefined) => Boolean(m?.visible && m.opacity > 0);
    if (!materials.some(drawn)) continue;
    const position = geometry.getAttribute("position"), index = geometry.index;
    const count = index?.count ?? position?.count ?? 0;
    if (!count || !position || position.itemSize < 3 || position.count > vertices || node instanceof InstancedMesh
      || geometry.groups.length > 128 || !node.matrixWorld.elements.every(Number.isFinite)) return false;
    if (node instanceof SkinnedMesh && (!node.skeleton || !geometry.getAttribute("skinIndex")
      || !geometry.getAttribute("skinWeight"))) return false;
    vertices -= position.count;
    local.multiplyMatrices(project, node.matrixWorld);
    const seen = new Uint8Array(position.count);
    const groups = Array.isArray(material) ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const group of groups) {
      if (!drawn(materials[group.materialIndex ?? 0])) continue;
      const start = Math.max(group.start, geometry.drawRange.start);
      const end = Math.min(group.start + group.count, count, geometry.drawRange.start + geometry.drawRange.count);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > count) return false;
      for (let offset = start; offset < start + Math.floor(Math.max(0, end - start) / 3) * 3; offset++) {
        if (--indices < 0) return false;
        const i = index ? index.getX(offset) : offset;
        if (!Number.isInteger(i) || i < 0 || i >= position.count) return false;
        if (seen[i]) continue;
        seen[i] = 1;
        try { node.getVertexPosition(i, point).applyMatrix4(local); } catch { return false; }
        const across = Math.abs(point.x), height = point.y + chair.top;
        if (!Number.isFinite(across + height + point.z)) return false;
        if (across > 0.214 || height > chair.size[1] + 0.005) continue;
        // 정강이와 긴 옷자락은 좌판·앞다리를 통과할 수 없다. 양쪽 골반 아래에는 지지가 있어야 한다.
        if (point.y < -0.012 && point.z < 0.205) return false;
        if (node === skin.body && point.y <= 0.015 && across > 0.02 && across < 0.17 && Math.abs(point.z) < 0.16) {
          if (point.x < 0) left = true;
          else right = true;
        }
        // 옆기둥과 실제 등판 높이가 다르다. 아래가 빈 등받이까지 막힌 판으로 간주하지 않는다.
        if (across >= 0.142 && point.z < chair.postFront + 0.006) return false;
        if (height >= chair.panelBottom - 0.006 && point.z < chair.panelFront + 0.006) return false;
      }
    }
  }
  return left && right;
}

/** 사용자가 요청했을 때 현재 포즈와 네 발의 단차를 확인한다. 원고의 기존 인물은 그대로 둔다. */
export function planStageBackrestSeat(body: Object3D, seat: StageSeatSupport, catalogId: StageBackrestChairId,
  rooms: readonly SupportRoom[] = []) {
  const chair = chairs[catalogId], entry = findStageCatalogProp(catalogId);
  if (!body.visible || !chair || !entry
    || ![...seat.center, seat.rotationY, seat.floorY, seat.width, seat.depth].every(Number.isFinite)) return null;
  const [x, y, z] = seat.center;
  const scale = (y - seat.floorY) / chair.top;
  // 신체를 늘이거나 의자를 지나치게 줄여 맞추지 않는다.
  if (scale < 0.83 || scale > 1.17) return null;
  const target = chairGeometry(chair, [x, seat.floorY, z], seat.rotationY, scale);
  if (!stageSeatIsLevel(target, rooms)) return null;
  const root = stageContactFootprint(body)?.root ?? body;
  const current = measureStageSeatSupport(root);
  if (!current || current.center.some((value, i) => Math.abs(value - seat.center[i]) > 0.0001)
    || Math.abs(current.rotationY - seat.rotationY) > 0.0001 || Math.abs(current.floorY - seat.floorY) > 0.0001
    || Math.abs(current.width - seat.width) > 0.0001 || Math.abs(current.depth - seat.depth) > 0.0001
    || !clearsChair(root, current, chair, scale)) return null;
  return {
    entry, positionOffset: target.base, rotationYRadians: target.rotationYRadians, surfaceHeightMeters: target.totalHeightMeters,
  } satisfies StageSpawnSpec;
}
