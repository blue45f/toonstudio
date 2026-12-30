/**
 * 3D 캐릭터 실시간 툰 재질(WebGL/WebGPU MToon) 동기화 · SpringBone 제어 · Tripo×Meshy 에셋 파이프라인 브리지.
 *
 * 클린룸: 외부 바이너리·역공학 원장은 참조하지 않고 Three.js / `@pixiv/three-vrm` 공개 MToon 사양과
 * Tripo Studio · Meshy AI 공식 MCP 프로토콜만으로 작성했다.
 */
import * as THREE from "three";
import type { StudioVrmCharacterTone } from "@toonstudio/contracts/studio-vrm-scene-fields";

import { takeStudioVrmPartRepaint } from "../../vrm/studio-vrm-authored-attachment";
import { classifyMeshName } from "../../vrm/studio-vrm-costume";
import { isStudioVrmMtoonMaterial } from "../../vrm/studio-vrm-mtoon-brand";

export type ToonMaterialSettings = StudioVrmCharacterTone;
export type ToonShaderDisplayMode = NonNullable<ToonMaterialSettings["shaderMode"]>;

export const DEFAULT_TOON_MATERIAL_SETTINGS: ToonMaterialSettings = Object.freeze({
  shadePos: 0.5,
  shadeWidth: 0.15,
  rLightPos: 0.8,
  rLightWidth: 0.35,
  outlinePressure: true,
  disableHairInline: true,
  shaderMode: "toon",
  shadeColorHex: null,
  rimColorHex: null,
  outlineScale: 1.0,
  outlineColorHex: null,
});

/** 기본 톤도 빈 객체로 명시해 원본 재질을 그대로 쓰는 일반 VRM 컷과 구분한다. */
export function captureCharacterTone(settings: ToonMaterialSettings): Partial<ToonMaterialSettings> {
  const tone: Partial<ToonMaterialSettings> = {};
  function capture(key: keyof ToonMaterialSettings) {
    const value = settings[key];
    if (value != null && value !== DEFAULT_TOON_MATERIAL_SETTINGS[key]) {
      Object.assign(tone, { [key]: typeof value === "string" ? value.trim() : value });
    }
  }
  capture("shadePos"); capture("shadeWidth"); capture("rLightPos"); capture("rLightWidth");
  capture("outlinePressure"); capture("disableHairInline"); capture("outlineScale"); capture("shaderMode");
  capture("outlineColorHex"); capture("shadeColorHex"); capture("rimColorHex");
  return tone;
}

export interface ComputedToonMaterialUniforms {
  readonly shadeScaleU: number;
  readonly shadeOffsetU: number;
  readonly rLightScaleU: number;
  readonly outlineWidthScale: number;
  readonly outlineHeightScale: number;
  readonly outlineAspectRatio: number;
  readonly mtoonShadingToonyFactor: number;
  readonly mtoonShadingShiftFactor: number;
  readonly mtoonRimLightingMixFactor: number;
  readonly hairShaderVariant: "simpleDisableInlineMatCapShader" | "simpleMatCapShader";
  readonly summaryLabel: string;
}

function clamp01(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

export function computeToonMaterialUniforms(
  input: Partial<ToonMaterialSettings> = {},
): ComputedToonMaterialUniforms {
  const shadePos = clamp01(input.shadePos, DEFAULT_TOON_MATERIAL_SETTINGS.shadePos);
  const shadeWidth = clamp01(input.shadeWidth, DEFAULT_TOON_MATERIAL_SETTINGS.shadeWidth);
  const rLightPos = clamp01(input.rLightPos, DEFAULT_TOON_MATERIAL_SETTINGS.rLightPos ?? 0.8);
  const rLightWidth = clamp01(input.rLightWidth, DEFAULT_TOON_MATERIAL_SETTINGS.rLightWidth ?? 0.35);
  const outlinePressure = input.outlinePressure ?? DEFAULT_TOON_MATERIAL_SETTINGS.outlinePressure;
  const disableHairInline = input.disableHairInline ?? DEFAULT_TOON_MATERIAL_SETTINGS.disableHairInline;

  const shadeScaleU = shadeWidth <= 0.008 ? 125 : Number(Math.min(125, 4.8 / shadeWidth).toFixed(1));
  const shadeOffsetU = Number(shadePos.toFixed(3));
  const rLightScaleU = Number(Math.min(125, 12.8 / Math.max(0.01, rLightWidth)).toFixed(1));

  const outlineWidthScale = outlinePressure ? 1.5 : 1;
  const outlineHeightScale = outlinePressure ? 0.3 : 1;
  const outlineAspectRatio = Number((outlineWidthScale / outlineHeightScale).toFixed(2));

  const mtoonShadingToonyFactor = Number(Math.min(0.99, Math.max(0.1, 1 - shadeWidth * 0.85)).toFixed(3));
  const mtoonShadingShiftFactor = Number(((0.5 - shadePos) * 0.6).toFixed(3));
  const mtoonRimLightingMixFactor = Number(Math.min(1, Math.max(0, rLightWidth * (0.65 + (1 - rLightPos) * 0.35) + rLightWidth * 0.35)).toFixed(3));
  const hairShaderVariant = disableHairInline ? "simpleDisableInlineMatCapShader" : "simpleMatCapShader";
  const hairText = disableHairInline ? "헤어 무내선" : "헤어 내선 활성";
  const pressureText = outlinePressure ? "필압선 1.5×0.3" : "등방 외곽선";

  return Object.freeze({
    shadeScaleU,
    shadeOffsetU,
    rLightScaleU,
    outlineWidthScale,
    outlineHeightScale,
    outlineAspectRatio,
    mtoonShadingToonyFactor,
    mtoonShadingShiftFactor,
    mtoonRimLightingMixFactor,
    hairShaderVariant,
    summaryLabel: `${pressureText} · ${hairText}`,
  });
}

interface MtoonMaterialLike extends THREE.Material {
  shadingToonyFactor?: number;
  shadingShiftFactor?: number;
  parametricRimLiftFactor?: number;
  parametricRimFresnelPowerFactor?: number;
  rimLightingMixFactor?: number;
  outlineWidthMode?: string;
  outlineWidthFactor?: number;
  outlineLightingMixFactor?: number;
  shadeColorFactor?: THREE.Color;
  parametricRimColorFactor?: THREE.Color;
  outlineColorFactor?: THREE.Color;
  defines?: Record<string, unknown>;
}

interface MtoonBaselineSnapshot {
  readonly shadingToonyFactor: number | undefined;
  readonly shadingShiftFactor: number | undefined;
  readonly parametricRimLiftFactor: number | undefined;
  readonly parametricRimFresnelPowerFactor: number | undefined;
  readonly rimLightingMixFactor: number | undefined;
  readonly outlineWidthFactor: number | undefined;
  readonly outlineLightingMixFactor: number | undefined;
  readonly shadeColor: THREE.Color | null;
  readonly rimColor: THREE.Color | null;
  readonly outlineColor: THREE.Color | null;
  readonly hairInline: unknown;
}

interface MtoonLastAppliedSnapshot {
  readonly softenedHair: boolean;
  readonly definesSignature: string;
}

const baselineStore = new WeakMap<THREE.Material, MtoonBaselineSnapshot>();
const appliedStore = new WeakMap<THREE.Material, MtoonLastAppliedSnapshot>();

const HAIR_NAME_RE = /hair|ahoge|bang|fringe|ponytail|twintail|braid|髪|머리/iu;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;

// MToon 외곽선은 원본 선색에 조명과 표면색을 곱한다. 내선을 정리할 때도 선색의 65% 이상을 남긴다.
const HAIR_OUTLINE_LIGHTING_LIMIT = 0.35;

function splitCompoundPartName(name: string): string {
  return name
    .replace(/([a-z\d])([A-Z])/gu, "$1 $2")
    .replace(/([A-Za-z])(\d)/gu, "$1 $2")
    .replace(/(\d)([A-Za-z])/gu, "$1 $2");
}

function classifyToonPartName(name: string): ReturnType<typeof classifyMeshName> {
  const direct = classifyMeshName(name);
  if (direct.protected || direct.slot) return direct;
  // HairMat·MainHair·fringe01처럼 붙여 쓴 이름은 경계를 나눈 뒤에야 헤어로 읽힌다.
  const split = splitCompoundPartName(name);
  return split === name ? direct : classifyMeshName(split);
}

function isHairMaterial(material: THREE.Material, mesh: THREE.Object3D): boolean {
  if (material.userData?.toonstudioComponent === "hair") return true;
  if (!HAIR_NAME_RE.test(material.name) && !HAIR_NAME_RE.test(mesh.name)) return false;
  // 같은 메시의 얼굴이나 장신구까지 헤어로 취급하지 않는다.
  const part = classifyToonPartName(material.name);
  if (part.protected || part.slot) return part.protected === "hair";
  return classifyToonPartName(mesh.name).protected === "hair" || /braid/iu.test(material.name);
}

function serializeDefines(defines: Record<string, unknown> | undefined): string {
  if (!defines) return "";
  return Object.keys(defines)
    .sort()
    .map((key) => `${key}:${String(defines[key])}`)
    .join("|");
}

function nearlyEqual(a: number | undefined, b: number | undefined, eps = 1e-7): boolean {
  if (a === undefined && b === undefined) return true;
  if (typeof a !== "number" || typeof b !== "number") return false;
  return Math.abs(a - b) <= eps;
}

function captureBaseline(mat: MtoonMaterialLike): MtoonBaselineSnapshot {
  const existing = baselineStore.get(mat);
  const repaint = takeStudioVrmPartRepaint(mat);
  if (existing && !repaint) return existing;
  // 옷은 원단과 무늬를 포함해 재질 전체를 다시 만든다. 염색과 역면에는 직전 톤의 선폭이 남아 있다.
  const surface = existing && repaint !== "garment" ? existing : {
    shadingToonyFactor: mat.shadingToonyFactor,
    shadingShiftFactor: mat.shadingShiftFactor,
    parametricRimFresnelPowerFactor: mat.parametricRimFresnelPowerFactor,
    rimLightingMixFactor: mat.rimLightingMixFactor,
    outlineWidthFactor: mat.outlineWidthFactor,
    outlineLightingMixFactor: mat.outlineLightingMixFactor,
    hairInline: existing ? existing.hairInline : mat.userData?.shaperHairInlineSuppressed,
  };
  const snap: MtoonBaselineSnapshot = Object.freeze({
    ...surface,
    // 역면은 선색과 음영만 바뀌므로 화면에서 지정한 림라이트를 원색으로 저장하지 않는다.
    parametricRimLiftFactor: existing && repaint === "outline" ? existing.parametricRimLiftFactor : mat.parametricRimLiftFactor,
    rimColor: existing && repaint === "outline" ? existing.rimColor : mat.parametricRimColorFactor?.clone() ?? null,
    // 장면에서 동일한 모델로 배역을 바꿔도 선형 색을 8비트로 반올림하지 않는다.
    shadeColor: mat.shadeColorFactor?.clone() ?? null,
    outlineColor: mat.outlineColorFactor?.clone() ?? null,
  });
  baselineStore.set(mat, snap);
  return snap;
}

export function applyToonMaterialUniformsToVrm(
  vrm: { readonly scene?: THREE.Object3D | null } | null | undefined,
  settings: Partial<ToonMaterialSettings> = DEFAULT_TOON_MATERIAL_SETTINGS,
) {
  return syncToonMaterials(vrm?.scene, settings, new Set());
}

function syncToonMaterials(
  scene: THREE.Object3D | null | undefined, settings: Partial<ToonMaterialSettings>, seen: Set<MtoonMaterialLike>,
): {
  readonly uniforms: ComputedToonMaterialUniforms;
  readonly updatedMaterials: number;
  /** 순회한 재질 중 새로 적용했거나 외부에서 바뀐 셰이더·색·선폭을 바로잡은 수. */
  readonly changedMaterials: number;
  readonly hairSuppressedMaterials: number;
} {
  const merged: ToonMaterialSettings = { ...DEFAULT_TOON_MATERIAL_SETTINGS, ...settings };
  const uniforms = computeToonMaterialUniforms(merged);
  if (!scene || typeof scene.traverse !== "function") {
    return { uniforms, updatedMaterials: 0, changedMaterials: 0, hairSuppressedMaterials: 0 };
  }

  let updatedMaterials = 0;
  let changedMaterials = 0;
  let hairSuppressedMaterials = 0;
  const isModeling = merged.shaderMode === "modeling";
  const customShade = !isModeling && typeof merged.shadeColorHex === "string" && HEX_COLOR_RE.test(merged.shadeColorHex.trim())
    ? new THREE.Color(merged.shadeColorHex.trim()) : null;
  const customRim = !isModeling && typeof merged.rimColorHex === "string" && HEX_COLOR_RE.test(merged.rimColorHex.trim())
    ? new THREE.Color(merged.rimColorHex.trim()) : null;
  const customOutline = !isModeling && typeof merged.outlineColorHex === "string" && HEX_COLOR_RE.test(merged.outlineColorHex.trim())
    ? new THREE.Color(merged.outlineColorHex.trim()) : null;
  const outlineScale = typeof merged.outlineScale === "number" && Number.isFinite(merged.outlineScale)
    ? Math.max(0, merged.outlineScale) : 1;

  scene.traverse((obj) => {
    // 가이드로 그린 가닥은 자체 재질이 있다. 생성 완료와 톤 변경 순서에 따라 선폭이 달라지지 않게 한다.
    if (obj.userData?.characterAuthoringDerivative === "groom") return;
    const mesh = obj as THREE.Mesh;
    const rawMat = mesh.material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const raw of mats) {
      if (seen.has(raw)) continue;
      const candidate = raw as MtoonMaterialLike & { isMToonMaterial?: boolean; isMToonNodeMaterial?: boolean };
      if (!isStudioVrmMtoonMaterial(candidate)) continue;
      seen.add(raw);
      const baseline = captureBaseline(candidate);
      const hairSuppressed = !isModeling && merged.disableHairInline && isHairMaterial(candidate, obj);

      const targetToony = isModeling ? 0.25 : uniforms.mtoonShadingToonyFactor;
      const targetShift = isModeling ? 0 : uniforms.mtoonShadingShiftFactor;
      const targetRimLift = isModeling
        ? (baseline.parametricRimLiftFactor ?? 0)
        : Number((((merged.rLightPos ?? 0.8) - 0.5) * 0.4).toFixed(3));
      const targetRimMix = isModeling ? 0.1 : uniforms.mtoonRimLightingMixFactor;

      const baseOutlineWidth = baseline.outlineWidthFactor ?? 0;
      // 역면 외곽선은 가닥 사이와 바깥 윤곽이 같은 재질이다. 폭을 줄이면 먼 쪽 윤곽까지 점선이 된다.
      const targetOutlineWidth = isModeling || baseOutlineWidth <= 0 ? 0
        : hairSuppressed ? baseOutlineWidth * outlineScale
          : Number((baseOutlineWidth * outlineScale * (merged.outlinePressure ? 1.15 : 1)).toFixed(6));

      const targetShade = customShade ?? baseline.shadeColor;
      const targetRim = customRim ?? baseline.rimColor;
      const targetOutline = customOutline ?? baseline.outlineColor;

      const definesSig = serializeDefines(candidate.defines);
      const prevApplied = appliedStore.get(candidate);
      // 직접 지정한 선색과 작업실에서 따로 만든 가닥·파츠의 재질은 자체 대비를 쓴다.
      const softenedHair = hairSuppressed && !customOutline && targetOutlineWidth > 0
        && candidate.outlineWidthMode !== "none" && !candidate.userData?.studioVrmCustomPartMaterial
        && (baseline.outlineLightingMixFactor ?? 0) > HAIR_OUTLINE_LIGHTING_LIMIT;
      const targetLighting = softenedHair ? HAIR_OUTLINE_LIGHTING_LIMIT
        : prevApplied?.softenedHair ? baseline.outlineLightingMixFactor : undefined;

      const matchesCurrent =
        prevApplied !== undefined &&
        prevApplied.definesSignature === definesSig &&
        (targetLighting === undefined || nearlyEqual(candidate.outlineLightingMixFactor, targetLighting)) &&
        (candidate.shadingToonyFactor === undefined || nearlyEqual(candidate.shadingToonyFactor, targetToony)) &&
        (candidate.shadingShiftFactor === undefined || nearlyEqual(candidate.shadingShiftFactor, targetShift)) &&
        (candidate.parametricRimLiftFactor === undefined || nearlyEqual(candidate.parametricRimLiftFactor, targetRimLift)) &&
        (candidate.rimLightingMixFactor === undefined || nearlyEqual(candidate.rimLightingMixFactor, targetRimMix)) &&
        (candidate.outlineWidthFactor === undefined || nearlyEqual(candidate.outlineWidthFactor, targetOutlineWidth)) &&
        (!candidate.shadeColorFactor || !targetShade || candidate.shadeColorFactor.equals(targetShade)) &&
        (!candidate.parametricRimColorFactor || !targetRim || candidate.parametricRimColorFactor.equals(targetRim)) &&
        (!candidate.outlineColorFactor || !targetOutline || candidate.outlineColorFactor.equals(targetOutline));

      if (candidate.shadingToonyFactor !== undefined) candidate.shadingToonyFactor = targetToony;
      if (candidate.shadingShiftFactor !== undefined) candidate.shadingShiftFactor = targetShift;
      if (candidate.parametricRimLiftFactor !== undefined) candidate.parametricRimLiftFactor = targetRimLift;
      if (candidate.rimLightingMixFactor !== undefined) candidate.rimLightingMixFactor = targetRimMix;
      if (candidate.outlineWidthFactor !== undefined) candidate.outlineWidthFactor = targetOutlineWidth;
      if (targetLighting !== undefined) candidate.outlineLightingMixFactor = targetLighting;
      if (candidate.shadeColorFactor && targetShade) candidate.shadeColorFactor.copy(targetShade);
      if (candidate.parametricRimColorFactor && targetRim) candidate.parametricRimColorFactor.copy(targetRim);
      if (candidate.outlineColorFactor && targetOutline) candidate.outlineColorFactor.copy(targetOutline);

      if (candidate.userData?.shaperHairInlineSuppressed !== hairSuppressed) {
        // 재질 효과 해제에 쓰는 열거 불가 원색 정보가 사라지지 않도록 같은 객체를 유지한다.
        candidate.userData ??= {};
        candidate.userData.shaperHairInlineSuppressed = hairSuppressed;
      }
      if (hairSuppressed) hairSuppressedMaterials += 1;

      if (!matchesCurrent) {
        candidate.needsUpdate = true;
        changedMaterials += 1;
      }
      if (!matchesCurrent || prevApplied?.softenedHair !== softenedHair) {
        appliedStore.set(candidate, { softenedHair, definesSignature: definesSig });
      }
      updatedMaterials += 1;
    }
  });

  return { uniforms, updatedMaterials, changedMaterials, hairSuppressedMaterials };
}

function restoreMaterial(candidate: MtoonMaterialLike, release: boolean) {
  const baseline = baselineStore.has(candidate) ? captureBaseline(candidate) : undefined;
  if (baseline) {
    if (baseline.shadingToonyFactor !== undefined) candidate.shadingToonyFactor = baseline.shadingToonyFactor;
    if (baseline.shadingShiftFactor !== undefined) candidate.shadingShiftFactor = baseline.shadingShiftFactor;
    if (baseline.parametricRimLiftFactor !== undefined) candidate.parametricRimLiftFactor = baseline.parametricRimLiftFactor;
    if (baseline.parametricRimFresnelPowerFactor !== undefined) {
      candidate.parametricRimFresnelPowerFactor = baseline.parametricRimFresnelPowerFactor;
    }
    if (baseline.rimLightingMixFactor !== undefined) candidate.rimLightingMixFactor = baseline.rimLightingMixFactor;
    if (baseline.outlineWidthFactor !== undefined) candidate.outlineWidthFactor = baseline.outlineWidthFactor;
    if (baseline.outlineLightingMixFactor !== undefined) {
      candidate.outlineLightingMixFactor = baseline.outlineLightingMixFactor;
    }
    if (candidate.shadeColorFactor && baseline.shadeColor) candidate.shadeColorFactor.copy(baseline.shadeColor);
    if (candidate.parametricRimColorFactor && baseline.rimColor) {
      candidate.parametricRimColorFactor.copy(baseline.rimColor);
    }
    if (candidate.outlineColorFactor && baseline.outlineColor) {
      candidate.outlineColorFactor.copy(baseline.outlineColor);
    }
  }
  if (candidate.userData) {
    if (!release) candidate.userData.shaperHairInlineSuppressed = false;
    else if (baseline?.hairInline === undefined) delete candidate.userData.shaperHairInlineSuppressed;
    else candidate.userData.shaperHairInlineSuppressed = baseline.hairInline;
  }
  if (release) baselineStore.delete(candidate);
  appliedStore.delete(candidate);
  candidate.needsUpdate = true;
}

/** 배역별로 파싱된 VRM의 재질만 사용한다. 텍스처와 뼈대, 표정 관리자가 참조하는 재질 객체는 교체하지 않는다. */
export function bindCharacterCutTone(vrm: { readonly scene: THREE.Object3D }, tone: Partial<ToonMaterialSettings>) {
  const owned = new Set<MtoonMaterialLike>();
  // 해제할 때 장면을 다시 순회하면 뒤늦게 붙인 다음 배역이나 의상까지 초기화할 수 있다.
  const release = () => {
    for (const material of owned) restoreMaterial(material, true);
    owned.clear();
  };
  try {
    syncToonMaterials(vrm.scene, tone, owned);
    return release;
  } catch (error) {
    release();
    throw error;
  }
}

export function resetToonMaterialUniformsOnVrm(
  vrm: { readonly scene?: THREE.Object3D | null } | null | undefined,
): number {
  const scene = vrm?.scene;
  if (!scene || typeof scene.traverse !== "function") return 0;
  const seen = new Set<THREE.Material>();
  let restored = 0;

  scene.traverse((obj) => {
    if (obj.userData?.characterAuthoringDerivative === "groom") return;
    const mesh = obj as THREE.Mesh;
    const rawMat = mesh.material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const raw of mats) {
      if (seen.has(raw)) continue;
      const candidate = raw as MtoonMaterialLike & { isMToonMaterial?: boolean; isMToonNodeMaterial?: boolean };
      if (!isStudioVrmMtoonMaterial(candidate)) continue;
      seen.add(raw);
      restoreMaterial(candidate, false);
      restored += 1;
    }
  });
  return restored;
}
