import { Box3, Matrix4, Mesh, Object3D, SkinnedMesh, Vector3, type BufferGeometry } from "three";

import { visitStudioBg3dDrawnVertices } from "../bg3d/studio-bg3d-vrm-sole";
import { isStudioAuthoredAttachment } from "./studio-vrm-authored-attachment";

import type { VRM, VRMHumanBoneName, VRMNodeConstraint } from "@pixiv/three-vrm";

/**
 * 지금 자세에서 캐릭터 몸의 겉면이 어디에 있는지 잰다.
 *
 * 관절은 몸 안쪽에 있다. 발목은 신발 밑창보다 7~10cm 위라서, 관절 높이로는 발이 바닥에 닿았는지 알 수 없다.
 * 정점을 모두 스키닝하면 느리므로 부위마다 사방으로 가장 튀어나온 정점만 골라 두고 그 자리만 다시 잰다.
 */
export interface StudioVrmBodySurfaceSource {
  readonly scene: Object3D;
  readonly humanoid?: { readonly rawHumanBones?: VRM["humanoid"]["rawHumanBones"] } | null;
  readonly springBoneManager?: Pick<NonNullable<VRM["springBoneManager"]>, "joints">;
}

/** 부위마다 겉면 점의 장면 좌표. 점은 다음에 잴 때 제자리에서 바뀐다. */
export type StudioVrmBodySurface = ReadonlyMap<VRMHumanBoneName, readonly Vector3[]>;

interface SurfaceVertex {
  readonly part: VRMHumanBoneName;
  readonly mesh: Mesh;
  readonly index: number;
  readonly point: Vector3;
}

interface SurfaceCache {
  readonly drawn: readonly (readonly [mesh: Mesh, geometry: BufferGeometry])[];
  readonly vertices: readonly SurfaceVertex[];
  readonly parts: StudioVrmBodySurface;
}

/** 구를 고르게 덮는 방향. 64개면 83개 캐릭터의 앉고 꿇고 눕는 자세에서도 가장 낮은 점이 99% 0.4cm 안으로 맞는다. */
const DIRECTIONS: readonly Vector3[] = Array.from({ length: 64 }, (_, index) => {
  const y = 1 - (2 * index + 1) / 64;
  const angle = index * Math.PI * (3 - Math.sqrt(5));
  return new Vector3(Math.cos(angle) * Math.sqrt(1 - y * y), y, Math.sin(angle) * Math.sqrt(1 - y * y));
});

/** 이웃 부위의 무게가 이보다 많이 섞인 정점은 이음매로 본다. */
const SEAM_WEIGHT = 0.05;

const cachedSurfaces = new WeakMap<Object3D, SurfaceCache>();

/** 손가락은 손에, 발끝은 발에, 눈과 턱은 머리에 넣는다. */
function bodyPartOf(bone: string): VRMHumanBoneName {
  const side = bone.startsWith("left") ? "left" : "right";
  if (/Thumb|Index|Middle|Ring|Little/u.test(bone)) return `${side}Hand`;
  if (bone.endsWith("Toes")) return `${side}Foot`;
  return /Eye|jaw/u.test(bone) ? "head" : bone as VRMHumanBoneName;
}

/** 팔다리를 뺀 몸. 앞에 모은 손을 가릴 수 있는 부위다. */
const TRUNK: ReadonlySet<VRMHumanBoneName | null> = new Set<VRMHumanBoneName>(["hips", "spine", "chest", "upperChest", "neck", "head"]);

/** 정점을 가장 많이 끌고 가는 뼈가 적힌 자리(0~3). */
function heaviestSlot(weights: BufferGeometry["attributes"][string], vertex: number): number {
  let heaviest = 0;
  for (let slot = 1; slot < 4; slot += 1) {
    if (weights.getComponent(vertex, slot) > weights.getComponent(vertex, heaviest)) heaviest = slot;
  }
  return heaviest;
}

/** 본에 붙인 소품과 옷장에서 입힌 옷은 몸이 아니다. 바닥을 딛는 신발만 몸으로 본다. */
function isBody(mesh: Mesh): boolean {
  for (let node: Object3D | null = mesh; node; node = node.parent) {
    if (node.name.startsWith("wardrobe:shoes:")) return true;
  }
  return mesh instanceof SkinnedMesh && !isStudioAuthoredAttachment(mesh);
}

function drawnBodyMeshes(scene: Object3D): (readonly [Mesh, BufferGeometry])[] {
  const drawn: (readonly [Mesh, BufferGeometry])[] = [];
  scene.traverseVisible((node) => {
    if (node instanceof Mesh && isBody(node)) drawn.push([node, node.geometry]);
  });
  return drawn;
}

/** 머리카락 · 치마처럼 흔들리는 뼈에 묶인 정점은 몸을 받치지 못하므로 어느 부위에도 넣지 않는다. */
function createPartResolver(source: StudioVrmBodySurfaceSource) {
  const parts = new Map<Object3D, VRMHumanBoneName>();
  const roots = new Map<VRMHumanBoneName, Object3D>();
  for (const [name, bone] of Object.entries(source.humanoid?.rawHumanBones ?? {})) {
    parts.set(bone.node, bodyPartOf(name));
    if (bodyPartOf(name) === name) roots.set(name, bone.node);
  }
  const swinging = new Set<Object3D>();
  for (const joint of source.springBoneManager?.joints ?? []) swinging.add(joint.bone);
  const resolve = (node: Object3D | null): VRMHumanBoneName | null => {
    for (let current = node; current; current = current.parent) {
      const part = parts.get(current);
      if (part) return part;
      if (swinging.has(current)) return null;
    }
    return null;
  };
  return { resolve, roots };
}

function createSurface(source: StudioVrmBodySurfaceSource, drawn: SurfaceCache["drawn"]): SurfaceCache {
  const { resolve, roots } = createPartResolver(source);
  const farthest = new Map<string, { part: VRMHumanBoneName; best: ({ reach: number; mesh: Mesh; index: number } | null)[] }>();
  const inverses = new Map<VRMHumanBoneName, Matrix4>();
  /** 부위의 뼈를 기준으로 한 좌표로 옮기는 행렬. 메시가 달라도 같은 부위끼리 견줄 수 있다. */
  const toPart = (part: VRMHumanBoneName, world: Matrix4): Matrix4 | null => {
    const root = roots.get(part);
    if (!root) return null;
    let inverse = inverses.get(part);
    if (!inverse) inverses.set(part, inverse = root.matrixWorld.clone().invert());
    return world.premultiply(inverse);
  };
  const local = new Vector3();
  /** 무릎처럼 이웃 부위 `neighbor`와 이어지는 곳은 따로 고른다. 접으면 살이 밀려 부위의 끝점보다 더 튀어나온다. */
  const offer = (part: VRMHumanBoneName, neighbor: VRMHumanBoneName | "", mesh: Mesh, index: number) => {
    let found = farthest.get(`${part}|${neighbor}`);
    if (!found) farthest.set(`${part}|${neighbor}`, found = { part, best: DIRECTIONS.map(() => null) });
    for (let slot = 0; slot < DIRECTIONS.length; slot += 1) {
      const reach = local.dot(DIRECTIONS[slot]!);
      const current = found.best[slot];
      if (!current || reach > current.reach) found.best[slot] = { reach, mesh, index };
    }
  };

  for (const [mesh, geometry] of drawn) {
    const position = geometry.getAttribute("position");
    if (!position) continue;
    if (!(mesh instanceof SkinnedMesh)) {
      const part = resolve(mesh);
      const matrix = part && toPart(part, mesh.matrixWorld.clone());
      if (!part || !matrix) continue;
      visitStudioBg3dDrawnVertices(mesh, (index) => {
        local.fromBufferAttribute(position, index).applyMatrix4(matrix);
        offer(part, "", mesh, index);
      });
      continue;
    }
    const joints = geometry.getAttribute("skinIndex");
    const weights = geometry.getAttribute("skinWeight");
    if (!mesh.skeleton || !joints || !weights) continue;
    const owners = mesh.skeleton.bones.map((bone, slot) => {
      const part = resolve(bone);
      const inverse = mesh.skeleton.boneInverses[slot];
      const matrix = part && inverse
        && toPart(part, bone.matrixWorld.clone().multiply(inverse).multiply(mesh.bindMatrix));
      return part && matrix ? { part, matrix } : null;
    });
    visitStudioBg3dDrawnVertices(mesh, (index) => {
      const owner = owners[joints.getComponent(index, heaviestSlot(weights, index))];
      if (!owner) return;
      let neighbor: VRMHumanBoneName | "" = "";
      let shared = SEAM_WEIGHT;
      for (let slot = 0; slot < 4; slot += 1) {
        const part = owners[joints.getComponent(index, slot)]?.part;
        if (!part || part === owner.part || weights.getComponent(index, slot) <= shared) continue;
        neighbor = part;
        shared = weights.getComponent(index, slot);
      }
      local.fromBufferAttribute(position, index).applyMatrix4(owner.matrix);
      offer(owner.part, neighbor, mesh, index);
    });
  }

  const vertices: SurfaceVertex[] = [];
  const parts = new Map<VRMHumanBoneName, Vector3[]>();
  for (const { part, best } of farthest.values()) {
    const seen = new Set<string>();
    for (const found of best) {
      if (!found || !Number.isFinite(found.reach) || seen.has(`${found.mesh.id}:${found.index}`)) continue;
      seen.add(`${found.mesh.id}:${found.index}`);
      const vertex = { part, mesh: found.mesh, index: found.index, point: new Vector3() };
      vertices.push(vertex);
      const points = parts.get(part);
      if (points) points.push(vertex.point);
      else parts.set(part, [vertex.point]);
    }
  }
  return { drawn, vertices, parts };
}

/** 옷을 갈아입거나 숨기면 겉면이 달라지므로 다시 고른다. */
function surfaceOf(source: StudioVrmBodySurfaceSource): SurfaceCache {
  const drawn = drawnBodyMeshes(source.scene);
  const cached = cachedSurfaces.get(source.scene);
  if (cached && cached.drawn.length === drawn.length
    && drawn.every(([mesh, geometry], index) => cached.drawn[index]![0] === mesh && cached.drawn[index]![1] === geometry)) return cached;
  const surface = createSurface(source, drawn);
  cachedSurfaces.set(source.scene, surface);
  return surface;
}

/**
 * 부위마다 겉면 점을 지금 자세의 장면 좌표로 옮긴다. 부르는 쪽이 자세와 `matrixWorld`를 먼저 맞춰 둔다.
 * 메시가 없는 리그에서는 비어 있다.
 */
export function sampleStudioVrmBodySurface(source: StudioVrmBodySurfaceSource): StudioVrmBodySurface {
  const surface = surfaceOf(source);
  for (const { mesh, index, point } of surface.vertices) mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
  return surface.parts;
}

/** 원본 뼈마다, 지금 자리에서 `posed`의 자세로 옮겨 가는 변환을 구한다. */
function createPoseMover(vrm: VRM, posed: VRM) {
  const names = new Map(Object.entries(vrm.humanoid.rawHumanBones).map(([name, bone]) => [bone.node, name as VRMHumanBoneName]));
  const helpers = new Map([...vrm.nodeConstraintManager?.constraints ?? []].map((constraint) => [constraint.destination, constraint]));
  const moves = new Map<Object3D, Matrix4>();
  const placed = (node: Object3D | null) => (node ? node.matrixWorld.clone().premultiply(moveOf(node)) : new Matrix4());
  /** 화면의 뼈와 이어지지 않은 사본을 옮겨 간 부모 아래에 세운다. */
  const standIn = (node: Object3D, local: Matrix4): Object3D => {
    const parent = new Object3D();
    parent.matrixWorldAutoUpdate = false;
    parent.matrixWorld.copy(placed(node.parent));
    const copy = new Object3D();
    local.decompose(copy.position, copy.quaternion, copy.scale);
    parent.add(copy);
    return copy;
  };
  /** 골반 · 어깨의 살을 펴 주는 보조 뼈는 다른 뼈를 겨누거나 따라 돈다. 같은 제약을 사본에서 풀어 놓일 자리를 구한다. */
  const constrained = (constraint: VRMNodeConstraint): Matrix4 => {
    const { destination, source } = constraint;
    const helper = standIn(destination, destination.matrix);
    const target = standIn(source, placed(source.parent).invert().multiply(placed(source)));
    const solver: VRMNodeConstraint = Object.create(constraint, { destination: { value: helper }, source: { value: target } });
    solver.update();
    helper.updateWorldMatrix(true, false);
    return destination.matrixWorld.clone().invert().premultiply(helper.matrixWorld);
  };
  const moveOf = (node: Object3D): Matrix4 => {
    const found = moves.get(node);
    if (found) return found;
    const name = names.get(node);
    const helper = helpers.get(node);
    const from = name ? vrm.humanoid.getNormalizedBoneNode(name) : node === vrm.scene ? vrm.scene : null;
    const to = name ? posed.humanoid.getNormalizedBoneNode(name) : node === vrm.scene ? posed.scene : null;
    // 나머지 뼈는 부모를 그대로 따라간다.
    const move = from && to ? from.matrixWorld.clone().invert().premultiply(to.matrixWorld)
      : helper ? constrained(helper) : node.parent ? moveOf(node.parent) : new Matrix4();
    moves.set(node, move);
    return move;
  };
  return moveOf;
}

/** 화면의 캐릭터를 움직이지 않고, 같은 캐릭터의 뼈대 `posed`가 취한 자세에서 정점이 놓일 자리를 구한다. */
function createPosedVertices(vrm: VRM, posed: VRM): (mesh: Mesh, index: number, target: Vector3) => Vector3 {
  vrm.scene.updateMatrixWorld(true);
  posed.scene.updateMatrixWorld(true);
  const moveOf = createPoseMover(vrm, posed);
  const skins = new Map<SkinnedMesh, (Matrix4 | undefined)[]>();
  const skinOf = (mesh: SkinnedMesh, slot: number): Matrix4 => {
    let matrices = skins.get(mesh);
    if (!matrices) skins.set(mesh, matrices = []);
    const bone = mesh.skeleton.bones[slot]!;
    return matrices[slot] ??= bone.matrixWorld.clone().premultiply(moveOf(bone))
      .multiply(mesh.skeleton.boneInverses[slot]!).multiply(mesh.bindMatrix);
  };
  const rest = new Vector3();
  const pulled = new Vector3();
  return (mesh, index, target) => {
    Mesh.prototype.getVertexPosition.call(mesh, index, rest);
    if (!(mesh instanceof SkinnedMesh)) return target.copy(rest).applyMatrix4(mesh.matrixWorld).applyMatrix4(moveOf(mesh));
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    target.set(0, 0, 0);
    for (let slot = 0; slot < 4; slot += 1) {
      const weight = skinWeight!.getComponent(index, slot);
      if (weight !== 0) target.addScaledVector(pulled.copy(rest).applyMatrix4(skinOf(mesh, skinIndex!.getComponent(index, slot))), weight);
    }
    return target;
  };
}

/** `posed`의 자세에서 부위마다 가장 낮은 겉면 점을 잰다. 잴 겉면이 없으면 비어 있다. */
export function lowestStudioVrmBodyPointsInPose(vrm: VRM, posed: VRM): ReadonlyMap<VRMHumanBoneName, Vector3> {
  const place = createPosedVertices(vrm, posed);
  const point = new Vector3();
  const lowest = new Map<VRMHumanBoneName, Vector3>();
  for (const { part, mesh, index } of surfaceOf(vrm).vertices) {
    place(mesh, index, point);
    const found = lowest.get(part);
    if (!found) lowest.set(part, point.clone());
    else if (point.y < found.y) found.copy(point);
  }
  return lowest;
}

/**
 * +Z를 보고 선 `posed`의 자세를 앞(1)이나 뒤(-1)에서 볼 때 두 손이 머리 · 몸통에 가려지는 정도.
 * `share`는 손의 겉면 점 가운데 가려진 비율이고, 손을 그쪽으로 `depth`(m)만큼 내밀면 모두 드러난다.
 *
 * 투구 장식이나 모자 챙은 얼굴 앞에 빈자리를 두고 튀어나온다. 튀어나온 점만 견주면 그 빈자리에 있는 손까지 가려졌다고 보므로
 * 손의 점마다 그 앞을 실제로 지나가는 면이 있는지 본다.
 */
export function studioVrmHandCoverInPose(vrm: VRM, posed: VRM, side: 1 | -1): { readonly share: number; readonly depth: number } {
  const place = createPosedVertices(vrm, posed);
  const { drawn, vertices } = surfaceOf(vrm);
  const hands = vertices.filter(({ part }) => part === "leftHand" || part === "rightHand")
    .map(({ mesh, index }) => ({ point: place(mesh, index, new Vector3()), cover: 0 }));
  const around = new Box3().setFromPoints(hands.map(({ point }) => point));
  const { resolve } = createPartResolver(vrm);
  for (const [mesh, { index, attributes: { position, skinIndex, skinWeight } }] of drawn) {
    if (!(mesh instanceof SkinnedMesh) || !position || !skinIndex || !skinWeight) continue;
    const isTrunk = mesh.skeleton.bones.map((bone) => TRUNK.has(resolve(bone)));
    const corners: (Vector3 | undefined)[] = [];
    visitStudioBg3dDrawnVertices(mesh, (vertex) => {
      if (isTrunk[skinIndex.getComponent(vertex, heaviestSlot(skinWeight, vertex))]) corners[vertex] = place(mesh, vertex, new Vector3());
    });
    for (let offset = 0; offset + 2 < (index?.count ?? position.count); offset += 3) {
      const a = corners[index ? index.getX(offset) : offset];
      const b = corners[index ? index.getX(offset + 1) : offset + 1];
      const c = corners[index ? index.getX(offset + 2) : offset + 2];
      if (!a || !b || !c || Math.max(a.x, b.x, c.x) < around.min.x || Math.min(a.x, b.x, c.x) > around.max.x
        || Math.max(a.y, b.y, c.y) < around.min.y || Math.min(a.y, b.y, c.y) > around.max.y) continue;
      const area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
      for (const hand of hands) {
        // 앞에서 본 삼각형 안에 손의 점이 들어오면, 그 자리에서 면이 손보다 얼마나 앞에 있는지 잰다.
        const { x, y, z } = hand.point;
        const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / area;
        const v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / area;
        if (u >= 0 && v >= 0 && u + v <= 1) hand.cover = Math.max(hand.cover, side * (u * a.z + v * b.z + (1 - u - v) * c.z - z));
      }
    }
  }
  const covered = hands.filter(({ cover }) => cover > 0);
  return { share: covered.length / Math.max(1, hands.length), depth: Math.max(0, ...covered.map(({ cover }) => cover)) };
}

/** `posed`의 자세에서 몸의 가장 낮은 높이(m). 잴 겉면이 없으면 null이다. */
export function lowestStudioVrmBodyHeightInPose(vrm: VRM, posed: VRM): number | null {
  const lowest = Math.min(...[...lowestStudioVrmBodyPointsInPose(vrm, posed).values()].map((point) => point.y));
  return Number.isFinite(lowest) ? lowest : null;
}

/** 몸에서 가장 낮은 점의 높이(m). 잴 겉면이 없으면 null이다. */
export function lowestStudioVrmBodyHeight(surface: StudioVrmBodySurface, only?: VRMHumanBoneName): number | null {
  let lowest = Number.POSITIVE_INFINITY;
  for (const [part, points] of surface) {
    if (only && part !== only) continue;
    for (const point of points) lowest = Math.min(lowest, point.y);
  }
  return Number.isFinite(lowest) ? lowest : null;
}

/** 발목 관절에서 그 발의 밑창까지 내려가는 높이(m). 잴 겉면이 없으면 0이라 발목을 바닥에 맞춘다. */
export function studioVrmSoleDrop(source: StudioVrmBodySurfaceSource, foot: "leftFoot" | "rightFoot", ankleY: number): number {
  const surface = sampleStudioVrmBodySurface(source);
  // 발 뼈에 묶인 정점이 없는 캐릭터는 신발까지 종아리에 묶여 있다.
  const sole = lowestStudioVrmBodyHeight(surface, foot)
    ?? lowestStudioVrmBodyHeight(surface, foot === "leftFoot" ? "leftLowerLeg" : "rightLowerLeg");
  return sole === null ? 0 : Math.max(0, ankleY - sole);
}
