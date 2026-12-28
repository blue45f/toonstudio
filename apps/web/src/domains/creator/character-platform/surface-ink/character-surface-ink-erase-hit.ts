/**
 * 3D 펜선 지우개의 화면 판정(G03). 지우개를 누르는 순간 보이는 모델 메시마다 "지금 포즈" 표면 사본(모프 + 스킨을
 * 적용한 메시 로컬 위치, 리본과 같은 작성 인덱스)에 BVH 를 짓고, 포인터 표본마다 카메라 광선을 메시 로컬로 옮겨
 * three-mesh-bvh 광선(지연 런타임)으로 가장 가까운 표면을 찾는다. 앞머리가 얼굴 앞을 가리면 앞머리가 맞으므로 가려진
 * 얼굴의 펜선은 지워지지 않는다. 맞은 점의 깊이에서 화면 반지름(px)을 월드 길이로 바꾸고, 그 안을 지나는 리본
 * 구간(세그먼트 i = 표면점 i 와 i+1 사이)을 모은다.
 *
 * 문서는 바꾸지 않는다. 누르는 동안 `sample` 로 구간을 모으고, 뗄 때 `hits()` 를 `eraseCharacterSurfaceInk` 에 한 번
 * 넘긴다(되돌리기 한 단계). 판정 대상은 지울 수 있는 레이어(기본: 보이고 잠기지 않음)에서 지금 그리는 획이다. 그리는지는
 * 저장된 상태가 아니라 렌더러와 같은 표면 개정 맞추기(`reconcileCharacterSurfaceInkTopology`)로 정한다 — 외부 문서는
 * 맞춘 상태를 되써 주지 않으므로, 저장된 'valid' 라도 메시가 바뀌어 그리지 않는 획은 보이지 않은 채 지워지지 않고,
 * 'needs-reprojection' 으로 저장됐어도 다시 그려지는 획은 지울 수 있다. 그리지 않는 획(다시 놓아야 함 · 대칭 보류 ·
 * 고아)은 화면에 없으므로 맞지 않는다.
 *
 * 사본 캐시: 메시마다 (지금 지오메트리의 표면 개정, 장면 세대, 정점 수)가 같으면 다시 짓지 않고, 포즈(본 월드 행렬 ·
 * 바인드 행렬 · 모프 영향값)만 바뀌었으면 위치를 다시 구해 경계 상자만 고친다(refit). 장면에서 빠진 메시의 사본은
 * 다음 판정을 시작할 때 버리고, 지우개를 내려놓거나 모델이 바뀌면 `dispose()` 로 모두 버린다.
 *
 * 한계: 공용 런타임의 광선은 양면 판정이라, 한쪽 면만 그리는 메시를 뒤에서 보면 보이지 않는 뒷면도 가린다.
 */
import { Box3, Mesh, Raycaster, SkinnedMesh, Vector2, Vector3 } from "three";

import { readStudioVrmMorphedPosition } from "../../vrm/studio-vrm-morphed-position";
import { studioVrmAuthoringIndex } from "../../vrm/studio-vrm-blazer-surface";
import { characterSurfaceInkWidthFactor } from "../../contracts/character-document/character-surface-ink";

import {
  buildCharacterSurfaceInkBvhSurface,
  disposeCharacterSurfaceInkBvhSurface,
  refitCharacterSurfaceInkBvhSurface,
  type CharacterSurfaceInkBvhRuntime,
  type CharacterSurfaceInkBvhSurface,
} from "./character-surface-ink-bvh";
import {
  characterSurfaceLiveTopologyRevision,
  characterSurfaceObjectPath,
  characterSurfaceSourceMap,
  characterSurfaceVertexIndex,
  reconcileCharacterSurfaceInkTopology,
} from "./character-surface-ink-three-mesh";

import type {
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkLayer,
  CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { CharacterSurfaceInkEraseHits } from "./character-surface-ink-erase";
import type { Camera, Matrix4, Object3D, Scene, Skeleton } from "three";

/** 앞 표본과 사이가 멀 때 화면에서 채우는 점 수의 상한. 한 표본이 쏘는 광선 묶음 수의 상한이기도 하다. */
export const CHARACTER_SURFACE_INK_ERASE_FILL_LIMIT = 32;

/** 화면 반지름(px)을 `point` 깊이의 월드 길이로 바꾼다. 원근 · 직교 카메라 모두. 입력이 올바르지 않으면 0. */
export function characterSurfaceInkEraseWorldRadius(
  camera: Camera,
  point: Vector3,
  radiusPx: number,
  viewportHeightPx: number,
): number {
  if (!(radiusPx > 0) || !(viewportHeightPx > 0) || !Number.isFinite(radiusPx) || !Number.isFinite(viewportHeightPx)) return 0;
  const projected = point.clone().project(camera);
  if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y) || !Number.isFinite(projected.z)) return 0;
  // 같은 정규 장치 깊이(z)로 되돌리면 같은 시야 깊이다. 화면 세로 2 가 뷰포트 높이 전체다.
  projected.y += (2 * radiusPx) / viewportHeightPx;
  const radius = projected.unproject(camera).distanceTo(point);
  return Number.isFinite(radius) ? radius : 0;
}

interface PoseSnapshot {
  readonly revision: string;
  readonly generation: number;
  readonly vertexCount: number;
  readonly surface: CharacterSurfaceInkBvhSurface;
  pose: Float64Array;
}

export interface CharacterSurfaceInkEraseCache {
  /** 사본을 짓고 고치는 런타임(`characterSurfaceInkBvhLoader` 로 불러온 것). */
  readonly runtime: CharacterSurfaceInkBvhRuntime;
  /**
   * 메시의 지금 포즈 표면 사본(메시 로컬). 표면 개정 · 장면 세대 · 정점 수가 같으면 그대로, 포즈만 달라졌으면 위치를
   * 다시 구해 refit, 그 밖에는 다시 짓는다(옛 사본은 버린다). 삼각형이 없거나 위치가 유한하지 않으면 null.
   * 본의 월드 행렬이 최신이어야 한다 — 판정 시작이 장면 행렬을 먼저 갱신한다.
   */
  snapshot(mesh: Mesh, modelKey: string, generation: number): CharacterSurfaceInkBvhSurface | null;
  /** `meshes` 에 없는 메시의 사본을 버린다. */
  retain(meshes: ReadonlySet<Mesh>): void;
  /** 지금 들고 있는 사본 수. */
  readonly size: number;
  /** 사본을 모두 버린다. 그 뒤에도 쓸 수 있고, 다음 판정에서 필요한 사본을 다시 짓는다. */
  dispose(): void;
}

/** 메시 로컬 포즈 위치(모프 + 스킨) 읽개. 스킨 속성 · 스켈레톤이 없는 스킨 메시는 모프만 적용한다. */
function posedVertexReader(mesh: Mesh): (vertex: number, target: Vector3) => Vector3 {
  const skeleton: Skeleton | undefined = mesh instanceof SkinnedMesh ? mesh.skeleton : undefined;
  const skinned = skeleton !== undefined && mesh.geometry.hasAttribute("skinIndex") && mesh.geometry.hasAttribute("skinWeight");
  if (skinned) return (vertex, target) => mesh.getVertexPosition(vertex, target);
  return (vertex, target) => readStudioVrmMorphedPosition(mesh, vertex, target);
}

/** 포즈 지문: 모프 영향값, 스킨 메시면 바인드 행렬 · 본 월드 행렬 · 본 역행렬. 같으면 포즈 위치도 같다. */
function poseSignature(mesh: Mesh): Float64Array {
  const values: number[] = [...(mesh.morphTargetInfluences ?? [])];
  if (mesh instanceof SkinnedMesh) {
    values.push(...mesh.bindMatrix.elements, ...mesh.bindMatrixInverse.elements);
    const skeleton: Skeleton | undefined = mesh.skeleton;
    if (skeleton) {
      for (const bone of skeleton.bones) values.push(...bone.matrixWorld.elements);
      for (const inverse of skeleton.boneInverses) values.push(...inverse.elements);
    }
  }
  return Float64Array.from(values);
}

function samePose(left: Float64Array, right: Float64Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

/** 포즈 위치를 `target`(xyz 연속)에 쓴다. 유한하지 않은 위치가 나오면 false. */
function writePosedPositions(mesh: Mesh, target: Float32Array): boolean {
  const read = posedVertexReader(mesh);
  const point = new Vector3();
  for (let vertex = 0; vertex * 3 < target.length; vertex += 1) {
    read(vertex, point);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return false;
    target[vertex * 3] = point.x;
    target[vertex * 3 + 1] = point.y;
    target[vertex * 3 + 2] = point.z;
  }
  return true;
}

export function createCharacterSurfaceInkEraseCache(runtime: CharacterSurfaceInkBvhRuntime): CharacterSurfaceInkEraseCache {
  const entries = new Map<Mesh, PoseSnapshot>();
  const drop = (mesh: Mesh): void => {
    const entry = entries.get(mesh);
    if (!entry) return;
    entries.delete(mesh);
    disposeCharacterSurfaceInkBvhSurface(runtime, entry.surface);
  };
  return Object.freeze({
    runtime,
    snapshot(mesh: Mesh, modelKey: string, generation: number): CharacterSurfaceInkBvhSurface | null {
      const vertexCount = mesh.geometry.hasAttribute("position") ? mesh.geometry.getAttribute("position").count : 0;
      if (vertexCount === 0) {
        drop(mesh);
        return null;
      }
      const revision = characterSurfaceLiveTopologyRevision(modelKey, mesh);
      const pose = poseSignature(mesh);
      const cached = entries.get(mesh);
      if (cached && cached.revision === revision && cached.generation === generation && cached.vertexCount === vertexCount) {
        if (samePose(cached.pose, pose)) return cached.surface;
        if (writePosedPositions(mesh, cached.surface.positions)) {
          refitCharacterSurfaceInkBvhSurface(runtime, cached.surface);
          cached.pose = pose;
          return cached.surface;
        }
      }
      drop(mesh);
      const positions = new Float32Array(vertexCount * 3);
      if (!writePosedPositions(mesh, positions)) return null;
      const surface = buildCharacterSurfaceInkBvhSurface(runtime, positions, studioVrmAuthoringIndex(mesh.geometry));
      if (!surface) return null;
      entries.set(mesh, { revision, generation, vertexCount, surface, pose });
      return surface;
    },
    retain(meshes: ReadonlySet<Mesh>): void {
      for (const mesh of [...entries.keys()]) if (!meshes.has(mesh)) drop(mesh);
    },
    get size(): number {
      return entries.size;
    },
    dispose(): void {
      for (const mesh of [...entries.keys()]) drop(mesh);
    },
  });
}

export interface CharacterSurfaceInkEraseStartOptions {
  readonly cache: CharacterSurfaceInkEraseCache;
  readonly scene: Scene;
  readonly camera: Camera;
  /** 모델 루트(VRM 장면). 이 아래의 보이는 표면 메시만 지우개 중심을 받는다(펜 포인터와 같은 대상). */
  readonly modelRoot: Object3D | null;
  readonly modelKey: string;
  /** 장면 세대(캡처 장면 · 리그가 바뀔 때마다 바뀌는 수). 바뀌면 사본을 다시 짓는다. */
  readonly generation: number;
  /** 저장된 문서 그대로 넘긴다. 획 상태는 렌더러처럼 지금 표면 개정에 다시 맞춰 본다. */
  readonly document: CharacterSurfaceInkDocument;
  /** 지우개 반지름(화면 px). */
  readonly radiusPx: number;
  /** 이 레이어의 획을 지울 수 있는지. 기본은 보이고 잠기지 않은 레이어(`eraseCharacterSurfaceInk` 와 같은 규칙). */
  readonly editableLayer?: (layer: CharacterSurfaceInkLayer) => boolean;
}

export interface CharacterSurfaceInkErasePointer {
  readonly clientX: number;
  readonly clientY: number;
}

/** 캔버스의 화면 사각형(`getBoundingClientRect()` 그대로 넘겨도 된다). */
export interface CharacterSurfaceInkEraseViewport {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface CharacterSurfaceInkEraseSample {
  /** 이번 포인터 자리에서 지우개 중심이 닿은 표면(월드). 모델 밖이면 null. */
  readonly point: Vector3 | null;
  /** 닿은 메시의 경로(`characterSurfaceObjectPath`). */
  readonly meshAssetId: string | null;
  /** 이번 포인터 자리의 깊이에서 지우개 반지름(월드). 닿지 않았으면 0. */
  readonly worldRadius: number;
  /** 이번 표본(앞 표본과의 사이를 채운 점 포함)으로 새로 맞은 세그먼트 수. */
  readonly added: number;
  /** 경계 상자 검사를 통과해 세그먼트까지 살핀 획 수. 채운 점마다 더한다. */
  readonly testedStrokes: number;
}

export interface CharacterSurfaceInkEraseSession {
  /** 지우개 중심을 받는 메시 수. */
  readonly meshCount: number;
  /** 판정 대상 획 수. */
  readonly strokeCount: number;
  /**
   * 포인터 표본 하나. 앞 표본과 사이가 반지름보다 멀면 화면에서 사이를 채워(최대
   * `CHARACTER_SURFACE_INK_ERASE_FILL_LIMIT` 점) 빠르게 끌어도 가로지른 획을 놓치지 않는다.
   */
  sample(pointer: CharacterSurfaceInkErasePointer, viewport: CharacterSurfaceInkEraseViewport): CharacterSurfaceInkEraseSample;
  /** 지금까지 맞은 구간의 복사본(strokeId → 세그먼트 번호). */
  hits(): CharacterSurfaceInkEraseHits;
  /** 판정을 끝낸다. 사본은 캐시가 들고 있으므로 버리지 않는다. 그 뒤 표본은 아무것도 맞지 않는다. */
  dispose(): void;
}

interface EraseCandidate {
  readonly meshAssetId: string;
  readonly surface: CharacterSurfaceInkBvhSurface;
  readonly matrixWorld: Matrix4;
  readonly inverse: Matrix4;
}

interface EraseStroke {
  readonly strokeId: string;
  /** 포즈 월드 표면점(xyz 연속). */
  readonly points: Float64Array;
  /** 표면점마다 리본 반폭(월드). */
  readonly halfWidths: Float64Array;
  /** 표면점 경계 상자를 가장 큰 반폭만큼 키운 것. */
  readonly bounds: Box3;
}

interface SurfaceHit {
  readonly point: Vector3;
  readonly distance: number;
  readonly meshAssetId: string;
}

const EMPTY_SAMPLE: CharacterSurfaceInkEraseSample = Object.freeze({
  point: null,
  meshAssetId: null,
  worldRadius: 0,
  added: 0,
  testedStrokes: 0,
});

function attachedAndVisible(scene: Scene, modelRoot: Object3D): boolean {
  let ancestor: Object3D | null = modelRoot;
  while (ancestor && ancestor !== scene) {
    if (!ancestor.visible) return false;
    ancestor = ancestor.parent;
  }
  return ancestor === scene && scene.visible;
}

/** 리본과 같은 폭 식(`buildCharacterSurfaceInkRibbon`): 표면점 폭 × 기본 폭 × 끝 가늘기 · 필압 배율, 최소 0.00001. */
function ribbonHalfWidth(stroke: CharacterSurfaceInkStroke, index: number): number {
  const anchor = stroke.anchors[index];
  if (!anchor) return 0;
  const count = stroke.anchors.length;
  const progress = count <= 1 ? 0 : index / (count - 1);
  return Math.max(0.00001, anchor.width * stroke.style.baseWidth * characterSurfaceInkWidthFactor(stroke.style, progress, anchor.pressure)) / 2;
}

/** 획의 포즈 월드 표면점 · 반폭 · 경계 상자. 삼각형이 범위 밖이거나 위치가 유한하지 않으면 null. */
function eraseStrokeFor(stroke: CharacterSurfaceInkStroke, mesh: Mesh, posed: Float32Array | null): EraseStroke | null {
  if (!mesh.geometry.hasAttribute("position")) return null;
  const position = mesh.geometry.getAttribute("position");
  const order = studioVrmAuthoringIndex(mesh.geometry);
  const triangleCount = Math.floor((order ? order.count : position.count) / 3);
  const read = posed ? null : posedVertexReader(mesh);
  const scale = mesh.matrixWorld.getMaxScaleOnAxis();
  const points = new Float64Array(stroke.anchors.length * 3);
  const halfWidths = new Float64Array(stroke.anchors.length);
  const bounds = new Box3();
  const corner = new Vector3();
  const point = new Vector3();
  let widest = 0;
  for (const [index, anchor] of stroke.anchors.entries()) {
    if (!Number.isSafeInteger(anchor.triangleIndex) || anchor.triangleIndex < 0 || anchor.triangleIndex >= triangleCount) return null;
    point.set(0, 0, 0);
    for (let cornerIndex = 0; cornerIndex < 3; cornerIndex += 1) {
      const vertex = characterSurfaceVertexIndex(mesh, anchor.triangleIndex, cornerIndex);
      if (!Number.isSafeInteger(vertex) || vertex < 0 || vertex >= position.count) return null;
      if (posed) corner.fromArray(posed, vertex * 3);
      else if (read) read(vertex, corner);
      point.addScaledVector(corner, anchor.barycentric[cornerIndex] ?? 0);
    }
    point.applyMatrix4(mesh.matrixWorld);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return null;
    point.toArray(points, index * 3);
    const halfWidth = ribbonHalfWidth(stroke, index) * scale;
    halfWidths[index] = halfWidth;
    widest = Math.max(widest, halfWidth);
    bounds.expandByPoint(point);
  }
  bounds.expandByScalar(widest);
  return Object.freeze({ strokeId: stroke.strokeId, points, halfWidths, bounds });
}

/** 점에서 세그먼트까지의 거리가 반지름 + (그 자리의) 리본 반폭 안인지. */
function segmentWithin(stroke: EraseStroke, segment: number, point: Vector3, radius: number): boolean {
  const { points, halfWidths } = stroke;
  const a = segment * 3;
  const b = a + 3;
  const ax = points[a] ?? 0;
  const ay = points[a + 1] ?? 0;
  const az = points[a + 2] ?? 0;
  const abx = (points[b] ?? 0) - ax;
  const aby = (points[b + 1] ?? 0) - ay;
  const abz = (points[b + 2] ?? 0) - az;
  const lengthSq = abx * abx + aby * aby + abz * abz;
  const along = lengthSq > 0 ? ((point.x - ax) * abx + (point.y - ay) * aby + (point.z - az) * abz) / lengthSq : 0;
  const t = Math.min(1, Math.max(0, along));
  const dx = point.x - (ax + abx * t);
  const dy = point.y - (ay + aby * t);
  const dz = point.z - (az + abz * t);
  const startWidth = halfWidths[segment] ?? 0;
  const halfWidth = startWidth + ((halfWidths[segment + 1] ?? 0) - startWidth) * t;
  return Math.hypot(dx, dy, dz) <= radius + halfWidth;
}

/** 앞 표본에서 지금 표본까지 화면 점들. 점 사이는 반지름 이하(상한 넘으면 고르게 벌린다). */
function fillScreenPath(from: Vector2 | null, to: Vector2, radiusPx: number): readonly Vector2[] {
  if (!from) return [to];
  const steps = Math.min(CHARACTER_SURFACE_INK_ERASE_FILL_LIMIT, Math.max(1, Math.ceil(from.distanceTo(to) / radiusPx)));
  return Array.from({ length: steps }, (_, step) => from.clone().lerp(to, (step + 1) / steps));
}

/**
 * 지우개 판정을 시작한다(포인터를 누를 때). 장면 행렬을 갱신하고, 보이는 표면 메시의 포즈 사본을 캐시에서 받고,
 * 판정 대상 획의 포즈 월드 표면점을 구해 둔다. 모델이 없거나 보이지 않거나 반지름이 올바르지 않으면 null.
 */
export function startCharacterSurfaceInkErase(options: CharacterSurfaceInkEraseStartOptions): CharacterSurfaceInkEraseSession | null {
  const { cache, scene, camera, modelRoot, modelKey, generation, document, radiusPx } = options;
  if (!modelRoot || !attachedAndVisible(scene, modelRoot) || !(radiusPx > 0) || !Number.isFinite(radiusPx)) return null;
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  const sources = characterSurfaceSourceMap(scene);

  const candidates: EraseCandidate[] = [];
  const posedByMesh = new Map<Mesh, Float32Array>();
  modelRoot.traverseVisible((object) => {
    if (!(object instanceof Mesh) || !object.visible || object.userData.toonstudioSurfaceInk === true
      || object.userData.characterAuthoringDerivative) return;
    const meshAssetId = characterSurfaceObjectPath(object);
    if (sources.get(meshAssetId) !== object) return;
    const surface = cache.snapshot(object, modelKey, generation);
    if (!surface) return;
    posedByMesh.set(object, surface.positions);
    const matrixWorld = object.matrixWorld.clone();
    candidates.push(Object.freeze({ meshAssetId, surface, matrixWorld, inverse: matrixWorld.clone().invert() }));
  });
  cache.retain(new Set(posedByMesh.keys()));

  const editableLayer = options.editableLayer ?? ((layer: CharacterSurfaceInkLayer) => layer.visible && !layer.locked);
  // 리본을 다시 짓기 전 런타임이 하는 것과 같은 표면 개정 맞추기 — 판정 대상이 화면에 그린 획과 같아진다. 맞추기는
  // 레이어 순서 · 수를 그대로 두고 상태가 바뀐 레이어만 새 객체로 만들므로, 판정 규칙에는 넘겨받은 레이어를 준다.
  const drawn = reconcileCharacterSurfaceInkTopology(document, modelKey, scene);
  const strokes: EraseStroke[] = [];
  for (const [layerIndex, layer] of document.layers.entries()) {
    if (!editableLayer(layer)) continue;
    for (const stroke of drawn.layers[layerIndex]?.strokes ?? []) {
      if (stroke.status !== "valid" || stroke.anchors.length < 2) continue;
      const mesh = sources.get(stroke.meshAssetId);
      if (!mesh) continue;
      const target = eraseStrokeFor(stroke, mesh, posedByMesh.get(mesh) ?? null);
      if (target) strokes.push(target);
    }
  }

  const runtime = cache.runtime;
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const localOrigin = new Vector3();
  const localDirection = new Vector3();
  const collected = new Map<string, Set<number>>();
  let previous: Vector2 | null = null;
  let closed = false;

  const surfaceHit = (screen: Vector2, viewport: CharacterSurfaceInkEraseViewport): SurfaceHit | null => {
    ndc.set((screen.x / viewport.width) * 2 - 1, -(screen.y / viewport.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const { origin, direction } = raycaster.ray;
    let nearest: SurfaceHit | null = null;
    for (const candidate of candidates) {
      localOrigin.copy(origin).applyMatrix4(candidate.inverse);
      localDirection.copy(direction).transformDirection(candidate.inverse);
      const hit = runtime.raycastFirst(candidate.surface.tree, {
        origin: [localOrigin.x, localOrigin.y, localOrigin.z],
        direction: [localDirection.x, localDirection.y, localDirection.z],
        near: 0,
        far: Number.POSITIVE_INFINITY,
      });
      if (!hit) continue;
      const point = new Vector3(hit.point[0], hit.point[1], hit.point[2]).applyMatrix4(candidate.matrixWorld);
      const distance = point.distanceTo(origin);
      if (Number.isFinite(distance) && (!nearest || distance < nearest.distance)) {
        nearest = { point, distance, meshAssetId: candidate.meshAssetId };
      }
    }
    return nearest;
  };

  const collect = (point: Vector3, radius: number): { added: number; tested: number } => {
    let added = 0;
    let tested = 0;
    for (const stroke of strokes) {
      if (stroke.bounds.distanceToPoint(point) > radius) continue;
      tested += 1;
      const segments = stroke.halfWidths.length - 1;
      for (let segment = 0; segment < segments; segment += 1) {
        const hit = collected.get(stroke.strokeId);
        if (hit?.has(segment) || !segmentWithin(stroke, segment, point, radius)) continue;
        if (hit) hit.add(segment);
        else collected.set(stroke.strokeId, new Set([segment]));
        added += 1;
      }
    }
    return { added, tested };
  };

  return Object.freeze({
    meshCount: candidates.length,
    strokeCount: strokes.length,
    sample(pointer: CharacterSurfaceInkErasePointer, viewport: CharacterSurfaceInkEraseViewport): CharacterSurfaceInkEraseSample {
      if (closed || !(viewport.width > 0) || !(viewport.height > 0)
        || !Number.isFinite(pointer.clientX) || !Number.isFinite(pointer.clientY)) return EMPTY_SAMPLE;
      const current = new Vector2(pointer.clientX - viewport.left, pointer.clientY - viewport.top);
      const path = fillScreenPath(previous, current, radiusPx);
      previous = current;
      let added = 0;
      let testedStrokes = 0;
      let last: SurfaceHit | null = null;
      let worldRadius = 0;
      for (const [index, screen] of path.entries()) {
        const hit = surfaceHit(screen, viewport);
        const radius = hit ? characterSurfaceInkEraseWorldRadius(camera, hit.point, radiusPx, viewport.height) : 0;
        if (index === path.length - 1) {
          last = hit;
          worldRadius = radius;
        }
        if (!hit || !(radius > 0)) continue;
        const result = collect(hit.point, radius);
        added += result.added;
        testedStrokes += result.tested;
      }
      return Object.freeze({
        point: last ? last.point.clone() : null,
        meshAssetId: last ? last.meshAssetId : null,
        worldRadius,
        added,
        testedStrokes,
      });
    },
    hits(): CharacterSurfaceInkEraseHits {
      return new Map([...collected].map(([strokeId, segments]) => [strokeId, new Set(segments)] as const));
    },
    dispose(): void {
      closed = true;
      collected.clear();
      candidates.length = 0;
      strokes.length = 0;
    },
  });
}
