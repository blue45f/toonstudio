/**
 * 커스텀 파츠(헤어·워드로브·XPBD 스커트·GLB/절차 소품·씬 소품)의 MToon/NPR 통합 재질·법선·동기화 엔진.
 *
 * VRM 본체는 `MToonMaterial` 셀 셰이딩 + 외곽선을 쓰지만, 커스텀 파츠가 원시 PBR(`MeshStandardMaterial`·
 * `MeshPhysicalMaterial`)이나 `MeshToonMaterial` + 반투명 `MeshBasicMaterial` 외곽선으로 섞여 들어가면
 * IBL 부재로 금속이 검게 무너지고, 음영/림라이트/외곽선/알파 정렬이 본체와 어긋나 품질이 급락한다.
 * 이 모듈은 본체 VRM의 실제 MToon 프로필을 샘플링해 모든 커스텀 파츠를 동일한 MToon 셰이딩·
 * 용접 법선 외곽선·매트캡 하이라이트·실시간 MaterialFx/MToon 컨트롤 계약으로 통합한다.
 */
import type { MToonMaterial, VRM } from "@pixiv/three-vrm";
import { StudioMToonMaterial } from "../mesh-materials/studio-mtoon-webgl-runtime";
import * as THREE from "three";

import {
  isStudioVrmCustomPart,
  STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY,
  STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY,
} from "./studio-vrm-authored-attachment";
import { restoreVrmShadeColor } from "./studio-vrm-custom-color-target";
import {
  createStudioVrmFeatheredDiscAlphaTexture,
  createStudioVrmGarmentWeaveNormalTexture,
  createStudioVrmHairAngelRingMatcapTexture,
  createStudioVrmHairStrandAlbedoTexture,
  createStudioVrmHairStrandNormalTexture,
  createStudioVrmSmoothOutlineGeometry,
  createStudioVrmSpecularMatcapTexture,
  smoothStudioVrmCoincidentNormals,
} from "./studio-vrm-custom-part-geometry";
import { hairShineLevel } from "./studio-vrm-hair-strand-textures";
import { patchStudioVrmMToonVertexColorShader } from "./studio-vrm-vertex-color";
import { isStudioVrmMtoonMaterial } from "./studio-vrm-mtoon-brand";
import { bindStudioVrmPropMaterialFx, refreshStudioVrmPropMaterialFx } from "./studio-vrm-prop-material-fx";
import {
  applyStudioVrmMtoonControls,
  resetStudioVrmMtoonControls,
  STUDIO_VRM_MTOON_ORIGINAL_KEY,
  type StudioVrmMtoonControls,
  type StudioVrmMtoonOutlineWidthMode,
} from "./studio-vrm-mtoon-controls";
import {
  WARDROBE_FABRICS,
  wardrobeFabricById,
  type GarmentPart,
  type WardrobeEquip,
} from "./studio-vrm-wardrobe";

export {
  createStudioVrmFeatheredDiscAlphaTexture,
  createStudioVrmGarmentWeaveNormalTexture,
  createStudioVrmHairAngelRingMatcapTexture,
  createStudioVrmHairStrandAlbedoTexture,
  createStudioVrmHairStrandNormalTexture,
  createStudioVrmSmoothOutlineGeometry,
  createStudioVrmSpecularMatcapTexture,
  smoothStudioVrmCoincidentNormals,
};

export { STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY, STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY };
export const STUDIO_VRM_CUSTOM_PART_OWNED_TEXTURES_KEY = "studioVrmCustomPartOwnedTextures";
export const STUDIO_VRM_ACTIVE_MATERIAL_FX_KEY = "__studioVrmActiveMaterialFx";
export const STUDIO_VRM_ACTIVE_MTOON_CONTROLS_KEY = "__studioVrmActiveMtoonControls";

export { patchStudioVrmMToonVertexColorShader };

export interface StudioVrmActiveMaterialFxSnapshot {
  readonly shadeColor: string | null;
  readonly outlineColor: string | null;
  readonly rimColor: string | null;
  readonly rimIntensity: number;
  readonly emissiveColor: string | null;
  readonly emissiveIntensity: number;
}

export interface StudioVrmBodyMtoonProfile {
  readonly hasMToon: boolean;
  readonly shadingToonyFactor: number;
  readonly shadingShiftFactor: number;
  readonly giEqualizationFactor: number;
  /** 본체 셰이드 색감(기본색 대비 틴트). */
  readonly shadeTintHex: string;
  readonly shadeDarkness: number;
  readonly outlineWidthMode: StudioVrmMtoonOutlineWidthMode;
  readonly outlineWidthFactor: number;
  readonly outlineColorHex: string;
  readonly outlineLightingMixFactor: number;
  readonly rimColorHex: string;
  readonly rimLightingMixFactor: number;
  readonly parametricRimFresnelPowerFactor: number;
  readonly parametricRimLiftFactor: number;
}

export const DEFAULT_STUDIO_VRM_MTOON_PROFILE: StudioVrmBodyMtoonProfile = Object.freeze({
  hasMToon: true,
  shadingToonyFactor: 0.86,
  shadingShiftFactor: -0.08,
  giEqualizationFactor: 0.88,
  shadeTintHex: "#d6dcf0",
  shadeDarkness: 0.68,
  outlineWidthMode: "worldCoordinates",
  outlineWidthFactor: 0.0018,
  outlineColorHex: "#1c1722",
  outlineLightingMixFactor: 0.55,
  rimColorHex: "#fff7ee",
  rimLightingMixFactor: 0.42,
  parametricRimFresnelPowerFactor: 4.5,
  parametricRimLiftFactor: 0.08,
});

interface MToonReadableMaterial {
  readonly isMToonMaterial?: boolean;
  readonly isMToonNodeMaterial?: boolean;
  readonly isOutline?: boolean;
  readonly color?: THREE.Color;
  readonly shadeColorFactor?: THREE.Color;
  readonly shadingToonyFactor?: number;
  readonly shadingShiftFactor?: number;
  readonly giEqualizationFactor?: number;
  readonly outlineWidthMode?: StudioVrmMtoonOutlineWidthMode;
  readonly outlineWidthFactor?: number;
  readonly outlineColorFactor?: THREE.Color;
  readonly outlineLightingMixFactor?: number;
  readonly parametricRimColorFactor?: THREE.Color;
  readonly rimLightingMixFactor?: number;
  readonly parametricRimFresnelPowerFactor?: number;
  readonly parametricRimLiftFactor?: number;
  readonly userData?: Record<string, unknown>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function median(values: readonly number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? fallback;
}

// GLB가 늦게 도착해도 이미 켜 둔 효과를 소품의 기본색이나 외곽선 굵기에 섞지 않는다.
function propProfileSource(mat: MToonReadableMaterial, fx: StudioVrmActiveMaterialFxSnapshot | undefined): MToonReadableMaterial {
  const paint = mat.userData?.__vrmMaterialFxOriginal as {
    shadeColor?: THREE.Color; outlineColor?: THREE.Color; rimColor?: THREE.Color; rimIntensity?: number;
  } | undefined;
  const controls = mat.userData?.[STUDIO_VRM_MTOON_ORIGINAL_KEY] as {
    outlineColor?: number; rimColor?: number; shadeColor?: number; outlineWidthMode?: StudioVrmMtoonOutlineWidthMode;
    outlineWidthFactor?: number; outlineLightingMixFactor?: number; shadingToonyFactor?: number; shadingShiftFactor?: number;
    rimLightingMixFactor?: number; rimFresnelPower?: number; rimLift?: number;
  } | undefined;
  if (!controls && !fx?.shadeColor && !fx?.outlineColor && !fx?.rimColor) return mat;
  const color = (original: THREE.Color | undefined, hex: number | undefined, current: THREE.Color | undefined) =>
    original?.isColor ? original : typeof hex === "number" ? new THREE.Color(hex) : current;
  // 효과를 끄면 원본에 피부색 배율이 다시 적용된다. 복제한 색에서만 같은 결과를 구한다.
  const shade = fx?.shadeColor && paint?.shadeColor?.isColor ? paint.shadeColor.clone() : undefined;
  if (shade && paint?.shadeColor && mat.userData) {
    restoreVrmShadeColor({ shadeColorFactor: shade, userData: mat.userData }, paint.shadeColor);
  }
  return {
    isOutline: mat.isOutline, giEqualizationFactor: mat.giEqualizationFactor,
    shadeColorFactor: color(shade, controls?.shadeColor, mat.shadeColorFactor),
    shadingToonyFactor: controls?.shadingToonyFactor ?? mat.shadingToonyFactor,
    shadingShiftFactor: controls?.shadingShiftFactor ?? mat.shadingShiftFactor,
    outlineColorFactor: color(fx?.outlineColor ? paint?.outlineColor : undefined, controls?.outlineColor, mat.outlineColorFactor),
    outlineWidthMode: controls?.outlineWidthMode ?? mat.outlineWidthMode,
    outlineWidthFactor: controls?.outlineWidthFactor ?? mat.outlineWidthFactor,
    outlineLightingMixFactor: controls?.outlineLightingMixFactor ?? mat.outlineLightingMixFactor,
    parametricRimColorFactor: color(fx?.rimColor ? paint?.rimColor : undefined, controls?.rimColor, mat.parametricRimColorFactor),
    rimLightingMixFactor: (fx?.rimColor ? paint?.rimIntensity : undefined) ?? controls?.rimLightingMixFactor ?? mat.rimLightingMixFactor,
    parametricRimFresnelPowerFactor: controls?.rimFresnelPower ?? mat.parametricRimFresnelPowerFactor,
    parametricRimLiftFactor: controls?.rimLift ?? mat.parametricRimLiftFactor,
  };
}

/**
 * VRM 본체 메시의 MToon 파라미터(셀 경계·그림자 색조·외곽선·림라이트)를 샘플링한다.
 * 커스텀 파츠 자체는 건너뛰어 자기 참조로 프로필이 드리프트하지 않게 한다.
 */
export function sampleStudioVrmBodyMtoonProfile(
  vrm: VRM | null | undefined,
  visible?: (mesh: THREE.Mesh) => boolean,
  forSmartProp = false,
): StudioVrmBodyMtoonProfile {
  if (!vrm?.scene?.traverse) return DEFAULT_STUDIO_VRM_MTOON_PROFILE;

  const toonyValues: number[] = [];
  const shiftValues: number[] = [];
  const giValues: number[] = [];
  const worldOutlineWidths: number[] = [];
  const screenOutlineWidths: number[] = [];
  const outlineMixValues: number[] = [];
  const rimMixValues: number[] = [];
  const rimPowerValues: number[] = [];
  const rimLiftValues: number[] = [];
  const shadeTintAccumulator = new THREE.Color(0, 0, 0);
  let shadeTintSamples = 0;
  let outlineColorSample: THREE.Color | null = null;
  let rimColorSample: THREE.Color | null = null;
  let mtoonCount = 0;
  const fx: StudioVrmActiveMaterialFxSnapshot | undefined = vrm.scene.userData?.[STUDIO_VRM_ACTIVE_MATERIAL_FX_KEY];

  vrm.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !(visible?.(mesh) ?? mesh.visible) || isStudioVrmCustomPart(mesh)) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const raw of materials) {
      const source = raw as MToonReadableMaterial | undefined;
      if (!source || !isStudioVrmMtoonMaterial(source)) continue;
      if (source.userData?.[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY]) continue;
      const mat = forSmartProp ? propProfileSource(source, fx) : source;
      mtoonCount += 1;

      if (mat.isOutline !== true) {
        if (typeof mat.shadingToonyFactor === "number" && Number.isFinite(mat.shadingToonyFactor)) {
          toonyValues.push(mat.shadingToonyFactor);
        }
        if (typeof mat.shadingShiftFactor === "number" && Number.isFinite(mat.shadingShiftFactor)) {
          shiftValues.push(mat.shadingShiftFactor);
        }
        if (typeof mat.giEqualizationFactor === "number" && Number.isFinite(mat.giEqualizationFactor)) {
          giValues.push(mat.giEqualizationFactor);
        }
        if (mat.shadeColorFactor?.isColor) {
          shadeTintAccumulator.r += mat.shadeColorFactor.r;
          shadeTintAccumulator.g += mat.shadeColorFactor.g;
          shadeTintAccumulator.b += mat.shadeColorFactor.b;
          shadeTintSamples += 1;
        }
        if (mat.parametricRimColorFactor?.isColor && !rimColorSample) {
          const lum = mat.parametricRimColorFactor.r * 0.299
            + mat.parametricRimColorFactor.g * 0.587
            + mat.parametricRimColorFactor.b * 0.114;
          if (lum > 0.04) rimColorSample = mat.parametricRimColorFactor.clone();
        }
        if (typeof mat.rimLightingMixFactor === "number" && Number.isFinite(mat.rimLightingMixFactor)) {
          rimMixValues.push(mat.rimLightingMixFactor);
        }
        if (typeof mat.parametricRimFresnelPowerFactor === "number" && Number.isFinite(mat.parametricRimFresnelPowerFactor)) {
          rimPowerValues.push(mat.parametricRimFresnelPowerFactor);
        }
        if (typeof mat.parametricRimLiftFactor === "number" && Number.isFinite(mat.parametricRimLiftFactor)) {
          rimLiftValues.push(mat.parametricRimLiftFactor);
        }
      }

      if (mat.outlineWidthMode === "worldCoordinates" && typeof mat.outlineWidthFactor === "number" && mat.outlineWidthFactor > 0) {
        worldOutlineWidths.push(mat.outlineWidthFactor);
      } else if (mat.outlineWidthMode === "screenCoordinates" && typeof mat.outlineWidthFactor === "number" && mat.outlineWidthFactor > 0) {
        screenOutlineWidths.push(mat.outlineWidthFactor);
      }
      if (typeof mat.outlineLightingMixFactor === "number" && Number.isFinite(mat.outlineLightingMixFactor)) {
        outlineMixValues.push(mat.outlineLightingMixFactor);
      }
      if (mat.outlineColorFactor?.isColor && !outlineColorSample && mat.outlineWidthMode !== "none") {
        outlineColorSample = mat.outlineColorFactor.clone();
      }
    }
  });

  if (mtoonCount === 0) {
    return Object.freeze({
      ...DEFAULT_STUDIO_VRM_MTOON_PROFILE,
      hasMToon: false,
      shadingToonyFactor: 0.72,
    });
  }

  let shadeTintHex = DEFAULT_STUDIO_VRM_MTOON_PROFILE.shadeTintHex;
  let shadeDarkness = DEFAULT_STUDIO_VRM_MTOON_PROFILE.shadeDarkness;
  if (shadeTintSamples > 0) {
    const avg = new THREE.Color(
      clamp(shadeTintAccumulator.r / shadeTintSamples, 0.08, 1),
      clamp(shadeTintAccumulator.g / shadeTintSamples, 0.08, 1),
      clamp(shadeTintAccumulator.b / shadeTintSamples, 0.08, 1),
    );
    const hsl = { h: 0, s: 0, l: 0 };
    avg.getHSL(hsl);
    shadeDarkness = clamp(hsl.l * 0.92 + 0.14, 0.56, 0.82);
    const normalizedTint = new THREE.Color().setHSL(hsl.h, clamp(hsl.s * 0.45, 0.04, 0.28), 0.86);
    shadeTintHex = `#${normalizedTint.getHexString()}`;
  }

  const useScreen = screenOutlineWidths.length > worldOutlineWidths.length;
  const outlineWidthMode: StudioVrmMtoonOutlineWidthMode =
    screenOutlineWidths.length === 0 && worldOutlineWidths.length === 0
      ? DEFAULT_STUDIO_VRM_MTOON_PROFILE.outlineWidthMode
      : useScreen
        ? "screenCoordinates"
        : "worldCoordinates";
  const outlineWidthFactor = outlineWidthMode === "screenCoordinates"
    ? clamp(median(screenOutlineWidths, 0.0016), 0.0009, 0.0028)
    : clamp(median(worldOutlineWidths, 0.0018), 0.001, 0.0032);

  return Object.freeze({
    hasMToon: true,
    shadingToonyFactor: clamp(median(toonyValues, DEFAULT_STUDIO_VRM_MTOON_PROFILE.shadingToonyFactor), 0.55, 0.98),
    shadingShiftFactor: clamp(median(shiftValues, DEFAULT_STUDIO_VRM_MTOON_PROFILE.shadingShiftFactor), -0.35, 0.2),
    giEqualizationFactor: clamp(median(giValues, DEFAULT_STUDIO_VRM_MTOON_PROFILE.giEqualizationFactor), 0.55, 0.98),
    shadeTintHex,
    shadeDarkness,
    outlineWidthMode,
    outlineWidthFactor,
    outlineColorHex: outlineColorSample
      ? `#${(outlineColorSample as THREE.Color).getHexString()}`
      : DEFAULT_STUDIO_VRM_MTOON_PROFILE.outlineColorHex,
    outlineLightingMixFactor: clamp(median(outlineMixValues, DEFAULT_STUDIO_VRM_MTOON_PROFILE.outlineLightingMixFactor), 0.15, 0.85),
    rimColorHex: rimColorSample
      ? `#${(rimColorSample as THREE.Color).getHexString()}`
      : DEFAULT_STUDIO_VRM_MTOON_PROFILE.rimColorHex,
    rimLightingMixFactor: clamp(median(rimMixValues, DEFAULT_STUDIO_VRM_MTOON_PROFILE.rimLightingMixFactor), 0.15, 0.75),
    parametricRimFresnelPowerFactor: clamp(median(rimPowerValues, DEFAULT_STUDIO_VRM_MTOON_PROFILE.parametricRimFresnelPowerFactor), 2.5, 8),
    parametricRimLiftFactor: clamp(median(rimLiftValues, DEFAULT_STUDIO_VRM_MTOON_PROFILE.parametricRimLiftFactor), 0.02, 0.25),
  });
}

export function deriveStudioVrmHarmonizedShadeColor(
  baseColor: THREE.Color,
  profile: StudioVrmBodyMtoonProfile,
  explicitShadowHex?: string,
): THREE.Color {
  if (explicitShadowHex) {
    return new THREE.Color(explicitShadowHex).lerp(
      baseColor.clone().multiply(new THREE.Color(profile.shadeTintHex)),
      0.22,
    );
  }
  const tint = new THREE.Color(profile.shadeTintHex);
  const shaded = baseColor.clone().multiply(tint).multiplyScalar(profile.shadeDarkness);
  // 매우 어두운 베이스가 완전히 0으로 눌리지 않도록 최소 색감을 보전한다.
  const hsl = { h: 0, s: 0, l: 0 };
  shaded.getHSL(hsl);
  if (hsl.l < 0.04) shaded.setHSL(hsl.h, hsl.s, 0.04);
  return shaded;
}

export function deriveStudioVrmHarmonizedOutlineColor(
  baseColor: THREE.Color,
  profile: StudioVrmBodyMtoonProfile,
  explicitShadowHex?: string,
): THREE.Color {
  const source = explicitShadowHex ? new THREE.Color(explicitShadowHex) : baseColor.clone();
  return source.multiplyScalar(0.32).lerp(new THREE.Color(profile.outlineColorHex), 0.58);
}

export interface StudioVrmHairMaterialBundle {
  readonly main: MToonMaterial;
  readonly outline: MToonMaterial;
  readonly ownedTextures: readonly THREE.Texture[];
}

type HairPalette = Readonly<{
  baseColor: string;
  shadowColor?: string;
  tipColor: string;
  shine: number;
}>;

// 첫 장착과 실시간 염색에서 같은 색·광택 계산을 쓴다.
function hairPaint(hair: HairPalette, profile: StudioVrmBodyMtoonProfile) {
  const baseColor = new THREE.Color(hair.baseColor);
  const tipColor = new THREE.Color(hair.tipColor);
  const shine = clamp(hair.shine, 0, 1);
  // vertexColors가 기본색·결 그림자를 담고 있으므로 shadeColorFactor는 과하게 바래지 않는 선명한 셀 톤 배율로 맞춘다.
  const shadeColor = new THREE.Color(profile.shadeTintHex).multiplyScalar(clamp(profile.shadeDarkness, 0.68, 0.8));
  if (hair.shadowColor) {
    const customShadow = new THREE.Color(hair.shadowColor);
    const hsl = { h: 0, s: 0, l: 0 };
    customShadow.getHSL(hsl);
    shadeColor.lerp(new THREE.Color().setHSL(hsl.h, clamp(hsl.s * 0.55, 0.06, 0.48), 0.72), 0.35);
  }

  // 헤어 외곽선은 검은 띠로 뜨지 않도록 모발 본연의 색조를 섞고 조명 반영률을 높인다.
  const outlineColor = deriveStudioVrmHarmonizedOutlineColor(baseColor, profile, hair.shadowColor)
    .lerp(baseColor.clone().multiplyScalar(0.62), 0.58);
  // 링 외부 배경이 순수 암부(0)인 이중 초승달 매트캡에 맞춰, 어두운 모발색은 깊게 유지하면서 링 대역만 선명하게 띄운다.
  const matcapFactor = tipColor
    .clone()
    .lerp(new THREE.Color("#fff7ec"), 0.58)
    .multiplyScalar(0.3 + shine * 0.68);
  const rimColor = tipColor.clone().lerp(new THREE.Color(profile.rimColorHex), 0.34)
    .multiplyScalar(0.44 + 0.32 * shine);
  const hairRimLift = clamp(profile.parametricRimLiftFactor * 0.45 + shine * 0.04, 0.02, 0.11);
  return { shine, shadeColor, outlineColor, matcapFactor, rimColor, hairRimLift };
}

function ringShine(shine: number) {
  return clamp(0.24 + shine * 0.76, 0, 1);
}

/**
 * 아바타 포지 헤어용 통합 `MToonMaterial`(본체 + 역면 외곽선 + 엔젤링 매트캡).
 * `vertexColors: true` + `ignoreVertexColor: false`로 정점 그라데이션·브릿지·이너 컬러를 보존한다.
 */
export function createStudioVrmHairMToonMaterials(
  hair: HairPalette,
  profile: StudioVrmBodyMtoonProfile = DEFAULT_STUDIO_VRM_MTOON_PROFILE,
): StudioVrmHairMaterialBundle {
  const { shine, shadeColor, outlineColor, matcapFactor, rimColor, hairRimLift } = hairPaint(hair, profile);
  const strandAlbedo = createStudioVrmHairStrandAlbedoTexture(shine);
  const strandNormal = createStudioVrmHairStrandNormalTexture();
  const matcap = createStudioVrmHairAngelRingMatcapTexture(ringShine(shine));
  const hairShadingShift = clamp(profile.shadingShiftFactor - 0.04, -0.35, 0.14);
  const hairGiEqualization = clamp(profile.giEqualizationFactor * 0.85, 0.65, 0.82);
  const hairOutlineLightingMix = clamp(Math.max(profile.outlineLightingMixFactor, 0.66), 0.25, 0.9);
  const hairRimLightingMix = clamp(profile.rimLightingMixFactor * 0.9 + 0.06, 0.22, 0.74);
  const hairRimFresnelPower = clamp(Math.max(profile.parametricRimFresnelPowerFactor, 4.4), 4.2, 6.2);

  const main = patchStudioVrmMToonVertexColorShader(new StudioMToonMaterial({
    color: new THREE.Color(0xffffff),
    map: strandAlbedo,
    normalMap: strandNormal,
    normalScale: new THREE.Vector2(0.45, 0.25),
    vertexColors: true,
    ignoreVertexColor: false,
    shadeColorFactor: shadeColor,
    shadingToonyFactor: profile.shadingToonyFactor,
    shadingShiftFactor: hairShadingShift,
    giEqualizationFactor: hairGiEqualization,
    matcapTexture: matcap,
    matcapFactor,
    parametricRimColorFactor: rimColor,
    rimLightingMixFactor: hairRimLightingMix,
    parametricRimFresnelPowerFactor: hairRimFresnelPower,
    parametricRimLiftFactor: hairRimLift,
    outlineWidthMode: profile.outlineWidthMode,
    outlineWidthFactor: profile.outlineWidthFactor,
    outlineColorFactor: outlineColor,
    outlineLightingMixFactor: hairOutlineLightingMix,
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
  }));
  main.name = "ToonStudioAvatarForgeHair_MToon";
  main.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "hair" };
  main.userData.toonstudioComponent = "hair";

  const outline = patchStudioVrmMToonVertexColorShader(new StudioMToonMaterial({
    color: new THREE.Color(0xffffff),
    isOutline: true,
    side: THREE.BackSide,
    transparent: false,
    depthWrite: true,
    outlineWidthMode: profile.outlineWidthMode,
    outlineWidthFactor: profile.outlineWidthMode === "screenCoordinates"
      ? clamp(profile.outlineWidthFactor * 0.55, 0.0004, 0.00135)
      : clamp(profile.outlineWidthFactor * 0.52, 0.00042, 0.00125),
    outlineColorFactor: outlineColor,
    outlineLightingMixFactor: hairOutlineLightingMix,
    shadeColorFactor: shadeColor,
    shadingToonyFactor: profile.shadingToonyFactor,
    shadingShiftFactor: hairShadingShift,
    giEqualizationFactor: hairGiEqualization,
  }));
  outline.name = "ToonStudioAvatarForgeHairOutline_MToon";
  outline.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "hair-outline" };
  outline.userData.toonstudioComponent = "hair";

  return { main, outline, ownedTextures: [matcap, strandAlbedo, strandNormal] };
}

// MToonMaterial.copy()가 맵을 복제본과 공유한다. 윤기가 바뀐 맵만 갈아 끼워서 이전 원고의 픽셀을 보존한다.
function updateHairTextures(bundle: StudioVrmHairMaterialBundle, before: number, after: number): StudioVrmHairMaterialBundle {
  const [ring, strand, normal] = bundle.ownedTextures;
  const matcap = hairShineLevel(ringShine(before)) === hairShineLevel(ringShine(after))
    ? ring : createStudioVrmHairAngelRingMatcapTexture(ringShine(after));
  const albedo = hairShineLevel(before) === hairShineLevel(after)
    ? strand : createStudioVrmHairStrandAlbedoTexture(after);
  if (matcap === ring && albedo === strand) return bundle;
  bundle.main.matcapTexture = matcap;
  bundle.main.map = albedo;
  if (matcap !== ring) ring.dispose();
  if (albedo !== strand) strand.dispose();
  return { ...bundle, ownedTextures: [matcap, albedo, normal] };
}

// 염색 직후의 색을 효과 해제 시점의 기준으로 사용한다. 이전 효과를 다음 염색에 구워 넣지 않는다.
function rememberPartPaint(material: MToonMaterial) {
  const original = {
    shadeColor: material.shadeColorFactor.clone(), outlineColor: material.outlineColorFactor.clone(),
    rimColor: material.parametricRimColorFactor.clone(), rimIntensity: material.rimLightingMixFactor,
    emissiveColor: material.emissive.clone(), emissiveIntensity: material.emissiveIntensity,
  };
  // Material.clone()은 userData를 JSON으로 복제한다. Color가 정수로 변한 기준값을 다른 인물에게 넘기지 않는다.
  Object.defineProperty(material.userData, "__vrmMaterialFxOriginal", {
    value: original, configurable: true, writable: true, enumerable: false,
  });
  return () => {
    if (resetStudioVrmMtoonControls(material)) delete material.userData[STUDIO_VRM_MTOON_ORIGINAL_KEY];
    material.shadeColorFactor.copy(original.shadeColor);
    material.outlineColorFactor.copy(original.outlineColor);
    material.parametricRimColorFactor.copy(original.rimColor);
    material.rimLightingMixFactor = original.rimIntensity;
    material.emissive.copy(original.emissiveColor);
    material.emissiveIntensity = original.emissiveIntensity;
  };
}

/** 한 편집 화면에서 소유하는 재질이다. 리그·스타일의 형상 교체와 재질의 수명을 분리한다. */
export function createStudioVrmHairPreviewMaterials(vrm: VRM, profile: StudioVrmBodyMtoonProfile) {
  let previous: HairPalette | undefined;
  let bundle: StudioVrmHairMaterialBundle | undefined;
  let restore: (() => void)[] = [];
  return {
    update(hair: HairPalette): StudioVrmHairMaterialBundle {
      if (bundle && previous) {
        if (hair.baseColor === previous.baseColor && hair.shadowColor === previous.shadowColor
          && hair.tipColor === previous.tipColor && hair.shine === previous.shine) return bundle;
        const paint = hairPaint(hair, profile);
        bundle = updateHairTextures(bundle, previous.shine, paint.shine);
        for (const reset of restore) reset();
        for (const material of [bundle.main, bundle.outline]) {
          material.shadeColorFactor.copy(paint.shadeColor);
          material.outlineColorFactor.copy(paint.outlineColor);
        }
        bundle.main.matcapFactor.copy(paint.matcapFactor);
        bundle.main.parametricRimColorFactor.copy(paint.rimColor);
        bundle.main.parametricRimLiftFactor = paint.hairRimLift;
      } else {
        bundle = createStudioVrmHairMToonMaterials(hair, profile);
      }
      const materials = [bundle.main, bundle.outline];
      restore = materials.map(rememberPartPaint);
      syncStudioVrmCustomPartToActiveVrm(materials, vrm);
      const { baseColor, tipColor, shadowColor, shine } = hair;
      previous = { baseColor, tipColor, shadowColor, shine };
      return bundle;
    },
    dispose() {
      if (!bundle) return;
      bundle.main.dispose();
      bundle.outline.dispose();
      for (const texture of bundle.ownedTextures) texture.dispose();
      bundle = undefined;
      previous = undefined;
      restore = [];
    },
  };
}

/** 워드로브·스커트용 통합 `MToonMaterial`을 생성·갱신한다(금속 블랙 붕괴 방지 + 직조 노멀맵 + 셀 셰이딩). */
export function createStudioVrmGarmentMToonMaterial(
  part: GarmentPart | null,
  itemColor: string,
  fabricId: WardrobeEquip["fabricId"],
  weaveNormalTexture: THREE.DataTexture | null,
  profile: StudioVrmBodyMtoonProfile = DEFAULT_STUDIO_VRM_MTOON_PROFILE,
): MToonMaterial {
  const material = patchStudioVrmMToonVertexColorShader(new StudioMToonMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
  }));
  material.name = part ? `wardrobe-mtoon:${part.bone}` : `wardrobe-mtoon:${fabricId}`;
  material.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "garment", profile };
  applyStudioVrmGarmentMToonStyle(material, part, itemColor, fabricId, weaveNormalTexture, profile);
  return material;
}

export function applyStudioVrmGarmentMToonStyle(
  material: MToonMaterial,
  part: GarmentPart | null,
  itemColor: string,
  fabricId: WardrobeEquip["fabricId"],
  weaveNormalTexture: THREE.DataTexture | null,
  profile: StudioVrmBodyMtoonProfile = (
    (material.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] as { profile?: StudioVrmBodyMtoonProfile } | undefined)?.profile
    ?? DEFAULT_STUDIO_VRM_MTOON_PROFILE
  ),
): void {
  const fabric = wardrobeFabricById(fabricId) ?? WARDROBE_FABRICS[0];
  const color = new THREE.Color(part?.color ?? itemColor);
  if (part?.shape.kind === "lathe" && part.shape.tailoring === "blazer-facing") color.offsetHSL(0, -0.015, 0.033);
  const metalness = part?.metalness ?? fabric.metalness;
  const roughness = part?.metalness !== undefined && part.metalness > 0.35
    ? part.roughness ?? fabric.roughness
    : fabric.roughness;
  const fabricSurface = metalness < 0.35;

  const previousOwnedMatcap = material.userData.__studioVrmGarmentMatcap as THREE.DataTexture | undefined;
  let nextMatcap: THREE.DataTexture | null = null;
  if (metalness >= 0.28 || fabric.clearcoat >= 0.25 || fabric.sheen >= 0.45) {
    const grain = fabricSurface ? clamp(roughness * 0.85, 0.22, 0.72) : roughness;
    const reflection = fabricSurface ? Math.max(fabric.clearcoat * 0.45, fabric.sheen * 0.28) : metalness;
    const key = `${grain}/${reflection}`;
    if (previousOwnedMatcap?.userData.studioVrmGarmentReflection === key) {
      nextMatcap = previousOwnedMatcap;
    } else {
      nextMatcap = createStudioVrmSpecularMatcapTexture(grain, reflection);
      nextMatcap.userData.studioVrmGarmentReflection = key;
    }
  }
  // 맵을 쓰는지 여부가 달라질 때만 MToon의 셰이더 구성이 달라진다.
  const normalMap = fabricSurface ? weaveNormalTexture : null;
  if (Boolean(material.normalMap) !== Boolean(normalMap) || Boolean(material.matcapTexture) !== Boolean(nextMatcap)) {
    material.needsUpdate = true;
  }

  material.color.copy(color);
  // 짙은 천도 그림자가 바탕색보다 밝아지지 않도록 원본의 색조와 원단색을 함께 쓴다.
  material.shadeColorFactor.copy(deriveStudioVrmHarmonizedShadeColor(color, profile));
  const shade = material.shadeColorFactor;
  shade.setRGB(Math.min(color.r * 0.54, shade.r), Math.min(color.g * 0.52, shade.g), Math.min(color.b * 0.65, shade.b));
  material.shadingToonyFactor = fabricSurface ? clamp(profile.shadingToonyFactor, 0.76, 0.9) : clamp(profile.shadingToonyFactor * 0.9, 0.62, 0.94);
  material.shadingShiftFactor = clamp(profile.shadingShiftFactor - 0.15, -0.31, -0.12);
  material.giEqualizationFactor = Math.min(0.62, profile.giEqualizationFactor);
  // 매트한 직물의 윤곽에는 옷감 색을 남긴다. 원본의 밝은 림을 그대로 더하면 어두운 셔츠가 하얗게 뜬다.
  material.parametricRimColorFactor.copy(color).lerp(new THREE.Color(profile.rimColorHex), fabricSurface ? 0.075 : 0.78);
  material.parametricRimColorFactor.multiplyScalar(fabricSurface ? 0.065 + 0.18 * fabric.sheen : 0.22);
  material.rimLightingMixFactor = fabricSurface
    ? clamp(profile.rimLightingMixFactor + fabric.sheen * 0.14, 0.2, 0.75)
    : clamp(profile.rimLightingMixFactor + 0.18, 0.35, 0.82);
  material.parametricRimFresnelPowerFactor = fabricSurface ? profile.parametricRimFresnelPowerFactor : 3.2;
  material.parametricRimLiftFactor = fabricSurface ? Math.min(0.02, profile.parametricRimLiftFactor) : 0.055;
  if (material.outlineWidthMode !== profile.outlineWidthMode) material.outlineWidthMode = profile.outlineWidthMode;
  material.outlineWidthFactor = profile.outlineWidthFactor;
  material.outlineColorFactor.copy(deriveStudioVrmHarmonizedOutlineColor(color, profile));
  material.outlineLightingMixFactor = profile.outlineLightingMixFactor;
  material.normalMap = normalMap;
  // 작은 주머니와 테두리의 UV 한 칸에는 몸판 한 벌만큼의 조직이 들어간다.
  // 굴곡의 진폭을 낮춰 사선에서 원단이 굵은 줄무늬로 보이지 않게 한다.
  const trim = part?.shape.kind === "lathe" && part.shape.detail;
  const fine = trim && ["knit-inset", "knit-edge", "knit-pockets", "knit-hem", "knit-piping", "rib-lines",
    "breast-pocket", "zip-pockets"].includes(trim);
  const normalAmp = fabricSurface ? clamp(fabric.weaveStrength * 22, 0.15, 0.85) * (fine ? 0.14 : 1) : 0;
  material.normalScale.set(normalAmp, normalAmp);
  material.matcapTexture = nextMatcap;
  if (nextMatcap) {
    const matcapStrength = fabricSurface
      ? clamp(fabric.clearcoat * 0.35 + fabric.sheen * 0.22, 0.08, 0.36)
      : clamp(0.28 + metalness * 0.42, 0.3, 0.68);
    material.matcapFactor.copy(color).lerp(new THREE.Color("#ffffff"), fabricSurface ? 0.65 : 0.48).multiplyScalar(matcapStrength);
  } else {
    material.matcapFactor.setRGB(0, 0, 0);
  }
  material.userData.__studioVrmGarmentMatcap = nextMatcap ?? undefined;
  if (part) material.userData.studioVrmGarmentPart = part;
  material.userData.studioVrmGarmentFabricId = fabricId;
  material.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "garment", profile };
  material.uniformsNeedUpdate = true;

  if (previousOwnedMatcap && previousOwnedMatcap !== nextMatcap) {
    previousOwnedMatcap.dispose();
  }
}

/** 부위별 무늬(G09) 텍스처를 재질 userData 에 둘 때 쓰는 키. 재질이 소유하고 재질과 함께 정리한다. */
export const STUDIO_VRM_GARMENT_PATTERN_TEXTURE_KEY = "__studioVrmGarmentPatternTexture";

/** 워드로브·스커트 MToon 재질이 소유한 내부 매트캡 · 부위 무늬 텍스처를 정리한다(외부 공유 직조맵은 호출자 정리). */
export function disposeStudioVrmGarmentOwnedMatcap(material: THREE.Material | null | undefined): void {
  if (!material) return;
  for (const key of ["__studioVrmGarmentMatcap", STUDIO_VRM_GARMENT_PATTERN_TEXTURE_KEY]) {
    const owned = material.userData?.[key] as THREE.Texture | undefined;
    if (!owned) continue;
    owned.dispose();
    material.userData[key] = undefined;
  }
}

/** 워드로브/스커트 메시 자식으로 동기화된 역면 MToon 외곽선 메시를 부착한다. */
export function attachStudioVrmGarmentOutlineMesh(
  hostMesh: THREE.Mesh,
  baseMaterial: MToonMaterial,
  profile: StudioVrmBodyMtoonProfile,
): THREE.Mesh | null {
  if (profile.outlineWidthMode === "none" || profile.outlineWidthFactor <= 0) return null;
  const outlineMaterial = patchStudioVrmMToonVertexColorShader(new StudioMToonMaterial({
    color: new THREE.Color(0xffffff),
    isOutline: true,
    side: THREE.BackSide,
    transparent: false,
    depthWrite: true,
    outlineWidthMode: profile.outlineWidthMode,
    outlineWidthFactor: profile.outlineWidthFactor,
    outlineColorFactor: baseMaterial.outlineColorFactor.clone(),
    outlineLightingMixFactor: profile.outlineLightingMixFactor,
    shadeColorFactor: baseMaterial.shadeColorFactor.clone(),
    shadingToonyFactor: baseMaterial.shadingToonyFactor,
    shadingShiftFactor: baseMaterial.shadingShiftFactor,
    giEqualizationFactor: baseMaterial.giEqualizationFactor,
  }));
  outlineMaterial.name = `${hostMesh.name || "wardrobe"}:outline`;
  outlineMaterial.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "garment-outline", profile };

  let outlineMesh: THREE.Mesh;
  if ((hostMesh as THREE.SkinnedMesh).isSkinnedMesh) {
    const skinnedHost = hostMesh as THREE.SkinnedMesh;
    // 스키닝 의상·XPBD 스커트는 동일 지오메트리와 스켈레톤을 공유해 프레임 변형을 1:1 추적한다.
    const skinnedOutline = new THREE.SkinnedMesh(skinnedHost.geometry, outlineMaterial);
    skinnedOutline.bindMode = skinnedHost.bindMode;
    skinnedOutline.bind(skinnedHost.skeleton, skinnedHost.bindMatrix);
    skinnedOutline.bindMatrixInverse.copy(skinnedHost.bindMatrixInverse);
    skinnedOutline.frustumCulled = false;
    outlineMesh = skinnedOutline;
  } else {
    outlineMesh = new THREE.Mesh(createStudioVrmSmoothOutlineGeometry(hostMesh.geometry), outlineMaterial);
  }
  outlineMesh.name = `${hostMesh.name || "wardrobe"}:outline`;
  outlineMesh.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] = true;
  outlineMesh.userData.__studioVrmSharesHostGeometry = (hostMesh as THREE.SkinnedMesh).isSkinnedMesh === true;
  outlineMesh.raycast = () => undefined;
  outlineMesh.castShadow = false;
  outlineMesh.receiveShadow = false;
  hostMesh.add(outlineMesh);
  return outlineMesh;
}

/** 워드로브 색상/원단 변경 시 자식 외곽선 색도 함께 동기화한다. */
export function syncStudioVrmGarmentOutlineColor(host: THREE.Object3D, baseMaterial: MToonMaterial): void {
  host.traverse((node) => {
    if (node.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] !== true) return;
    const mesh = node as THREE.Mesh;
    const mat = mesh.material as MToonMaterial | undefined;
    if (!mat || !isStudioVrmMtoonMaterial(mat)) return;
    mat.outlineColorFactor.copy(baseMaterial.outlineColorFactor);
    mat.shadeColorFactor.copy(baseMaterial.shadeColorFactor);
    mat.uniformsNeedUpdate = true;
  });
}

/**
 * 활성 VRM의 `materialFx` 및 `MToonControls` 상태를 새로 장착된 커스텀 파츠에 즉시 반영한다.
 */
export function syncStudioVrmCustomPartToActiveVrm(
  object: THREE.Object3D | readonly MToonMaterial[],
  vrm: VRM | null | undefined,
): void {
  if (!vrm?.scene?.userData) return;
  const activeFx = vrm.scene.userData[STUDIO_VRM_ACTIVE_MATERIAL_FX_KEY] as StudioVrmActiveMaterialFxSnapshot | undefined;
  const activeControls = vrm.scene.userData[STUDIO_VRM_ACTIVE_MTOON_CONTROLS_KEY] as StudioVrmMtoonControls | undefined;
  const hasFx = activeFx?.shadeColor || activeFx?.outlineColor || activeFx?.rimColor || activeFx?.emissiveColor;
  if (!hasFx && !activeControls) return;

  const materials: THREE.Material[] = [];
  if ("traverse" in object) {
    object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of list) {
        if (isStudioVrmMtoonMaterial(mat as MToonReadableMaterial)) materials.push(mat);
      }
    });
  } else {
    materials.push(...object);
  }

  if (activeFx && hasFx) {
    for (const raw of materials) {
      const mat = raw as MToonMaterial;
      if (activeFx.shadeColor) mat.shadeColorFactor?.set(activeFx.shadeColor);
      if (activeFx.outlineColor) mat.outlineColorFactor?.set(activeFx.outlineColor);
      if (activeFx.rimColor) {
        mat.parametricRimColorFactor?.set(activeFx.rimColor);
        mat.rimLightingMixFactor = activeFx.rimIntensity;
      }
      if (activeFx.emissiveColor && mat.isOutline !== true) {
        mat.emissive?.set(activeFx.emissiveColor);
        mat.emissiveIntensity = activeFx.emissiveIntensity;
      }
      mat.needsUpdate = true;
    }
  }
  if (activeControls) {
    for (const mat of materials) applyStudioVrmMtoonControls(mat, activeControls);
  }
}

/** 배치 전 생성한 고유 재질만 등록한다. 캐시 원본이나 다른 복제본의 재질은 갱신하지 않는다. */
export function followStudioVrmPropPaint(vrm: VRM, materials: readonly MToonMaterial[]): () => void {
  const restore = materials.map(rememberPartPaint);
  return bindStudioVrmPropMaterialFx(vrm, () => {
    for (const reset of restore) reset();
    syncStudioVrmCustomPartToActiveVrm(materials, vrm);
    for (const material of materials) material.uniformsNeedUpdate = true;
  });
}

/** VRM 장면 전체(본체 + 커스텀 파츠)에 MToon 컨트롤을 적용하고 이후 장착 파츠를 위해 상태를 기록한다. */
export function applyStudioVrmMtoonControlsToVrm(
  vrm: VRM | null | undefined,
  controls: StudioVrmMtoonControls,
): void {
  if (!vrm?.scene) return;
  if (vrm.scene.userData) vrm.scene.userData[STUDIO_VRM_ACTIVE_MTOON_CONTROLS_KEY] = controls;
  const materials: THREE.Material[] = [];
  vrm.scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of list) {
      if (isStudioVrmMtoonMaterial(mat as MToonReadableMaterial)) materials.push(mat);
    }
  });
  for (const mat of materials) applyStudioVrmMtoonControls(mat, controls);
  refreshStudioVrmPropMaterialFx(vrm);
}
