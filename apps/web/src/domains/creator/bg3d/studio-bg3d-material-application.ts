/** 선택한 슬롯의 렌더 재질만 교체한다. 사전 준비가 모두 끝나기 전에는 실제 메시를 변경하지 않는다. */
import * as THREE from "three";
import { prepareArcadePicture } from "./studio-arcade-panel";
import { studioBg3dImplicitMaterialId, type StudioBg3dMaterialDefinition, type StudioBg3dMaterialEditing, type StudioBg3dMaterialInstance } from "../contracts/studio-bg3d-material-editing";
import type { StudioBg3dMaterialSlotBinding } from "../contracts/studio-bg3d-material-slots";
import { applyStudioBg3dMaterialOverride } from "./studio-bg3d-material-overrides";
import { collectStudioBg3dMaterialSlots, isStudioBg3dEditableMaterial, resolveStudioBg3dMaterialMesh } from "./studio-bg3d-material-slots";
import { resolveStudioBg3dSourceMaterial, type StudioBg3dMaterialSources } from "./studio-bg3d-material-editing-plan";
import {
  assertStudioBg3dMaterialSurfaceCompatibility, STUDIO_BG3D_MATERIAL_UV_CHANNELS, studioBg3dSurfaceVertexColors,
} from "./studio-bg3d-material-compatibility";
import { markStudioBg3dEditedSurfaceMaterial } from "./studio-bg3d-material-capture-policy";

export interface StudioBg3dMaterialApplicationInput {
  readonly root: THREE.Object3D;
  readonly sourceRoot: THREE.Object3D;
  readonly attachmentHash: string;
  readonly instance?: StudioBg3dMaterialInstance;
  readonly bindings?: readonly StudioBg3dMaterialSlotBinding[];
  readonly editing?: StudioBg3dMaterialEditing;
  readonly sources: StudioBg3dMaterialSources;
  readonly images: ReadonlyMap<string, THREE.Texture>;
}
export interface StudioBg3dMaterialApplication { readonly appliedSlots: number; dispose(): void }

function applyTextures(material: THREE.Material, definition: StudioBg3dMaterialDefinition,
  images: ReadonlyMap<string, THREE.Texture>, owned: Set<THREE.Texture>): void {
  if (definition.image) {
    const image = images.get(definition.image.dataUrl);
    if (!image || !("map" in material)) throw new Error("교체할 재질 이미지가 아직 준비되지 않았어요.");
    material.map = image;
    material.transparent = true;
  }
  const cloned = new Map<THREE.Texture, THREE.Texture>();
  for (const key of STUDIO_BG3D_MATERIAL_UV_CHANNELS) {
    const source: unknown = Reflect.get(material, key);
    if (!(source instanceof THREE.Texture)) continue;
    let texture = cloned.get(source);
    if (!texture) {
      // Texture.clone()의 needsUpdate가 캐시 Source.version까지 올리지 않도록 소유권을 분리한다.
      const isolatedSource = new THREE.Source(source.source.data); isolatedSource.dataReady = source.source.dataReady;
      texture = new Proxy(source, { get(target, property, receiver) {
        return property === "source" ? isolatedSource : Reflect.get(target, property, receiver);
      } }).clone();
      owned.add(texture); cloned.set(source, texture);
      const original = source.matrixAutoUpdate ? new THREE.Matrix3().setUvTransform(source.offset.x, source.offset.y,
        source.repeat.x, source.repeat.y, source.rotation, source.center.x, source.center.y) : source.matrix.clone();
      const relative = new THREE.Matrix3().setUvTransform(definition.uv.offsetX, definition.uv.offsetY,
        definition.uv.scaleX, definition.uv.scaleY, definition.uv.rotationDegrees * Math.PI / 180, 0, 0);
      texture.matrix.copy(original).multiply(relative);
      texture.matrixAutoUpdate = false; texture.needsUpdate = true;
    }
    if (!Reflect.set(material, key, texture)) throw new Error("재질의 텍스처 좌표를 적용하지 못했어요.");
  }
  material.needsUpdate = true;
}

export function applyStudioBg3dSurfaceMaterials(input: StudioBg3dMaterialApplicationInput): StudioBg3dMaterialApplication {
  if (!input.editing && !input.bindings) return { appliedSlots: 0, dispose() {} };
  const definitions = new Map(input.editing?.definitions.map((definition) => [definition.id, definition]));
  const slots = collectStudioBg3dMaterialSlots(input.sourceRoot);
  const mats = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  const changes = new Map<THREE.Mesh, { original: THREE.Material | THREE.Material[]; next: THREE.Material | THREE.Material[] }>();
  const pictures = new Map<THREE.Mesh, { original: THREE.BufferGeometry; image: THREE.BufferGeometry }>();
  let appliedSlots = 0, disposed = false, installed = false;
  const dispose = () => {
    if (disposed) return; disposed = true;
    if (installed) for (const [mesh, change] of changes) if (mesh.material === change.next) mesh.material = change.original;
    for (const [mesh, { original, image }] of pictures) {
      if (mesh.geometry === image) mesh.geometry = original;
      image.dispose();
    }
    pictures.clear();
    for (const texture of textures) texture.dispose();
    for (const material of mats) material.dispose();
    changes.clear(); textures.clear(); mats.clear();
  };
  try {
    if (input.bindings?.some((binding) => !slots.some((slot) => slot.surfaceId === binding.surfaceId) || !definitions.has(binding.materialId))) {
      throw new Error("표면 연결 또는 공유 재질을 원본에서 찾을 수 없어요.");
    }
    for (const slot of slots) {
      const binding = input.bindings?.find(({ surfaceId }) => surfaceId === slot.surfaceId);
      const definition = definitions.get(binding?.materialId ?? studioBg3dImplicitMaterialId({ attachmentHash: input.attachmentHash, materialKey: slot.materialKey }, input.instance));
      if (!definition) continue;
      const source = definition.source.attachmentHash === input.attachmentHash && definition.source.materialKey === slot.materialKey
        ? slot.material : resolveStudioBg3dSourceMaterial(definition, input.sources);
      const mesh = resolveStudioBg3dMaterialMesh(input.root, slot.meshPath);
      if (!mesh || !source || !isStudioBg3dEditableMaterial(source) || !isStudioBg3dEditableMaterial(slot.material)) {
        throw new Error("이 표면 재질은 현재 렌더러에서 편집할 수 없어요.");
      }
      assertStudioBg3dMaterialSurfaceCompatibility(slot, source, definition);
      const material = source.clone(); mats.add(material);
      applyStudioBg3dMaterialOverride(source, material, definition.settings);
      material.vertexColors = studioBg3dSurfaceVertexColors(slot, source);
      applyTextures(material, definition, input.images, textures);
      if (definition.image) {
        const image = prepareArcadePicture(slot, input.attachmentHash, material, definition);
        if (image) pictures.set(mesh, { original: mesh.geometry, image });
      }
      markStudioBg3dEditedSurfaceMaterial(material);
      const change = changes.get(mesh) ?? { original: mesh.material, next: Array.isArray(mesh.material) ? [...mesh.material] : mesh.material };
      if (Array.isArray(change.next)) {
        if (!change.next[slot.slotIndex]) throw new Error("원본 메시의 재질 슬롯이 달라졌어요.");
        change.next[slot.slotIndex] = material;
      } else {
        if (slot.slotIndex !== 0) throw new Error("원본 메시의 재질 슬롯이 달라졌어요.");
        change.next = material;
      }
      changes.set(mesh, change); appliedSlots += 1;
    }
    for (const [mesh, picture] of pictures) mesh.geometry = picture.image;
    for (const [mesh, change] of changes) mesh.material = change.next;
    installed = true;
    return { appliedSlots, dispose };
  } catch (cause) { dispose(); throw cause; }
}
