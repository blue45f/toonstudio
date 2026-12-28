import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { readStudioMToonRuntimeIdentity } from "../mesh-materials/studio-mtoon-runtime-identity";
import { StudioMToonMaterial } from "../mesh-materials/studio-mtoon-webgl-runtime";
import { STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY, STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";
import { isStudioVrmHairClip } from "./studio-vrm-hair-clips";
import { isHandBone } from "./studio-vrm-prop-hands";
import type { PropInstance } from "./studio-vrm-props";

// 머리핀과 가방은 부품별 맞춤이 필요하고, 연결 장면의 착용 검사는 원래 메시를 계속 참조한다.
export function canBatchStudioVrmProp({ propId, bone }: Pick<PropInstance, "propId" | "bone">, linked: boolean) {
  return propId !== "backpack" && !isStudioVrmHairClip(propId) && (!linked || isHandBone(bone));
}

type Surface = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
interface Part {
  readonly mesh: Surface;
  readonly transform: THREE.Matrix4;
  readonly outline: Surface | null;
}

const identity = new THREE.Matrix4();

function localMatrix(mesh: THREE.Mesh) {
  return mesh.matrixAutoUpdate
    ? new THREE.Matrix4().compose(mesh.position, mesh.quaternion, mesh.scale)
    : mesh.matrix;
}

function staticGeometry(geometry: THREE.BufferGeometry): boolean {
  const { attributes, index, drawRange } = geometry;
  const count = attributes.position?.count;
  const elements = index?.count ?? count;
  if (!count || !elements || elements % 3 !== 0 || drawRange.start !== 0
    || (drawRange.count !== Infinity && drawRange.count !== elements)
    || geometry instanceof THREE.InstancedBufferGeometry || Object.keys(geometry.morphAttributes).length
    || attributes.skinIndex || attributes.skinWeight || attributes._adjuster
    || (index && (index.itemSize !== 1 || index.normalized || index.usage !== THREE.StaticDrawUsage))) return false;

  return Object.entries(attributes).every(([name, attribute]) => {
    if (!(attribute instanceof THREE.BufferAttribute) || attribute instanceof THREE.InstancedBufferAttribute
      || attribute instanceof THREE.Float16BufferAttribute || attribute.count !== count
      || attribute.usage !== THREE.StaticDrawUsage) return false;
    if (name !== "position" && name !== "normal" && name !== "tangent") return true;
    return attribute.array instanceof Float32Array && !attribute.normalized && attribute.itemSize === (name === "tangent" ? 4 : 3);
  });
}

function staticSurface(node: THREE.Object3D, outline: boolean): node is Surface {
  if (!(node instanceof THREE.Mesh) || node.constructor !== THREE.Mesh || !node.visible
    || !node.matrixWorldAutoUpdate || ("pivot" in node && node.pivot) || node.animations.length
    || node.morphTargetInfluences || node.customDepthMaterial || node.customDistanceMaterial
    || node.onBeforeRender !== THREE.Mesh.prototype.onBeforeRender || node.onAfterRender !== THREE.Mesh.prototype.onAfterRender
    || node.onBeforeShadow !== THREE.Mesh.prototype.onBeforeShadow || node.onAfterShadow !== THREE.Mesh.prototype.onAfterShadow
    || (!outline && node.raycast !== THREE.Mesh.prototype.raycast)
    || (node.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true) !== outline
    || !staticGeometry(node.geometry)) return false;

  const material: THREE.Material | THREE.Material[] = node.material;
  if (Array.isArray(material) || !material.visible || material.transparent || material.opacity !== 1
    || material.blending !== THREE.NormalBlending || !material.depthWrite || !material.depthTest
    || !material.colorWrite || material.stencilWrite || material.alphaHash || material.alphaTest) return false;
  if (material instanceof StudioMToonMaterial) {
    return material.isOutline === outline && !material.wireframe && readStudioMToonRuntimeIdentity(material) !== null
      && material.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY]?.role === (outline ? "prop-outline" : "prop");
  }
  if (outline || material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile
    || material.onBeforeRender !== THREE.Material.prototype.onBeforeRender) return false;
  return (material instanceof THREE.MeshBasicMaterial && !material.wireframe)
    || (material instanceof THREE.MeshStandardMaterial && !(material instanceof THREE.MeshPhysicalMaterial)
      && !material.wireframe && !material.displacementMap && material.normalMapType !== THREE.ObjectSpaceNormalMap);
}

function readPart(mesh: THREE.Object3D): Part | null {
  // 컵 전면 판정과 가방 끈 맞춤은 개별 노드의 이름과 로컬 좌표를 사용한다.
  if (mesh.name === "Mug_CeramicBody" || mesh.name.startsWith("Backpack_")
    || mesh.children.length > 1 || !staticSurface(mesh, false)) return null;
  const transform = localMatrix(mesh);
  const determinant = transform.determinant();
  const values = transform.elements;
  if (!Number.isFinite(determinant) || determinant <= 0 || !values.every(Number.isFinite)
    || values[3] !== 0 || values[7] !== 0 || values[11] !== 0 || values[15] !== 1) return null;
  const outline = mesh.children[0];
  if (!outline) return { mesh, transform, outline: null };
  // MToon은 로컬 법선 방향으로 선을 넓힌다. 비균일 배율을 정점에 구우면 이 방향이 달라진다.
  if (!mesh.matrixAutoUpdate || mesh.scale.x !== mesh.scale.y || mesh.scale.x !== mesh.scale.z
    || outline.children.length || !staticSurface(outline, true) || !localMatrix(outline).equals(identity)) return null;
  return { mesh, transform, outline };
}

function compatibleSurfaces(a: Surface, b: Surface) {
  const left = a.geometry.attributes, right = b.geometry.attributes;
  return a.castShadow === b.castShadow && a.receiveShadow === b.receiveShadow && a.renderOrder === b.renderOrder
    && a.layers.mask === b.layers.mask && a.frustumCulled === b.frustumCulled
    && a.geometry.morphTargetsRelative === b.geometry.morphTargetsRelative
    && Boolean(a.geometry.index) === Boolean(b.geometry.index) && Object.keys(left).length === Object.keys(right).length
    && Object.keys(left).every(key => {
      const x = left[key], y = right[key];
      return x instanceof THREE.BufferAttribute && y instanceof THREE.BufferAttribute && x.itemSize === y.itemSize
        && x.normalized === y.normalized && x.array.constructor === y.array.constructor && x.gpuType === y.gpuType;
    });
}

function compatibleOutlines(left: Surface | null, right: Surface | null) {
  if (!left || !right) return left === right;
  if (!compatibleSurfaces(left, right)) return false;
  // 같은 본체 재질도 통합기가 선 재질은 부품마다 생성하므로 실제 선화 설정을 비교한다.
  const a = left.material, b = right.material;
  return a instanceof StudioMToonMaterial && b instanceof StudioMToonMaterial
    && a.side === b.side && a.depthFunc === b.depthFunc && a.color.equals(b.color)
    && a.map === b.map && a.outlineWidthMultiplyTexture === b.outlineWidthMultiplyTexture
    && a.outlineWidthMode === b.outlineWidthMode && a.outlineWidthFactor === b.outlineWidthFactor
    && a.outlineColorFactor.equals(b.outlineColorFactor) && a.outlineLightingMixFactor === b.outlineLightingMixFactor
    && a.shadeColorFactor.equals(b.shadeColorFactor) && a.shadingToonyFactor === b.shadingToonyFactor
    && a.shadingShiftFactor === b.shadingShiftFactor && a.giEqualizationFactor === b.giEqualizationFactor
    && a.parametricRimColorFactor.equals(b.parametricRimColorFactor) && a.rimLightingMixFactor === b.rimLightingMixFactor
    && a.parametricRimFresnelPowerFactor === b.parametricRimFresnelPowerFactor && a.parametricRimLiftFactor === b.parametricRimLiftFactor;
}

function mergeLayer(parts: Part[], surfaces: Surface[]) {
  // 공유 원본을 복제한 뒤 다시 합치지 않고 병합 버퍼에서 각 부품의 정점 구간만 변환한다.
  const geometry = mergeGeometries(surfaces.map(surface => surface.geometry), false);
  if (!geometry) return null;
  const { position, normal, tangent } = geometry.attributes;
  let offset = 0;
  for (const [index, surface] of surfaces.entries()) {
    const end = offset + surface.geometry.attributes.position.count;
    const transform = parts[index].transform;
    if (!transform.equals(identity)) {
      new THREE.BufferAttribute(position.array.subarray(offset * 3, end * 3), 3).applyMatrix4(transform);
      if (normal) new THREE.BufferAttribute(normal.array.subarray(offset * 3, end * 3), 3)
        .applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(transform));
      if (tangent) new THREE.BufferAttribute(tangent.array.subarray(offset * 4, end * 4), 4).transformDirection(transform);
    }
    offset = end;
  }
  const first = surfaces[0];
  const mesh = new THREE.Mesh(geometry, first.material);
  mesh.layers.mask = first.layers.mask;
  mesh.castShadow = first.castShadow;
  mesh.receiveShadow = first.receiveShadow;
  mesh.frustumCulled = first.frustumCulled;
  mesh.renderOrder = first.renderOrder;
  return mesh;
}

function mergeParts(parts: Part[], owned: THREE.BufferGeometry[]) {
  const body = mergeLayer(parts, parts.map(part => part.mesh));
  if (!body) return null;
  if (!parts[0].outline) {
    owned.push(body.geometry);
    return body;
  }
  const outlines = parts.map(part => part.outline).filter((outline): outline is Surface => outline !== null);
  const outline = mergeLayer(parts, outlines);
  if (!outline) {
    body.geometry.dispose();
    return null;
  }
  outline.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] = true;
  outline.raycast = outlines[0].raycast;
  body.add(outline);
  owned.push(body.geometry, outline.geometry);
  return body;
}

/** 재질과 외곽선을 맞춘 정적 소품 복제본에만 적용한다. 재질을 원복하기 전에 먼저 해제한다. */
export function batchStudioVrmPropSurfaces(root: THREE.Object3D): () => void {
  const cleanups: (() => void)[] = [];
  function visit(parent: THREE.Object3D) {
    if (!parent.visible || parent.animations.length || !(parent instanceof THREE.Group || parent instanceof THREE.Scene
      || parent.constructor === THREE.Object3D)) return;
    const groups = new Map<THREE.Material, Part[][]>();
    for (const child of parent.children) {
      if (!(child instanceof THREE.Mesh)) {
        if (child.children.length) visit(child);
        continue;
      }
      const part = readPart(child);
      if (!part) continue;
      const matches = groups.get(part.mesh.material) ?? [];
      const batch = matches.find(([first]) => compatibleSurfaces(first.mesh, part.mesh)
        && compatibleOutlines(first.outline, part.outline));
      if (batch) batch.push(part);
      else matches.push([part]);
      groups.set(part.mesh.material, matches);
    }

    const original: Surface[] = [], merged: Surface[] = [];
    const owned: THREE.BufferGeometry[] = [];
    const order = new Map(parent.children.map((child, index) => [child, index]));
    for (const batches of groups.values()) {
      for (const parts of batches) {
        if (parts.length < 2) continue;
        const mesh = mergeParts(parts, owned);
        if (!mesh) continue;
        order.set(mesh, order.get(parts[0].mesh) ?? 0);
        merged.push(mesh);
        for (const part of parts) original.push(part.mesh);
      }
    }
    if (!merged.length) return;
    const swap = (from: Surface[], to: Surface[]) => {
      parent.remove(...from);
      parent.add(...to);
      parent.children.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
    };
    swap(original, merged);
    cleanups.push(() => {
      swap(merged, original);
      for (const geometry of owned) geometry.dispose();
    });
  }
  visit(root);
  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
}
