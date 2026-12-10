/** GLB의 원본 재질 참조와 메시 경로를 실제 Three 표면에 연결한다. 이름은 표시 용도로만 읽는다. */
import * as THREE from "three";
import { isStudioBg3dMaterialSurfaceId } from "../contracts/studio-bg3d-material-slots";

const SOURCE_MATERIAL = "studioBg3dSourceMaterialKey";
const SOURCE_MESH = "studioBg3dSourceMeshPath";
const inventories = new WeakMap<THREE.Object3D, readonly StudioBg3dMaterialSlot[]>();

export interface StudioBg3dMaterialSlot {
  readonly surfaceId: string;
  readonly meshPath: readonly number[];
  readonly slotIndex: number;
  readonly materialKey: string;
  readonly label: string;
  readonly meshLabel: string;
  readonly material: THREE.Material;
  readonly mesh: THREE.Mesh;
}
interface MaterialAssociations {
  get(material: THREE.Material): { readonly materials?: unknown } | undefined;
}
function sourcePath(path: readonly number[]): string { return path.length ? path.join(".") : "root"; }
export function studioBg3dMaterialSurfaceId(path: readonly number[], slot: number): string {
  return `mesh:${sourcePath(path)}:slot:${slot}`;
}
function label(value: string, fallback: string): string {
  return value.replace(/\p{Cc}/gu, "").trim().slice(0, 96) || fallback;
}

/** 검증된 parser 직후 호출한다. 원본 userData가 위조한 식별자도 이 지점에서 덮어쓴다. */
export function stampStudioBg3dMaterialSources(root: THREE.Object3D, associations?: MaterialAssociations): void {
  const identities = new Map<THREE.Material, string>();
  const slots: StudioBg3dMaterialSlot[] = [];
  const visit = (object: THREE.Object3D, path: readonly number[]) => {
    if (path.length > 64) throw new Error("모델 재질의 메시 계층이 너무 깊어요.");
    if (object instanceof THREE.Mesh) {
      object.userData[SOURCE_MESH] = sourcePath(path);
      const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
      for (const [slotIndex, material] of materials.entries()) {
        let materialKey = identities.get(material);
        if (!materialKey) {
          const index = associations?.get(material)?.materials;
          materialKey = typeof index === "number" && Number.isSafeInteger(index) && index >= 0 && index <= 999_999
            ? `gltf:${index}` : `material:${identities.size}`;
          identities.set(material, materialKey);
          material.userData[SOURCE_MATERIAL] = materialKey;
        }
        slots.push({ surfaceId: studioBg3dMaterialSurfaceId(path, slotIndex), meshPath: [...path], slotIndex,
          materialKey, label: label(material.name, `재질 ${Number(materialKey.split(":")[1]) + 1}`), meshLabel: label(object.name, `메시 ${slots.length + 1}`), material, mesh: object });
        if (slots.length > 16_384) throw new Error("모델의 재질 슬롯 수가 너무 많아요.");
      }
    }
    object.children.forEach((child, index) => visit(child, [...path, index]));
  };
  visit(root, []);
  inventories.set(root, slots);
}
export function collectStudioBg3dMaterialSlots(root: THREE.Object3D): readonly StudioBg3dMaterialSlot[] {
  if (!inventories.has(root)) stampStudioBg3dMaterialSources(root);
  return inventories.get(root) ?? [];
}
export function resolveStudioBg3dMaterialMesh(root: THREE.Object3D, path: readonly number[]): THREE.Mesh | null {
  let object = root;
  for (const index of path) {
    const child = object.children[index];
    if (!child) return null;
    object = child;
  }
  return object instanceof THREE.Mesh ? object : null;
}
export function isStudioBg3dEditableMaterial(material: THREE.Material): boolean {
  return (material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshBasicMaterial
    || material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshPhongMaterial)
    && material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile;
}
export interface StudioBg3dMaterialSurfaceHit {
  readonly object?: THREE.Object3D;
  readonly face?: { readonly materialIndex?: number } | null;
}
export function readStudioBg3dMaterialSurfaceHit(entityId: string, hit: StudioBg3dMaterialSurfaceHit): string | null {
  if (!(hit.object instanceof THREE.Mesh)) return null;
  let parent: THREE.Object3D | null = hit.object;
  let ownerId: string | undefined;
  while (parent) {
    if (!parent.visible) return null;
    if (ownerId === undefined && typeof parent.userData.studioBg3dEntityId === "string") ownerId = parent.userData.studioBg3dEntityId;
    parent = parent.parent;
  }
  if (ownerId !== entityId) return null;
  const path: unknown = hit.object.userData[SOURCE_MESH];
  const slot = Array.isArray(hit.object.material) ? hit.face?.materialIndex : 0;
  if (typeof path !== "string" || typeof slot !== "number" || !Number.isSafeInteger(slot) || slot < 0) return null;
  const surfaceId = `mesh:${path}:slot:${slot}`;
  return isStudioBg3dMaterialSurfaceId(surfaceId) ? surfaceId : null;
}
