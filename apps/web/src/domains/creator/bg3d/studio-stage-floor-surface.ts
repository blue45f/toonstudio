import { InstancedMesh, type Camera, type Mesh, type Object3D } from "three";

import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { createStageContactFloor } from "./studio-stage-contact-floor";
import { isStageFloorRise, stageFloorStep, type StageGroundAxis, type StagePlanShift } from "./studio-stage-floor-axis";
import { resolveStageFloorTarget } from "./studio-stage-floor-target";
import { stageContactFootprint, type StageContactFloor } from "./studio-stage-model-contact";
import { stageFloorBand, stageSupportRooms, type SupportRoom } from "./studio-stage-support-surface";

type Point = readonly [number, number, number];
type Host = Pick<StudioBg3dSceneAssistantHost,
  "customModels" | "getCustomModels" | "physicsRuntimeSourceRef" | "primitiveObjectsRef" | "attachmentByStorageModelIdRef"
  | "effectivelyVisibleLayerIds" | "readyCloneIds" | "failedCloneIds">;

interface FloorProbe {
  readonly key: string;
  readonly begin: () => StageContactFloor;
}

export interface StageFloorSurface extends FloorProbe {
  readonly room: SupportRoom;
  readonly level: number;
}

const contactTolerance = 0.005;
const footingTolerance = 0.035;
const epsilon = 1e-6;

function partKey(part: Mesh) {
  const { geometry, material } = part;
  const p = geometry.getAttribute("position");
  const materials = Array.isArray(material) ? material : [material];
  return [part.uuid, part.matrixWorld.elements, geometry.uuid, geometry.drawRange,
    p && ("data" in p ? p.data.version : p.version), geometry.index?.version,
    part instanceof InstancedMesh && [part.count, part.instanceMatrix.version],
    materials.map(m => [m.visible, m.side, m.colorWrite, m.transparent && m.opacity <= 0])];
}

// 커서가 움직일 때마다 GLB를 훑지 않는다. 교체 또는 변형된 방에는 이전 색인을 재사용하지 않는다.
const probes = new WeakMap<Object3D, FloorProbe>();

function probeFor(room: SupportRoom): FloorProbe {
  const key = JSON.stringify([room.id, room.asset.id, room.asset.sha256, room.root.uuid, room.sourceToWorld.elements,
    room.box.min, room.box.max, room.parts.map(partKey)]);
  const previous = probes.get(room.root);
  if (previous?.key === key) return previous;
  const floor = createStageContactFloor();
  const scene = {
    models: [{ id: room.id, modelId: room.asset.id }],
    // 웹툰 배경의 저장 ID는 원고마다 다르다. 드래그용 색인도 확인된 첨부 해시로 다시 찾는다.
    attachments: { current: new Map([[room.asset.id, { hash: room.asset.sha256 }]]) },
    objects: { current: new Map([[room.id, room.root]]) },
    stagePlane: false,
  };
  const probe = { key, begin: () => { floor.begin(scene); return floor.read; } };
  probes.set(room.root, probe);
  return probe;
}

/** 발이 이미 닿은 장소에서만 단차를 따라간다. 작가가 띄운 높이와 다른 층은 그대로 둔다. */
export function readStageFloorSurface(h: Host, origin: Point): StageFloorSurface | null {
  if (!h.primitiveObjectsRef || !origin.every(Number.isFinite)) return null;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const rooms = stageSupportRooms({
    customModels: models?.filter(m => !h.failedCloneIds?.has(m.id) && h.readyCloneIds?.has(m.id) !== false),
    primitiveObjectsRef: h.primitiveObjectsRef,
    attachmentByStorageModelIdRef: h.attachmentByStorageModelIdRef,
    effectivelyVisibleLayerIds: h.effectivelyVisibleLayerIds,
  });
  const [x, y, z] = origin;
  let nearest: StageFloorSurface | null = null;
  for (const room of rooms) {
    const { min, max } = room.box;
    if (x < min.x || x > max.x || z < min.z || z > max.z) continue;
    const band = stageFloorBand(room);
    if (!band || y > band.top + contactTolerance + epsilon || y < band.top - band.distance - contactTolerance - epsilon) continue;
    const probe = probeFor(room);
    const level = probe.begin()(x, y, z);
    if (level === null || Math.abs(level - y) > contactTolerance + epsilon) continue;
    if (!nearest || Math.abs(level - y) < Math.abs(nearest.level - y)) nearest = { ...probe, room, level };
  }
  return nearest;
}

/** 한 번 읽은 지지점을 발 중심에 대한 월드 축 거리로 보관한다. 드래그 중에는 뼈를 다시 읽지 않는다. */
export function readStageSoleOffsets(body: Object3D, origin: Point): StageGroundAxis[] {
  const footprint = stageContactFootprint(body);
  const feet = footprint?.feet;
  const rig = readStagePortraitRig(body) ?? (footprint?.root && readStagePortraitRig(footprint.root));
  const left = feet?.left.ankle ?? rig?.getRawBoneNode("leftFoot");
  const right = feet?.right.ankle ?? rig?.getRawBoneNode("rightFoot");
  if (!left || !right) return [];
  const sample = (bone: Object3D, offset: number) => {
    bone.updateWorldMatrix(true, false);
    const e = bone.matrixWorld.elements;
    return { x: e[12] - origin[0], y: e[13] - offset * body.matrixWorld.elements[5], z: e[14] - origin[2] };
  };
  const points = [sample(left, feet?.ankleOffset ?? 0), sample(right, feet?.ankleOffset ?? 0)];
  // 등록 모델은 신발 두께를 빼고 발끝도 본다. 원고에 두께 측정값이 없으면 두 발목끼리만 비교한다.
  if (feet) points.push(sample(feet.left.toe, feet.toeOffset), sample(feet.right.toe, feet.toeOffset));
  const lowest = Math.min(...points.map(p => p.y));
  return points.filter(p => p.y - lowest <= footingTolerance).map(({ x, z }) => ({ x, z }));
}

// 밑창의 앞뒤·양옆이 단차에 걸치거나 좁은 가구 위만 닿는 지점은 선택하지 않는다.
function stableFooting(read: StageContactFloor, x: number, y: number, z: number, soles: readonly StageGroundAxis[]) {
  for (const offset of [-0.09, 0.09]) {
    const across = read(x + offset, y, z);
    const along = read(x, y, z + offset);
    if (across === null || along === null || Math.max(Math.abs(across - y), Math.abs(along - y)) > footingTolerance) return false;
  }
  // 넓게 벌린 발이나 앞으로 내민 발끝은 중심의 9cm 검사 범위를 벗어난다.
  for (const point of soles) {
    const level = read(x + point.x, y, z + point.z);
    if (level === null || Math.abs(level - y) > footingTolerance) return false;
  }
  return true;
}

function reachableLevel(read: StageContactFloor, x: number, level: number, z: number) {
  const y = read(x, level, z);
  return y !== null && isStageFloorRise(y - level) ? y : null;
}

/** 단차가 높은 모서리에서는 발과 의자가 양쪽 높이에 걸치지 않는지 각각 확인한다. */
export function stageSurfaceRise(surface: StageFloorSurface, x: number, z: number, soles: readonly StageGroundAxis[] = []) {
  const read = surface.begin();
  const y = reachableLevel(read, x, surface.level, z);
  return y !== null && stableFooting(read, x, y, z, soles) ? y - surface.level : null;
}

/** 예상 지면에 다시 투영해 10cm 칸과 실제 표면 높이가 일치할 때만 발점과 이동량을 함께 확정한다. */
export function resolveStageFloorSurfaceTarget(
  camera: Camera, origin: Point, u: number, v: number, surface: StageFloorSurface | null,
  soles: readonly StageGroundAxis[] = [],
): { shift: StagePlanShift | null; u: number; v: number; rise: number } | null {
  let target = resolveStageFloorTarget(camera, origin, u, v);
  if (!surface || !target?.shift) return target && { ...target, rise: 0 };
  if (Math.abs(surface.level - origin[1]) > contactTolerance + epsilon) return null;
  const read = surface.begin();
  let rise = 0;
  for (let pass = 0; pass < 4; pass++) {
    if (!target?.shift) return null;
    const step = stageFloorStep(target.shift, 1);
    if (!step) return null;
    const x = origin[0] + step.x, z = origin[2] + step.z;
    const y = reachableLevel(read, x, surface.level, z);
    if (y === null) return null;
    const next = y - surface.level;
    // 처음에는 시선이 실제 착지점 너머의 모서리를 지나기도 한다. 발 너비는 높이가 맞을 때 검사한다.
    if (Math.abs(next - rise) < epsilon) return stableFooting(read, x, y, z, soles) ? { ...target, rise } : null;
    rise = next;
    target = resolveStageFloorTarget(camera, [origin[0], origin[1] + rise, origin[2]], u, v);
  }
  // 계단 모서리에서 두 높이를 오가면 어느 쪽에도 임의로 놓지 않는다.
  return null;
}
