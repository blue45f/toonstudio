import type { StudioBg3dLtRasterInput, StudioBg3dLtRasterLayer } from "./studio-bg3d-lt-render";
import type { StudioBg3dSixPassLtSettings } from "./studio-bg3d-scene-document-types";
import { parseStudioBg3dSixPassLtSettings } from "../contracts/studio-bg3d-six-pass-settings";
import { tryWasmAssembleSixPassLtLayers } from "../wasm64/scene3d-accelerator/scene3d-wasm64-bvh-lt-ops";
import { buildSketchUpWebtoonSixPassLtRecipe } from "./studio-bg3d-six-pass-lt-recipe";

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;

/**
 * 0..255 두 바이트의 정규화 곱 `Math.round((a * b) / 255)`와 전 65,536쌍에서 0-ULP 비트 동등한 정수식.
 */
export function multiplyStudioBg3dByteRounded(a: number, b: number): number {
  const productPlusHalf = a * b + 128;
  return (productPlusHalf + (productPlusHalf >> 8)) >> 8;
}

export function isStudioBg3dSixPassLtSettings(value: unknown): value is StudioBg3dSixPassLtSettings {
  return parseStudioBg3dSixPassLtSettings(value) !== null;
}

function assertSixPassLtHeader(input: StudioBg3dLtRasterInput, settings: StudioBg3dSixPassLtSettings): number {
  if (!isStudioBg3dSixPassLtSettings(settings)) throw new RangeError("6패스 LT 설정을 확인하지 못했어요.");
  const pixels = input.width * input.height;
  for (const data of [input.flatColorRgba, input.shadowRgba]) {
    if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || data.length !== pixels * 4) {
      throw new RangeError("6패스 LT에는 실제 밑색·그림자 캡처가 필요해요.");
    }
  }
  if (!(input.linearDepth instanceof Float32Array) || input.linearDepth.length !== pixels
    || typeof input.linearDepthNearMeters !== "number" || !Number.isFinite(input.linearDepthNearMeters) || input.linearDepthNearMeters < 0
    || typeof input.linearDepthFarMeters !== "number" || !Number.isFinite(input.linearDepthFarMeters) || input.linearDepthFarMeters <= input.linearDepthNearMeters) {
    throw new RangeError("6패스 LT에는 선형 깊이와 카메라 near/far가 필요해요.");
  }
  return pixels;
}

export function assertStudioBg3dSixPassLtInput(input: StudioBg3dLtRasterInput, settings: StudioBg3dSixPassLtSettings): void {
  const pixels = assertSixPassLtHeader(input, settings);
  const linearDepth = input.linearDepth!;
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const value = linearDepth[pixel];
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError("6패스 선형 깊이는 0..1이어야 해요.");
  }
}

/** 실제 albedo·shadow coverage·선형 깊이로 출력하며 빈 선도 동일한 6레이어 구조를 유지한다. */
export function assembleStudioBg3dSixPassLtLayers(
  input: StudioBg3dLtRasterInput,
  settings: StudioBg3dSixPassLtSettings,
  generated: {
    readonly toneLayer: StudioBg3dLtRasterLayer | null;
    readonly textureLayer: StudioBg3dLtRasterLayer | null;
    readonly mainLayer: StudioBg3dLtRasterLayer | null;
  },
): readonly StudioBg3dLtRasterLayer[] {
  const pixelCount = assertSixPassLtHeader(input, settings);
  const { flatColorRgba, shadowRgba, linearDepth, linearDepthNearMeters: near, linearDepthFarMeters: far } = input;
  if (!flatColorRgba || !shadowRgba || !linearDepth || near === undefined || far === undefined) throw new Error("6패스 캡처가 없어요.");
  const tintR = Number.parseInt(settings.fogTintHex.slice(1, 3), 16);
  const tintG = Number.parseInt(settings.fogTintHex.slice(3, 5), 16);
  const tintB = Number.parseInt(settings.fogTintHex.slice(5, 7), 16);
  const tintPacked = tintR | (tintG << 8) | (tintB << 16);
  const fogNear = settings.fogNearMeters;
  const fogFar = settings.fogFarMeters;

  let color: Uint8ClampedArray;
  let shadow: Uint8ClampedArray;
  let depth: Uint8ClampedArray;
  const wasmLayers = tryWasmAssembleSixPassLtLayers({
    pixelCount,
    flatColorRgba,
    shadowRgba,
    linearDepth,
    near,
    far,
    fogNear,
    fogFar,
    tintRgbPacked: tintPacked,
  });
  if (wasmLayers && !wasmLayers.ok) {
    throw new RangeError("6패스 선형 깊이는 0..1이어야 해요.");
  }
  if (wasmLayers?.ok) {
    color = wasmLayers.color;
    shadow = wasmLayers.shadow;
    depth = wasmLayers.depth;
  } else {
    for (let pixel = 0; pixel < pixelCount; pixel += 1) {
      const value = linearDepth[pixel];
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError("6패스 선형 깊이는 0..1이어야 해요.");
    }
    color = new Uint8ClampedArray(flatColorRgba);
    shadow = new Uint8ClampedArray(color.length);
    depth = new Uint8ClampedArray(color.length);
    const color32 = new Uint32Array(color.buffer);
    const depth32 = IS_LITTLE_ENDIAN ? new Uint32Array(depth.buffer) : null;
    const depthRange = far - near;
    const invFogRange = 1 / (fogFar - fogNear);
    for (let pixel = 0; pixel < pixelCount; pixel += 1) {
      const offset = pixel * 4;
      const sourceAlpha = color[offset + 3];
      if (!sourceAlpha) {
        color32[pixel] = 0;
        continue;
      }
      const shadowAlpha = shadowRgba[offset + 3];
      if (shadowAlpha) {
        shadow[offset + 3] = multiplyStudioBg3dByteRounded(shadowAlpha, sourceAlpha);
      }
      const distance = near + (linearDepth[pixel] ?? 0) * depthRange;
      let depthAlpha: number;
      if (distance <= fogNear) {
        depthAlpha = 0;
      } else if (distance >= fogFar) {
        depthAlpha = sourceAlpha;
      } else {
        depthAlpha = Math.round((distance - fogNear) * invFogRange * sourceAlpha);
      }
      if (depth32) {
        depth32[pixel] = (tintPacked | (depthAlpha << 24)) >>> 0;
      } else {
        depth[offset] = tintR;
        depth[offset + 1] = tintG;
        depth[offset + 2] = tintB;
        depth[offset + 3] = depthAlpha;
      }
    }
  }
  const dataByRole = {
    color, shadow, depth,
    tone: generated.toneLayer?.data ?? new Uint8ClampedArray(color.length),
    "texture-line": generated.textureLayer?.data ?? new Uint8ClampedArray(color.length),
    "main-line": generated.mainLayer?.data ?? new Uint8ClampedArray(color.length),
  };
  return buildSketchUpWebtoonSixPassLtRecipe().map((recipe) => ({
    role: recipe.role,
    width: input.width,
    height: input.height,
    data: dataByRole[recipe.role],
    blendMode: recipe.blendMode,
    opacity: recipe.role === "shadow" ? settings.shadowOpacity : recipe.role === "depth" ? settings.depthFogOpacity : recipe.opacity,
    visible: recipe.visibleByDefault,
  }));
}
