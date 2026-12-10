import { writeStudioVrmExportGlb } from "../vrm/studio-vrm-export-glb-container";
import { encodeStudioBg3dSceneGlbRgbaPng } from "./studio-bg3d-scene-glb-exact-images";
import { assertStudioBg3dImagePixels, readStudioBg3dImageCharacterMetadata, STUDIO_BG3D_IMAGE_CHARACTER_KEY,
  type StudioBg3dImageCharacterMetadata, type StudioBg3dImageFacing } from "./studio-bg3d-image-character-format";

export interface StudioBg3dImageCharacterPixels { readonly width: number; readonly height: number; readonly data: Uint8Array; }
export interface StudioBg3dImageCharacterOptions { readonly trim: boolean; readonly heightMetres: number; readonly facing: StudioBg3dImageFacing; }

function join(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(chunks.reduce((size, part) => size + part.length, 0));
  let offset = 0; for (const part of chunks) { result.set(part, offset); offset += part.length; }
  return result;
}
/** Canvas 2D의 premultiply 왕복 없이 낮은 alpha의 RGB도 그대로 PNG에 기록한다. */
export function encodeStudioBg3dImageCharacterPng(image: StudioBg3dImageCharacterPixels): Uint8Array<ArrayBuffer> {
  assertStudioBg3dImagePixels(image.width, image.height, image.data.length);
  return encodeStudioBg3dSceneGlbRgbaPng({ width: image.width, height: image.height, rgba: image.data,
    maximumBytes: 72 * 1024 * 1024, maximumRgbaBytes: 64 * 1024 * 1024, signal: new AbortController().signal });
}

export function cropStudioBg3dImageCharacter(image: StudioBg3dImageCharacterPixels, trim: boolean) {
  assertStudioBg3dImagePixels(image.width, image.height, image.data.length);
  let left = image.width, top = image.height, right = -1, bottom = -1;
  for (let y = 0; y < image.height; y += 1) for (let x = 0; x < image.width; x += 1) {
    if (!image.data[(y * image.width + x) * 4 + 3]) continue;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right < 0) throw new Error("모든 픽셀이 투명한 이미지는 캐릭터로 배치할 수 없어요.");
  const crop = trim ? { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
    : { x: 0, y: 0, width: image.width, height: image.height };
  const data = new Uint8Array(crop.width * crop.height * 4);
  for (let y = 0; y < crop.height; y += 1) {
    const offset = ((crop.y + y) * image.width + crop.x) * 4;
    data.set(image.data.subarray(offset, offset + crop.width * 4), y * crop.width * 4);
  }
  return { crop, image: { width: crop.width, height: crop.height, data } };
}

/** 실제 미터 크기의 네 정점과 내장 PNG 하나로 표준 GLB를 만든다. 원본 파일은 외부 참조하지 않는다. */
export function buildStudioBg3dImageCharacterAsset(image: StudioBg3dImageCharacterPixels, options: StudioBg3dImageCharacterOptions): {
  readonly bytes: Uint8Array<ArrayBuffer>; readonly metadata: StudioBg3dImageCharacterMetadata;
} {
  const cropped = cropStudioBg3dImageCharacter(image, options.trim);
  const metadata = readStudioBg3dImageCharacterMetadata({ version: 1, sourceWidth: image.width, sourceHeight: image.height,
    crop: cropped.crop, heightMetres: options.heightMetres, facing: options.facing });
  if (!metadata) throw new Error("이미지의 키는 0.01~100m, 비율로 계산한 너비는 0.001~100m 안이어야 해요.");
  const h = metadata.heightMetres, w = h * metadata.crop.width / metadata.crop.height;
  const png = encodeStudioBg3dImageCharacterPng(cropped.image);
  const positions = [-w / 2, 0, 0, w / 2, 0, 0, w / 2, h, 0, -w / 2, h, 0];
  const normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uvs = [0, 1, 1, 1, 1, 0, 0, 0];
  const geometry = new Uint8Array(140), values = new DataView(geometry.buffer);
  [...positions, ...normals, ...uvs].forEach((value, index) => values.setFloat32(index * 4, value, true));
  [0, 1, 2, 0, 2, 3].forEach((value, index) => values.setUint16(128 + index * 2, value, true));
  const binary = join([geometry, png]);
  const json = {
    asset: { version: "2.0", generator: "ToonStudio image character" }, scene: 0,
    scenes: [{ nodes: [0], extras: { [STUDIO_BG3D_IMAGE_CHARACTER_KEY]: metadata } }],
    nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [-w / 2, 0, 0], max: [w / 2, h, 0] },
      { bufferView: 1, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: 4, type: "VEC2" },
      { bufferView: 3, componentType: 5123, count: 6, type: "SCALAR" },
    ], bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 48, target: 34962 }, { buffer: 0, byteOffset: 48, byteLength: 48, target: 34962 },
      { buffer: 0, byteOffset: 96, byteLength: 32, target: 34962 }, { buffer: 0, byteOffset: 128, byteLength: 12, target: 34963 },
      { buffer: 0, byteOffset: 140, byteLength: png.length },
    ], buffers: [{ byteLength: binary.length }], images: [{ bufferView: 4, mimeType: "image/png" }],
    samplers: [{ wrapS: 33071, wrapT: 33071, magFilter: 9729, minFilter: 9729 }], textures: [{ source: 0, sampler: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 },
      doubleSided: true, alphaMode: "BLEND", extensions: { KHR_materials_unlit: {} } }], extensionsUsed: ["KHR_materials_unlit"],
  };
  return { bytes: writeStudioVrmExportGlb({ json, binary }), metadata };
}
