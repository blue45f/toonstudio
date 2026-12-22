import { Matrix4, Mesh, SkinnedMesh, Vector3, type BufferGeometry, type Object3D } from "three";

import { visitStudioBg3dDrawnVertices } from "../bg3d/studio-bg3d-vrm-sole";
import { isStudioAuthoredAttachment } from "./studio-vrm-authored-attachment";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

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
  readonly mesh: Mesh;
  readonly index: number;
  readonly point: Vector3;
}

interface SurfaceCache {
  readonly drawn: readonly (readonly [mesh: Mesh, geometry: BufferGeometry])[];
  readonly vertices: readonly SurfaceVertex[];
  readonly parts: StudioVrmBodySurface;
}

/** 구를 고르게 덮는 방향. 64개면 83개 캐릭터 · 30개 자세에서 가장 낮은 점이 99% 0.3cm 안으로 맞는다. */
const DIRECTIONS: readonly Vector3[] = Array.from({ length: 64 }, (_, index) => {
  const y = 1 - (2 * index + 1) / 64;
  const angle = index * Math.PI * (3 - Math.sqrt(5));
  return new Vector3(Math.cos(angle) * Math.sqrt(1 - y * y), y, Math.sin(angle) * Math.sqrt(1 - y * y));
});

const cachedSurfaces = new WeakMap<Object3D, SurfaceCache>();

/** 손가락은 손에, 발끝은 발에, 눈과 턱은 머리에 넣는다. */
function bodyPartOf(bone: string): VRMHumanBoneName {
  const side = bone.startsWith("left") ? "left" : "right";
  if (/Thumb|Index|Middle|Ring|Little/u.test(bone)) return `${side}Hand`;
  if (bone.endsWith("Toes")) return `${side}Foot`;
  return /Eye|jaw/u.test(bone) ? "head" : bone as VRMHumanBoneName;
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
  const farthest = new Map<VRMHumanBoneName, ({ reach: number; mesh: Mesh; index: number } | null)[]>();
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
  const offer = (part: VRMHumanBoneName, mesh: Mesh, index: number) => {
    let best = farthest.get(part);
    if (!best) farthest.set(part, best = DIRECTIONS.map(() => null));
    for (let slot = 0; slot < DIRECTIONS.length; slot += 1) {
      const reach = local.dot(DIRECTIONS[slot]!);
      const current = best[slot];
      if (!current || reach > current.reach) best[slot] = { reach, mesh, index };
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
        offer(part, mesh, index);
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
      let heaviest = 0;
      for (let slot = 1; slot < 4; slot += 1) {
        if (weights.getComponent(index, slot) > weights.getComponent(index, heaviest)) heaviest = slot;
      }
      const owner = owners[joints.getComponent(index, heaviest)];
      if (!owner) return;
      local.fromBufferAttribute(position, index).applyMatrix4(owner.matrix);
      offer(owner.part, mesh, index);
    });
  }

  const vertices: SurfaceVertex[] = [];
  const parts = new Map<VRMHumanBoneName, Vector3[]>();
  for (const [part, best] of farthest) {
    const seen = new Set<string>();
    const points: Vector3[] = [];
    for (const found of best) {
      if (!found || !Number.isFinite(found.reach) || seen.has(`${found.mesh.id}:${found.index}`)) continue;
      seen.add(`${found.mesh.id}:${found.index}`);
      const vertex = { mesh: found.mesh, index: found.index, point: new Vector3() };
      vertices.push(vertex);
      points.push(vertex.point);
    }
    if (points.length > 0) parts.set(part, points);
  }
  return { drawn, vertices, parts };
}

/**
 * 부위마다 겉면 점을 지금 자세의 장면 좌표로 옮긴다. 부르는 쪽이 자세와 `matrixWorld`를 먼저 맞춰 둔다.
 * 메시가 없는 리그에서는 비어 있다.
 */
export function sampleStudioVrmBodySurface(source: StudioVrmBodySurfaceSource): StudioVrmBodySurface {
  const drawn = drawnBodyMeshes(source.scene);
  let surface = cachedSurfaces.get(source.scene);
  // 옷을 갈아입거나 숨기면 겉면이 달라지므로 다시 고른다.
  if (!surface || surface.drawn.length !== drawn.length
    || drawn.some(([mesh, geometry], index) => surface!.drawn[index]![0] !== mesh || surface!.drawn[index]![1] !== geometry)) {
    surface = createSurface(source, drawn);
    cachedSurfaces.set(source.scene, surface);
  }
  for (const { mesh, index, point } of surface.vertices) mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
  return surface.parts;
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
