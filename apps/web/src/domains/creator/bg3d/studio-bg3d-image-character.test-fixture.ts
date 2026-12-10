import { unzlibSync } from "fflate";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readStudioVrmExportGlb } from "../vrm/studio-vrm-export-glb-container";
import { buildStudioBg3dImageCharacterAsset, cropStudioBg3dImageCharacter, type StudioBg3dImageCharacterPixels } from "./studio-bg3d-image-character-asset";

export function imageCharacterPixels(): StudioBg3dImageCharacterPixels {
  const data = new Uint8Array(4 * 4 * 4);
  data.set([37, 149, 229, 1], (1 * 4 + 1) * 4); data.set([230, 30, 10, 128], (1 * 4 + 2) * 4);
  data.set([30, 240, 70, 255], (2 * 4 + 1) * 4); data.set([1, 2, 3, 0], (2 * 4 + 2) * 4);
  return { width: 4, height: 4, data };
}
export function decodeAuthoredImagePng(bytes: Uint8Array): StudioBg3dImageCharacterPixels {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), width = view.getUint32(16), height = view.getUint32(20);
  const chunks: Uint8Array[] = [];
  for (let offset = 8; offset < bytes.length;) {
    const length = view.getUint32(offset), type = new TextDecoder().decode(bytes.subarray(offset + 4, offset + 8));
    if (type === "IDAT") chunks.push(bytes.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const compressed = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0; for (const chunk of chunks) { compressed.set(chunk, offset); offset += chunk.length; }
  const rows = unzlibSync(compressed), data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    if (rows[y * (width * 4 + 1)] !== 0) throw new Error("작성한 PNG의 필터가 달라요.");
    data.set(rows.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4);
  }
  return { width, height, data };
}

/** DOM 이미지 디코더만 픽셀 fixture로 대신하며 실제 glTF parser의 메시·재질·UV·extras를 읽는다. */
export async function imageCharacterFixture() {
  const pixels = imageCharacterPixels(), asset = buildStudioBg3dImageCharacterAsset(pixels, { trim: true, heightMetres: 1.7, facing: "upright" });
  const parsed = readStudioVrmExportGlb(asset.bytes);
  const texturePixels = decodeAuthoredImagePng(parsed.binary.subarray(140));
  const texture = new THREE.DataTexture(texturePixels.data, texturePixels.width, texturePixels.height);
  texture.colorSpace = THREE.SRGBColorSpace; texture.flipY = false; texture.needsUpdate = true;
  const loader = new GLTFLoader().register(() => ({ name: "test-image-pixels", loadTexture: async () => texture }));
  const gltf = await loader.parseAsync(new Uint8Array(asset.bytes).buffer, "");
  return { root: gltf.scene, gltf, asset, texture, pixels, cropped: cropStudioBg3dImageCharacter(pixels, true).image,
    dispose() { gltf.scene.traverse((object) => { if (object instanceof THREE.Mesh) { object.geometry.dispose(); for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose(); } }); texture.dispose(); } };
}
