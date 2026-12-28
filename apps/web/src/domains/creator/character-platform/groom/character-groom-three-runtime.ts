import { StudioMToonMaterial } from "../../mesh-materials/studio-mtoon-webgl-runtime";
import { BackSide, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, Quaternion, SkinnedMesh, Uint16BufferAttribute, Vector3 } from "three";

import { executeCharacterAuthoringTaskInBrowser } from "../runtime/character-authoring-worker-client";
import { validateCharacterGroomDocument, type CharacterGroomDocument } from "./character-groom-document";

import type { CharacterAuthoringWorkerExecutionOptions } from "../runtime/character-authoring-worker-client";
import type { CharacterAuthoringWorkerMeshPayload, CharacterAuthoringWorkerResultPayload, CharacterAuthoringWorkerTask } from "../runtime/character-authoring-worker-protocol";
import { characterSurfaceSourceMap, characterSurfaceTopologyRevision } from "../surface-ink/character-surface-ink-three-mesh";
import { resolveCharacterGroomSurfaceBinding } from "./character-groom-surface-binding";

import type { CharacterGroomSurfaceBinding } from "./character-groom-surface-binding";
import type { CharacterMaterialOverrideV3 } from "../document/character-document-document";
import type { Material, Matrix4, Object3D } from "three";
import type { CharacterOriginalHairColors } from "../sculpt-workspace/character-sculpt-contract";

export interface CharacterGroomSurfaceContext {
  readonly scene: Object3D;
  readonly modelKey: string;
}

export interface CharacterGroomRenderOptions {
  /** 장면이 사용하는 WebGPU 노드 재질은 배경 편집기의 지연 진입점에서만 받는다. */
  readonly materialType?: new (options: ConstructorParameters<typeof StudioMToonMaterial>[0]) => Material;
  readonly anatomicalToRawHead?: Matrix4;
  readonly originalHairMaterial?: CharacterOriginalHairColors["dominantMaterial"];
  readonly surface?: CharacterGroomSurfaceContext;
  readonly onSurfaceInvalidated?: (guideId: string, reason: string) => void;
  readonly materialOverrides?: readonly CharacterMaterialOverrideV3[];
}

export type CharacterGroomTaskExecutor = (
  task: CharacterAuthoringWorkerTask,
  options?: CharacterAuthoringWorkerExecutionOptions,
) => Promise<CharacterAuthoringWorkerResultPayload>;

export interface CharacterGroomRuntimeResult {
  readonly status: "ready" | "stale";
  readonly guideCount: number;
  readonly triangleCount: number;
  readonly skippedGuideCount: number;
  readonly notices?: readonly string[];
  readonly attachedGuideIds?: readonly string[];
}

/** 리본 단면 법선을 좌우 가장자리로 완만히 굽혀 납작한 종이띠 대신 둥근 머리카락 다발처럼 음영이 잡히게 한다. */
function crownGroomRibbonNormals(geometry: BufferGeometry): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  if (!position || !normal || position.count < 2) return;
  const left = new Vector3();
  const right = new Vector3();
  const across = new Vector3();
  const current = new Vector3();
  for (let row = 0; row + 1 < position.count; row += 2) {
    left.fromBufferAttribute(position, row);
    right.fromBufferAttribute(position, row + 1);
    across.subVectors(right, left);
    if (across.lengthSq() < 1e-10) continue;
    across.normalize();
    for (const offset of [0, 1] as const) {
      const index = row + offset;
      current.fromBufferAttribute(normal, index);
      if (current.lengthSq() < 1e-10) continue;
      // 가이드는 항상 왼쪽·오른쪽 순으로 정점을 만든다. 길이 방향의 UV가 바뀌어도 반사광이 뒤집히지 않는다.
      const sideSign = offset === 0 ? -1 : 1;
      current.normalize().addScaledVector(across, sideSign * 0.42).normalize();
      normal.setXYZ(index, current.x, current.y, current.z);
    }
  }
  normal.needsUpdate = true;
}

export function disposeCharacterGroomGroup(group: Group): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  group.removeFromParent();
  group.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  group.clear();
}

// 직전에 게시한 세대와 준비 중인 세대에 각각 최대 2 MiB만 둔다. Three 객체나 두피 장면은 보관하지 않는다.
const RIBBON_CACHE_BYTES = 2 * 1024 * 1024;
const RIBBON_CACHE_ENTRIES = 512;

// 배치만 바뀌면 의상·가닥을 다시 붙이므로 같은 배우의 직전 계산값만 재사용한다.
// 키가 VRM 루트인 약한 참조이며 메시, 재질, 스켈레톤과 다른 배우의 값은 공유하지 않는다.
const placedRibbons = new WeakMap<Object3D, ReadonlyMap<string, CharacterAuthoringWorkerMeshPayload>>();

function copyRibbon(mesh: CharacterAuthoringWorkerMeshPayload): CharacterAuthoringWorkerMeshPayload {
  return { ...mesh, positions: mesh.positions.slice(0), normals: mesh.normals.slice(0),
    uvs: mesh.uvs.slice(0), indices: mesh.indices.slice(0) };
}

/** 법선 보정·머리 축 변환·두피 표정이 화면용 버퍼를 직접 바꾸므로 Worker 원본만 따로 둔다. */
class GroomRibbonCache {
  #ready: ReadonlyMap<string, CharacterAuthoringWorkerMeshPayload>;
  #pending = new Map<string, CharacterAuthoringWorkerMeshPayload>();
  #bytes = 0;

  constructor(private readonly owner?: Object3D) {
    this.#ready = (owner && placedRibbons.get(owner)) ?? new Map();
  }

  read(key: string): CharacterAuthoringWorkerMeshPayload | undefined {
    const mesh = this.#ready.get(key);
    return mesh && copyRibbon(mesh);
  }

  retain(key: string, mesh: CharacterAuthoringWorkerMeshPayload): void {
    const bytes = key.length * 2 + mesh.positions.byteLength + mesh.normals.byteLength + mesh.uvs.byteLength + mesh.indices.byteLength;
    if (this.#pending.size >= RIBBON_CACHE_ENTRIES || this.#bytes + bytes > RIBBON_CACHE_BYTES) return;
    this.#pending.set(key, this.#ready.get(key) ?? copyRibbon(mesh));
    this.#bytes += bytes;
  }

  publish(): void {
    this.#ready = this.#pending;
    if (this.owner) placedRibbons.set(this.owner, this.#ready);
    this.#pending = new Map();
    this.#bytes = 0;
  }

  discard(): void {
    this.#pending.clear();
    this.#bytes = 0;
  }

  clear(): void {
    this.#ready = new Map();
    this.discard();
  }
}

interface GroomColorTarget {
  readonly mesh: Mesh;
  readonly material: StudioMToonMaterial;
  readonly outline: StudioMToonMaterial | undefined;
  readonly materialId: string;
  readonly anatomical: boolean;
}

function groomMaterialColors(materialId: string, anatomical: boolean, color: string, options: CharacterGroomRenderOptions) {
  const override = options.materialOverrides?.find(entry => entry.materialId === materialId);
  const inherited = anatomical && materialId === "material:hair" && !override?.baseColor ? options.originalHairMaterial : undefined;
  const requestedColor = override?.baseColor ?? inherited?.baseColor ?? color;
  const colorAlpha = /^#[0-9a-f]{8}$/iu.test(requestedColor) ? Number.parseInt(requestedColor.slice(7), 16) / 255 : 1;
  const opacity = (override?.opacity ?? 1) * colorAlpha;
  const baseColor = new Color(requestedColor.slice(0, 7));
  const shadeColor = override?.shadowColor
    ? new Color(override.shadowColor.slice(0, 7))
    : inherited ? baseColor.clone().multiplyScalar(0.86) : baseColor.clone().multiply(new Color("#c8d0e8")).multiplyScalar(0.66);
  const outlineColor = override?.outlineColor
    ? new Color(override.outlineColor.slice(0, 7))
    : shadeColor.clone().multiplyScalar(0.38).lerp(new Color("#14101a"), 0.52);
  const outlineWidth = override?.outlineWidth !== undefined
    ? Math.max(0, Math.min(0.05, override.outlineWidth))
    : 0.0014;
  const rimColor = inherited ? new Color(inherited.rimColor) : baseColor.clone().lerp(new Color("#fff7ee"), 0.62);
  return { baseColor, shadeColor, outlineColor, rimColor, opacity, outlineWidth };
}

async function buildGroup(
  document: CharacterGroomDocument,
  topologyRevision: string,
  color: string,
  execute: CharacterGroomTaskExecutor,
  signal: AbortSignal,
  options: CharacterGroomRenderOptions,
  ribbons: GroomRibbonCache,
): Promise<{ readonly group: Group; readonly result: CharacterGroomRuntimeResult; readonly colorTargets: GroomColorTarget[] }> {
  const valid = validateCharacterGroomDocument(document);
  const HairMaterial = options.materialType ?? StudioMToonMaterial;
  const group = new Group();
  group.name = "character-authoring-groom";
  group.userData.characterAuthoringDerivative = "groom";
  let guideCount = 0;
  let triangleCount = 0;
  let skippedGuideCount = 0;
  const notices = new Set<string>();
  const attachedGuideIds: string[] = [];
  const colorTargets: GroomColorTarget[] = [];
  let sources: Map<string, Mesh> | undefined;
  let started = performance.now();
  try {
    for (const source of valid.groups) {
      if (!source.visible) continue;
      for (const guide of source.guides) {
        let surfaceBinding: CharacterGroomSurfaceBinding | undefined;
        let renderGuide = guide;
        const hasAnchor = guide.points.some((point) => point.surfaceAnchor);
        if (hasAnchor) {
          const resolved = options.surface
            ? resolveCharacterGroomSurfaceBinding(guide, sources ??= characterSurfaceSourceMap(options.surface.scene),
              options.surface.modelKey, options.surface.scene)
            : { status: "unsupported" as const, reason: "표면을 확인할 모델 장면이 아직 준비되지 않았어요. 원본은 보존돼요." };
          if (resolved.status !== "ready") {
            skippedGuideCount += 1;
            notices.add(resolved.reason);
            continue;
          }
          surfaceBinding = resolved.binding;
          renderGuide = surfaceBinding.guide;
        } else if (guide.status !== "valid" || valid.topologyRevision !== topologyRevision || source.scalpRegionId !== "scalp:head-local"
          || (guide.coordinateSpace === "anatomical-head" && !options.anatomicalToRawHead)) {
          skippedGuideCount += 1;
          notices.add("머리 본 좌표 또는 토폴로지를 확인할 수 없어 표시를 보류했어요. 원본은 보존돼요.");
          continue;
        }
        if (signal.aborted) throw new DOMException("헤어 메시 생성을 취소했어요.", "AbortError");
        // 같은 ID의 제어점 수정도 구분한다. 두피는 매번 다시 평가하고 머리 축·재질은 아래에서 새로 입힌다.
        const key = JSON.stringify([valid.topologyRevision, topologyRevision, options.surface?.modelKey, renderGuide, source.profile]);
        const boundMorph = surfaceBinding && JSON.stringify(surfaceBinding.source.morphTargetInfluences ?? []);
        const cached = ribbons.read(key);
        // 재개방 시 캐시된 가닥을 모두 한 프레임에 올리면 큰 헤어 묶음이 입력을 막을 수 있다.
        if (cached && performance.now() - started >= 8) {
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          started = performance.now();
        }
        const payload = cached ?? await execute({ kind: "build-groom-ribbon", guide: renderGuide, profile: source.profile }, {
          signal, allowMainThreadFallback: false, reuseGroomWorker: true,
        });
        if (!cached) started = performance.now();
        if (signal.aborted) throw new DOMException("헤어 메시 생성을 취소했어요.", "AbortError");
        if (surfaceBinding && options.surface
          && (options.surface.scene.getObjectById(surfaceBinding.source.id) !== surfaceBinding.source
            || characterSurfaceTopologyRevision(options.surface.modelKey, surfaceBinding.source, options.surface.scene) !== surfaceBinding.root.topologyRevision)) {
          skippedGuideCount += 1;
          notices.add("헤어를 생성하는 동안 두피 토폴로지가 바뀌어 표시를 보류했어요. 원본은 보존돼요.");
          continue;
        }
        if (payload.kind !== "mesh") throw new Error("헤어 Worker가 메시를 반환하지 않았어요.");
        ribbons.retain(key, payload);
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(new Float32Array(payload.positions), 3));
        geometry.setAttribute("normal", new BufferAttribute(new Float32Array(payload.normals), 3));
        geometry.setAttribute("uv", new BufferAttribute(new Float32Array(payload.uvs), 2));
        geometry.setIndex(new BufferAttribute(new Uint32Array(payload.indices), 1));
        const anatomical = !surfaceBinding && guide.coordinateSpace === "anatomical-head";
        crownGroomRibbonNormals(geometry);
        // 중심선과 함께 리본 폭·법선까지 실제 머리 본의 축으로 변환한다.
        if (anatomical && options.anatomicalToRawHead) {
          geometry.applyMatrix4(options.anatomicalToRawHead);
        }
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        const { baseColor, shadeColor, outlineColor, rimColor, opacity, outlineWidth } =
          groomMaterialColors(source.materialId, anatomical, color, options);
        const wireframe = source.profile.lineOnly || !source.profile.fill;
        const material = new HairMaterial({
          color: baseColor,
          shadeColorFactor: shadeColor,
          shadingToonyFactor: 0.86,
          shadingShiftFactor: -0.08,
          giEqualizationFactor: 0.88,
          parametricRimColorFactor: rimColor,
          rimLightingMixFactor: 0.42,
          parametricRimFresnelPowerFactor: 4.5,
          parametricRimLiftFactor: 0.08,
          outlineWidthMode: outlineWidth > 0 ? "worldCoordinates" : "none",
          outlineWidthFactor: outlineWidth,
          outlineColorFactor: outlineColor,
          outlineLightingMixFactor: 0.55,
          opacity,
          transparent: opacity < 1,
          depthWrite: opacity >= 1,
          side: DoubleSide,
          wireframe,
        });
        // 기존 호스트 mask 분류는 이름을, 새 component capture는 명시적 역할을 읽는다.
        material.name = `Hair Groom ${source.materialId}`;
        material.userData.toonstudioComponent = "hair";
        material.userData.characterMaterialId = source.materialId;
        const mesh = surfaceBinding?.source instanceof SkinnedMesh ? new SkinnedMesh(geometry, material) : new Mesh(geometry, material);
        mesh.userData.toonstudioComponent = "hair";
        mesh.userData.characterMaterialId = source.materialId;
        if (surfaceBinding && options.surface) {
          attachSurfaceGroom(mesh, group, surfaceBinding, options.surface, boundMorph, () => options.onSurfaceInvalidated?.(guide.guideId, "두피 메시 또는 토폴로지가 변경되어 표시를 중지했어요. 원본은 보존되며 표면 다시 확인으로 복원할 수 있어요."));
          attachedGuideIds.push(guide.guideId);
        }
        let outlineMaterial: Material | undefined;
        if (!wireframe && opacity >= 0.99 && outlineWidth > 0) {
          outlineMaterial = new HairMaterial({
            color: new Color(0xffffff),
            isOutline: true,
            side: BackSide,
            transparent: false,
            depthWrite: true,
            outlineWidthMode: "worldCoordinates",
            outlineWidthFactor: outlineWidth,
            outlineColorFactor: outlineColor.clone(),
            outlineLightingMixFactor: 0.55,
            shadeColorFactor: shadeColor.clone(),
            shadingToonyFactor: 0.86,
            shadingShiftFactor: -0.08,
            giEqualizationFactor: 0.88,
          });
          outlineMaterial.name = `Hair Groom Outline ${source.materialId}`;
          outlineMaterial.userData.toonstudioComponent = "hair";
          const outlineMesh = mesh instanceof SkinnedMesh
            ? new SkinnedMesh(geometry, outlineMaterial)
            : new Mesh(geometry, outlineMaterial);
          if (mesh instanceof SkinnedMesh && outlineMesh instanceof SkinnedMesh) {
            outlineMesh.bindMode = mesh.bindMode;
            outlineMesh.bind(mesh.skeleton, mesh.bindMatrix);
            outlineMesh.bindMatrixInverse.copy(mesh.bindMatrixInverse);
            outlineMesh.frustumCulled = false;
          }
          outlineMesh.name = `character-hair-groom-outline:${guide.guideId}`;
          outlineMesh.userData.characterAuthoringDerivative = "groom";
          outlineMesh.userData.studioVrmCustomPartOutline = true;
          outlineMesh.userData.toonstudioComponent = "hair";
          outlineMesh.raycast = () => undefined;
          outlineMesh.castShadow = false;
          outlineMesh.receiveShadow = false;
          mesh.add(outlineMesh);
        }
        // 표면에 붙인 가닥은 색이 바뀔 때도 두피·스키닝을 다시 검증한다.
        if (!surfaceBinding && material instanceof StudioMToonMaterial
          && (!outlineMaterial || outlineMaterial instanceof StudioMToonMaterial)) {
          colorTargets.push({ mesh, material, outline: outlineMaterial, materialId: source.materialId, anatomical });
        }
        mesh.name = `character-hair-groom:${guide.guideId}`;
        mesh.userData.characterAuthoringDerivative = "groom";
        mesh.raycast = () => undefined;
        mesh.userData.characterGroomGuideId = guide.guideId;
        mesh.userData.characterGroomGroupId = source.groupId;
        mesh.userData.characterGroomMaterialId = source.materialId;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        guideCount += 1;
        triangleCount += payload.triangleCount;
      }
    }
    return { group, colorTargets, result: { status: "ready", guideCount, triangleCount, skippedGuideCount, notices: [...notices], attachedGuideIds } };
  } catch (error) {
    disposeCharacterGroomGroup(group);
    throw error;
  }
}

/** 두피의 root 스킨 가중치를 가닥에 적용하고 morph 변경 때만 파생 좌표를 갱신한다. */
function attachSurfaceGroom(mesh: Mesh, group: Group, binding: CharacterGroomSurfaceBinding, context: CharacterGroomSurfaceContext,
  boundMorph: string | undefined, onInvalidated: () => void): void {
  const { source, root } = binding;
  const position = mesh.geometry.getAttribute("position");
  const normal = mesh.geometry.getAttribute("normal");
  const basePositions = Float32Array.from(position.array);
  const baseNormals = Float32Array.from(normal.array);
  if (source instanceof SkinnedMesh && mesh instanceof SkinnedMesh) {
    const indices = new Uint16Array(position.count * 4);
    const weights = new Float32Array(position.count * 4);
    for (let index = 0; index < position.count; index += 1) {
      indices.set(root.skinIndices, index * 4);
      weights.set(root.skinWeights, index * 4);
    }
    mesh.geometry.setAttribute("skinIndex", new Uint16BufferAttribute(indices, 4));
    mesh.geometry.setAttribute("skinWeight", new BufferAttribute(weights, 4));
    mesh.bindMode = source.bindMode;
    mesh.bind(source.skeleton, source.bindMatrix.clone());
    mesh.bindMatrixInverse.copy(source.bindMatrixInverse);
  }
  // Worker가 계산하는 사이 표정이 달라졌다면 첫 프레임에 새 두피 좌표로 맞춘다.
  let morphKey = boundMorph;
  const initialTopology = root.topologyRevision;
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  const updateMatrixWorld = mesh.updateMatrixWorld.bind(mesh);
  let invalidated = false;
  const invalidateSurface = () => {
    mesh.visible = false;
    if (!invalidated) { invalidated = true; onInvalidated(); }
  };
  mesh.updateMatrixWorld = (force) => {
    if (invalidated) return;
    source.updateWorldMatrix(true, false);
    // 토폴로지가 바뀌면 다른 삼각형에 부착하지 않는다. 원본 메시 복원은 다음 재생에서 확인한다.
    if (context.scene.getObjectById(source.id) !== source
      || characterSurfaceTopologyRevision(context.modelKey, source, context.scene) !== initialTopology) {
      invalidateSurface();
      return;
    }
    const nextMorphKey = JSON.stringify(source.morphTargetInfluences ?? []);
    if (nextMorphKey !== morphKey) {
      const current = binding.evaluate();
      if (!current) { invalidateSurface(); return; }
      const rotation = new Quaternion().setFromUnitVectors(new Vector3(...root.localNormal), new Vector3(...current.localNormal));
      const vertex = new Vector3();
      const initialRoot = new Vector3(...root.position);
      const currentRoot = new Vector3(...current.position);
      for (let index = 0; index < position.count; index += 1) {
        vertex.fromArray(basePositions, index * 3).sub(initialRoot).applyQuaternion(rotation).add(currentRoot);
        position.setXYZ(index, vertex.x, vertex.y, vertex.z);
        vertex.fromArray(baseNormals, index * 3).applyQuaternion(rotation);
        normal.setXYZ(index, vertex.x, vertex.y, vertex.z);
      }
      position.needsUpdate = normal.needsUpdate = true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
      morphKey = nextMorphKey;
    }
    mesh.matrix.copy(group.matrixWorld).invert().multiply(source.matrixWorld);
    mesh.matrixWorldNeedsUpdate = true;
    updateMatrixWorld(force);
  };
}

/** 원본 가이드의 파생 메시만 교체하고 늦은 Worker 결과는 장면에 게시하지 않는다. */
export class CharacterGroomThreeRuntime {
  readonly #ribbons: GroomRibbonCache;
  #generation = 0;
  #abort: AbortController | null = null;
  #published: Awaited<ReturnType<typeof buildGroup>> | null = null;
  #headMatrix: Matrix4 | undefined;
  #disposed = false;

  constructor(
    readonly parent: Object3D,
    readonly invalidate: () => void,
    readonly execute: CharacterGroomTaskExecutor = executeCharacterAuthoringTaskInBrowser,
    placedActor?: Object3D,
  ) {
    this.#ribbons = new GroomRibbonCache(placedActor);
  }

  async update(document: CharacterGroomDocument, topologyRevision: string, color = "#32251f", options: CharacterGroomRenderOptions = {}): Promise<CharacterGroomRuntimeResult> {
    if (this.#disposed) throw new Error("종료된 헤어 런타임이에요.");
    this.cancelPending();
    const generation = ++this.#generation;
    const abort = new AbortController();
    this.#abort = abort;
    try {
      const built = await buildGroup(document, topologyRevision, color, this.execute, abort.signal, options, this.#ribbons);
      if (this.#disposed || generation !== this.#generation || abort.signal.aborted) {
        disposeCharacterGroomGroup(built.group);
        return { ...built.result, status: "stale" };
      }
      if (this.#published) disposeCharacterGroomGroup(this.#published.group);
      this.#published = built;
      this.#headMatrix = options.anatomicalToRawHead?.clone();
      this.parent.add(built.group);
      this.#ribbons.publish();
      this.invalidate();
      return built.result;
    } catch (error) {
      if (this.#disposed || generation !== this.#generation || abort.signal.aborted) {
        return { status: "stale", guideCount: 0, triangleCount: 0, skippedGuideCount: 0 };
      }
      this.#ribbons.discard();
      throw error;
    } finally {
      // 정상 완료 시에도 마지막 가닥에서 대기 중인 전용 Worker를 종료한다.
      abort.abort();
      if (this.#abort === abort) this.#abort = null;
    }
  }

  /** 새 머리 좌표 계산이 실패하더라도 이전 요청이 뒤늦게 장면을 바꾸지 않게 한다. */
  cancelPending(): void {
    this.#abort?.abort();
    this.#abort = null;
    this.#ribbons.discard();
  }

  /** 편집기의 같은 가이드 세대에서만 호출한다. 일부만 염색하지 않도록 전체를 먼저 확인한다. */
  recolor(color: string, options: Pick<CharacterGroomRenderOptions, "anatomicalToRawHead" | "originalHairMaterial" | "materialOverrides">): boolean {
    const built = this.#published;
    if (this.#disposed || this.#abort || !built || built.group.parent !== this.parent || built.result.skippedGuideCount
      || built.colorTargets.length !== built.result.guideCount || built.group.children.length !== built.result.guideCount
      || (this.#headMatrix ? !options.anatomicalToRawHead?.equals(this.#headMatrix) : options.anatomicalToRawHead)) return false;
    // 같은 묶음은 재질을 따로 소유하되 색 계산만 공유한다.
    const palette = new Map<string, ReturnType<typeof groomMaterialColors>>();
    for (const { mesh, material, outline, materialId, anatomical } of built.colorTargets) {
      const key = (anatomical ? "head:" : "raw:") + materialId;
      const paint = palette.get(key) ?? groomMaterialColors(materialId, anatomical, color, options);
      if (mesh.parent !== built.group || mesh.material !== material
        || (outline && (!(mesh.children[0] instanceof Mesh) || mesh.children[0].material !== outline))
        || paint.opacity !== material.opacity || paint.outlineWidth !== material.outlineWidthFactor) return false;
      palette.set(key, paint);
    }
    for (const { material, outline, materialId, anatomical } of built.colorTargets) {
      const paint = palette.get((anatomical ? "head:" : "raw:") + materialId);
      if (!paint) continue;
      material.color.copy(paint.baseColor);
      material.shadeColorFactor.copy(paint.shadeColor);
      material.parametricRimColorFactor.copy(paint.rimColor);
      material.outlineColorFactor.copy(paint.outlineColor);
      outline?.shadeColorFactor.copy(paint.shadeColor);
      outline?.outlineColorFactor.copy(paint.outlineColor);
    }
    this.invalidate();
    return true;
  }

  clear(): void {
    this.#generation += 1;
    this.cancelPending();
    this.#ribbons.clear();
    if (this.#published) disposeCharacterGroomGroup(this.#published.group);
    this.#published = null;
    this.#headMatrix = undefined;
    this.invalidate();
  }

  dispose(): void {
    this.#disposed = true;
    this.clear();
  }
}
