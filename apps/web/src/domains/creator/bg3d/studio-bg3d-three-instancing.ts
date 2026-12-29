import * as THREE from "three";
import { lightArcadeBatch } from "./studio-arcade-display";
import { STUDIO_ARCADE_CABINET } from "./studio-catalog-prop-surface";
import { combineStageDisplaySurfaces } from "./studio-stage-display-surfaces";
import { canCombineStageProp } from "./studio-stage-prop-search";
import { createStageCaseNote } from "./studio-stage-case-note";

export interface StudioBg3dThreeInstancePlacement {
  readonly id: string;
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
  readonly scale: readonly [number, number, number];
}

export type StudioBg3dThreeInstancingFailureCode =
  | "invalid-source"
  | "invalid-placements"
  | "unsupported-renderable"
  | "skinned-or-morphed"
  | "transparent-or-custom-material"
  | "empty-source";

export interface StudioBg3dThreeInstancingFailure {
  readonly ok: false;
  readonly code: StudioBg3dThreeInstancingFailureCode;
  readonly excludedScales?: readonly string[];
}

export interface StudioBg3dThreeInstancingSuccess {
  readonly ok: true;
  readonly root: THREE.Group;
  readonly meshes: readonly THREE.InstancedMesh[];
  readonly instanceIds: readonly string[];
  readonly partBounds: ReadonlyMap<THREE.InstancedMesh, readonly { box: THREE.Box3; matrix: THREE.Matrix4 }[]>;
  readonly sourceDrawCalls: number;
  readonly batchedDrawCalls: number;
  readonly avoidedDrawCalls: number;
  resolveInstanceId(instanceId: number | undefined): string | null;
  dispose(): void;
}

export type StudioBg3dThreeInstancingResult =
  | StudioBg3dThreeInstancingSuccess
  | StudioBg3dThreeInstancingFailure;

const MAX_BATCH_INSTANCES = 1_024;
const MAX_WORLD_COORDINATE = 10_000;
const MAX_SCALE = 1_000;
const MIN_SCALE = 0.001;
const MIN_SOURCE_MATRIX_DETERMINANT = 1e-12;
const SOURCE_MATRIX_EPSILON = 1e-7;

function failure(code: StudioBg3dThreeInstancingFailureCode): StudioBg3dThreeInstancingFailure {
  return Object.freeze({ ok: false, code });
}

/** 같은 파일을 다시 불러오면 원본 객체도 새로 생긴다. 실패는 그 원본과 전단을 일으킨 배율에만 귀속한다. */
export function excludeStudioBg3dBatch(current: ReadonlySet<string>, root: THREE.Object3D, problem: StudioBg3dThreeInstancingFailure) {
  const keys = new Set(current);
  if (!problem.excludedScales?.length) keys.add(String(root.id));
  else for (const scale of problem.excludedScales) keys.add(root.id + "/" + scale);
  return keys;
}

export function isStudioBg3dBatchExcluded(keys: ReadonlySet<string>, root: THREE.Object3D, scale: readonly number[]) {
  return keys.size > 0 && (keys.has(String(root.id)) || keys.has(root.id + "/" + scale.join(",")));
}

function isVisibleInSourceHierarchy(object: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    if (!current.visible) return false;
    if (current === root) return true;
  }
  return false;
}

function materialSupported(material: THREE.Material): boolean {
  const custom = material as THREE.Material & {
    readonly isShaderMaterial?: boolean;
    readonly isRawShaderMaterial?: boolean;
  };
  return !material.transparent && !custom.isShaderMaterial && !custom.isRawShaderMaterial &&
    material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile;
}

function validPlacement(placement: StudioBg3dThreeInstancePlacement): boolean {
  return Boolean(
    placement && typeof placement.id === "string" && placement.id && placement.id.length <= 80 &&
    Array.isArray(placement.position) && placement.position.length === 3 &&
    Array.isArray(placement.rotation) && placement.rotation.length === 3 &&
    Array.isArray(placement.scale) && placement.scale.length === 3 &&
    placement.position.every((value) =>
      Number.isFinite(value) && Math.abs(value) <= MAX_WORLD_COORDINATE
    ) &&
    placement.rotation.every((value) => Number.isFinite(value) && Math.abs(value) <= Math.PI) &&
    placement.scale.every((value) =>
      Number.isFinite(value) && value >= MIN_SCALE && value <= MAX_SCALE
    ),
  );
}

const _decompPosition = new THREE.Vector3();
const _decompRotation = new THREE.Quaternion();
const _decompScale = new THREE.Vector3();
const _recomposedMatrix = new THREE.Matrix4();
const _placementEuler = new THREE.Euler(0, 0, 0, "XYZ");

function sourceMatrixIsSupported(matrix: THREE.Matrix4): boolean {
  const elements = matrix.elements;
  for (let index = 0; index < 16; index += 1) {
    if (!Number.isFinite(elements[index])) return false;
  }
  const determinant = matrix.determinant();
  if (!Number.isFinite(determinant) || determinant <= MIN_SOURCE_MATRIX_DETERMINANT) return false;
  matrix.decompose(_decompPosition, _decompRotation, _decompScale);
  _recomposedMatrix.compose(_decompPosition, _decompRotation, _decompScale);
  const recomposedElements = _recomposedMatrix.elements;
  for (let index = 0; index < 16; index += 1) {
    const value = elements[index]!;
    const expected = recomposedElements[index]!;
    if (Math.abs(value - expected) > SOURCE_MATRIX_EPSILON * Math.max(1, Math.abs(value))) {
      return false;
    }
  }
  return true;
}

function renderPassCount(mesh: THREE.Mesh): number {
  const material = mesh.material;
  if (!Array.isArray(material)) return material.visible ? 1 : 0;
  const materials = material;
  return mesh.geometry.groups.reduce((count, group) => {
    const materialIndex = group.materialIndex ?? 0;
    return count + (materials[materialIndex]?.visible ? 1 : 0);
  }, 0);
}

/** 원본 자원은 검증된 캐시가, 추가한 사건 메모와 인스턴스 버퍼는 이 묶음이 소유한다. */
export function createStudioBg3dThreeStaticInstanceBatch(
  sourceRoot: THREE.Object3D,
  placements: readonly StudioBg3dThreeInstancePlacement[],
  attachmentHash?: string,
): StudioBg3dThreeInstancingResult {
  if (!sourceRoot?.isObject3D || sourceRoot.parent) return failure("invalid-source");
  if (
    !Array.isArray(placements) || placements.length < 2 ||
    placements.length > MAX_BATCH_INSTANCES || placements.some((placement) => !validPlacement(placement)) ||
    new Set(placements.map((placement) => placement.id)).size !== placements.length
  ) return failure("invalid-placements");

  sourceRoot.updateWorldMatrix(true, true);
  const sourceMeshes: THREE.Mesh[] = [];
  let unsupportedCode: StudioBg3dThreeInstancingFailureCode | null = null;
  sourceRoot.traverse((object) => {
    if (unsupportedCode || !isVisibleInSourceHierarchy(object, sourceRoot)) return;
    if (
      (object as THREE.Light).isLight || (object as THREE.Camera).isCamera ||
      (object as THREE.Line).isLine || (object as THREE.Points).isPoints ||
      (object as THREE.Sprite).isSprite || (object as THREE.LOD).isLOD
    ) {
      unsupportedCode = "unsupported-renderable";
      return;
    }
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (
      (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
      Array.isArray(mesh.morphTargetInfluences) && mesh.morphTargetInfluences.length > 0 ||
      Object.values(mesh.geometry?.morphAttributes ?? {}).some((attributes) => attributes.length > 0)
    ) {
      unsupportedCode = "skinned-or-morphed";
      return;
    }
    if (
      (mesh as THREE.InstancedMesh).isInstancedMesh ||
      (mesh as THREE.Mesh & { readonly isBatchedMesh?: boolean }).isBatchedMesh ||
      mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
      mesh.onAfterRender !== THREE.Object3D.prototype.onAfterRender
    ) {
      unsupportedCode = "unsupported-renderable";
      return;
    }
    if (!(mesh.geometry instanceof THREE.BufferGeometry)) {
      unsupportedCode = "unsupported-renderable";
      return;
    }
    if (!sourceMatrixIsSupported(mesh.matrixWorld)) {
      unsupportedCode = "unsupported-renderable";
      return;
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!materials.length || materials.some((material) => !materialSupported(material))) {
      unsupportedCode = "transparent-or-custom-material";
      return;
    }
    sourceMeshes.push(mesh);
  });
  if (unsupportedCode) return failure(unsupportedCode);
  if (!sourceMeshes.length) return failure("empty-source");

  const root = new THREE.Group();
  root.name = "ToonStudioStaticInstanceBatch";
  const meshes: THREE.InstancedMesh[] = [];
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const placementMatrices = new Array<THREE.Matrix4>(placements.length);
  for (let index = 0; index < placements.length; index += 1) {
    const placement = placements[index]!;
    _placementEuler.set(
      placement.rotation[0],
      placement.rotation[1],
      placement.rotation[2],
      "XYZ",
    );
    placementMatrices[index] = new THREE.Matrix4().compose(
      position.set(placement.position[0], placement.position[1], placement.position[2]),
      rotation.setFromEuler(_placementEuler),
      scale.set(placement.scale[0], placement.scale[1], placement.scale[2]),
    );
  }
  const instanceMatrix = new THREE.Matrix4();
  const note = createStageCaseNote(sourceRoot, attachmentHash);
  if (note) {
    // 원본에 자식을 추가하지 않고 일반 복제본과 동일한 정규화 변환을 적용한다.
    note.mesh.matrixWorld.copy(sourceRoot.matrixWorld);
    sourceMeshes.push(note.mesh);
  }
  const sourceDrawCalls = sourceMeshes.reduce((total, mesh) => total + renderPassCount(mesh), 0) * placements.length;
  const releaseLights = attachmentHash === "sha256:" + STUDIO_ARCADE_CABINET.sha256
    ? lightArcadeBatch(sourceMeshes) : undefined;
  let display: ReturnType<typeof combineStageDisplaySurfaces> | undefined;
  const disposeSurfaces = () => {
    display?.dispose();
    releaseLights?.();
    note?.dispose();
  };
  try {
    if (attachmentHash && canCombineStageProp({ hash: attachmentHash })) display = combineStageDisplaySurfaces(sourceMeshes);
  } catch (error) {
    disposeSurfaces();
    throw error;
  }
  const originals = display?.originals;
  const drawMeshes = display && originals
    ? [...sourceMeshes.filter(mesh => !originals.has(mesh)), ...display.combined.keys()]
    : sourceMeshes;
  // 비균일 배율과 회전을 곱해 전단이 생기면 인스턴스 셰이더가 법선을 잘못 변환한다.
  const excludedScales = new Set<string>();
  for (const [i, placement] of placements.entries()) {
    const [x, y, z] = placement.scale;
    if (x === y && y === z) continue;
    if (!drawMeshes.every(part => sourceMatrixIsSupported(instanceMatrix.multiplyMatrices(placementMatrices[i], part.matrixWorld)))) {
      excludedScales.add(placement.scale.join(","));
    }
  }
  if (excludedScales.size) {
    disposeSurfaces();
    return { ok: false, code: "unsupported-renderable", excludedScales: [...excludedScales] };
  }
  const partBounds = new Map<THREE.InstancedMesh, readonly { box: THREE.Box3; matrix: THREE.Matrix4 }[]>();
  try {
    for (const sourceMesh of drawMeshes) {
      const mesh = new THREE.InstancedMesh(
        sourceMesh.geometry,
        sourceMesh.material,
        placements.length,
      );
      mesh.name = sourceMesh.name ? `${sourceMesh.name}:instances` : "StaticMeshInstances";
      mesh.castShadow = sourceMesh.castShadow;
      mesh.receiveShadow = sourceMesh.receiveShadow;
      mesh.renderOrder = sourceMesh.renderOrder;
      mesh.layers.mask = sourceMesh.layers.mask;
      mesh.frustumCulled = sourceMesh.frustumCulled;
      if (sourceMesh === note?.mesh) mesh.raycast = sourceMesh.raycast;
      // 합친 경계를 회전하면 서로 다른 부품의 극점이 섞여 실제보다 넓어진다.
      const parts = display?.combined.get(sourceMesh);
      if (parts) partBounds.set(mesh, parts.map(part => {
        if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
        return { box: part.geometry.boundingBox?.clone() ?? new THREE.Box3(), matrix: part.matrixWorld.clone() };
      }));
      const sourceMatrixWorld = sourceMesh.matrixWorld;
      for (let index = 0; index < placements.length; index += 1) {
        instanceMatrix.multiplyMatrices(placementMatrices[index]!, sourceMatrixWorld);
        mesh.setMatrixAt(index, instanceMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      meshes.push(mesh);
      root.add(mesh);
    }
  } catch (error) {
    for (const created of meshes) created.dispose();
    disposeSurfaces();
    root.clear();
    throw error;
  }
  root.matrixAutoUpdate = false;
  root.updateMatrix();
  const instanceIds = Object.freeze(placements.map((placement) => placement.id));
  let disposed = false;
  const batchedDrawCalls = drawMeshes.reduce((total, mesh) => total + renderPassCount(mesh), 0);
  return Object.freeze({
    ok: true,
    root,
    meshes: Object.freeze(meshes),
    instanceIds,
    partBounds,
    sourceDrawCalls,
    batchedDrawCalls,
    avoidedDrawCalls: sourceDrawCalls - batchedDrawCalls,
    resolveInstanceId(instanceId: number | undefined) {
      return Number.isSafeInteger(instanceId) && instanceId! >= 0
        ? instanceIds[instanceId!] ?? null
        : null;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      partBounds.clear();
      for (const mesh of meshes) mesh.dispose();
      disposeSurfaces();
      root.clear();
    },
  });
}
