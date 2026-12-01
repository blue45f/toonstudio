/**
 * 뷰포트에서 의상 영역 고르기(G09) — 셰이퍼 패널과 뷰포트 사이의 작은 공유 저장소와 광선 판정.
 *
 * 패널이 "뷰포트에서 고르기"를 켜면(`armGarmentRegionPick(true)`) 뷰포트의 고르기 컴포넌트가 클릭 한 번을 광선으로
 * 판정해 결과를 이 저장소에 싣는다. 패널은 구독해서 그 영역을 고른다. 목록에서 고르는 길은 이 저장소 없이도 된다.
 *
 * 광선 판정은 three 의 기본 `Raycaster` 를 쓴다. 의상은 스킨 메시라 BVH(three-mesh-bvh)를 쓰려면 포즈가 바뀔 때마다
 * 다시 맞춰야(refit) 하는데, 클릭 한 번에 정점 수천 개를 스키닝해 보는 비용이 더 작다.
 */
import * as THREE from "three";

import { costumeRegionKey, isGarmentColorRegionId, type GarmentColorRegionId } from "../contracts/character-document-v3/character-garment-look";
import { STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";

import type { GarmentPart, WardrobeSlot } from "./studio-vrm-wardrobe";

export type GarmentRegionPick =
  | { readonly kind: "wardrobe"; readonly slot: WardrobeSlot; readonly region: GarmentColorRegionId }
  | { readonly kind: "costume"; readonly key: string };

export interface GarmentRegionPickSnapshot {
  readonly armed: boolean;
  /** 마지막 판정. `seq` 가 바뀌면 새 클릭이다. `pick` 이 null 이면 의상이 아닌 곳을 눌렀다. */
  readonly last: { readonly seq: number; readonly owner: object | null; readonly pick: GarmentRegionPick | null } | null;
}

let snapshot: GarmentRegionPickSnapshot = { armed: false, last: null };
const listeners = new Set<() => void>();

function emit(next: GarmentRegionPickSnapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function subscribeGarmentRegionPick(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getGarmentRegionPickSnapshot(): GarmentRegionPickSnapshot {
  return snapshot;
}

export function armGarmentRegionPick(armed: boolean): void {
  if (snapshot.armed !== armed) emit({ ...snapshot, armed });
}

/** `owner` 는 판정한 VRM(장면)이다. 패널은 자기 모델의 판정만 받는다. */
export function publishGarmentRegionPick(owner: object | null, pick: GarmentRegionPick | null): void {
  emit({ armed: snapshot.armed, last: { seq: (snapshot.last?.seq ?? 0) + 1, owner, pick } });
}

const WARDROBE_ROOT = /^wardrobe:(outer|top|bottom|shoes):/u;

function wardrobeSlotOf(object: THREE.Object3D | null): WardrobeSlot | null {
  for (let node = object; node; node = node.parent) {
    const match = WARDROBE_ROOT.exec(node.name);
    if (match) return match[1] as WardrobeSlot;
  }
  return null;
}

/**
 * 광선 교차 하나를 의상 영역으로 바꾼다. 절차형 의상은 맞은 면의 재질 번호 → 재질의 조각 → `colorRegion`,
 * 천 물리 치마(조각 없음)는 몸판, 원본 의상은 메시 키 + 재질 번호다. 의상이 아니면 null.
 */
export function resolveGarmentRegionIntersection(
  hit: Pick<THREE.Intersection, "object" | "face">,
  costumeMeshKeys: ReadonlyMap<THREE.Object3D, string>,
): GarmentRegionPick | null {
  const mesh = hit.object as THREE.Mesh;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const materialIndex = Array.isArray(mesh.material) ? hit.face?.materialIndex ?? 0 : 0;
  const material = materials[materialIndex];
  const slot = wardrobeSlotOf(mesh);
  if (slot) {
    const part = (material?.userData?.studioVrmGarmentSourcePart ?? material?.userData?.studioVrmGarmentPart) as GarmentPart | undefined;
    const region = part?.colorRegion ?? "body";
    return isGarmentColorRegionId(region) ? { kind: "wardrobe", slot, region } : null;
  }
  const meshKey = costumeMeshKeys.get(mesh);
  return meshKey ? { kind: "costume", key: costumeRegionKey(meshKey, materialIndex) } : null;
}

/** 화면 좌표(정규화 −1~1)에서 맨 앞 표면을 판정한다. 외곽선 껍데기 · 숨긴 메시는 건너뛴다. */
export function pickGarmentRegion(
  root: THREE.Object3D,
  camera: THREE.Camera,
  pointer: { readonly x: number; readonly y: number },
  costumeMeshKeys: ReadonlyMap<THREE.Object3D, string>,
): GarmentRegionPick | null {
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(pointer.x, pointer.y), camera);
  const hits = raycaster.intersectObject(root, true);
  for (const hit of hits) {
    const object = hit.object as THREE.Mesh;
    if (!object.isMesh || object.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true) continue;
    let visible = true;
    for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) visible = false;
    if (!visible) continue;
    const material = Array.isArray(object.material) ? object.material[hit.face?.materialIndex ?? 0] : object.material;
    if ((material as { isOutline?: boolean } | undefined)?.isOutline === true) continue;
    // 맨 앞 표면 하나만 본다. 그게 의상이 아니면(피부 · 머리카락) 고르지 않는다.
    return resolveGarmentRegionIntersection(hit, costumeMeshKeys);
  }
  return null;
}
