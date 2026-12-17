/**
 * 3D 펜선의 BVH(G03 대칭 그리기 · 지우개 판정). three-mesh-bvh 는 스튜디오 공용 지연 런타임
 * (`loadStudioThreeMeshBvhRuntime`)으로만 쓴다 — 패키지는 처음 BVH 를 지을 때 따로 받아 오고, 이 모듈이 그
 * 런타임을 한 번만 불러 대칭 그리기와 지우개가 함께 쓴다. 공급자 모듈을 가져오는 곳은 펜선에서 이 파일 하나다.
 *
 * BVH 는 늘 표면 사본(위치 배열 + 원래 삼각형 순서)에만 짓는다. 원본 지오메트리에는 트리를 붙이지 않고, 간접
 * (indirect) 트리라 사본의 인덱스도 재배열하지 않는다 — 그래서 광선 · 최근접점이 돌려주는 삼각형 번호가 표면점의
 * `triangleIndex` 와 같은 번호다.
 */
import * as THREE from "three";

import { loadStudioThreeMeshBvhRuntime, type StudioThreeMeshBvhRuntime } from "../../studio-three-mesh-bvh-provider";

import type { BufferAttribute } from "three";

/** 펜선이 쓰는 런타임 기능만 모은 형식. 시험은 이 형식의 가짜 런타임으로 호출 횟수를 잰다. */
export type CharacterSurfaceInkBvhRuntime = Pick<
  StudioThreeMeshBvhRuntime,
  "build" | "raycastFirst" | "closestPoint" | "refit" | "disposeBoundsTree" | "disposeGeometry"
>;

export interface CharacterSurfaceInkBvhLoader {
  /** 런타임을 불러온다. 몇 번을 불러도 약속 하나를 나눠 쓰고, 실패하면 다음 부름이 다시 시도한다. */
  load(): Promise<CharacterSurfaceInkBvhRuntime>;
  /** 이미 불러온 런타임(동기). 아직 못 불렀으면 null. */
  peek(): CharacterSurfaceInkBvhRuntime | null;
}

export function createCharacterSurfaceInkBvhLoader(
  load: () => Promise<CharacterSurfaceInkBvhRuntime> = () => loadStudioThreeMeshBvhRuntime(THREE),
): CharacterSurfaceInkBvhLoader {
  let pending: Promise<CharacterSurfaceInkBvhRuntime> | null = null;
  let ready: CharacterSurfaceInkBvhRuntime | null = null;
  return Object.freeze({
    load(): Promise<CharacterSurfaceInkBvhRuntime> {
      if (!pending) {
        pending = load().then(
          (runtime) => {
            ready = runtime;
            return runtime;
          },
          (error: unknown) => {
            pending = null;
            throw error;
          },
        );
      }
      return pending;
    },
    peek: () => ready,
  });
}

/** 앱 전체가 나눠 쓰는 펜선 BVH 런타임 로더. 대칭을 켜거나 지우개를 고를 때 미리 불러 두면 첫 판정이 바로 된다. */
export const characterSurfaceInkBvhLoader: CharacterSurfaceInkBvhLoader = createCharacterSurfaceInkBvhLoader();

/** BVH 를 지은 표면 사본. `positions` 는 사본 위치 속성의 배열 그 자체라 고쳐 쓴 뒤 refit 하면 트리가 따라온다. */
export interface CharacterSurfaceInkBvhSurface {
  readonly geometry: THREE.BufferGeometry;
  readonly positions: Float32Array;
  readonly tree: unknown;
  readonly triangleCount: number;
}

/**
 * 빌드 설정. 지우개는 누르는 순간 지어야 하므로 SAH 대신 빠른 중심 분할을 쓴다(공급자 예산: 깊이 48 · 잎 128 이하).
 */
const BUILD_OPTIONS = Object.freeze({
  strategy: "center",
  maxDepth: 40,
  targetLeafSize: 10,
  indirect: true,
  attachToGeometry: false,
} as const);

/**
 * 위치 배열(xyz 연속)과 삼각형 순서(작성 인덱스, 없으면 정점 셋씩)로 사본을 만들어 BVH 를 짓는다. 삼각형이 없거나
 * 위치가 유한하지 않으면 null.
 */
export function buildCharacterSurfaceInkBvhSurface(
  runtime: CharacterSurfaceInkBvhRuntime,
  positions: Float32Array,
  index: BufferAttribute | null,
): CharacterSurfaceInkBvhSurface | null {
  const vertexCount = Math.floor(positions.length / 3);
  const triangleCount = Math.floor((index ? index.count : vertexCount) / 3);
  if (triangleCount === 0 || !positions.every(Number.isFinite)) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  if (index) geometry.setIndex(index.clone());
  const tree = runtime.build(geometry, BUILD_OPTIONS);
  return Object.freeze({ geometry, positions, tree, triangleCount });
}

/** `positions` 를 고쳐 쓴 뒤 부른다. 삼각형 연결이 같으면 다시 짓지 않고 경계 상자만 고친다. */
export function refitCharacterSurfaceInkBvhSurface(
  runtime: CharacterSurfaceInkBvhRuntime,
  surface: CharacterSurfaceInkBvhSurface,
): void {
  surface.geometry.getAttribute("position").needsUpdate = true;
  runtime.refit(surface.tree);
}

export function disposeCharacterSurfaceInkBvhSurface(
  runtime: CharacterSurfaceInkBvhRuntime,
  surface: CharacterSurfaceInkBvhSurface,
): void {
  runtime.disposeBoundsTree(surface.tree, surface.geometry, false);
  runtime.disposeGeometry(surface.geometry);
}

/** 최근접점(사본 좌표). `distance` 는 사본 좌표의 거리다. */
export interface CharacterSurfaceInkBvhClosest {
  readonly point: readonly [number, number, number];
  readonly distance: number;
  readonly faceIndex: number;
}

/**
 * `maxDistance` 안의 최근접점. three-mesh-bvh 의 최대 거리는 상자를 건너뛰는 데만 쓰여서(뿌리가 잎이거나 가까운
 * 상자 안의 먼 삼각형이면) 더 먼 점도 돌려줄 수 있다. 그래서 거리를 여기서 다시 확인한다.
 */
export function characterSurfaceInkBvhClosestPoint(
  runtime: CharacterSurfaceInkBvhRuntime,
  surface: CharacterSurfaceInkBvhSurface,
  point: readonly [number, number, number],
  maxDistance: number,
): CharacterSurfaceInkBvhClosest | null {
  if (!(maxDistance >= 0)) return null;
  const hit = runtime.closestPoint(surface.tree, point, maxDistance);
  if (!hit || !(hit.distance <= maxDistance) || !Number.isSafeInteger(hit.faceIndex) || hit.faceIndex < 0
    || hit.faceIndex >= surface.triangleCount) return null;
  return Object.freeze({ point: hit.point, distance: hit.distance, faceIndex: hit.faceIndex });
}

/** 삼각형 꼭짓점 번호. 사본의 인덱스는 작성 인덱스를 그대로 복제한 것이라 원본 메시와 같은 번호다. */
export function characterSurfaceInkBvhCorner(surface: CharacterSurfaceInkBvhSurface, face: number, corner: number): number {
  const offset = face * 3 + corner;
  return surface.geometry.index ? surface.geometry.index.getX(offset) : offset;
}
