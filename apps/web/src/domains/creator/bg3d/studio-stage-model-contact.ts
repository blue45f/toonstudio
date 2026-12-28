import { Bone, InstancedBufferAttribute, Matrix4, SkinnedMesh, Vector3, type Box3, type InstancedMesh, type Object3D, type Skeleton } from "three";

import { matchesWorkshopLegs, workshopVertexCount } from "./studio-stage-workshop-skin";

interface Foot {
  readonly ankle: Bone;
  readonly toe: Bone;
}

interface Feet {
  readonly left: Foot;
  readonly right: Foot;
  readonly ankleOffset: number;
  readonly toeOffset: number;
}

interface Footprint {
  readonly root: Object3D | undefined;
  readonly center: Vector3;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly feet: Feet | null;
}

const footprints = new WeakMap<Object3D, Footprint>();
const workshopBodies = new WeakMap<Object3D, SkinnedMesh>();

/** 원본과 소품을 제외하고 화면에 놓인 복제본의 몸만 돌려준다. */
export function stageWorkshopBody(root: Object3D) {
  return workshopBodies.get(root);
}

/** 임의의 Foot 표식은 쓰지 않는다. 양발과 골반이 하나의 스킨에서 같은 다리 계층을 이루어야 한다. */
function pairedFeet({ bones }: Skeleton, workshop: boolean) {
  if (!bones.every(bone => bone instanceof Bone)) return null;
  const hips = bones.find(bone => bone.name === "Hips" || bone.name === "J_Bip_C_Hips" || /mixamorig:?Hips$/u.test(bone.name));
  if (!hips) return null;
  const prefix = hips.name.slice(0, -4);
  const bip = prefix === "J_Bip_C_";
  const named = new Map(bones.map(bone => [bone.name, bone]));
  if (named.size !== bones.length) return null;
  if (!prefix) {
    if (!workshop && (bones.length !== 24 || !named.has("Spine02") || !named.has("headfront"))) return null;
  } else if (!named.has(prefix + (bip ? "Spine" : "Spine2"))) return null;
  const leg = (side: "Left" | "Right") => {
    const name = bip ? "J_Bip_" + side[0] + "_" : prefix + side;
    const thigh = named.get(name + (bip ? "UpperLeg" : "UpLeg"));
    const shin = named.get(name + (bip ? "LowerLeg" : "Leg"));
    const ankle = named.get(name + "Foot"), toe = named.get(name + "ToeBase");
    if (!thigh || !shin || !ankle || !toe || thigh.parent !== hips || shin.parent !== thigh
      || ankle.parent !== shin || toe.parent !== ankle) return null;
    return { ankle, toe };
  };
  const left = leg("Left"), right = leg("Right");
  return left && right ? { left, right } : null;
}

/** 복제본을 측정할 때만 스킨을 찾는다. 몸과 옷이 같은 뼈를 쓰는 VRM은 한 사람으로 센다. */
function measureFeet(root: Object3D, bounds: Box3, scaleY: number, hash?: string): Feet | null {
  const vertices = workshopVertexCount(hash);
  let skins = 0;
  const seen = new Set<Skeleton>();
  const bones = new Set<Bone>();
  const actors: { left: Foot; right: Foot; body: SkinnedMesh }[] = [];
  root.traverseVisible(node => {
    if (node instanceof Bone) bones.add(node);
    if (!(node instanceof SkinnedMesh) || !node.skeleton) return;
    skins++;
    if (seen.has(node.skeleton)) return;
    seen.add(node.skeleton);
    if (vertices !== undefined && !matchesWorkshopLegs(node, vertices)) return;
    const feet = pairedFeet(node.skeleton, vertices !== undefined);
    if (feet) actors.push({ ...feet, body: node });
  });
  if (vertices !== undefined && skins !== 1) return null;
  const actor = actors[0];
  if (!actor || actors.some(item => item.left.ankle !== actor.left.ankle || item.right.ankle !== actor.right.ankle)) return null;
  const { left, right } = actor;
  // 바깥 원본이나 다른 복제본의 뼈를 가리키는 스킨은 추적하지 않는다.
  if (!bones.has(left.toe) || !bones.has(right.toe)) return null;
  if (vertices !== undefined) workshopBodies.set(root, actor.body);
  // 처음부터 한 발을 든 자세라면 아래쪽 발로 양쪽 신발의 밑창 높이를 정한다.
  const ankle = Math.min(left.ankle.matrixWorld.elements[13], right.ankle.matrixWorld.elements[13]) - bounds.min.y;
  const toe = Math.min(left.toe.matrixWorld.elements[13], right.toe.matrixWorld.elements[13]) - bounds.min.y;
  const height = bounds.max.y - bounds.min.y;
  if (!(ankle >= 0 && ankle < height * 0.2 && toe >= -0.02 && toe < height * 0.15)) return null;
  return { left, right, ankleOffset: ankle / scaleY, toeOffset: toe / scaleY };
}

/** 모델 측정에서 이미 얻은 바닥점을 재사용한다. 선택 테두리나 자식 소품은 경계에 넣지 않는다. */
export function rememberStageModelFootprint(group: Object3D, bounds: Box3, root?: Object3D, hash?: string): void {
  forgetStageModelFootprint(group);
  const size = bounds.getSize(new Vector3());
  const matrix = group.matrixWorld;
  const scale = new Vector3().setFromMatrixScale(matrix);
  if (bounds.isEmpty() || ![...scale, ...size].every(value => Number.isFinite(value) && value > 0)) return;
  const center = bounds.getCenter(new Vector3());
  center.y = bounds.min.y;
  center.applyMatrix4(matrix.clone().invert());
  // 연출용 평면에는 발밑의 좁은 면이 필요하다. 회전된 물체의 긴 축은 짧은 축과 구분한다.
  const across = Math.abs(matrix.elements[0]) >= Math.abs(matrix.elements[2]);
  footprints.set(group, {
    root,
    center,
    width: (across ? size.x : size.z) / scale.x,
    depth: (across ? size.z : size.x) / scale.z,
    height: size.y / scale.y,
    feet: root ? measureFeet(root, bounds, scale.y, hash) : null,
  });
}

/** 기울기 없는 모델은 렌더 직후 측정한 바닥 중심과 높이를 재사용한다. 이동·회전·배율은 현재 행렬로 반영한다. */
export function readStageVerticalExtent(group: Object3D) {
  const entry = footprints.get(group);
  if (!entry) return null;
  group.updateWorldMatrix(true, false);
  const matrix = group.matrixWorld;
  const e = matrix.elements;
  if (Math.abs(e[1]) > 1e-6 || Math.abs(e[9]) > 1e-6 || !(e[5] > 0)) return null;
  const base = entry.center.clone().applyMatrix4(matrix);
  const height = entry.height * e[5];
  const scale = new Vector3().setFromMatrixScale(matrix);
  const radius = 0.5 * Math.hypot(entry.width * scale.x, entry.depth * scale.z);
  if (![...base, height, radius].every(Number.isFinite)) return null;
  return { base, height, radius };
}

/** 배치와 추천 구도 모두 GLB 정규화와 상위 그룹의 변환을 한 번만 적용한다. */
export function stageModelSourceMatrix(group: Object3D) {
  const source = footprints.get(group)?.root ?? group;
  source.updateWorldMatrix(true, false);
  return source.matrixWorld;
}

export function forgetStageModelFootprint(group: Object3D): void {
  const root = footprints.get(group)?.root;
  if (root) workshopBodies.delete(root);
  footprints.delete(group);
}

export function stageContactFootprint(group: Object3D) {
  return footprints.get(group);
}

/** 발밑 표면의 실제 월드 높이. null이면 맞닿을 면이 없다. */
export type StageContactFloor = (x: number, y: number, z: number) => number | null;

export const STAGE_CONTACT_PLANE_Y = -0.003;
const stagePlane = () => STAGE_CONTACT_PLANE_Y;
const shadowOffset = 0.002;

function contactWeight(lift: number) {
  if (!Number.isFinite(lift) || lift < -0.045 || lift >= 0.12) return 0;
  const near = 1 - Math.max(0, lift - 0.005) / 0.115;
  return near * near;
}

/** null이면 기존 전신 그림자를 쓴다. 0은 발을 들었거나 보이지 않아 이번 발만 생략한다. */
export function writeStageFootContactMatrix(
  group: Object3D, side: "left" | "right", matrix: Matrix4, floor: StageContactFloor = stagePlane,
): number | null {
  const footprint = footprints.get(group);
  if (!footprint?.feet) return null;
  const { feet } = footprint;
  const { ankle, toe } = feet[side];
  if (!group.visible || footprint.root?.visible === false || !ankle.visible || !toe.visible) return 0;
  // 포즈가 적용된 두 다리의 행렬만 읽는다. 자식 메시나 스킨 정점은 갱신하지 않는다.
  toe.updateWorldMatrix(true, false);
  const e = group.matrixWorld.elements;
  if (!(e[5] > 0 && Math.hypot(e[0], e[2]) > 0 && Math.hypot(e[8], e[10]) > 0)
    || Math.hypot(e[4], e[6]) > e[5] * 0.02) return 0;
  const a = ankle.matrixWorld.elements, b = toe.matrixWorld.elements;
  const heelY = a[13] - feet.ankleOffset * e[5], toeY = b[13] - feet.toeOffset * e[5];
  const heelFloor = floor(a[12], heelY, a[14]), toeFloor = floor(b[12], toeY, b[14]);
  let heel = heelFloor === null ? 0 : contactWeight(heelY - heelFloor);
  let front = toeFloor === null ? 0 : contactWeight(toeY - toeFloor);
  // 단차를 가로질러 한 장의 그림자를 띄우지 않는다. 더 가깝게 닿은 쪽에 맞춘다.
  if (heelFloor !== null && toeFloor !== null && Math.abs(heelFloor - toeFloor) > 0.008) {
    if (heel >= front) front = 0;
    else heel = 0;
  }
  const total = heel + front;
  if (!(total > 1e-6)) return 0;
  const surfaceY = heel >= front ? heelFloor : toeFloor;
  if (surfaceY === null) return 0;
  const dx = b[12] - a[12], dz = b[14] - a[14];
  const length = Math.hypot(dx, dz);
  const size = Math.hypot(dx, b[13] - a[13], dz);
  if (!(length > 0.001 && size < 2)) return 0;
  // 발끝을 들면 뒤꿈치 쪽으로 중심을 옮기고, 닿은 면적에 비례해 길이와 농도를 줄인다.
  const along = front / total;
  const width = size * 1.9, depth = size * (1.7 + total * 0.8);
  const x = dz / length, z = -dx / length;
  matrix.set(
    x * width, z * depth, 0, a[12] + dx * along,
    0, 0, 1, surfaceY + shadowOffset,
    z * width, -x * depth, 0, a[14] + dz * along,
    0, 0, 0, 1,
  );
  return total * 0.5;
}

/** 발 뼈가 없는 인물과 소품에는 처음 측정한 바닥 중심을 사용한다. */
export function writeStageContactMatrix(
  group: Object3D, character: boolean, matrix: Matrix4, point: Vector3,
  floor: StageContactFloor = stagePlane,
): boolean {
  const footprint = footprints.get(group);
  if (!footprint || !group.visible || footprint.root?.visible === false) return false;
  group.updateWorldMatrix(true, false);
  const world = group.matrixWorld;
  const e = world.elements;
  const scaleX = Math.hypot(e[0], e[2]), scaleZ = Math.hypot(e[8], e[10]);
  if (!(scaleX > 0 && scaleZ > 0 && e[5] > 0) || Math.hypot(e[4], e[6]) > e[5] * 0.02) return false;
  point.copy(footprint.center).applyMatrix4(world);
  if (!Number.isFinite(point.lengthSq())) return false;
  const surfaceY = floor(point.x, point.y, point.z);
  if (surfaceY === null || !contactWeight(point.y - surfaceY)) return false;
  const height = footprint.height * e[5];
  const width = character ? height * 0.52 : footprint.width * scaleX * 1.55;
  const depth = character ? height * 0.28 : footprint.depth * scaleZ * 1.75;
  if (!(width > 0 && width < 20 && depth > 0 && depth < 20)) return false;
  // 평면 변환을 위해 회전한 XZ 축을 직접 기록해 드래그하는 동안 임시 배열을 만들지 않는다.
  const x = e[0] / scaleX, z = e[2] / scaleX;
  matrix.set(
    x * width, z * depth, 0, point.x,
    0, 0, 1, surfaceY + shadowOffset,
    z * width, -x * depth, 0, point.z,
    0, 0, 0, 1,
  );
  return true;
}

/** 발별 그림자와 소품 그림자를 한 번에 그린다. 프레임 사이에는 행렬과 색상 버퍼만 갱신한다. */
export function createStageContactBatch(modelCount: number) {
  const capacity = modelCount * 2;
  const colors = new InstancedBufferAttribute(new Float32Array(capacity * 4).fill(1), 4);
  const matrix = new Matrix4(), point = new Vector3();
  let matricesChanged = false, colorsChanged = false;
  function put(mesh: InstancedMesh, index: number, opacity: number) {
    const alpha = Math.fround(opacity);
    if (colors.getW(index) !== alpha) {
      colors.setW(index, alpha);
      colorsChanged = true;
    }
    // 같은 접지면을 다시 계산해도 분할 캡처가 장면 변경으로 감지하지 않도록 버퍼 정밀도로 비교한다.
    const { array, itemSize } = mesh.instanceMatrix;
    const offset = index * itemSize;
    for (let i = 0; i < itemSize; i++) {
      if (array[offset + i] === Math.fround(matrix.elements[i])) continue;
      mesh.setMatrixAt(index, matrix);
      matricesChanged = true;
      break;
    }
    return index + 1;
  }
  function append(
    mesh: InstancedMesh, index: number, group: Object3D, character: boolean, softOnly: boolean,
    floor: StageContactFloor = stagePlane,
  ) {
    if (character) {
      const left = writeStageFootContactMatrix(group, "left", matrix, floor);
      if (left !== null) {
        const strength = softOnly ? 0.53 : 0.4;
        if (left > 0) index = put(mesh, index, strength * left);
        const right = writeStageFootContactMatrix(group, "right", matrix, floor);
        if (right) index = put(mesh, index, strength * right);
        return index;
      }
    }
    if (!writeStageContactMatrix(group, character, matrix, point, floor)) return index;
    const weight = contactWeight(point.y - matrix.elements[13] + shadowOffset);
    return put(mesh, index, (softOnly ? 0.31 : 0.16) * weight);
  }
  function finish(mesh: InstancedMesh, count: number) {
    mesh.count = count;
    if (matricesChanged) {
      mesh.instanceMatrix.needsUpdate = true;
      matricesChanged = false;
    }
    if (colorsChanged) {
      colors.needsUpdate = true;
      colorsChanged = false;
    }
  }
  return { capacity, colors, append, finish };
}
