/**
 * 3D 펜선 대칭 그리기(G03). 그린 획의 표면점을 바인드 모양 모델 좌표로 옮겨 정중시상면(x = 0)에 비추고, 같은 메시의
 * 바인드 지오메트리 위에서 가장 가까운 점을 BVH(three-mesh-bvh)로 찾아 삼각형 + 무게중심 좌표를 다시 얻는다.
 * 정점 짝 표는 쓰지 않는다 — 좌우 정점 수가 달라도, 조금 비대칭인 모델이어도 표면 위 가장 가까운 자리에 놓인다.
 *
 * 좌표: 스킨 메시는 바인드 행렬, 일반 메시는 모델 루트 기준 행렬(파츠 판정과 같은 규약)로 메시 로컬을 모델 좌표로
 * 옮긴다. 포즈 · 모프와 무관한 바인드 모양이라 그리는 순간의 포즈가 달라도 같은 자리에 비친다.
 *
 * 실패: 한 표면점이라도 허용 거리 안에서 표면을 못 찾거나 찾은 면이 반대쪽을 보면, 거울 획은 원본 표면점을 그대로 둔
 * `needs-reprojection` 획이 된다(표시만 멈추고 짝은 유지한다 — 프리셋 펜선 옮기기와 같은 보존 규칙). 정중선 위에만
 * 그린 획은 비춰도 같은 자리라 거울 획을 만들지 않는다.
 */
import { Box3, BufferGeometry, Float32BufferAttribute, Triangle, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";

import { characterInkAnchorModelPoint, characterInkModelMatrix } from "./character-surface-ink-part-classifier";
import { characterSurfaceSourceMap } from "./character-surface-ink-three-mesh";

import type {
  CharacterInkVector3,
  CharacterSurfaceInkAnchor,
  CharacterSurfaceInkPartScope,
  CharacterSurfaceInkStroke,
} from "./character-surface-ink";
import type { BufferAttribute, InterleavedBufferAttribute, Matrix4, Mesh, Object3D, Scene } from "three";

/** 대칭 위치를 못 찾은 거울 획의 개정 접두사. 지금 표면 개정과 절대 같지 않아 다시 표시되지 않는다. */
export const CHARACTER_SURFACE_INK_MIRROR_PENDING_PREFIX = "mirror-pending:";
/** 이 거리(모델 좌표, 미터) 안에 모든 표면점이 있으면 정중선 위 획으로 본다. */
export const CHARACTER_SURFACE_INK_MIRROR_PLANE_EPSILON = 0.004;
/** 허용 거리 = 메시 대각선 × 1.5 %, 2 mm ~ 2 cm. */
const TOLERANCE_RATIO = 0.015;
const TOLERANCE_MINIMUM = 0.002;
const TOLERANCE_MAXIMUM = 0.02;

type SurfaceAttribute = BufferAttribute | InterleavedBufferAttribute;

interface MirrorSurface {
  readonly geometry: BufferGeometry;
  readonly position: SurfaceAttribute;
  readonly index: BufferAttribute | null;
  readonly positionVersion: number;
  readonly indexVersion: number;
  readonly matrix: Matrix4;
  readonly bvh: MeshBVH;
  readonly modelPositions: Float32Array;
  readonly triangleCount: number;
  readonly tolerance: number;
}

const surfaces = new WeakMap<Mesh, MirrorSurface>();

function attributeVersion(attribute: SurfaceAttribute | null): number {
  if (!attribute) return -1;
  return "data" in attribute ? attribute.data.version : attribute.version;
}

function cornerIndex(index: BufferAttribute | null, face: number, corner: number): number {
  return index ? index.getX(face * 3 + corner) : face * 3 + corner;
}

/** 메시의 바인드 지오메트리를 모델 좌표로 옮긴 사본 위의 BVH. 원본 지오메트리는 건드리지 않는다(사본에만 짓는다). */
function mirrorSurfaceFor(mesh: Mesh, toModel: Matrix4): MirrorSurface | null {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position") as SurfaceAttribute | undefined;
  const index = geometry.index;
  if (!position || position.count === 0) return null;
  const cached = surfaces.get(mesh);
  if (cached && cached.geometry === geometry && cached.position === position && cached.index === index
    && cached.positionVersion === attributeVersion(position) && cached.indexVersion === attributeVersion(index)
    && cached.matrix.equals(toModel)) return cached;
  const triangleCount = Math.floor((index?.count ?? position.count) / 3);
  if (triangleCount === 0) return null;
  const modelPositions = new Float32Array(position.count * 3);
  const point = new Vector3();
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    point.fromBufferAttribute(position, vertex).applyMatrix4(toModel);
    if (![point.x, point.y, point.z].every(Number.isFinite)) return null;
    modelPositions[vertex * 3] = point.x;
    modelPositions[vertex * 3 + 1] = point.y;
    modelPositions[vertex * 3 + 2] = point.z;
  }
  const copy = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(modelPositions, 3));
  if (index) copy.setIndex(index.clone());
  // indirect: 원래 삼각형 번호를 그대로 돌려받는다(사본의 인덱스도 재배열하지 않는다).
  const bvh = new MeshBVH(copy, { indirect: true });
  const box = bvh.getBoundingBox(new Box3());
  const tolerance = Math.min(TOLERANCE_MAXIMUM, Math.max(TOLERANCE_MINIMUM, box.min.distanceTo(box.max) * TOLERANCE_RATIO));
  const surface: MirrorSurface = Object.freeze({
    geometry, position, index,
    positionVersion: attributeVersion(position),
    indexVersion: attributeVersion(index),
    matrix: toModel.clone(),
    bvh, modelPositions, triangleCount, tolerance,
  });
  surfaces.set(mesh, surface);
  return surface;
}

function modelCorner(surface: MirrorSurface, face: number, corner: number, target: Vector3): Vector3 {
  const vertex = cornerIndex(surface.index, face, corner);
  return target.fromArray(surface.modelPositions, vertex * 3);
}

/** 모델 좌표에서 본 삼각형의 기하 법선(감기 방향 기준). 퇴화 삼각형이면 null. */
function modelFaceNormal(surface: MirrorSurface, face: number): Vector3 | null {
  if (!Number.isSafeInteger(face) || face < 0 || face >= surface.triangleCount) return null;
  const a = modelCorner(surface, face, 0, new Vector3());
  const b = modelCorner(surface, face, 1, new Vector3());
  const c = modelCorner(surface, face, 2, new Vector3());
  const normal = new Triangle(a, b, c).getNormal(new Vector3());
  return normal.lengthSq() > 0 ? normal : null;
}

/** 메시 로컬 좌표의 기하 법선(포인터 표면점의 `localNormal` 과 같은 규약). */
function localFaceNormal(mesh: Mesh, face: number): CharacterInkVector3 {
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.index;
  const corners = [0, 1, 2].map((corner) => new Vector3().fromBufferAttribute(position, cornerIndex(index, face, corner)));
  const [a, b, c] = corners;
  if (!a || !b || !c) return [0, 0, 1];
  const normal = new Triangle(a, b, c).getNormal(new Vector3());
  return normal.lengthSq() > 0 ? [normal.x, normal.y, normal.z] : [0, 0, 1];
}

export interface CharacterSurfaceInkMirrorOptions {
  readonly scene: Scene;
  /** 모델 루트(VRM 장면). 일반 메시의 모델 좌표 기준이다. */
  readonly modelRoot: Object3D | null;
  readonly strokeId: string;
  readonly pairId: string;
  /** 정중시상면의 x(모델 좌표). 기본 0. */
  readonly planeX?: number;
  /** 허용 거리(모델 좌표). 기본은 메시 대각선의 1.5 %(2 mm ~ 2 cm). */
  readonly tolerance?: number;
  /** 거울 획의 파츠 범위(G12). 없으면 범위 없음. */
  readonly classify?: (stroke: { readonly meshAssetId: string; readonly anchors: readonly CharacterSurfaceInkAnchor[] }) => CharacterSurfaceInkPartScope | undefined;
}

export type CharacterSurfaceInkMirrorResult =
  | { readonly kind: "mirrored"; readonly stroke: CharacterSurfaceInkStroke }
  | { readonly kind: "pending"; readonly stroke: CharacterSurfaceInkStroke }
  | { readonly kind: "skipped"; readonly reason: "on-plane" | "no-surface" };

function pendingMirror(stroke: CharacterSurfaceInkStroke, options: CharacterSurfaceInkMirrorOptions): CharacterSurfaceInkMirrorResult {
  const { partScope: _partScope, ...base } = stroke;
  const topologyRevision = `${CHARACTER_SURFACE_INK_MIRROR_PENDING_PREFIX}${stroke.topologyRevision}`;
  return Object.freeze({
    kind: "pending",
    stroke: Object.freeze({
      ...base,
      strokeId: options.strokeId,
      pairId: options.pairId,
      topologyRevision,
      anchors: Object.freeze(stroke.anchors.map((anchor) => Object.freeze({ ...anchor, topologyRevision }))),
      status: "needs-reprojection",
    }),
  });
}

function normalizedBarycentric(value: Vector3): CharacterInkVector3 | null {
  const x = Math.max(0, value.x);
  const y = Math.max(0, value.y);
  const z = Math.max(0, value.z);
  const total = x + y + z;
  return total > 1e-9 && Number.isFinite(total) ? [x / total, y / total, z / total] : null;
}

/**
 * 획 하나를 정중시상면에 비춘 짝 획을 만든다. 원본 획은 바꾸지 않는다(짝 식별자는 호출한 쪽이 두 획에 함께 단다).
 * 표면점 순서 · 필압 · 굵기는 원본과 같아 테이퍼 방향이 그대로 비친다.
 */
export function mirrorCharacterSurfaceInkStroke(
  stroke: CharacterSurfaceInkStroke,
  options: CharacterSurfaceInkMirrorOptions,
): CharacterSurfaceInkMirrorResult {
  const mesh = characterSurfaceSourceMap(options.scene).get(stroke.meshAssetId);
  if (!mesh) return Object.freeze({ kind: "skipped", reason: "no-surface" });
  const planeX = options.planeX ?? 0;
  const toModel = characterInkModelMatrix(options.modelRoot, mesh);
  const points = stroke.anchors.map((anchor) => characterInkAnchorModelPoint(mesh, anchor, toModel));
  const resolved = points.filter((point): point is CharacterInkVector3 => point !== null);
  if (resolved.length !== points.length) return pendingMirror(stroke, options);
  if (resolved.every((point) => Math.abs(point[0] - planeX) <= CHARACTER_SURFACE_INK_MIRROR_PLANE_EPSILON)) {
    return Object.freeze({ kind: "skipped", reason: "on-plane" });
  }
  const surface = mirrorSurfaceFor(mesh, toModel);
  if (!surface) return pendingMirror(stroke, options);
  const tolerance = options.tolerance ?? surface.tolerance;
  const reflected = new Vector3();
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const barycoord = new Vector3();
  const anchors: CharacterSurfaceInkAnchor[] = [];
  for (const [index, anchor] of stroke.anchors.entries()) {
    const point = resolved[index];
    const sourceNormal = modelFaceNormal(surface, anchor.triangleIndex);
    if (!point || !sourceNormal) return pendingMirror(stroke, options);
    reflected.set(2 * planeX - point[0], point[1], point[2]);
    const hit = surface.bvh.closestPointToPoint(reflected, undefined, 0, tolerance);
    if (!hit) return pendingMirror(stroke, options);
    const face = hit.faceIndex;
    // 바깥을 보는 면은 비춰도 바깥을 본다. 얇은 막의 뒷면 · 안쪽 면에 붙지 않게 한다.
    const targetNormal = modelFaceNormal(surface, face);
    if (!targetNormal || targetNormal.dot(sourceNormal.set(-sourceNormal.x, sourceNormal.y, sourceNormal.z)) <= 0) {
      return pendingMirror(stroke, options);
    }
    modelCorner(surface, face, 0, a);
    modelCorner(surface, face, 1, b);
    modelCorner(surface, face, 2, c);
    const raw = Triangle.getBarycoord(hit.point, a, b, c, barycoord);
    const barycentric = raw ? normalizedBarycentric(raw) : null;
    if (!barycentric) return pendingMirror(stroke, options);
    anchors.push(Object.freeze({
      ...anchor,
      triangleIndex: face,
      barycentric: Object.freeze(barycentric),
      localNormal: Object.freeze(localFaceNormal(mesh, face)),
      localTangent: Object.freeze([1, 0, 0] as const),
      skinIndices: Object.freeze([0, 0, 0, 0] as const),
      skinWeights: Object.freeze([1, 0, 0, 0] as const),
    }));
  }
  const { partScope: _partScope, ...base } = stroke;
  const partScope = options.classify?.({ meshAssetId: stroke.meshAssetId, anchors });
  return Object.freeze({
    kind: "mirrored",
    stroke: Object.freeze({
      ...base,
      strokeId: options.strokeId,
      pairId: options.pairId,
      anchors: Object.freeze(anchors),
      status: "valid",
      ...(partScope ? { partScope } : {}),
    }),
  });
}
