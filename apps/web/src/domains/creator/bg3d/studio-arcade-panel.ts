import {
  type BufferGeometry, ClampToEdgeWrapping, type Material, MathUtils, Matrix3, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D,
} from "three";

import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import type { StudioBg3dMaterialSlot } from "./studio-bg3d-material-slots";
import { STUDIO_ARCADE_CABINET } from "./studio-catalog-prop-surface";

const identity = new Matrix3();
const arcadeAtlasOriginKey = "toonstudioArcadeAtlasOrigin";
const arcadeOriginHash = "sha256:" + STUDIO_ARCADE_CABINET.sha256;
export const arcadeAtlas = { width: 128, height: 96 };
export const arcadeGlass = { left: 16, top: 0, w: 96, h: 68 };
export const arcadeMarquee = { left: 3, top: 72, w: 122, h: 24 };

export function arcadeFront(geometry: BufferGeometry) {
  const { position, normal, uv } = geometry.attributes;
  if (position?.count !== 384 || normal?.count !== position.count || uv?.count !== position.count) return;
  const front: number[] = [];
  for (let i = 0; i < normal.count; i++) {
    if (normal.getZ(i) < -0.999 && position.getZ(i) < 0) front.push(i);
  }
  if (front.length === 4) return front;
}

/** -Z에서 바라볼 때 판의 왼쪽 위가 로컬 +X, +Y다. */
export function arcadeAtlasPoint(position: BufferGeometry["attributes"][string], i: number, area: typeof arcadeGlass) {
  const x = area.left + (position.getX(i) > 0 ? 0.5 : area.w - 0.5);
  const y = area.top + (position.getY(i) > 0 ? 0.5 : area.h - 0.5);
  return [x / arcadeAtlas.width, y / arcadeAtlas.height] as const;
}

function isExportedPanel(mesh: Mesh, material: Material, front: number[], area: typeof arcadeGlass) {
  if (!(material instanceof MeshBasicMaterial) || material.name !== "별밤 화면과 간판" || !material.map) return false;
  const image: unknown = material.map.image;
  if (!image || typeof image !== "object" || !("width" in image) || image.width !== arcadeAtlas.width
    || !("height" in image) || image.height !== arcadeAtlas.height) return false;
  const geometry: BufferGeometry = mesh.geometry;
  const { position, uv } = geometry.attributes;
  // 이름이 같은 외부 모델에 적용되지 않게 기록된 원본과 네 모서리의 아틀라스 좌표를 모두 대조한다.
  if (!front.every(i => {
    const [u, v] = arcadeAtlasPoint(position, i, area);
    return Math.abs(uv.getX(i) - u) < 1e-6 && Math.abs(uv.getY(i) - v) < 1e-6;
  })) return false;
  // 반복 내보내기의 표시는 재질·형상·UV를 모두 대조한 뒤에만 읽는다. 권리나 원본 해시의 증명이 아니다.
  if (mesh.userData[arcadeAtlasOriginKey] === arcadeOriginHash) return true;
  for (let node = mesh.parent; node; node = node.parent) {
    const info: unknown = node.userData.toonstudioSceneNode;
    if (info && typeof info === "object" && "attachmentHash" in info
      && info.attachmentHash === arcadeOriginHash) return true;
  }
  return false;
}

/** 이미 구워진 기본 아틀라스 판에만 최소 시각 표시를 남긴다. 다른 node extras·권리 정보는 복사하지 않는다. */
export function collectArcadeAtlasExportMarkers(root: Object3D): ReadonlyMap<Object3D, Record<string, string>> {
  const markers = new Map<Object3D, Record<string, string>>();
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh) || Array.isArray(mesh.material)) return;
    const area = mesh.name === "Arcade_CRTGlass" ? arcadeGlass : mesh.name === "Arcade_LitMarquee" ? arcadeMarquee : null;
    if (!area) return;
    const front = arcadeFront(mesh.geometry);
    if (front && isExportedPanel(mesh, mesh.material, front, area)) markers.set(mesh, { [arcadeAtlasOriginKey]: arcadeOriginHash });
  });
  return markers;
}

/** 교체한 그림은 화면 한 장에 맞춘다. 캐시의 기하·발광과 직접 설정한 색·밝기·UV는 바꾸지 않는다. */
export function prepareArcadePicture(
  slot: StudioBg3dMaterialSlot, hash: string, material: Material, definition: StudioBg3dMaterialDefinition,
) {
  if (!definition.image || !(material instanceof MeshStandardMaterial || material instanceof MeshBasicMaterial) || !material.map) return;
  const area = slot.mesh.name === "Arcade_CRTGlass" ? arcadeGlass : slot.mesh.name === "Arcade_LitMarquee" ? arcadeMarquee : null;
  if (!area || Array.isArray(slot.mesh.material)) return;
  const geometry: BufferGeometry = slot.mesh.geometry;
  const front = arcadeFront(geometry);
  if (!front || (hash !== arcadeOriginHash && !isExportedPanel(slot.mesh, slot.material, front, area))) return;

  const { position } = geometry.attributes;
  const x = Math.max(...front.map(i => position.getX(i)));
  const y = Math.max(...front.map(i => position.getY(i)));
  if (!(x > 0 && y > 0)) return;
  const copy = geometry.clone();
  const { uv } = copy.attributes;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, MathUtils.clamp(0.5 - position.getX(i) / (2 * x), 0, 1),
      MathUtils.clamp(0.5 - position.getY(i) / (2 * y), 0, 1));
  }
  uv.needsUpdate = true;
  if (material.map.matrix.equals(identity)) material.map.wrapS = material.map.wrapT = ClampToEdgeWrapping;
  // 다른 면에서 가져온 재질은 그 면의 원래 색과 발광을 보존한다.
  if (definition.source.attachmentHash !== hash || definition.source.materialKey !== slot.materialKey) return copy;
  if (definition.settings.colorMode === "original") material.color.setScalar(1);
  if (material instanceof MeshStandardMaterial && definition.settings.emissiveIntensity === null) {
    material.emissive.set(0);
    material.emissiveIntensity = 1;
  }
  return copy;
}
