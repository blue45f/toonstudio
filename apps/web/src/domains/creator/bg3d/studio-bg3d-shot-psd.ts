import { writePsdUint8Array, type Layer, type Psd } from "ag-psd";
import { writeStudioBg3dShotComposite } from "./studio-bg3d-shot-composite";

import {
  STUDIO_BG3D_SHOT_PSD_MAX_OUTPUT_BYTES,
  STUDIO_BG3D_SHOT_PSD_MIME,
  admitStudioBg3dShotPsdLayers,
} from "./studio-bg3d-shot-psd-contract";

import type { StudioBg3dLtRasterLayer } from "./studio-bg3d-lt-render";

const LAYER_NAMES: Readonly<Partial<Record<StudioBg3dLtRasterLayer["role"], string>>> = Object.freeze({
  color: "3D LT · 컬러 렌더",
  tone: "3D LT · 톤",
  "texture-line": "3D LT · 질감선",
  "main-line": "3D LT · 주선",
});

export function buildStudioBg3dShotLayeredPsd(
  layers: readonly StudioBg3dLtRasterLayer[],
): Blob {
  const admission = admitStudioBg3dShotPsdLayers(layers);
  if (!admission.ok) {
    throw new RangeError(`3D 컷 PSD 입력이 안전 예산을 벗어났어요: ${admission.reason}`);
  }
  const seenRoles = new Set<StudioBg3dLtRasterLayer["role"]>();
  for (const layer of layers) {
    if (seenRoles.has(layer.role)) throw new TypeError("3D 컷 PSD 레이어 role이 중복됐어요.");
    if (layer.visible === false || (layer.opacity ?? 1) !== 1 || (layer.blendMode ?? "normal") !== "normal") {
      throw new TypeError("이 작화 레이어의 혼합 설정은 컷 PSD에서 지원하지 않아요.");
    }
    seenRoles.add(layer.role);
  }
  // Native PSD records are bottom-first, matching the LT back-to-front paint order.
  const children: Layer[] = layers.map((layer) => {
    const name = LAYER_NAMES[layer.role];
    if (!name) throw new TypeError("컷 배치 PSD는 이 LT 레이어 역할을 지원하지 않아요.");
    return {
      name,
      top: 0,
      left: 0,
      bottom: admission.height,
      right: admission.width,
      imageData: {
        width: admission.width,
        height: admission.height,
        data: layer.data,
      },
    };
  });
  // ag-psd는 레이어에서 합성본을 만들지 않는다. 미리보기 전용 뷰어에도 같은 색과 투명도를 전달한다.
  // 단일 레이어는 원본을 읽고, 여러 장은 워커 안에서 최대 8 MiB의 합성 버퍼 하나만 쓴다.
  const { width, height } = admission;
  const single = layers.length === 1 ? layers[0] : undefined;
  let imageData: Psd["imageData"];
  if (single) {
    imageData = { width, height, data: single.data };
  } else {
    const data = new Uint8Array(width * height * 4);
    const bounds = { x: 0, y: 0, width, height };
    writeStudioBg3dShotComposite(data, width, { core: bounds, capture: bounds }, layers);
    imageData = { width, height, data };
  }
  const psd: Psd = { width, height, imageData, children };
  const bytes = writePsdUint8Array(psd, {
    noBackground: true,
    generateThumbnail: false,
    trimImageData: false,
    compress: false,
  });
  if (
    bytes.byteLength < 6 ||
    bytes.byteLength > STUDIO_BG3D_SHOT_PSD_MAX_OUTPUT_BYTES ||
    bytes[0] !== 0x38 || bytes[1] !== 0x42 || bytes[2] !== 0x50 || bytes[3] !== 0x53 ||
    bytes[4] !== 0 || bytes[5] !== 1
  ) {
    throw new RangeError("3D 컷 PSD 결과가 signature, version 또는 출력 예산을 벗어났어요.");
  }
  const blobBuffer = bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : Uint8Array.from(bytes).buffer;
  return new Blob([blobBuffer], { type: STUDIO_BG3D_SHOT_PSD_MIME });
}
