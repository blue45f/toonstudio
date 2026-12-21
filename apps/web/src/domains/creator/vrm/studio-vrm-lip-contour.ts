import { createSha256Portable } from "../studio-sha256";
import { isStudioVrmMtoonMaterial, type StudioVrmMtoonBrand } from "./studio-vrm-mtoon-brand";
import { LUMI_PORTRAIT_SOURCE, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";
import { patchStudioVrmMToonVertexColorShader } from "./studio-vrm-vertex-color";

import type { MToonMaterial } from "@pixiv/three-vrm";
import type { Material, Mesh, Object3D } from "three";

const LUMI_FACE_DIGEST = "16a78640d30d40f6d269df457b6e95e2ac937375ec31fdfcf3a2bf7e84aaac57";

function mesh(object: Object3D | undefined): object is Mesh {
  return !!object && "isMesh" in object && object.isMesh === true;
}

function faceSkin(material: Material & StudioVrmMtoonBrand): material is MToonMaterial {
  return material.name === "Face_00_SKIN" && isStudioVrmMtoonMaterial(material) && "ignoreVertexColor" in material;
}

/** 루미는 입술 사이의 얇은 색선이 축소할 때 사라진다. 입 안과 맞닿는 피부 경계만 기존 표정에 따라 움직이게 한다. */
export function prepareStudioVrmLipContour(root: Object3D, source: StudioVrmPortraitSource): boolean {
  if ("contentHash" in source ? source.contentHash !== "sha256:" + LUMI_PORTRAIT_SOURCE.sha256
    : source.bundledUrl !== "/vrm/" + LUMI_PORTRAIT_SOURCE.file) return false;
  const face = root.getObjectByName("Face_3");
  if (!mesh(face) || !("isSkinnedMesh" in face) || !face.isSkinnedMesh) return false;
  const { geometry } = face;
  const { position, normal, uv, color } = geometry.attributes;
  const index = geometry.index;
  if (!position || !normal || !uv || !index || color || geometry.morphAttributes.color?.length
    || !geometry.morphTargetsRelative || geometry.morphAttributes.position?.length !== 57
    || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal || "isInterleavedBufferAttribute" in uv
    || position.count !== 2286 || normal.count !== position.count || uv.count !== position.count || index.count !== 12696
    || position.itemSize !== 3 || normal.itemSize !== 3 || uv.itemSize !== 2 || index.itemSize !== 1
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
    || !(uv.array instanceof Float32Array) || !(index.array instanceof Uint32Array)) return false;
  const hash = createSha256Portable();
  for (const values of [position.array, normal.array, uv.array, index.array]) {
    hash.update(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
  }
  if (hash.finalizeHex() !== LUMI_FACE_DIGEST) return false;

  const materials = Array.isArray(face.material) ? face.material : [face.material];
  const skin = materials.find(faceSkin);
  if (!skin || skin.vertexColors) return false;
  let shared = false;
  root.traverse(object => {
    if (object === face || !mesh(object)) return;
    if (object.geometry === geometry || (Array.isArray(object.material)
      ? object.material.includes(skin) : object.material === skin)) shared = true;
  });
  if (shared) return false;

  // 원본 1024px 얼굴 지도에서 윗입술과 아랫입술이 맞닿는 두 줄이다.
  // 바깥 고리는 흰색으로 두어 선이 뺨으로 번지지 않고, 입꼬리에서는 색의 세기를 줄인다.
  const tint = position.clone();
  tint.array.fill(1);
  let count = 0;
  for (let i = 0; i < uv.count; i++) {
    const x = Math.abs(uv.getX(i) - 0.5) * 1024;
    const y = uv.getY(i) * 1024;
    if (x >= 64 || y < 775 || y >= 777) continue;
    const strength = 1 - 0.25 * Math.max(0, (x - 44) / 20);
    tint.setXYZ(i, 1 - 0.56 * strength, 1 - 0.79 * strength, 1 - 0.75 * strength);
    count++;
  }
  if (count !== 32) return false;
  if (skin.isMToonMaterial) patchStudioVrmMToonVertexColorShader(skin);
  geometry.setAttribute("color", tint);
  skin.vertexColors = true;
  skin.ignoreVertexColor = false;
  skin.needsUpdate = true;
  return true;
}
