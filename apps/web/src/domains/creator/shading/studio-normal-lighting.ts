import { isNormalLightingSettings } from "@toonstudio/contracts/studio-normal-lighting";
import type { NormalMapConvention, NormalLightingLight, NormalLightingSettings } from "@toonstudio/contracts/studio-normal-lighting";
import { createStudioMultiLightSurfaceRecipe } from "../workspace/multi-light-surface-provider";
import { composeStudioShadingBake } from "./studio-shading-layer-commit-plan";

import type { StudioImageDataLike } from "../filter/filters";
import type { StudioMultiLightSurfaceImage, StudioMultiLightSurfaceLightInput, StudioMultiLightSurfaceNormalMap, StudioMultiLightSurfaceRecipe } from "../workspace/multi-light-surface-provider";

export type { NormalMapConvention, NormalLightingLight, NormalLightingSettings } from "@toonstudio/contracts/studio-normal-lighting";

export const NORMAL_LIGHTING_MAX_PIXELS = 4_194_304;
export const NORMAL_LIGHTING_MAX_LIGHTS = 8;
export interface NormalLightingResult {
  readonly shadow: StudioImageDataLike;
  readonly light: StudioImageDataLike;
  readonly baked: StudioImageDataLike;
  readonly canSplit: boolean;
}
export function createNormalLightingLight(id: string): NormalLightingLight {
  return { id, kind: "directional", enabled: true, color: "#fff1d6", intensity: 1,
    azimuth: 315, elevation: 45, x: 50, y: 20, height: 65, targetX: 50, targetY: 50, range: 200, cone: 45,
    backlightStrength: 0, rimStrength: 0, rimPower: 4 };
}
export const DEFAULT_NORMAL_LIGHTING: NormalLightingSettings = {
  lights: [createNormalLightingLight("key")], ambient: 0.35, ambientColor: "#ffffff", convention: "opengl",
};

export function validateNormalLightingRaster(image: StudioImageDataLike): void {
  const pixels = image.width * image.height;
  if (!Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height)
    || image.width < 1 || image.height < 1 || image.width > 16_384 || image.height > 16_384
    || pixels > NORMAL_LIGHTING_MAX_PIXELS || !(image.data instanceof Uint8ClampedArray)
    || image.data.length !== pixels * 4) throw new Error("invalid-image");
}
function bounded(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || value < min || value > max) throw new Error("invalid-settings");
  return value;
}
function linear(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}
function srgb(value: number): number {
  const v = Math.min(1, Math.max(0, value));
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
}
function color(value: string): readonly [number, number, number] {
  if (!/^#[0-9a-f]{6}$/iu.test(value)) throw new Error("invalid-settings");
  return [linear(parseInt(value.slice(1, 3), 16)), linear(parseInt(value.slice(3, 5), 16)), linear(parseInt(value.slice(5, 7), 16))];
}

/** 원본 RGB만 scene-linear로 바꾼다. 알파는 별도 직선 값이며 원본 배열은 바꾸지 않는다. */
export function normalLightingSource(image: StudioImageDataLike): StudioMultiLightSurfaceImage {
  validateNormalLightingRaster(image);
  const data = new Float32Array(image.data.length);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = linear(image.data[i]); data[i + 1] = linear(image.data[i + 1]); data[i + 2] = linear(image.data[i + 2]);
    data[i + 3] = image.data[i + 3] / 255;
  }
  return { kind: "studio-multi-light-surface-image", version: 1, width: image.width, height: image.height,
    colorContract: "scene-linear-straight-rgba-f32", data };
}

/** RGB 법선은 색이 아닌 데이터다. 감마 변환 없이 디코드하고 워커의 Y 아래 좌표로 맞춘다. */
export function normalLightingNormalMap(source: StudioImageDataLike, normal: StudioImageDataLike, convention: NormalMapConvention): StudioMultiLightSurfaceNormalMap {
  validateNormalLightingRaster(source); validateNormalLightingRaster(normal);
  if (source.width !== normal.width || source.height !== normal.height) throw new Error("normal-size");
  if (convention !== "opengl" && convention !== "directx") throw new Error("invalid-settings");
  const data = new Float32Array(source.width * source.height * 3);
  for (let i = 0, n = 0; i < normal.data.length; i += 4, n += 3) {
    if (source.data[i + 3] === 0) { data[n + 2] = 1; continue; }
    if (normal.data[i + 3] === 0) throw new Error("normal-empty");
    const x = normal.data[i] / 127.5 - 1;
    const y = (normal.data[i + 1] / 127.5 - 1) * (convention === "opengl" ? -1 : 1);
    const z = normal.data[i + 2] / 127.5 - 1;
    const length = Math.hypot(x, y, z);
    if (length < 0.1) throw new Error("normal-vector");
    data[n] = x / length; data[n + 1] = y / length; data[n + 2] = z / length;
  }
  return { kind: "studio-multi-light-surface-normal-map", version: 1, space: "surface",
    width: source.width, height: source.height, data };
}

/** 미리보기와 본출력은 같은 정규화 위치를 사용한다. 광원 위치의 단위는 원본 폭·높이의 백분율이다. */
export function normalLightingRecipe(settings: NormalLightingSettings, width: number, height: number, hasNormalMap: boolean): StudioMultiLightSurfaceRecipe {
  if (settings.lights.length > NORMAL_LIGHTING_MAX_LIGHTS) throw new Error("too-many-lights");
  if (!isNormalLightingSettings(settings)) throw new Error("invalid-settings");
  bounded(width, 1, 16_384); bounded(height, 1, 16_384);
  const edge = Math.max(width, height);
  const lights: StudioMultiLightSurfaceLightInput[] = [];
  const ids = new Set<string>();
  for (const light of settings.lights) {
    if (!light.id || ids.has(light.id)) throw new Error("invalid-settings");
    ids.add(light.id);
    const intensity = bounded(light.intensity, 0, 4);
    const rgb = color(light.color);
    if (!light.enabled) continue;
    const artistic = { backlightStrength: light.backlightStrength ?? 0, rimStrength: light.rimStrength ?? 0, rimPower: light.rimPower ?? 4 };
    const extra = artistic.backlightStrength > 0 || artistic.rimStrength > 0 ? { artistic } : {};
    if (light.kind === "directional") {
      const angle = bounded(light.azimuth, 0, 360) * Math.PI / 180;
      const elevation = bounded(light.elevation, -90, 90) * Math.PI / 180;
      lights.push({ id: light.id, kind: "directional", intensity, color: rgb,
        direction: [Math.sin(angle) * Math.cos(elevation), -Math.cos(angle) * Math.cos(elevation), Math.sin(elevation)], ...extra });
    } else if (light.kind === "point" || light.kind === "spot") {
      const position = [bounded(light.x, -100, 200) * width / 100, bounded(light.y, -100, 200) * height / 100,
        bounded(light.height, -200, 200) * edge / 100] as const;
      const attenuation = { kind: "smooth-range" as const, range: bounded(light.range, 1, 400) * edge / 100, minimumDistance: 1 };
      if (light.kind === "point") lights.push({ id: light.id, kind: "point", intensity, color: rgb, position, attenuation, ...extra });
      else {
        const cone = bounded(light.cone, 5, 85);
        lights.push({ id: light.id, kind: "spot", intensity, color: rgb, position, attenuation,
          direction: [bounded(light.targetX, -100, 200) * width / 100 - position[0],
            bounded(light.targetY, -100, 200) * height / 100 - position[1], -position[2]],
          innerConeDegrees: cone * 0.65, outerConeDegrees: cone, ...extra });
      }
    } else throw new Error("invalid-settings");
  }
  // 워커 계약은 광원 한 개 이상이다. 꺼진 리그는 세기 0인 광원으로 주변광만 계산한다.
  if (lights.length === 0) lights.push({ id: "ambient-only", kind: "directional", direction: [0, 0, 1], color: [1, 1, 1], intensity: 0 });
  const created = createStudioMultiLightSurfaceRecipe({
    height: { source: "source", channel: "luminance", midpoint: 0, scale: 0 },
    normal: hasNormalMap ? { source: "height-and-map", strength: 1 } : { source: "height" },
    material: { tint: [1, 1, 1], diffuseStrength: 1, specularStrength: 0, roughness: { source: "constant", value: 0.8 }, metalness: { source: "constant", value: 0 } },
    ambient: { color: color(settings.ambientColor), intensity: bounded(settings.ambient, 0, 2) }, lights,
  });
  if (created.status !== "ready") throw new Error("invalid-settings");
  return created.recipe;
}

/** 같은 크기 8비트 결과를 곱하기 그림자와 스크린 빛으로 분리한다. 굽기도 같은 합성식을 사용한다. */
export function splitNormalLightingResult(source: StudioImageDataLike, output: StudioMultiLightSurfaceImage): NormalLightingResult {
  validateNormalLightingRaster(source);
  if (output.width !== source.width || output.height !== source.height || output.data.length !== source.data.length
    || output.colorContract !== "scene-linear-straight-rgba-f32") throw new Error("invalid-output");
  const shadowData = new Uint8ClampedArray(source.data.length);
  const lightData = new Uint8ClampedArray(source.data.length);
  let canSplit = true;
  for (let i = 0; i < source.data.length; i += 4) {
    const alpha = source.data[i + 3];
    if (!Number.isFinite(output.data[i + 3]) || Math.abs(output.data[i + 3] - alpha / 255) > 1e-6) throw new Error("invalid-output");
    if (alpha !== 0 && alpha !== 255) canSplit = false;
    for (let c = 0; c < 3; c += 1) {
      const v = output.data[i + c];
      if (!Number.isFinite(v) || v < 0) throw new Error("invalid-output");
      const base = source.data[i + c];
      const target = srgb(v);
      shadowData[i + c] = target < base && base > 0 ? Math.round(target / base * 255) : 255;
      lightData[i + c] = target > base && base < 255 ? Math.round((target - base) / (255 - base) * 255) : 0;
    }
    // 반투명 원본의 분리 레이어는 UI에서 막는다. 굽기는 source alpha를 그대로 보존한다.
    shadowData[i + 3] = alpha > 0 ? 255 : 0;
    lightData[i + 3] = alpha > 0 ? 255 : 0;
  }
  const shadow = { width: source.width, height: source.height, data: shadowData };
  const light = { width: source.width, height: source.height, data: lightData };
  return { shadow, light, baked: composeStudioShadingBake(source, shadow, light, "multiply"), canSplit };
}

/** 미리보기 표본은 종횡비를 보존하고 노멀맵과 정확히 같은 좌표에서 읽는다. */
export function sampleNormalLightingRaster(source: StudioImageDataLike, maxSide = 320): StudioImageDataLike {
  validateNormalLightingRaster(source);
  bounded(maxSide, 1, 16_384);
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const at = (Math.min(source.height - 1, Math.floor((y + 0.5) / scale)) * source.width
      + Math.min(source.width - 1, Math.floor((x + 0.5) / scale))) * 4;
    data.set(source.data.subarray(at, at + 4), (y * width + x) * 4);
  }
  return { width, height, data };
}
