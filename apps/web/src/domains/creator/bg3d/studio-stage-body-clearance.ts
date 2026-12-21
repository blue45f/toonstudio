import { Box3, InstancedMesh, Line3, SkinnedMesh, Sphere, Triangle, Vector3, type Mesh, type Object3D } from "three";

import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";
import type { StageFloorSurface } from "./studio-stage-floor-surface";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { resolveStageHumanoidJointMap, type StageHumanoidBoneSlot } from "./studio-stage-pose-presets";
import { findStageWebtoonSkin } from "./studio-stage-seat-support";

type Point = readonly [number, number, number];
type Step = { readonly x: number; readonly y?: number; readonly z: number };
type Ground = Pick<StageFloorSurface, "key" | "room">;

/** 원고는 등록된 실제 관절을 읽고, 가져온 모델은 양 발목이 같은 스킨을 움직일 때만 검사한다. */
function joints(body: Object3D) {
  const footprint = stageContactFootprint(body);
  const root = footprint?.root ?? body;
  const rig = readStagePortraitRig(body) ?? readStagePortraitRig(root);
  if (rig) return (slot: StageHumanoidBoneSlot) => rig.getRawBoneNode(slot);
  const feet = footprint?.feet;
  if (!feet) return null;
  const bones = new Map<string, Object3D>();
  root.traverseVisible(node => {
    if (!(node instanceof SkinnedMesh) || !node.skeleton?.bones.includes(feet.left.ankle)
      || !node.skeleton.bones.includes(feet.right.ankle)) return;
    for (const bone of node.skeleton.bones) bones.set(bone.uuid, bone);
  });
  const slots = resolveStageHumanoidJointMap(Array.from(bones, ([key, { name }]) => ({ key, name })));
  return (slot: StageHumanoidBoneSlot) => {
    const entry = slots.get(slot);
    return entry && bones.get(entry.key);
  };
}

const skinSamples = new WeakMap<SkinnedMesh, {
  geometry: SkinnedMesh["geometry"];
  skeleton: SkinnedMesh["skeleton"];
  byBone: Map<Object3D, number[]>;
}>();

/** 관절 하나의 가중치가 절반을 넘는 정점만 추린다. 자세가 바뀌므로 정점 번호만 재사용한다. */
function weightedVertices(mesh: SkinnedMesh) {
  const cached = skinSamples.get(mesh);
  if (cached?.geometry === mesh.geometry && cached.skeleton === mesh.skeleton) return cached.byBone;
  const indices = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
  const count = mesh.geometry.getAttribute("position")?.count;
  if (!count || indices?.count !== count || weights?.count !== count
    || indices.itemSize !== 4 || weights.itemSize !== 4) return null;
  const { bones, boneInverses } = mesh.skeleton;
  const result = new Map<Object3D, number[]>();
  const stride = Math.ceil(count / 4096);
  for (let i = 0; i < count; i += stride) {
    let bone: Object3D | undefined;
    for (let slot = 0; slot < 4; slot++) {
      const weight = weights.getComponent(i, slot);
      if (weight === 0) continue;
      const index = indices.getComponent(i, slot);
      if (!(weight > 0 && weight <= 1) || !bones[index] || !boneInverses[index]) return null;
      if (weight > 0.5) bone = bones[index];
    }
    if (!bone) continue;
    const list = result.get(bone);
    if (list) list.push(i);
    else result.set(bone, [i]);
  }
  // 정점 수가 많은 모델도 한 부위당 최대 48점만 현재 자세로 변환한다.
  for (const [bone, list] of result) {
    const length = Math.min(list.length, 48);
    result.set(bone, Array.from({ length }, (_, i) => list[Math.floor((i + 0.5) * list.length / length)]));
  }
  skinSamples.set(mesh, { geometry: mesh.geometry, skeleton: mesh.skeleton, byBone: result });
  return result;
}

// 옷자락이나 책상에 얹은 손, 좌판이 닿는 자리는 비워 두고 실제 관절을 따라 몸의 중심부만 검사한다.
function bodyCore(body: Object3D, origin: Point) {
  const joint = joints(body);
  if (!joint) return null;
  body.parent?.updateWorldMatrix(true, false);
  body.updateMatrixWorld(true);
  const point = (slot: StageHumanoidBoneSlot) => {
    const bone = joint(slot);
    const p = bone && new Vector3().setFromMatrixPosition(bone.matrixWorld);
    return p && Number.isFinite(p.x + p.y + p.z) ? p : null;
  };
  const leg = (side: "left" | "right") => {
    const hip = point(`${side}UpperLeg`), knee = point(`${side}LowerLeg`), ankle = point(`${side}Foot`);
    return hip && knee && ankle ? { side, hip, knee, ankle, length: hip.distanceTo(knee) + knee.distanceTo(ankle) } : null;
  };
  const left = leg("left"), right = leg("right");
  const hips = point("hips"), chest = point("chest") ?? point("spine"), head = point("head");
  if (!left || !right || !hips || !chest || !head) return null;
  const size = Math.min(left.length, right.length);
  const feet = left.ankle.clone().lerp(right.ankle, 0.5);
  if (!(size > 0.1 && size < 3) || Math.hypot(feet.x - origin[0], feet.z - origin[2]) > size * 0.1) return null;
  const bounds = new Box3(), sampleBounds = new Box3();
  const sections: { area: Box3; samples: Sphere[]; core: boolean }[] = [];
  let samples: Sphere[] = [];
  // 다리·팔·몸통의 경계를 먼저 보면 삼각형마다 모든 정점을 대조할 필요가 없다.
  function finishSection(core = false) {
    if (!samples.length) return;
    const area = new Box3();
    for (const entry of samples) area.union(entry.getBoundingBox(sampleBounds));
    bounds.union(area);
    sections.push({ area, samples, core });
    samples = [];
  }
  function sample(center: Vector3, radius: number) {
    if (center.y - radius < origin[1] + size * 0.04) return;
    samples.push(new Sphere(center, radius));
  }
  function protect(a: Vector3, b: Vector3, radius: number) {
    const count = Math.ceil(a.distanceTo(b) / (radius * 1.3));
    if (count < 1 || count > 64) return;
    for (let i = 0; i <= count; i++) {
      sample(new Vector3().lerpVectors(a, b, i / count), radius);
    }
  }
  // 정강이와 팔꿈치는 뼈가 단면 한가운데에 있지 않다. 검수한 본체에서만 뼈와 살갗 사이를 채운다.
  const skin = findStageWebtoonSkin(stageContactFootprint(body)?.root ?? body);
  const weights = skin && weightedVertices(skin.body);
  const segment = new Line3(), vertex = new Vector3(), nearest = new Vector3();
  const contour = (slot: StageHumanoidBoneSlot, a: Vector3, b: Vector3, limit: number, end = 1, start = -0.09) => {
    const bone = joint(slot);
    const indices = bone && weights?.get(bone);
    if (!skin || !indices) return;
    const tapered = slot.endsWith("LowerLeg") || slot.endsWith("Foot");
    segment.set(a, b);
    for (const index of indices) {
      skin.body.getVertexPosition(index, vertex).applyMatrix4(skin.body.matrixWorld);
      const t = segment.closestPointToPointParameter(vertex, false);
      if (!(t >= start && t <= end)) continue;
      segment.at(Math.max(0, t), nearest);
      const thickness = nearest.distanceTo(vertex);
      if (!(thickness > size * 0.045 && thickness < size * limit)) continue;
      // 성인 기준 1~2cm의 여유를 두어 표면이 스치는 자세는 허용한다.
      const reach = thickness - size * 0.018;
      // 가늘어지는 정강이와 발은 중심선과 중복되는 안쪽만 좁혀 모서리 옆의 빈틈을 보존한다.
      const inset = tapered ? Math.min(0.01, reach / 5) : 0;
      const radius = (reach - inset) / 2;
      sample(nearest.clone().lerp(vertex, (reach - radius) / thickness), radius);
    }
  };
  for (const { side, ankle, knee, hip } of [left, right]) {
    protect(ankle, knee, size * 0.033);
    protect(knee, hip, size * 0.046);
    finishSection(true);
    // 발목 부근의 넓은 바짓단과 신발 끝은 단차에 걸쳐도 발을 놓을 수 있다.
    contour(`${side}LowerLeg`, knee, ankle, 0.23, 0.75);
    if (skin) contour(`${side}Foot`, ankle, new Vector3().setFromMatrixPosition(skin[side].toe.matrixWorld), 0.11, 0.75);
    finishSection();
    contour(`${side}UpperLeg`, hip, knee, 0.19);
    finishSection();
    const shoulder = point(`${side}UpperArm`), elbow = point(`${side}LowerArm`), wrist = point(`${side}Hand`);
    if (!shoulder || !elbow || !wrist
      || Math.max(shoulder.distanceTo(elbow), elbow.distanceTo(wrist)) > size * 0.8) continue;
    // 팔꿈치는 기대는 연출을 위해 관절 중심만 검사하고, 손목부터 손끝은 비운다.
    protect(shoulder, elbow, size * 0.028);
    protect(elbow, elbow.clone().lerp(wrist, 0.75), size * 0.025);
    contour(`${side}UpperArm`, shoulder, elbow, 0.14, 0.8);
    contour(`${side}LowerArm`, elbow, wrist, 0.14, 0.9, 0.25);
    finishSection();
  }
  contour("hips", hips, chest, 0.25);
  contour("spine", hips, chest, 0.22);
  finishSection();
  protect(left.hip, right.hip, size * 0.044);
  protect(left.hip.clone().lerp(right.hip, 0.5), hips, size * 0.055);
  protect(hips, chest, size * 0.075);
  protect(chest, head, size * 0.05);
  finishSection(true);
  return sections.length ? { bounds, sections } : null;
}

const blockSize = 16 * 3;

/** 보이는 정적 메시의 원본 정점·그리기 범위를 바꾸지 않고 삼각형 묶음의 경계만 만든다. */
function indexPart(mesh: Mesh) {
  const { geometry, material } = mesh;
  if (mesh instanceof SkinnedMesh || mesh instanceof InstancedMesh || geometry.morphAttributes.position?.length
    || Array.isArray(material) || !material.visible || !material.colorWrite || (material.transparent && material.opacity <= 0)) return null;
  const vertices = geometry.getAttribute("position");
  if (!vertices) return null;
  const { index, drawRange } = geometry;
  const end = Math.min(index?.count ?? vertices.count, drawRange.start + drawRange.count);
  const { start } = drawRange;
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(end) || start + 2 >= end) return null;
  // 정점은 배경 원본의 로컬 좌표에 둔다. 후보가 된 묶음에서만 실제 월드 좌표를 계산한다.
  const blocks = new Float64Array(6 * Math.ceil((end - start) / blockSize));
  for (let i = start, b = 0; i < end; i += blockSize, b += 6) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let j = i, stop = Math.min(i + blockSize, end); j < stop; j++) {
      const v = index ? index.getX(j) : j;
      const x = vertices.getX(v), y = vertices.getY(v), z = vertices.getZ(v);
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (z < z0) z0 = z;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
      if (z > z1) z1 = z;
    }
    blocks[b] = x0;
    blocks[b + 1] = y0;
    blocks[b + 2] = z0;
    blocks[b + 3] = x1;
    blocks[b + 4] = y1;
    blocks[b + 5] = z1;
  }
  const world = mesh.matrixWorld.clone();
  const vertex = (i: number, output: Vector3) =>
    output.fromBufferAttribute(vertices, index ? index.getX(i) : i).applyMatrix4(world);
  return { vertex, blocks, start, end, inverse: world.clone().invert() };
}

type Part = NonNullable<ReturnType<typeof indexPart>>;
const rooms = new WeakMap<Object3D, { key: string; parts: Part[] }>();

function obstacles({ key, room }: Ground) {
  const previous = rooms.get(room.root);
  if (previous?.key === key) return previous.parts;
  const parts = room.parts.map(indexPart).filter((part): part is Part => part !== null);
  rooms.set(room.root, { key, parts });
  return parts;
}

/** 카메라에서 가려지더라도 실제 도착 자세와 배경이 겹치지 않으면 옮길 수 있다. */
export function createStageBodyClearance(
  body: Object3D | undefined | null, origin: Point, ground: Ground | null,
): ((step: Step) => boolean) | null {
  if (!ground || !body?.visible || !origin.every(Number.isFinite)) return null;
  const core = bodyCore(body, origin);
  if (!core) return null;
  const { sections, bounds } = core;
  const parts = obstacles(ground);
  if (!parts.length) return null;
  const delta = new Vector3(), nearest = new Vector3();
  const target = new Box3(), local = new Box3(), box = new Box3();
  const triangle = new Triangle();
  const { a, b, c } = triangle;
  // 0은 빈 공간, 1은 팔이나 몸의 외곽, 2는 다리·몸통 중심선까지 들어간 상태다.
  function penetration(x: number, y: number, z: number) {
    let touching = false;
    delta.set(x, y, z);
    target.copy(bounds).translate(delta);
    for (const { vertex, blocks, start, end, inverse } of parts) {
      const { min, max } = local.copy(target).applyMatrix4(inverse);
      for (let n = 0, first = start; n < blocks.length; n += 6, first += blockSize) {
        if (blocks[n] > max.x || blocks[n + 1] > max.y || blocks[n + 2] > max.z
          || blocks[n + 3] < min.x || blocks[n + 4] < min.y || blocks[n + 5] < min.z) continue;
        for (let i = first, stop = Math.min(first + blockSize, end); i + 2 < stop; i += 3) {
          vertex(i, a).sub(delta);
          vertex(i + 1, b).sub(delta);
          vertex(i + 2, c).sub(delta);
          box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
          if (!box.intersectsBox(bounds)) continue;
          for (const { area, samples, core } of sections) {
            if ((touching && !core) || !box.intersectsBox(area)) continue;
            for (const sample of samples) {
              if (box.intersectsSphere(sample)
                && sample.containsPoint(triangle.closestPointToPoint(sample.center, nearest))) {
                if (core) return 2;
                touching = true;
                break;
              }
            }
          }
        }
      }
    }
    return touching ? 1 : 0;
  }
  let initial: number | undefined, previous: boolean | undefined;
  const last = new Vector3();
  return ({ x, y = 0, z }) => {
    if (!Number.isFinite(x + y + z)) return false;
    if (previous !== undefined && x === last.x && y === last.y && z === last.z) return previous;
    last.set(x, y, z);
    // 이미 끼인 자세에서는 한 칸씩 빠져나오게 하되, 팔이 닿았다고 다리까지 벽 속에 넣지는 않는다.
    const targetDepth = penetration(x, y, z);
    previous = !targetDepth || (Math.hypot(x, z) <= 0.100001 && (initial ??= penetration(0, 0, 0)) >= targetDepth);
    return previous;
  };
}
