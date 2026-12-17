/**
 * 3D 펜선 좌우 대칭 그리기(G03). 그린 획의 표면점을 바인드 모양 모델 좌표로 옮겨 정중시상면(x = planeX)에 비추고,
 * 바인드 표면 위에서 허용 거리 안의 가장 가까운 점을 BVH(지연 런타임의 최근접점)로 찾아 삼각형 + 무게중심 좌표를
 * 다시 얻는다. 정점 짝 표를 쓰지 않아 좌우 정점 수가 달라도, 조금 비대칭인 모델이어도 표면 위 가장 가까운 자리에
 * 놓인다.
 *
 * 좌표: 스킨 메시는 바인드 행렬, 일반 메시는 모델 루트 기준 행렬(파츠 판정 `characterInkModelMatrix` 와 같은 규약)로
 * 메시 로컬을 모델 좌표로 옮긴다. 삼각형 순서는 리본과 같은 작성 인덱스(`characterSurfaceVertexIndex`)다. 포즈 ·
 * 모프와 무관한 바인드 모양이라 그리는 순간의 포즈가 달라도 같은 자리에 비친다.
 *
 * 찾는 곳: 먼저 획의 메시. 거기서 표면점이 하나도 놓이지 못하면(좌우 메시가 따로인 속눈썹 등) 이름이 좌우로 분명히
 * 짝지어진 메시(Left/Right, L/R, _l/_r)에서 다시 찾는다. 한 획은 늘 한 메시에만 놓인다.
 *
 * 결과: 놓임(mirrored) · 보류(pending — 한 표면점이라도 허용 거리 안에서 표면을 못 찾거나 찾은 면이 반대쪽을 보면,
 * 원본 표면점을 그대로 두고 개정 앞에 'mirror-pending:' 을 붙인 `needs-reprojection` 획. 저장은 되지만 그리지
 * 않는다 — 프리셋 펜선 옮기기와 같은 보존 규칙) · 건너뜀(skipped — 정중선 위 4 mm 안에만 그린 획은 비춰도 같은
 * 자리라 'on-plane', 획의 메시를 장면에서 못 찾으면 'no-surface').
 */
import { Box3, Triangle, Vector3 } from "three";

import { studioVrmAuthoringIndex } from "../../vrm/studio-vrm-blazer-surface";

import {
  buildCharacterSurfaceInkBvhSurface,
  characterSurfaceInkBvhClosestPoint,
  characterSurfaceInkBvhCorner,
  disposeCharacterSurfaceInkBvhSurface,
  type CharacterSurfaceInkBvhRuntime,
  type CharacterSurfaceInkBvhSurface,
} from "./character-surface-ink-bvh";
import { characterInkAnchorModelPoint, characterInkModelMatrix } from "./character-surface-ink-part-classifier";
import {
  characterSurfaceLiveTopologyRevision,
  characterSurfaceObjectPath,
  characterSurfaceSourceMap,
  characterSurfaceTopologyRevision,
  characterSurfaceVertexIndex,
} from "./character-surface-ink-three-mesh";

import type {
  CharacterInkVector3,
  CharacterSurfaceInkAnchor,
  CharacterSurfaceInkPartScope,
  CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { Matrix4, Mesh, Object3D, Scene } from "three";

/** 대칭 위치를 못 찾은 거울 획의 개정 접두사. 지금 표면 개정과 절대 같지 않아 다시 표시되지 않는다. */
export const CHARACTER_SURFACE_INK_MIRROR_PENDING_PREFIX = "mirror-pending:";
/** 모든 표면점이 정중시상면에서 이 거리(모델 좌표, 미터) 안이면 정중선 위 획으로 본다. */
export const CHARACTER_SURFACE_INK_MIRROR_PLANE_EPSILON = 0.004;
/** 허용 거리 = 메시 경계 상자 대각선 × 1.5 %, 2 mm ~ 2 cm. */
const TOLERANCE_RATIO = 0.015;
const TOLERANCE_MINIMUM = 0.002;
const TOLERANCE_MAXIMUM = 0.02;

export interface CharacterSurfaceInkMirrorOptions {
  readonly scene: Scene;
  /** 모델 루트(VRM 장면). 일반 메시의 모델 좌표 기준이다. */
  readonly modelRoot: Object3D | null;
  /** 짝 메시에 놓일 때 그 메시의 표면 개정을 만드는 모델 식별자(포인터 표면점과 같은 규칙). */
  readonly modelKey: string;
  /** 불러온 BVH 런타임(`characterSurfaceInkBvhLoader`). */
  readonly runtime: CharacterSurfaceInkBvhRuntime;
  /** 거울 획의 식별자. */
  readonly strokeId: string;
  /** 원본 획과 거울 획이 함께 다는 짝 식별자. 원본 획에는 호출한 쪽이 단다. */
  readonly pairId: string;
  /** 정중시상면의 x(모델 좌표). 기본 0. */
  readonly planeX?: number;
  /** 허용 거리(모델 좌표). 기본은 메시 대각선의 1.5 %(2 mm ~ 2 cm). */
  readonly tolerance?: number;
  /** 거울 획의 파츠 범위(G12). 없으면 범위 없음. */
  readonly classify?: (stroke: Pick<CharacterSurfaceInkStroke, "meshAssetId" | "anchors">) => CharacterSurfaceInkPartScope | undefined;
}

export type CharacterSurfaceInkMirrorResult =
  | { readonly kind: "mirrored"; readonly stroke: CharacterSurfaceInkStroke }
  | { readonly kind: "pending"; readonly stroke: CharacterSurfaceInkStroke }
  | { readonly kind: "skipped"; readonly reason: "on-plane" | "no-surface" };

interface MirrorSurface {
  readonly runtime: CharacterSurfaceInkBvhRuntime;
  /** 지금 끼워진 지오메트리의 표면 개정 — 위치 · 인덱스가 바뀌면 달라진다. */
  readonly revision: string;
  readonly matrix: Matrix4;
  /** 모델 행렬의 부호(`facingSign`). 사본 감기 법선에 곱하면 그려지는 앞면 방향이다. */
  readonly facing: 1 | -1;
  readonly surface: CharacterSurfaceInkBvhSurface;
  readonly tolerance: number;
}

/**
 * 메시 로컬 → 모델 행렬이 거울(행렬식 음수, 예: x 배율 −1 인 glTF 거울 노드)이면 옮긴 꼭짓점의 감기 법선이 그려지는
 * 앞면의 반대를 본다 — 렌더러도 그런 메시는 앞면 감기를 뒤집어 그린다. 감기 법선에 이 부호를 곱해 앞면 방향을 얻는다.
 */
function facingSign(toModel: Matrix4): 1 | -1 {
  return toModel.determinant() < 0 ? -1 : 1;
}

/** 메시마다 모델 좌표 표면 사본의 BVH. 메시가 사라지면 함께 사라진다(사본은 GPU 에 올리지 않는다). */
const mirrorSurfaces = new WeakMap<Mesh, MirrorSurface>();

function mirrorSurfaceFor(mesh: Mesh, toModel: Matrix4, options: CharacterSurfaceInkMirrorOptions): MirrorSurface | null {
  const revision = characterSurfaceLiveTopologyRevision(options.modelKey, mesh);
  const cached = mirrorSurfaces.get(mesh);
  if (cached && cached.runtime === options.runtime && cached.revision === revision && cached.matrix.equals(toModel)) return cached;
  if (cached) {
    mirrorSurfaces.delete(mesh);
    disposeCharacterSurfaceInkBvhSurface(cached.runtime, cached.surface);
  }
  const position = mesh.geometry.getAttribute("position");
  if (!position || position.count === 0) return null;
  const positions = new Float32Array(position.count * 3);
  const point = new Vector3();
  const bounds = new Box3();
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    point.fromBufferAttribute(position, vertex).applyMatrix4(toModel);
    positions[vertex * 3] = point.x;
    positions[vertex * 3 + 1] = point.y;
    positions[vertex * 3 + 2] = point.z;
    bounds.expandByPoint(point);
  }
  const surface = buildCharacterSurfaceInkBvhSurface(options.runtime, positions, studioVrmAuthoringIndex(mesh.geometry));
  if (!surface) return null;
  const tolerance = Math.min(TOLERANCE_MAXIMUM, Math.max(TOLERANCE_MINIMUM, bounds.min.distanceTo(bounds.max) * TOLERANCE_RATIO));
  const entry: MirrorSurface = Object.freeze({
    runtime: options.runtime, revision, matrix: toModel.clone(), facing: facingSign(toModel), surface, tolerance,
  });
  mirrorSurfaces.set(mesh, entry);
  return entry;
}

/** 감기 방향 기준 기하 법선. 퇴화 삼각형이면 null. */
function faceNormal(a: Vector3, b: Vector3, c: Vector3): Vector3 | null {
  const normal = new Triangle(a, b, c).getNormal(new Vector3());
  return normal.lengthSq() > 0 ? normal : null;
}

/** 메시 삼각형의 꼭짓점(바인드 위치, `toModel` 이 있으면 모델 좌표). 범위 밖이면 null. */
function meshTriangle(mesh: Mesh, face: number, toModel: Matrix4 | null): readonly [Vector3, Vector3, Vector3] | null {
  const position = mesh.geometry.getAttribute("position");
  if (!position) return null;
  const corners: Vector3[] = [];
  for (let corner = 0; corner < 3; corner += 1) {
    const vertex = characterSurfaceVertexIndex(mesh, face, corner);
    if (!Number.isSafeInteger(vertex) || vertex < 0 || vertex >= position.count) return null;
    const point = new Vector3().fromBufferAttribute(position, vertex);
    corners.push(toModel ? point.applyMatrix4(toModel) : point);
  }
  const [a, b, c] = corners;
  return a && b && c ? [a, b, c] : null;
}

/**
 * 메시 로컬 기하 법선 — 프리셋 펜선 옮기기(`character-surface-ink-transfer.ts`)와 같은 규약(바인드 위치, 작성 인덱스
 * 감기). 리본은 꼭짓점 법선이 없거나 사라질 때만 이 값을 쓴다.
 */
function localFaceNormal(mesh: Mesh, face: number): CharacterInkVector3 {
  const triangle = meshTriangle(mesh, face, null);
  const normal = triangle ? faceNormal(...triangle) : null;
  return normal ? [normal.x, normal.y, normal.z] : [0, 0, 1];
}

function normalizedBarycentric(value: Vector3): CharacterInkVector3 | null {
  const x = Math.max(0, value.x);
  const y = Math.max(0, value.y);
  const z = Math.max(0, value.z);
  const total = x + y + z;
  return total > 1e-9 && Number.isFinite(total) ? [x / total, y / total, z / total] : null;
}

type MirrorPlacement =
  | { readonly kind: "placed"; readonly anchors: readonly CharacterSurfaceInkAnchor[] }
  /** 일부 표면점만 놓였다(보류). */
  | { readonly kind: "partial" }
  /** 표면점이 하나도 놓이지 못했다(짝 메시를 찾아볼 수 있다). */
  | { readonly kind: "none" };

interface ReflectedAnchor {
  readonly anchor: CharacterSurfaceInkAnchor;
  /** 비춘 표면점(모델 좌표). */
  readonly point: readonly [number, number, number];
  /** 원본 면의 앞면 법선을 비춘 방향(모델 좌표). 바깥을 보는 면은 비춰도 바깥을 본다. */
  readonly normal: Vector3;
}

function placeOn(target: Mesh, reflected: readonly ReflectedAnchor[], options: CharacterSurfaceInkMirrorOptions): MirrorPlacement {
  const entry = mirrorSurfaceFor(target, characterInkModelMatrix(options.modelRoot, target), options);
  if (!entry) return { kind: "none" };
  const tolerance = options.tolerance ?? entry.tolerance;
  const corner = (face: number, index: number): Vector3 =>
    new Vector3().fromArray(entry.surface.positions, characterSurfaceInkBvhCorner(entry.surface, face, index) * 3);
  const anchors: CharacterSurfaceInkAnchor[] = [];
  for (const item of reflected) {
    const hit = characterSurfaceInkBvhClosestPoint(options.runtime, entry.surface, item.point, tolerance);
    if (!hit) continue;
    const face = hit.faceIndex;
    const a = corner(face, 0);
    const b = corner(face, 1);
    const c = corner(face, 2);
    const normal = faceNormal(a, b, c);
    // 얇은 막의 뒷면 · 안쪽 면에 붙지 않게, 찾은 면의 앞면이 비춘 원본 앞면 법선과 같은 쪽을 볼 때만 놓는다.
    if (!normal || normal.dot(item.normal) * entry.facing <= 0) continue;
    const raw = Triangle.getBarycoord(new Vector3(...hit.point), a, b, c, new Vector3());
    const barycentric = raw ? normalizedBarycentric(raw) : null;
    if (!barycentric) continue;
    anchors.push(Object.freeze({
      ...item.anchor,
      triangleIndex: face,
      barycentric: Object.freeze(barycentric),
      localNormal: Object.freeze(localFaceNormal(target, face)),
      localTangent: Object.freeze([1, 0, 0] as const),
      skinIndices: Object.freeze([0, 0, 0, 0] as const),
      skinWeights: Object.freeze([1, 0, 0, 0] as const),
    }));
  }
  if (anchors.length === reflected.length) return { kind: "placed", anchors };
  return anchors.length === 0 ? { kind: "none" } : { kind: "partial" };
}

const SIDE_WORDS: Readonly<Record<string, string>> = Object.freeze({
  Left: "Right", Right: "Left", left: "right", right: "left", LEFT: "RIGHT", RIGHT: "LEFT",
});
const SIDE_LETTERS: Readonly<Record<string, string>> = Object.freeze({ L: "R", R: "L", l: "r", r: "l" });

/**
 * 좌우 짝 메시의 경로. Left/Right 낱말과 구분자(_ . - 공백 /) 사이의 L/R 한 글자를 서로 바꾼다. 바꾼 경로가
 * 장면의 다른 표면일 때만 짝으로 본다(우연히 바뀐 이름은 표면 목록에 없어 짝이 되지 않는다).
 */
function bilateralCounterpart(mesh: Mesh, sources: ReadonlyMap<string, Mesh>): Mesh | null {
  const path = characterSurfaceObjectPath(mesh);
  const swapped = path
    .replace(/Left|Right|left|right|LEFT|RIGHT/gu, (word) => SIDE_WORDS[word] ?? word)
    .replace(/(^|[_.\-\s/])([LlRr])(?=$|[_.\-\s/])/gu, (_match: string, before: string, letter: string) => `${before}${SIDE_LETTERS[letter] ?? letter}`);
  if (swapped === path) return null;
  const counterpart = sources.get(swapped);
  return counterpart && counterpart !== mesh ? counterpart : null;
}

function pendingMirror(stroke: CharacterSurfaceInkStroke, options: CharacterSurfaceInkMirrorOptions): CharacterSurfaceInkMirrorResult {
  const { partScope: _partScope, ...base } = stroke;
  // 표면점의 개정도 획과 같아야 문서 검사를 지나고, 프로젝트 식별자 옮기기가 접두사 안쪽 개정을 함께 옮긴다.
  const topologyRevision = stroke.topologyRevision.startsWith(CHARACTER_SURFACE_INK_MIRROR_PENDING_PREFIX)
    ? stroke.topologyRevision
    : `${CHARACTER_SURFACE_INK_MIRROR_PENDING_PREFIX}${stroke.topologyRevision}`;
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

function mirroredStroke(
  stroke: CharacterSurfaceInkStroke,
  anchors: readonly CharacterSurfaceInkAnchor[],
  target: Mesh | null,
  options: CharacterSurfaceInkMirrorOptions,
): CharacterSurfaceInkMirrorResult {
  const { partScope: _partScope, ...base } = stroke;
  // 짝 메시에 놓이면 그 메시의 경로 · 표면 개정으로 바꾼다(포인터 표면점과 같은 규칙).
  const meshAssetId = target ? characterSurfaceObjectPath(target) : stroke.meshAssetId;
  const topologyRevision = target ? characterSurfaceTopologyRevision(options.modelKey, target) : stroke.topologyRevision;
  const placed = target
    ? anchors.map((anchor) => Object.freeze({ ...anchor, meshAssetId, topologyRevision }))
    : anchors;
  const partScope = options.classify?.({ meshAssetId, anchors: placed });
  return Object.freeze({
    kind: "mirrored",
    stroke: Object.freeze({
      ...base,
      strokeId: options.strokeId,
      pairId: options.pairId,
      meshAssetId,
      topologyRevision,
      anchors: Object.freeze(placed),
      status: "valid",
      ...(partScope ? { partScope } : {}),
    }),
  });
}

/**
 * 획 하나를 정중시상면에 비춘 짝 획을 만든다. 원본 획은 바꾸지 않는다(짝 식별자는 호출한 쪽이 원본 획에도 단다).
 * 표면점 순서 · 필압 · 굵기는 원본과 같아 테이퍼 방향이 그대로 비치고, 표면점 하나마다 거울 표면점 하나다.
 */
export function mirrorCharacterSurfaceInkStroke(
  stroke: CharacterSurfaceInkStroke,
  options: CharacterSurfaceInkMirrorOptions,
): CharacterSurfaceInkMirrorResult {
  const sources = characterSurfaceSourceMap(options.scene);
  const mesh = sources.get(stroke.meshAssetId);
  if (!mesh) return Object.freeze({ kind: "skipped", reason: "no-surface" });
  const planeX = options.planeX ?? 0;
  const toModel = characterInkModelMatrix(options.modelRoot, mesh);
  const facing = facingSign(toModel);
  const reflected: ReflectedAnchor[] = [];
  for (const anchor of stroke.anchors) {
    const point = characterInkAnchorModelPoint(mesh, anchor, toModel);
    const triangle = meshTriangle(mesh, anchor.triangleIndex, toModel);
    const normal = triangle ? faceNormal(...triangle) : null;
    if (!point || !normal) return pendingMirror(stroke, options);
    reflected.push({
      anchor,
      point: [2 * planeX - point[0], point[1], point[2]],
      normal: normal.set(-normal.x * facing, normal.y * facing, normal.z * facing),
    });
  }
  if (reflected.every((item) => Math.abs(item.point[0] - planeX) <= CHARACTER_SURFACE_INK_MIRROR_PLANE_EPSILON)) {
    return Object.freeze({ kind: "skipped", reason: "on-plane" });
  }
  const own = placeOn(mesh, reflected, options);
  if (own.kind === "placed") return mirroredStroke(stroke, own.anchors, null, options);
  if (own.kind === "none") {
    const counterpart = bilateralCounterpart(mesh, sources);
    const other = counterpart ? placeOn(counterpart, reflected, options) : null;
    if (counterpart && other?.kind === "placed") return mirroredStroke(stroke, other.anchors, counterpart, options);
  }
  return pendingMirror(stroke, options);
}
