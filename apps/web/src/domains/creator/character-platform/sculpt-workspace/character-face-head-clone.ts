/**
 * 얼굴 파츠 카드(G11)의 격리된 머리 복제본 — 라이브 VRM 은 읽기만 하고 머리 메시만 따로 만든다.
 *
 * 고르는 메시: 라이브 장면의 사람이 만든 스킨 메시(포지 헤어 · 생성 의상 · 소품 제외) 가운데 머리 본 아래 본이 지배하는
 * 피부 정점이 있는 것(얼굴 · 흰자 · 홍채 · 눈썹 · 속눈썹 · 입 · 귀, 몸 메시의 목 윗부분). 원본 헤어는 두상 실측과 같은
 * 헤어 재질 분류(`getStudioVrmHeadSkinVertices`)로 빼고, 섞인 헤어 재질 칸은 감춘다. 헤어는 모든 얼굴 카드에서 뺀다 —
 * 앞머리 · 옆머리가 눈 · 귀 · 턱선을 가리지 않고, 헤어를 바꿀 때 복제본을 다시 만들지 않게.
 *
 * 격리: 노드 · 본은 새 객체(로컬 TRS 만 복사), 메시는 원본 정점 배열을 같이 쓰는 새 지오메트리 껍데기 · 새 재질 복제 ·
 * 새 모프 영향도 배열 · 새 스켈레톤을 받는다. 그래서 복제본에 조형 · 배율 · 틴트를 걸어도 라이브 메시의 영향도 · 재질 ·
 * 본은 그대로다. 라이브에 적응형 조형이 걸려 있으면 조형 전 원본 지오메트리를 쓴다.
 *
 * 기준 상태: 사람형 본은 쉬는 자세(raw 회전 = rest, 정규화 본 = 항등)로, 라이브 얼굴형 배율은 얼굴 컨트롤러 스냅숏으로
 * 되돌리고, 표정 · 시맨틱 모프에 묶인 모프 영향도는 0 에서 시작한다. 그래서 카드는 자세 · 시선 · 표정 · 미리보기와
 * 상관없이 같은 조건에서 그려진다.
 */
import { VRMExpression, VRMExpressionManager, VRMExpressionMorphTargetBind, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import * as THREE from "three";

import { isCharacterEyeHighlightOverlay } from "../runtime/character-eye-highlight-surfaces";
import { resolveStudioVrmAdaptiveFaceSourceGeometry } from "../../vrm/studio-vrm-adaptive-face-deformer";
import {
  createStudioVrmAvatarForgeFaceController,
  deriveStudioVrmRawHeadFaceScale,
  type StudioVrmAvatarForgeFaceController,
  type StudioVrmAvatarForgeFaceScale,
} from "../../vrm/studio-vrm-avatar-forge-face-controller";
import { classifyMeshName } from "../../vrm/studio-vrm-costume";
import { measureStudioVrmHeadFit, type StudioVrmHeadMeasureTarget } from "../../vrm/studio-vrm-head-measure";
import { getStudioVrmHeadSkinVertices } from "../../vrm/studio-vrm-head-skin-vertices";
import { applyStudioVrmSemanticFaceMorphs, inspectStudioVrmSemanticFaceMorphProfile } from "../../vrm/studio-vrm-semantic-face-morph";

import { deriveCharacterFaceLandmarks, type CharacterFaceEyeBox, type CharacterFaceLandmarks } from "./character-face-thumbnail-crop";
import { cloneCharacterFaceMaterial, isCharacterFaceNodeMaterial } from "./character-face-head-materials";
import { applyCharacterIrisTint } from "./character-sculpt-iris-tint";

import type { CharacterFaceRenderState } from "./character-face-render-plan";
import type { CharacterFaceControllerReader } from "./character-face-render-source";
import type { AvatarForgeFaceParams } from "../../vrm/studio-vrm-avatar-forge";

/** 머리 본 아래 본이 지배하는 피부 정점이 이만큼은 있어야 머리 메시로 본다(목 경계의 흩어진 정점 무시). */
const HEAD_MIN_VERTICES = 8;
/** 포지 생성 오브젝트 표시(`StudioVrmAvatarForge.tsx` 의 `AVATAR_FORGE_MARKER`)와 생성 의상 영수증. */
const FORGE_MARKER = "toonSpectrumAvatarForge";
const GARMENT_RECEIPT = "studioVrmSkinnedGarmentReceipt";
const BOUNDS_PROXY_NAME = "card-thumbnail-bounds-proxy";

interface MorphSlot {
  readonly mesh: THREE.Mesh;
  readonly index: number;
}

export interface CharacterFaceHeadClone {
  /** 복제한 `vrm.scene`. 렌더 장면에 붙여 쓴다. */
  readonly root: THREE.Object3D;
  /** 얼굴 런타임 함수(시맨틱 모프 · 적응형 조형 · 두상 실측 · 홍채 틴트)가 받는 복제본 창. */
  readonly target: StudioVrmHeadMeasureTarget;
  readonly rawHead: THREE.Object3D;
  readonly normalizedHead: THREE.Object3D;
  readonly faceController: StudioVrmAvatarForgeFaceController;
  readonly landmarks: CharacterFaceLandmarks;
  /** 복제 메시와 그 라이브 원본(재질 스타일 비교 · 다시 복제용). */
  readonly meshPairs: ReadonlyMap<THREE.SkinnedMesh, THREE.SkinnedMesh>;
  readonly expressionManager: VRMExpressionManager;
  /** 머리 모프를 직접 움직이는 표정만 카드로 지원한다. */
  readonly expressions: ReadonlyMap<string, VRMExpression>;
  /** 렌더마다 0 으로 돌리는 모델 고유 시맨틱 셰이프키 칸. */
  readonly resetSlots: readonly MorphSlot[];
  /** 정점 수(측정 보고용). */
  readonly vertexCount: number;
  /** 라이브 재질을 다시 복제한다(아트 스타일이 바뀐 뒤). */
  refreshMaterials(): void;
  dispose(): void;
}

export type CharacterFaceHeadCloneBuild =
  | { readonly status: "ready"; readonly clone: CharacterFaceHeadClone }
  | { readonly status: "unsupported"; readonly reason: string };

export const CHARACTER_FACE_CLONE_NO_HEAD = "머리 본이 없는 모델이라 얼굴 카드를 도해로 보여 줘요.";
export const CHARACTER_FACE_CLONE_NO_MESH = "머리 본에 붙은 얼굴 메시를 찾지 못해 얼굴 카드를 도해로 보여 줘요.";
const CHARACTER_FACE_CLONE_NODE_MATERIAL = "이 모델의 얼굴 재질은 카드 렌더러가 그릴 수 없어 도해로 보여 줘요.";

function materialList(material: THREE.Material | THREE.Material[]): THREE.Material[] {
  return Array.isArray(material) ? material : [material];
}

function isGenerated(object: THREE.Object3D): boolean {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    const data = current.userData as Record<string, unknown> | undefined;
    if (data?.[FORGE_MARKER] === true || data?.[GARMENT_RECEIPT]) return true;
  }
  return false;
}

/** 표면(헤어가 아닌 그리기 범위) 정점 가운데 최대 가중치 본이 머리 본 아래에 있는 정점 수. */
function headDominatedCount(mesh: THREE.SkinnedMesh, headSubtree: ReadonlySet<THREE.Object3D>): number {
  const surface = getStudioVrmHeadSkinVertices(mesh);
  if (surface.count === 0) return 0;
  const geometry = resolveStudioVrmAdaptiveFaceSourceGeometry(mesh.geometry);
  const skinIndex = geometry.getAttribute("skinIndex");
  const skinWeight = geometry.getAttribute("skinWeight");
  if (!skinIndex || !skinWeight) return 0;
  const bones = mesh.skeleton.bones;
  let count = 0;
  for (let item = 0; item < surface.count; item += 1) {
    const vertex = surface.indices?.[item] ?? item;
    let best = -1;
    let bestWeight = 0;
    for (let component = 0; component < 4; component += 1) {
      const weight = skinWeight.getComponent(vertex, component);
      if (weight > bestWeight) {
        bestWeight = weight;
        best = skinIndex.getComponent(vertex, component);
      }
    }
    const bone = bones[best];
    if (bone && headSubtree.has(bone)) count += 1;
  }
  return count;
}

/** 원본 정점 배열 · 인덱스를 같이 쓰는 새 지오메트리. 경계 상자 계산 · 조형 교체가 라이브 지오메트리에 닿지 않는다. */
function shellGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const shell = new THREE.BufferGeometry();
  shell.name = source.name;
  shell.setIndex(source.index);
  for (const [name, attribute] of Object.entries(source.attributes)) shell.setAttribute(name, attribute);
  const { position, normal, color } = source.morphAttributes;
  if (position) shell.morphAttributes.position = position.slice();
  if (normal) shell.morphAttributes.normal = normal.slice();
  if (color) shell.morphAttributes.color = color.slice();
  shell.morphTargetsRelative = source.morphTargetsRelative;
  for (const group of source.groups) shell.addGroup(group.start, group.count, group.materialIndex);
  shell.setDrawRange(source.drawRange.start, source.drawRange.count);
  shell.userData = { ...source.userData };
  return shell;
}

function syncGroups(shell: THREE.BufferGeometry, source: THREE.BufferGeometry): void {
  shell.clearGroups();
  for (const group of source.groups) shell.addGroup(group.start, group.count, group.materialIndex);
}

/**
 * 라이브가 쓰는 장면 높이(적응형 조형의 대체 눈 위치 · 단위가 읽는 값). 라이브에 이미 캐시된 경계 상자만 읽고 새로
 * 계산하지 않는다 — 라이브 메시에 아무것도 쓰지 않기 위해서다.
 */
function liveSceneHeight(vrm: VRM): number | null {
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  vrm.scene.traverse((object) => {
    const mesh = object as THREE.Mesh & { boundingBox?: THREE.Box3 | null };
    if (!mesh.isMesh) return;
    const local = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? mesh.boundingBox ?? null : mesh.geometry?.boundingBox ?? null;
    if (!local || local.isEmpty()) return;
    box.union(part.copy(local).applyMatrix4(mesh.matrixWorld));
  });
  const height = box.max.y - box.min.y;
  return box.isEmpty() || !Number.isFinite(height) || height <= 0 ? null : height;
}

function readLiveFaceScale(reader: CharacterFaceControllerReader | null): StudioVrmAvatarForgeFaceScale | null {
  const snapshot = reader?.getSnapshot();
  const scale = snapshot?.status === "applied" ? snapshot.scale : null;
  return scale && scale.length === 3 && scale.every((value) => Number.isFinite(value) && value > 0)
    ? [scale[0], scale[1], scale[2]]
    : null;
}

/** SDK의 manager.clone()은 라이브 표정과 바인드를 공유하므로 복제 메시만 가리키도록 새로 만든다. */
function cloneHeadExpressions(source: VRM["expressionManager"], meshPairs: CharacterFaceHeadClone["meshPairs"]) {
  const expressionManager = new VRMExpressionManager();
  const expressions = new Map<string, VRMExpression>();
  if (!source) return { expressionManager, expressions };

  expressionManager.blinkExpressionNames = [...source.blinkExpressionNames];
  expressionManager.mouthExpressionNames = [...source.mouthExpressionNames];
  expressionManager.lookAtExpressionNames = [...source.lookAtExpressionNames];
  const bySource = new Map<THREE.Mesh, THREE.Mesh>();
  for (const [mesh, live] of meshPairs) bySource.set(live, mesh);
  for (const live of source.expressions) {
    const expression = new VRMExpression(live.expressionName);
    expression.isBinary = live.isBinary;
    expression.overrideBlink = live.overrideBlink;
    expression.overrideMouth = live.overrideMouth;
    expression.overrideLookAt = live.overrideLookAt;
    for (const bind of live.binds) {
      if (!(bind instanceof VRMExpressionMorphTargetBind)) continue;
      const { index, weight } = bind;
      const primitives = bind.primitives.map((mesh) => bySource.get(mesh))
        .filter((mesh): mesh is THREE.Mesh => mesh?.morphTargetInfluences?.[index] !== undefined);
      if (primitives.length) expression.addBind(new VRMExpressionMorphTargetBind({ primitives, index, weight }));
    }
    // 직접 움직일 모프가 없는 표정도 깜박임 · 입 · 시선을 억제할 수 있다.
    expressionManager.registerExpression(expression);
    if (expression.binds.length) expressions.set(expression.expressionName, expression);
  }
  expressionManager.update();
  return { expressionManager, expressions };
}

function eyeRegionBox(meshes: readonly THREE.SkinnedMesh[], head: THREE.Object3D): CharacterFaceEyeBox | null {
  const toHead = head.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  const box = new THREE.Box3();
  for (const mesh of meshes) {
    const eye = materialList(mesh.material).some((material) => classifyMeshName(material.name).protected === "eye");
    if (!eye || !mesh.visible) continue;
    const index = mesh.geometry.getIndex();
    const count = index?.count ?? mesh.geometry.getAttribute("position").count;
    const toHeadFromMesh = new THREE.Matrix4().multiplyMatrices(toHead, mesh.matrixWorld);
    for (let item = 0; item < count; item += 1) {
      mesh.getVertexPosition(index ? index.getX(item) : item, point).applyMatrix4(toHeadFromMesh);
      if (Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)) box.expandByPoint(point);
    }
  }
  return box.isEmpty() ? null : { min: box.min.toArray(), max: box.max.toArray() };
}

/**
 * 라이브 VRM 에서 격리된 머리 복제본을 만든다. 머리 본 · 얼굴 메시가 없거나 그릴 수 없는 재질이면 이유와 함께
 * unsupported 를 돌려준다(카드는 도해 유지).
 */
export function buildCharacterFaceHeadClone(vrm: VRM, faceController: CharacterFaceControllerReader | null): CharacterFaceHeadCloneBuild {
  const humanoid = vrm.humanoid;
  const liveRawHead = humanoid?.getRawBoneNode("head") ?? null;
  const liveNormalizedHead = humanoid?.getNormalizedBoneNode("head") ?? null;
  if (!humanoid || !liveRawHead || !liveNormalizedHead) return { status: "unsupported", reason: CHARACTER_FACE_CLONE_NO_HEAD };

  const headSubtree = new Set<THREE.Object3D>();
  liveRawHead.traverse((node) => headSubtree.add(node));
  const kept: THREE.SkinnedMesh[] = [];
  let nodeMaterial = false;
  vrm.scene.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.skeleton || isGenerated(mesh) || isCharacterEyeHighlightOverlay(mesh)) return;
    if (!(mesh.skeleton.bones as readonly THREE.Object3D[]).includes(liveRawHead)) return;
    if (headDominatedCount(mesh, headSubtree) < HEAD_MIN_VERTICES) return;
    if (materialList(mesh.material).some(isCharacterFaceNodeMaterial)) nodeMaterial = true;
    kept.push(mesh);
  });
  if (nodeMaterial) return { status: "unsupported", reason: CHARACTER_FACE_CLONE_NODE_MATERIAL };
  if (kept.length === 0) return { status: "unsupported", reason: CHARACTER_FACE_CLONE_NO_MESH };

  // 복제할 노드: 고른 메시 · 그 스켈레톤의 본 · 사람형 본(raw · 정규화)과 그 조상(장면 루트까지).
  const needed = new Set<THREE.Object3D>();
  const mark = (node: THREE.Object3D | null | undefined) => {
    for (let current = node ?? null; current && !needed.has(current); current = current.parent) {
      needed.add(current);
      if (current === vrm.scene) break;
    }
  };
  for (const mesh of kept) {
    mark(mesh);
    mesh.skeleton.bones.forEach(mark);
  }
  for (const bone of Object.values(humanoid.rawHumanBones)) mark(bone?.node);
  for (const bone of Object.values(humanoid.normalizedHumanBones)) mark(bone?.node);

  const keptSet = new Set<THREE.Object3D>(kept);
  const lookup = new Map<THREE.Object3D, THREE.Object3D>();
  const materialClones = new Map<THREE.Material, THREE.Material>();
  const materialFor = (live: THREE.Material): THREE.Material => {
    const existing = materialClones.get(live);
    if (existing) return existing;
    const created = cloneCharacterFaceMaterial(live);
    materialClones.set(live, created);
    return created;
  };
  const meshPairs = new Map<THREE.SkinnedMesh, THREE.SkinnedMesh>();
  const cloneNode = (live: THREE.Object3D): THREE.Object3D => {
    let node: THREE.Object3D;
    if (keptSet.has(live)) {
      const source = live as THREE.SkinnedMesh;
      const geometry = shellGeometry(resolveStudioVrmAdaptiveFaceSourceGeometry(source.geometry));
      const materials = materialList(source.material).map(materialFor);
      const mesh = new THREE.SkinnedMesh(geometry, Array.isArray(source.material) ? materials : materials[0]);
      mesh.bindMode = source.bindMode;
      if (source.morphTargetDictionary) mesh.morphTargetDictionary = { ...source.morphTargetDictionary };
      if (source.morphTargetInfluences) mesh.morphTargetInfluences = source.morphTargetInfluences.slice();
      mesh.frustumCulled = false;
      mesh.renderOrder = source.renderOrder;
      meshPairs.set(mesh, source);
      node = mesh;
    } else {
      node = (live as THREE.Bone).isBone ? new THREE.Bone() : new THREE.Object3D();
    }
    node.name = live.name;
    node.position.copy(live.position);
    node.quaternion.copy(live.quaternion);
    node.scale.copy(live.scale);
    node.matrixAutoUpdate = live.matrixAutoUpdate;
    if (!live.matrixAutoUpdate) node.matrix.copy(live.matrix);
    node.visible = live.visible;
    lookup.set(live, node);
    for (const child of live.children) if (needed.has(child)) node.add(cloneNode(child));
    return node;
  };
  const root = cloneNode(vrm.scene);
  root.visible = true;

  const skeletons = new Map<THREE.Skeleton, THREE.Skeleton | null>();
  for (const [mesh, source] of [...meshPairs]) {
    let skeleton = skeletons.get(source.skeleton);
    if (skeleton === undefined) {
      const bones = source.skeleton.bones.map((bone) => lookup.get(bone));
      skeleton = bones.every((bone): bone is THREE.Bone => Boolean((bone as THREE.Bone | undefined)?.isBone))
        ? new THREE.Skeleton(bones, source.skeleton.boneInverses.map((inverse) => inverse.clone()))
        : null;
      skeletons.set(source.skeleton, skeleton);
    }
    if (!skeleton) {
      // 장면 밖 본에 묶인 메시는 같은 자세로 재현할 수 없어 뺀다.
      mesh.removeFromParent();
      mesh.geometry.dispose();
      meshPairs.delete(mesh);
      continue;
    }
    mesh.bind(skeleton, source.bindMatrix.clone());
  }
  const rawHead = lookup.get(liveRawHead);
  const normalizedHead = lookup.get(liveNormalizedHead);
  if (meshPairs.size === 0 || !rawHead || !normalizedHead) {
    for (const material of materialClones.values()) material.dispose();
    for (const mesh of meshPairs.keys()) mesh.geometry.dispose();
    return { status: "unsupported", reason: meshPairs.size === 0 ? CHARACTER_FACE_CLONE_NO_MESH : CHARACTER_FACE_CLONE_NO_HEAD };
  }

  // 쉬는 자세: raw 사람형 본은 rest 회전, 정규화 본은 항등. 위치 · 배율(체형 리그)은 라이브 그대로 둔다.
  const rawRest = humanoid.rawRestPose;
  for (const [name, bone] of Object.entries(humanoid.rawHumanBones)) {
    const node = bone?.node ? lookup.get(bone.node) : undefined;
    const rotation = rawRest[name as VRMHumanBoneName]?.rotation;
    if (node && rotation) node.quaternion.fromArray(rotation);
  }
  for (const bone of Object.values(humanoid.normalizedHumanBones)) {
    const node = bone?.node ? lookup.get(bone.node) : undefined;
    node?.quaternion.identity();
  }
  root.updateMatrixWorld(true);

  // 라이브에 걸린 얼굴형 배율을 되돌려 복제본은 배율 1 에서 시작한다(얼굴형은 렌더마다 같은 컨트롤러로 다시 건다).
  const liveScale = readLiveFaceScale(faceController);
  if (liveScale) {
    for (const node of new Set([rawHead, normalizedHead])) {
      const local = node === rawHead && node !== normalizedHead
        ? deriveStudioVrmRawHeadFaceScale(rawHead, normalizedHead, liveScale)
        : liveScale;
      node.scale.set(node.scale.x / local[0], node.scale.y / local[1], node.scale.z / local[2]);
    }
    root.updateMatrixWorld(true);
  }

  // 적응형 조형의 대체 단위는 장면 높이를 읽는다. 빠진 몸 · 헤어 대신 보이지 않는 높이 표식으로 라이브 높이를 맞춘다.
  const height = liveSceneHeight(vrm);
  let proxy: THREE.Mesh | null = null;
  if (height) {
    const scaleY = Math.abs(root.getWorldScale(new THREE.Vector3()).y) || 1;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, height / scaleY, 0], 3));
    proxy = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ visible: false }));
    proxy.name = BOUNDS_PROXY_NAME;
    proxy.visible = false;
    root.add(proxy);
    root.updateMatrixWorld(true);
  }

  const target: StudioVrmHeadMeasureTarget = {
    scene: root,
    humanoid: {
      getRawBoneNode: (name) => {
        const live = humanoid.getRawBoneNode(name);
        return live ? lookup.get(live) ?? null : null;
      },
      getNormalizedBoneNode: (name) => {
        const live = humanoid.getNormalizedBoneNode(name);
        return live ? lookup.get(live) ?? null : null;
      },
    },
    lookAt: vrm.lookAt ? { faceFront: vrm.lookAt.faceFront } : null,
    meta: vrm.meta ? { metaVersion: vrm.meta.metaVersion } : null,
  };

  // 표정에 묶인 모프 칸(복제 메시로 옮김)과 모델 고유 시맨틱 셰이프키 칸은 렌더마다 0 에서 시작한다.
  const { expressionManager, expressions } = cloneHeadExpressions(vrm.expressionManager, meshPairs);
  const resetSlots: MorphSlot[] = [];
  const nativeTargets = new Set(inspectStudioVrmSemanticFaceMorphProfile(target).controls
    .flatMap((control) => (control.provider === "native-morph" ? control.targetNames : [])));
  for (const mesh of meshPairs.keys()) {
    for (const [name, index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
      if (nativeTargets.has(name)) resetSlots.push({ mesh, index });
    }
  }
  for (const slot of resetSlots) {
    if (slot.mesh.morphTargetInfluences) slot.mesh.morphTargetInfluences[slot.index] = 0;
  }

  const meshes = [...meshPairs.keys()];
  const measurement = measureStudioVrmHeadFit(target, normalizedHead);
  const landmarks = deriveCharacterFaceLandmarks(measurement.fit, measurement.profile, eyeRegionBox(meshes, normalizedHead));
  const controller = createStudioVrmAvatarForgeFaceController();
  const vertexCount = meshes.reduce((sum, mesh) => sum + mesh.geometry.getAttribute("position").count, 0);

  return {
    status: "ready",
    clone: {
      root,
      target,
      rawHead,
      normalizedHead,
      faceController: controller,
      landmarks,
      meshPairs,
      expressionManager,
      expressions,
      resetSlots,
      vertexCount,
      refreshMaterials() {
        const fresh = new Map<THREE.Material, THREE.Material>();
        for (const [mesh, source] of meshPairs) {
          const next = materialList(source.material).map((live) => {
            const existing = fresh.get(live);
            if (existing) return existing;
            const created = cloneCharacterFaceMaterial(live);
            fresh.set(live, created);
            return created;
          });
          mesh.material = Array.isArray(source.material) ? next : next[0];
          syncGroups(mesh.geometry, resolveStudioVrmAdaptiveFaceSourceGeometry(source.geometry));
        }
        for (const material of materialClones.values()) material.dispose();
        materialClones.clear();
        for (const [live, created] of fresh) materialClones.set(live, created);
      },
      dispose() {
        controller.dispose();
        for (const expression of expressionManager.expressions) expressionManager.unregisterExpression(expression);
        expressions.clear();
        root.removeFromParent();
        for (const mesh of meshPairs.keys()) mesh.geometry.dispose();
        for (const material of materialClones.values()) material.dispose();
        for (const skeleton of skeletons.values()) skeleton?.dispose();
        if (proxy) {
          proxy.geometry.dispose();
          for (const material of materialList(proxy.material)) material.dispose();
        }
        materialClones.clear();
        skeletons.clear();
        meshPairs.clear();
        lookup.clear();
        resetSlots.length = 0;
      },
    },
  };
}

/** 얼굴형 배율만 건다(크롭은 카드 슬롯의 기준 얼굴로 잡는다). 라이브와 같은 얼굴 컨트롤러다. */
export function applyCharacterFaceHeadScale(clone: CharacterFaceHeadClone, face: AvatarForgeFaceParams): void {
  clone.faceController.replace({ rawHead: clone.rawHead, normalizedHead: clone.normalizedHead, rigRevision: 0, face });
  clone.root.updateMatrixWorld(true);
}

/**
 * 카드 상태를 복제본에 건다. 라이브 런타임이 머리를 바꾸는 같은 함수들이다 — 얼굴형은 얼굴 컨트롤러, 눈 · 코 · 입 ·
 * 귀 · 홍채 크기는 `applyStudioVrmSemanticFaceMorphs`(모델 셰이프키 + 적응형 조형), 홍채 색은 `applyCharacterIrisTint`,
 * 표정은 복제본 전용 VRM 표정 관리자가 적용한다. 돌려준 함수가 조형과 표정, 배율을 되돌린다.
 */
export function applyCharacterFaceHeadState(clone: CharacterFaceHeadClone, state: CharacterFaceRenderState): () => void {
  applyCharacterFaceHeadScale(clone, state.face);
  for (const slot of clone.resetSlots) {
    if (slot.mesh.morphTargetInfluences) slot.mesh.morphTargetInfluences[slot.index] = 0;
  }
  clone.expressionManager.resetValues();
  for (const [name, weight] of Object.entries(state.expressionWeights)) {
    if (Number.isFinite(weight) && weight > 0) clone.expressionManager.setValue(name, weight);
  }
  clone.expressionManager.update();
  const releaseMorphs = applyStudioVrmSemanticFaceMorphs(clone.target, state.semanticMorphs);
  applyCharacterIrisTint(clone.target, state.irisColor);
  return () => {
    releaseMorphs();
    clone.expressionManager.resetValues();
    for (const expression of clone.expressions.values()) expression.clearAppliedWeight();
    clone.faceController.release();
    clone.root.updateMatrixWorld(true);
  };
}
