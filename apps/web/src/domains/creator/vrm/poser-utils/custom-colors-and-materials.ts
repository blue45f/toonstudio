import * as THREE from "three";

import { isStudioAuthoredAttachment, isStudioVrmAttachmentMaterial } from "../studio-vrm-authored-attachment";
import { classifyMeshName } from "../studio-vrm-costume";
import { applyStudioVrmEmissiveFx, studioVrmEmissivePaintOriginal } from "../studio-vrm-emissive-paint";
import {
  VRM_MATERIAL_FX_SHADE_OVERRIDE,
  classifyVrmCustomColorPartForMaterial,
  readVrmPristineShadeColor,
  resolveVrmCustomColorHex,
  restoreVrmShadeColor,
  syncVrmSkinToneShade,
} from "../studio-vrm-custom-color-target";
import {
  isStudioVrmMtoonMaterial,
  type StudioVrmMtoonBrand,
} from "../studio-vrm-mtoon-brand";
import { refreshStudioVrmPropMaterialFx } from "../studio-vrm-prop-material-fx";

import type { VRM } from "@pixiv/three-vrm";

/** Mannequin clay gray — never cache as native albedo factor. */
export const STUDIO_VRM_MANNEQUIN_COLOR_HEX = "#b7b2a8" as const;

function colorHexLower(color: THREE.Color): string {
  return `#${color.getHexString().toLowerCase()}`;
}

export function isVrmMannequinPaintColor(color: THREE.Color): boolean {
  return colorHexLower(color) === STUDIO_VRM_MANNEQUIN_COLOR_HEX;
}

/** Near-black lit factors multiply texture albedo to pure black — refuse as "native". */
export function isVrmNearBlackLitColor(color: THREE.Color): boolean {
  return color.r <= 0.02 && color.g <= 0.02 && color.b <= 0.02;
}

// 사용자 색 부위 분류는 피부색 규칙과 함께 studio-vrm-custom-color-target.ts 로 옮겼다(같은 이름으로 다시 내보냄).
export { classifyVrmCustomColorPart, classifyVrmCustomColorPartForMaterial } from "../studio-vrm-custom-color-target";

function isActiveCustomColorHex(hex: string | undefined): hex is string {
  if (!hex || typeof hex !== "string") return false;
  const normalized = hex.trim().toLowerCase();
  return normalized !== "" && normalized !== "#ffffff" && normalized !== "#fff";
}

// 본 이름이 들어간 소매·바지와 머리에 붙인 장식을 피부나 머리카락으로 오인하지 않는다.
function isVrmCustomColorMesh(object: THREE.Object3D): object is THREE.Mesh {
  return (object as Partial<THREE.Mesh>).isMesh === true && !isStudioAuthoredAttachment(object);
}

function isVrmCustomColorMaterial(mat: THREE.Material & { isOutline?: boolean }): boolean {
  return mat.isOutline !== true && !isStudioVrmAttachmentMaterial(mat);
}

type VrmCustomColorReadableTexture = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  lowLuma: number;
  highLuma: number;
};

type VrmCustomColorTextureState = {
  originalMap: THREE.Texture;
  originalShadeMultiplyTexture: THREE.Texture | null | undefined;
  generatedMap: THREE.DataTexture;
  targetHex: string;
};

type VrmCustomColorTexturedMaterial = THREE.Material & {
  color?: THREE.Color;
  map?: THREE.Texture | null;
  shadeMultiplyTexture?: THREE.Texture | null;
  userData: Record<string, unknown>;
};

const VRM_CUSTOM_COLOR_TEXTURE_STATE_KEY = "__vrmCustomColorTextureState";
const VRM_CUSTOM_COLOR_TEXTURE_MAX_PIXELS = 4096 * 4096;
const vrmCustomColorTextureAnalysisCache = new WeakMap<
  THREE.Texture,
  VrmCustomColorReadableTexture | null
>();

function vrmCustomColorTextureLuma(r: number, g: number, b: number): number {
  return Math.round((54 * r + 183 * g + 19 * b) / 256);
}

function vrmCustomColorTexturePercentile(
  histogram: Uint32Array,
  visiblePixels: number,
  percentile: number,
): number {
  const target = Math.max(1, Math.ceil(visiblePixels * percentile));
  let accumulated = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    accumulated += histogram[value] ?? 0;
    if (accumulated >= target) return value;
  }
  return 255;
}

function analyzeVrmCustomColorTexture(
  texture: THREE.Texture,
): VrmCustomColorReadableTexture | null {
  if (vrmCustomColorTextureAnalysisCache.has(texture)) {
    return vrmCustomColorTextureAnalysisCache.get(texture) ?? null;
  }

  const image = texture.image as {
    width?: unknown;
    height?: unknown;
    data?: unknown;
  } | null | undefined;
  const width = typeof image?.width === "number" ? Math.floor(image.width) : 0;
  const height = typeof image?.height === "number" ? Math.floor(image.height) : 0;
  const pixelCount = width * height;
  if (
    width <= 0
    || height <= 0
    || !Number.isSafeInteger(pixelCount)
    || pixelCount > VRM_CUSTOM_COLOR_TEXTURE_MAX_PIXELS
  ) {
    vrmCustomColorTextureAnalysisCache.set(texture, null);
    return null;
  }

  let pixels: Uint8ClampedArray | null = null;
  if (
    (image?.data instanceof Uint8Array || image?.data instanceof Uint8ClampedArray)
    && image.data.byteLength === pixelCount * 4
    && texture.format === THREE.RGBAFormat
    && texture.type === THREE.UnsignedByteType
  ) {
    pixels = new Uint8ClampedArray(image.data.byteLength);
    pixels.set(image.data);
  } else if (typeof document !== "undefined") {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context) {
        context.drawImage(image as CanvasImageSource, 0, 0, width, height);
        const source = context.getImageData(0, 0, width, height).data;
        pixels = new Uint8ClampedArray(source.length);
        pixels.set(source);
      }
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      pixels = null;
    }
  }

  if (!pixels) {
    vrmCustomColorTextureAnalysisCache.set(texture, null);
    return null;
  }

  const histogram = new Uint32Array(256);
  let visiblePixels = 0;
  let lumaTotal = 0;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if ((pixels[offset + 3] ?? 0) < 16) continue;
    const luma = vrmCustomColorTextureLuma(
      pixels[offset] ?? 0,
      pixels[offset + 1] ?? 0,
      pixels[offset + 2] ?? 0,
    );
    histogram[luma] = (histogram[luma] ?? 0) + 1;
    lumaTotal += luma;
    visiblePixels += 1;
  }

  if (visiblePixels === 0) {
    vrmCustomColorTextureAnalysisCache.set(texture, null);
    return null;
  }

  const averageLuma = lumaTotal / visiblePixels;
  const highLuma = vrmCustomColorTexturePercentile(histogram, visiblePixels, 0.9);
  // Light albedo already accepts the normal material-color multiply path. Only synthesize
  // a replacement for dark maps where multiplication cannot reveal the requested hue.
  if (averageLuma > 82 || highLuma > 140) {
    vrmCustomColorTextureAnalysisCache.set(texture, null);
    return null;
  }

  const readable = {
    width,
    height,
    data: pixels,
    lowLuma: vrmCustomColorTexturePercentile(histogram, visiblePixels, 0.05),
    highLuma,
  };
  vrmCustomColorTextureAnalysisCache.set(texture, readable);
  return readable;
}

function parseVrmCustomColorRgb(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/iu.exec(hex.trim());
  if (!match?.[1]) return null;
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function writeVrmCustomColorTexturePixels(
  target: Uint8Array,
  readable: VrmCustomColorReadableTexture,
  hex: string,
): boolean {
  const rgb = parseVrmCustomColorRgb(hex);
  if (!rgb || target.byteLength !== readable.data.byteLength) return false;
  const [targetR, targetG, targetB] = rgb;
  const span = Math.max(24, readable.highLuma - readable.lowLuma);
  for (let offset = 0; offset < readable.data.length; offset += 4) {
    const sourceR = readable.data[offset] ?? 0;
    const sourceG = readable.data[offset + 1] ?? 0;
    const sourceB = readable.data[offset + 2] ?? 0;
    const luma = vrmCustomColorTextureLuma(sourceR, sourceG, sourceB);
    const detail = THREE.MathUtils.clamp((luma - readable.lowLuma) / span, 0, 1);
    // Even a pure-black albedo receives 45% of the requested color, while native
    // highlights reach the full target. This preserves folds without black × tint collapse.
    const brightness = 0.45 + 0.55 * detail;
    target[offset] = Math.round(targetR * brightness);
    target[offset + 1] = Math.round(targetG * brightness);
    target[offset + 2] = Math.round(targetB * brightness);
    target[offset + 3] = readable.data[offset + 3] ?? 0;
  }
  return true;
}

function copyVrmCustomColorTextureSampling(
  source: THREE.Texture,
  target: THREE.DataTexture,
): void {
  if (source.matrixAutoUpdate) source.updateMatrix();
  target.mapping = source.mapping;
  target.channel = source.channel;
  target.wrapS = source.wrapS;
  target.wrapT = source.wrapT;
  target.magFilter = source.magFilter;
  target.minFilter = source.minFilter;
  target.anisotropy = source.anisotropy;
  target.colorSpace = source.colorSpace;
  target.offset.copy(source.offset);
  target.repeat.copy(source.repeat);
  target.center.copy(source.center);
  target.rotation = source.rotation;
  target.matrixAutoUpdate = source.matrixAutoUpdate;
  target.matrix.copy(source.matrix);
  target.generateMipmaps = source.generateMipmaps;
  target.premultiplyAlpha = source.premultiplyAlpha;
  target.unpackAlignment = source.unpackAlignment;
  target.flipY = source.flipY;
  target.name = source.name
    ? `${source.name} · Studio custom color`
    : "Studio VRM custom color";
}

function restoreVrmCustomColorTexture(material: VrmCustomColorTexturedMaterial): boolean {
  const state = material.userData[VRM_CUSTOM_COLOR_TEXTURE_STATE_KEY] as
    | VrmCustomColorTextureState
    | undefined;
  if (!state) return false;
  if (material.map === state.generatedMap) material.map = state.originalMap;
  if (material.shadeMultiplyTexture === state.generatedMap) {
    material.shadeMultiplyTexture = state.originalShadeMultiplyTexture;
  }
  state.generatedMap.dispose();
  delete material.userData[VRM_CUSTOM_COLOR_TEXTURE_STATE_KEY];
  material.needsUpdate = true;
  return true;
}

function applyVrmCustomColorTexture(
  material: VrmCustomColorTexturedMaterial,
  targetHex: string,
): boolean {
  let state = material.userData[VRM_CUSTOM_COLOR_TEXTURE_STATE_KEY] as
    | VrmCustomColorTextureState
    | undefined;
  if (
    state
    && material.map !== state.generatedMap
    && material.map !== state.originalMap
  ) {
    state.generatedMap.dispose();
    delete material.userData[VRM_CUSTOM_COLOR_TEXTURE_STATE_KEY];
    state = undefined;
  }

  const originalMap = state?.originalMap ?? material.map;
  if (!originalMap) {
    if (state) restoreVrmCustomColorTexture(material);
    return false;
  }
  const readable = analyzeVrmCustomColorTexture(originalMap);
  if (!readable) {
    if (state) restoreVrmCustomColorTexture(material);
    return false;
  }

  if (!state) {
    const data = new Uint8Array(readable.data.byteLength);
    const generatedMap = new THREE.DataTexture(
      data,
      readable.width,
      readable.height,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    copyVrmCustomColorTextureSampling(originalMap, generatedMap);
    state = {
      originalMap,
      originalShadeMultiplyTexture: material.shadeMultiplyTexture,
      generatedMap,
      targetHex: "",
    };
    material.userData[VRM_CUSTOM_COLOR_TEXTURE_STATE_KEY] = state;
  }

  if (state.targetHex !== targetHex) {
    const target = (state.generatedMap.image as { data: Uint8Array }).data;
    if (!writeVrmCustomColorTexturePixels(target, readable, targetHex)) {
      restoreVrmCustomColorTexture(material);
      return false;
    }
    state.targetHex = targetHex;
    state.generatedMap.needsUpdate = true;
  }
  material.map = state.generatedMap;
  if (state.originalShadeMultiplyTexture === state.originalMap) {
    material.shadeMultiplyTexture = state.generatedMap;
  }
  material.needsUpdate = true;
  return true;
}

export function scrubVrmMannequinColorCaches(vrm: VRM) {
  vrm.scene.traverse((obj) => {
    if (!(obj as Partial<THREE.Mesh>).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of materials) {
      if (!mat?.userData) continue;
      mat.userData.__vrmMannequinActive = false;
      const original = mat.userData.__vrmCustomColorOriginal as THREE.Color | undefined;
      if (original && (isVrmMannequinPaintColor(original) || isVrmNearBlackLitColor(original))) {
        delete mat.userData.__vrmCustomColorOriginal;
        mat.userData.__vrmCustomColorApplied = false;
      }
    }
  });
}

/**
 * Safety net for "original clothes flash then pure black":
 * textured materials whose lit factor collapsed to near-black (color × map = black).
 * Skips mannequin paint, outline materials, and materials with an active custom recolor.
 * Returns how many materials were repaired.
 */
export function repairVrmTexturedNearBlackLitFactors(vrm: Pick<VRM, "scene">): number {
  let repaired = 0;
  vrm.scene.traverse((mesh) => {
    if (!isVrmCustomColorMesh(mesh)) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of materials) {
      const colored: VrmCustomColorTexturedMaterial = mat;
      if (!colored?.color || !colored.map) continue;
      if (colored.userData.__vrmMannequinActive === true) continue;
      if (!isVrmCustomColorMaterial(colored)) continue;
      if (colored.userData.__vrmCustomColorApplied === true) continue;
      if (colored.userData.__vrmCostumeRecolorApplied === true) continue;
      if (!isVrmNearBlackLitColor(colored.color) && !isVrmMannequinPaintColor(colored.color)) continue;
      colored.color.set("#ffffff");
      colored.needsUpdate = true;
      if (colored.userData.__vrmCustomColorOriginal) {
        delete colored.userData.__vrmCustomColorOriginal;
      }
      repaired += 1;
    }
  });
  return repaired;
}

/** 한 메시에 섞인 피부와 의상을 재질별로 염색하고, 모든 피부 재질을 반영한 뒤 소품의 명암을 맞춘다. */
export function applyVrmCustomColors(vrm: Pick<VRM, "scene">, customColors: Record<string, string>) {
  let skinChanged = false;
  vrm.scene.traverse((mesh) => {
    if (!isVrmCustomColorMesh(mesh)) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    materials.forEach((mat) => {
      const colored: VrmCustomColorTexturedMaterial = mat;
      if (!colored?.color || !isVrmCustomColorMaterial(colored)) return;
      if (colored.userData.__vrmMannequinActive === true) return;

      const part = classifyVrmCustomColorPartForMaterial(mesh.name, colored.name);
      const customHex = resolveVrmCustomColorHex(part, colored.name, customColors);
      const hasCustom = isActiveCustomColorHex(customHex);
      let original = colored.userData.__vrmCustomColorOriginal as THREE.Color | undefined;

      if (original && (isVrmMannequinPaintColor(original) || isVrmNearBlackLitColor(original))) {
        delete colored.userData.__vrmCustomColorOriginal;
        colored.userData.__vrmCustomColorApplied = false;
        original = undefined;
      }

      if (hasCustom) {
        if (!original) {
          if (isVrmMannequinPaintColor(colored.color) || isVrmNearBlackLitColor(colored.color)) {
            // Prefer white lit factor so textured clothing keeps albedo under a tint.
            original = new THREE.Color("#ffffff");
          } else {
            original = colored.color.clone();
          }
          colored.userData.__vrmCustomColorOriginal = original;
        }
        const textureColorApplied = applyVrmCustomColorTexture(colored, customHex);
        colored.color.set(textureColorApplied ? "#ffffff" : customHex);
        // 피부는 그림자 색도 같은 비율로(어두운 텍스처 경로는 그림자 텍스처가 이미 함께 바뀐다).
        if (syncVrmSkinToneShade(colored, colored.name, textureColorApplied ? null : customHex)) skinChanged = true;
        colored.needsUpdate = true;
        colored.userData.__vrmCustomColorApplied = true;
        return;
      }

      restoreVrmCustomColorTexture(colored);
      if (syncVrmSkinToneShade(colored, colored.name, null)) skinChanged = true;
      if (colored.userData.__vrmCustomColorApplied === true && original) {
        colored.color.copy(original);
        colored.needsUpdate = true;
        colored.userData.__vrmCustomColorApplied = false;
      }
    });
  });

  // 원본의 검게 변한 텍스처만 보정한다. 사용자가 고른 짙은 의상·소품 색은 유지한다.
  repairVrmTexturedNearBlackLitFactors(vrm);
  if (skinChanged) refreshStudioVrmPropMaterialFx(vrm, "skin");
}

// ── 재질 효과(MToon 셰이딩/외곽선/림라이트) ─────────────────────────────

export type VrmMaterialFx = {
  shadeColor: string | null; // shadeColorFactor — 그림자(셰이딩) 색, 베이스 색과 별개
  outlineColor: string | null; // outlineColorFactor — 외곽선/선화 색
  rimColor: string | null; // parametricRimColorFactor — 림 라이트(윤곽 발광) 색
  rimIntensity: number; // rimLightingMixFactor 0-1 — rimColor 없이 세팅해도 안 보이므로 페어드 슬라이더 필수
  emissiveColor: string | null; // emissive — 발광 색(야광/네온 연출)
  emissiveIntensity: number; // emissiveIntensity 0-1
};

export const DEFAULT_VRM_MATERIAL_FX: VrmMaterialFx = {
  shadeColor: null,
  outlineColor: null,
  rimColor: null,
  rimIntensity: 0,
  emissiveColor: null,
  emissiveIntensity: 0,
};

// 간접 의존성을 가져오지 않고 WebGL과 WebGPU가 공유하는 MToon 유니폼만 구조적으로 읽는다.
interface MToonUniformMaterial extends StudioVrmMtoonBrand {
  shadeColorFactor?: THREE.Color;
  outlineColorFactor?: THREE.Color;
  parametricRimColorFactor?: THREE.Color;
  rimLightingMixFactor?: number;
  emissive?: THREE.Color;
  emissiveIntensity?: number;
}

/** VRM 씬에 MToon 재질이 하나라도 있는지 — 재질 효과 섹션의 표시 가드에 쓰인다. */
export function hasVrmMToonMaterial(vrm: VRM): boolean {
  let found = false;
  vrm.scene.traverse((obj) => {
    if (found || !(obj as Partial<THREE.Mesh>).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.some((m) => isStudioVrmMtoonMaterial(m as MToonUniformMaterial | undefined))) {
      found = true;
    }
  });
  return found;
}

interface VrmMaterialFxOriginal {
  shadeColor?: THREE.Color;
  outlineColor?: THREE.Color;
  rimColor?: THREE.Color;
  rimIntensity?: number;
  emissiveColor?: THREE.Color;
  emissiveIntensity?: number;
}

/**
 * MToon 재질의 그림자·외곽선·림라이트·발광 색/강도 유니폼을 적용한다.
 * 표준 재질(MeshStandardMaterial 등)에는 해당 유니폼이 없어 자동으로 건너뛴다.
 * 정점/지오메트리는 절대 건드리지 않는다 — 재질 색상 유니폼만 갱신.
 *
 * fx 필드가 꺼지면(falsy) 단순히 아무 일도 안 하면 이전에 적용해 둔 색이 그대로 남아 "끄기"/
 * "초기화" 버튼이 시각적으로 무효과가 된다 — 그래서 재질(mat.userData)에 원본 유니폼 값을 최초
 * 1회만 캐시해 두고, 필드가 꺼진 경우 그 원본으로 되돌린다.
 */
export function applyVrmMaterialFx(vrm: VRM, fx: VrmMaterialFx) {
  if (vrm.scene?.userData) vrm.scene.userData.__studioVrmActiveMaterialFx = { ...fx };
  vrm.scene.traverse((obj) => {
    if (!(obj as Partial<THREE.Mesh>).isMesh) return;
    const mesh = obj as THREE.Mesh;
    // 눈/얼굴 하이라이트 텍스처 보호(의상 보호 로직과 동일).
    const { protected: guard } = classifyMeshName(mesh.name);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    materials.forEach((m) => {
      const mat = m as THREE.Material & MToonUniformMaterial & { userData: Record<string, unknown> };
      // MToon 전용 유니폼 — 표준 재질(MeshStandardMaterial 등)엔 없다. WebGPU 노드 포트도 같은
      // 유니폼을 갖지만 브랜드 플래그가 달라, 여기서 놓치면 캐릭터가 오류 없이 무보정으로 남는다.
      if (!isStudioVrmMtoonMaterial(mat)) return;

      let original = mat.userData.__vrmMaterialFxOriginal as VrmMaterialFxOriginal | undefined;
      if (!original) {
        const paint = studioVrmEmissivePaintOriginal(mat);
        original = {
          shadeColor: readVrmPristineShadeColor(mat)?.clone(),
          outlineColor: mat.outlineColorFactor?.clone(),
          rimColor: mat.parametricRimColorFactor?.clone(),
          rimIntensity: mat.rimLightingMixFactor,
          emissiveColor: (paint?.emissiveColor ?? mat.emissive)?.clone(),
          emissiveIntensity: paint?.emissiveIntensity ?? mat.emissiveIntensity,
        };
        mat.userData.__vrmMaterialFxOriginal = original;
      }

      mat.userData[VRM_MATERIAL_FX_SHADE_OVERRIDE] = Boolean(fx.shadeColor);
      if (fx.shadeColor) mat.shadeColorFactor?.set(fx.shadeColor);
      else if (original.shadeColor) restoreVrmShadeColor(mat, original.shadeColor);

      if (fx.outlineColor) mat.outlineColorFactor?.set(fx.outlineColor);
      else if (original.outlineColor) mat.outlineColorFactor?.copy(original.outlineColor);

      if (fx.rimColor) {
        mat.parametricRimColorFactor?.set(fx.rimColor);
        mat.rimLightingMixFactor = fx.rimIntensity;
      } else {
        if (original.rimColor) mat.parametricRimColorFactor?.copy(original.rimColor);
        if (original.rimIntensity !== undefined) mat.rimLightingMixFactor = original.rimIntensity;
      }

      if (guard !== "eye" && guard !== "face") {
        applyStudioVrmEmissiveFx(mat, fx, original);
      }
      mat.needsUpdate = true;
    });
  });
  refreshStudioVrmPropMaterialFx(vrm);
}
