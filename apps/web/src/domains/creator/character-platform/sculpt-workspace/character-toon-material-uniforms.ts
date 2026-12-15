/**
 * 3D 캐릭터 실시간 툰 재질(WebGL/WebGPU MToon) 동기화 · SpringBone 제어 · Tripo×Meshy 에셋 파이프라인 브리지.
 *
 * 클린룸: 외부 바이너리·역공학 원장은 참조하지 않고 Three.js / `@pixiv/three-vrm` 공개 MToon 사양과
 * Tripo Studio · Meshy AI 공식 MCP 프로토콜만으로 작성했다.
 */
import * as THREE from "three";

import { isStudioVrmMtoonMaterial } from "../../vrm/studio-vrm-mtoon-brand";

export type ToonShaderDisplayMode = "toon" | "modeling";

export interface ToonMaterialSettings {
  readonly shadePos: number;
  readonly shadeWidth: number;
  readonly rLightPos: number;
  readonly rLightWidth: number;
  readonly outlinePressure: boolean;
  readonly disableHairInline: boolean;
  readonly shaderMode?: ToonShaderDisplayMode;
  readonly shadeColorHex?: string | null;
  readonly rimColorHex?: string | null;
  readonly outlineScale?: number;
  readonly outlineColorHex?: string | null;
}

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
  readonly shadeColorHex: string | null;
  readonly rimColorHex: string | null;
  readonly outlineColorHex: string | null;
}

interface MtoonLastAppliedSnapshot {
  readonly shadingToonyFactor: number | undefined;
  readonly shadingShiftFactor: number | undefined;
  readonly parametricRimLiftFactor: number | undefined;
  readonly rimLightingMixFactor: number | undefined;
  readonly outlineWidthFactor: number | undefined;
  readonly shadeR: number | undefined;
  readonly shadeG: number | undefined;
  readonly shadeB: number | undefined;
  readonly rimR: number | undefined;
  readonly rimG: number | undefined;
  readonly rimB: number | undefined;
  readonly outR: number | undefined;
  readonly outG: number | undefined;
  readonly outB: number | undefined;
  readonly definesSignature: string;
}

const baselineStore = new WeakMap<THREE.Material, MtoonBaselineSnapshot>();
const appliedStore = new WeakMap<THREE.Material, MtoonLastAppliedSnapshot>();

const HAIR_NAME_RE = /hair|ahoge|bang|fringe|ponytail|twintail|braid/iu;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;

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
  if (existing) return existing;
  const snap: MtoonBaselineSnapshot = Object.freeze({
    shadingToonyFactor: mat.shadingToonyFactor,
    shadingShiftFactor: mat.shadingShiftFactor,
    parametricRimLiftFactor: mat.parametricRimLiftFactor,
    parametricRimFresnelPowerFactor: mat.parametricRimFresnelPowerFactor,
    rimLightingMixFactor: mat.rimLightingMixFactor,
    outlineWidthFactor: mat.outlineWidthFactor,
    outlineLightingMixFactor: mat.outlineLightingMixFactor,
    shadeColorHex: mat.shadeColorFactor ? `#${mat.shadeColorFactor.getHexString()}` : null,
    rimColorHex: mat.parametricRimColorFactor ? `#${mat.parametricRimColorFactor.getHexString()}` : null,
    outlineColorHex: mat.outlineColorFactor ? `#${mat.outlineColorFactor.getHexString()}` : null,
  });
  baselineStore.set(mat, snap);
  return snap;
}

export function applyToonMaterialUniformsToVrm(
  vrm: { readonly scene?: THREE.Object3D | null } | null | undefined,
  settings: Partial<ToonMaterialSettings> = DEFAULT_TOON_MATERIAL_SETTINGS,
): {
  readonly uniforms: ComputedToonMaterialUniforms;
  readonly updatedMaterials: number;
  readonly hairSuppressedMaterials: number;
} {
  const merged: ToonMaterialSettings = { ...DEFAULT_TOON_MATERIAL_SETTINGS, ...settings };
  const uniforms = computeToonMaterialUniforms(merged);
  const scene = vrm?.scene;
  if (!scene || typeof scene.traverse !== "function") {
    return { uniforms, updatedMaterials: 0, hairSuppressedMaterials: 0 };
  }

  const seen = new Set<THREE.Material>();
  let updatedMaterials = 0;
  let hairSuppressedMaterials = 0;
  const scratchShade = new THREE.Color();
  const scratchRim = new THREE.Color();
  const scratchOutline = new THREE.Color();

  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const rawMat = mesh.material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const raw of mats) {
      if (seen.has(raw)) continue;
      const candidate = raw as MtoonMaterialLike & { isMToonMaterial?: boolean; isMToonNodeMaterial?: boolean };
      if (!isStudioVrmMtoonMaterial(candidate)) continue;
      seen.add(raw);
      const baseline = captureBaseline(candidate);
      const isHair = HAIR_NAME_RE.test(candidate.name ?? "") || HAIR_NAME_RE.test(obj.name ?? "");
      const isModeling = merged.shaderMode === "modeling";

      const targetToony = isModeling ? 0.25 : uniforms.mtoonShadingToonyFactor;
      const targetShift = isModeling ? 0 : uniforms.mtoonShadingShiftFactor;
      const targetRimLift = isModeling
        ? (baseline.parametricRimLiftFactor ?? 0)
        : Number((((merged.rLightPos ?? 0.8) - 0.5) * 0.4).toFixed(3));
      const targetRimMix = isModeling ? 0.1 : uniforms.mtoonRimLightingMixFactor;

      const baseOutlineWidth = baseline.outlineWidthFactor ?? 0.002;
      const outlineScale = typeof merged.outlineScale === "number" && Number.isFinite(merged.outlineScale) ? merged.outlineScale : 1;
      const pressureMul = merged.outlinePressure ? 1.15 : 1.0;
      const hairMul = !isModeling && isHair && merged.disableHairInline ? 0.35 : 1.0;
      const targetOutlineWidth = isModeling
        ? 0
        : baseOutlineWidth > 0
          ? Number((baseOutlineWidth * outlineScale * pressureMul * hairMul).toFixed(6))
          : 0;

      const targetShadeHex =
        !isModeling && typeof merged.shadeColorHex === "string" && HEX_COLOR_RE.test(merged.shadeColorHex.trim())
          ? merged.shadeColorHex.trim()
          : baseline.shadeColorHex;
      const targetRimHex =
        !isModeling && typeof merged.rimColorHex === "string" && HEX_COLOR_RE.test(merged.rimColorHex.trim())
          ? merged.rimColorHex.trim()
          : baseline.rimColorHex;
      const targetOutlineHex =
        !isModeling && typeof merged.outlineColorHex === "string" && HEX_COLOR_RE.test(merged.outlineColorHex.trim())
          ? merged.outlineColorHex.trim()
          : baseline.outlineColorHex;

      if (targetShadeHex) scratchShade.set(targetShadeHex);
      if (targetRimHex) scratchRim.set(targetRimHex);
      if (targetOutlineHex) scratchOutline.set(targetOutlineHex);

      const definesSig = serializeDefines(candidate.defines);
      const prevApplied = appliedStore.get(candidate);

      const matchesCurrent =
        prevApplied !== undefined &&
        prevApplied.definesSignature === definesSig &&
        (candidate.shadingToonyFactor === undefined || nearlyEqual(candidate.shadingToonyFactor, targetToony)) &&
        (candidate.shadingShiftFactor === undefined || nearlyEqual(candidate.shadingShiftFactor, targetShift)) &&
        (candidate.parametricRimLiftFactor === undefined || nearlyEqual(candidate.parametricRimLiftFactor, targetRimLift)) &&
        (candidate.rimLightingMixFactor === undefined || nearlyEqual(candidate.rimLightingMixFactor, targetRimMix)) &&
        (candidate.outlineWidthFactor === undefined || nearlyEqual(candidate.outlineWidthFactor, targetOutlineWidth)) &&
        (!candidate.shadeColorFactor || !targetShadeHex ||
          (nearlyEqual(candidate.shadeColorFactor.r, scratchShade.r) &&
            nearlyEqual(candidate.shadeColorFactor.g, scratchShade.g) &&
            nearlyEqual(candidate.shadeColorFactor.b, scratchShade.b))) &&
        (!candidate.parametricRimColorFactor || !targetRimHex ||
          (nearlyEqual(candidate.parametricRimColorFactor.r, scratchRim.r) &&
            nearlyEqual(candidate.parametricRimColorFactor.g, scratchRim.g) &&
            nearlyEqual(candidate.parametricRimColorFactor.b, scratchRim.b))) &&
        (!candidate.outlineColorFactor || !targetOutlineHex ||
          (nearlyEqual(candidate.outlineColorFactor.r, scratchOutline.r) &&
            nearlyEqual(candidate.outlineColorFactor.g, scratchOutline.g) &&
            nearlyEqual(candidate.outlineColorFactor.b, scratchOutline.b)));

      if (candidate.shadingToonyFactor !== undefined) candidate.shadingToonyFactor = targetToony;
      if (candidate.shadingShiftFactor !== undefined) candidate.shadingShiftFactor = targetShift;
      if (candidate.parametricRimLiftFactor !== undefined) candidate.parametricRimLiftFactor = targetRimLift;
      if (candidate.rimLightingMixFactor !== undefined) candidate.rimLightingMixFactor = targetRimMix;
      if (candidate.outlineWidthFactor !== undefined) candidate.outlineWidthFactor = targetOutlineWidth;
      if (candidate.shadeColorFactor && targetShadeHex) candidate.shadeColorFactor.copy(scratchShade);
      if (candidate.parametricRimColorFactor && targetRimHex) candidate.parametricRimColorFactor.copy(scratchRim);
      if (candidate.outlineColorFactor && targetOutlineHex) candidate.outlineColorFactor.copy(scratchOutline);

      const hairSuppressed = !isModeling && isHair && merged.disableHairInline;
      candidate.userData = {
        ...(candidate.userData ?? {}),
        shaperHairInlineSuppressed: hairSuppressed,
      };
      if (hairSuppressed) hairSuppressedMaterials += 1;

      if (!matchesCurrent) {
        candidate.needsUpdate = true;
        appliedStore.set(candidate, {
          shadingToonyFactor: candidate.shadingToonyFactor,
          shadingShiftFactor: candidate.shadingShiftFactor,
          parametricRimLiftFactor: candidate.parametricRimLiftFactor,
          rimLightingMixFactor: candidate.rimLightingMixFactor,
          outlineWidthFactor: candidate.outlineWidthFactor,
          shadeR: candidate.shadeColorFactor?.r,
          shadeG: candidate.shadeColorFactor?.g,
          shadeB: candidate.shadeColorFactor?.b,
          rimR: candidate.parametricRimColorFactor?.r,
          rimG: candidate.parametricRimColorFactor?.g,
          rimB: candidate.parametricRimColorFactor?.b,
          outR: candidate.outlineColorFactor?.r,
          outG: candidate.outlineColorFactor?.g,
          outB: candidate.outlineColorFactor?.b,
          definesSignature: definesSig,
        });
      }
      updatedMaterials += 1;
    }
  });

  return { uniforms, updatedMaterials, hairSuppressedMaterials };
}

export function resetToonMaterialUniformsOnVrm(
  vrm: { readonly scene?: THREE.Object3D | null } | null | undefined,
): number {
  const scene = vrm?.scene;
  if (!scene || typeof scene.traverse !== "function") return 0;
  const seen = new Set<THREE.Material>();
  let restored = 0;

  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const rawMat = mesh.material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const raw of mats) {
      if (seen.has(raw)) continue;
      const candidate = raw as MtoonMaterialLike & { isMToonMaterial?: boolean; isMToonNodeMaterial?: boolean };
      if (!isStudioVrmMtoonMaterial(candidate)) continue;
      seen.add(raw);
      const baseline = baselineStore.get(candidate);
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
        if (candidate.shadeColorFactor && baseline.shadeColorHex) candidate.shadeColorFactor.set(baseline.shadeColorHex);
        if (candidate.parametricRimColorFactor && baseline.rimColorHex) {
          candidate.parametricRimColorFactor.set(baseline.rimColorHex);
        }
        if (candidate.outlineColorFactor && baseline.outlineColorHex) {
          candidate.outlineColorFactor.set(baseline.outlineColorHex);
        }
      }
      if (candidate.userData) {
        candidate.userData.shaperHairInlineSuppressed = false;
      }
      appliedStore.delete(candidate);
      candidate.needsUpdate = true;
      restored += 1;
    }
  });
  return restored;
}

export function applyHairSpringBoneToVrm(
  vrm: {
    readonly springBoneManager?: {
      readonly joints?: Iterable<{
        readonly bone?: { readonly name?: string } | null;
        readonly settings?: {
          stiffness?: number;
          gravityPower?: number;
          dragForce?: number;
          hitRadius?: number;
        } | null;
      }>;
    } | null;
  } | null | undefined,
  params: { readonly stiffness: number; readonly gravityPower: number; readonly dragForce: number },
): number {
  const joints = vrm?.springBoneManager?.joints;
  if (!joints) return 0;
  let updated = 0;
  for (const joint of joints) {
    const boneName = joint?.bone?.name ?? "";
    if (boneName && !HAIR_NAME_RE.test(boneName)) continue;
    if (!joint.settings) continue;
    joint.settings.stiffness = Math.min(4, Math.max(0.05, params.stiffness));
    joint.settings.gravityPower = Math.min(2, Math.max(0, params.gravityPower));
    joint.settings.dragForce = Math.min(1, Math.max(0.01, params.dragForce));
    joint.settings.hitRadius = Math.max(0.015, joint.settings.hitRadius ?? 0);
    updated += 1;
  }
  return updated;
}
