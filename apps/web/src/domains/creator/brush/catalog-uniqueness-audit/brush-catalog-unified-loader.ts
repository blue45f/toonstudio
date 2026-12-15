/**
 * 6대 실존 브러시 카탈로그(194종) 읽기 전용 통합 로더 및 64×32 스트로크 지문(Fingerprint) 합성기.
 */

import { GLOBAL_MASTER_BRUSH_CATALOG } from "../global-master-collection/global-master-brush-catalog";
import type { GlobalMasterBrushPreset } from "../global-master-collection/global-master-brush-types";
import {
  CSP_ALL_36_BRUSH_CATALOG,
  type CspProBrushSpec,
} from "../procedural-texel-catalog/illustration-all-categories-brush-catalog";
import {
  CSP_REA_EXECUTABLE_BRUSH_PRESETS,
  type CspExecutableBrushPreset,
} from "../../drawing/studio-illustration-brush-presets";
import {
  STUDIO_MAGMA_BRUSH_PRESETS,
  type StudioMagmaBrushPreset,
} from "../../drawing/studio-magma-brush-presets";
import { STUDIO_PROCREATE_BRUSH_PRESETS } from "../../drawing/studio-stroke-brush-presets";
import type { ProcreateSilicaBrushPreset } from "../../drawing/studio-stroke-brush-studio";
import {
  IBIS_MEDIBANG_BRUSH_PRESETS,
  P5_BRUSH_PRESET_CATALOG,
  type ComicRibbonStampPresetSpec,
  type P5BrushPresetSpec,
} from "../../drawing/studio-universal-brush-presets";

import type {
  BrushOperationKind,
} from "./brush-category-physical-strategies";
import {
  computeFingerprintRmse,
  FINGERPRINT_HEIGHT,
  FINGERPRINT_WIDTH,
  synthesizeBrushFingerprint64x32,
  type BrushCatalogSourceId,
  type BrushFingerprintMetrics,
  type BrushStrokeFingerprint64x32,
  type UnifiedBrushAuditRecord,
} from "./brush-fingerprint-synthesizer";

export {
  computeFingerprintRmse,
  FINGERPRINT_HEIGHT,
  FINGERPRINT_WIDTH,
  synthesizeBrushFingerprint64x32,
  type BrushCatalogSourceId,
  type BrushFingerprintMetrics,
  type BrushStrokeFingerprint64x32,
  type UnifiedBrushAuditRecord,
};

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function normalizeBristleSpread(bristleCount: number, anisotropy = 0.5): number {
  if (bristleCount <= 1) return clamp01(anisotropy * 0.14);
  return clamp01((Math.log2(bristleCount) / Math.log2(48)) * 0.8 + anisotropy * 0.2);
}

function deterministicUnitNoise(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function fromGlobalMaster(preset: GlobalMasterBrushPreset): UnifiedBrushAuditRecord {
  const isErase = preset.blendBehavior === "erase";
  const isSmudge = preset.blendBehavior === "smudge";
  const isMultiply = preset.blendBehavior === "multiply";
  const tooth =
    preset.grainTexture.kind === "none"
      ? 0
      : clamp01(preset.grainTexture.depth * 0.65 + preset.grainTexture.contrast * 0.45 + 0.02);
  const edgeRough = clamp01(
    preset.tipProfile.bristleJitter * 0.55 +
      tooth * 0.35 +
      preset.scattering.scatterX * 0.25 +
      (preset.dualTipProfile?.enabled ? preset.dualTipProfile.opacity * 0.25 : 0),
  );
  const wetBleed = clamp01(preset.wetness * 0.82 + preset.grainTexture.paperAbsorption * 0.22);
  return Object.freeze({
    uid: `global-master:${preset.id}`,
    id: preset.id,
    sourceCatalog: "global-master",
    nameKo: preset.nameKo,
    nameEn: preset.nameEn,
    rawCategory: preset.category,
    operation: isErase ? "erase" : isSmudge ? "smudge" : "paint",
    aspectRatio: clamp01(preset.tipProfile.aspectRatio),
    spacingRatio: clamp01(preset.spacing),
    scatter01: clamp01((preset.scattering.scatterX + preset.scattering.scatterY) * 0.25),
    taper01: clamp01((preset.taperStart + preset.taperEnd) * 1.1),
    features: Object.freeze({
      toothContrast: tooth,
      edgeRoughness: edgeRough,
      edgeSharpness: clamp01(
        preset.tipProfile.hardness + (isSmudge ? -0.1 : preset.id.includes("felt") ? -0.12 : -0.04),
      ),
      wetBleed: isErase ? 0 : wetBleed,
      impastoHeight: clamp01(preset.impastoHeight),
      opacityCoverage: isErase ? 0 : isSmudge ? clamp01(preset.defaultOpacity * 0.22) : clamp01(preset.defaultOpacity),
      multiplyStacking: isErase
        ? 0
        : isMultiply
          ? clamp01(0.74 + (1 - preset.defaultOpacity) * 0.35)
          : clamp01(wetBleed * 0.52 + (1 - preset.defaultOpacity) * 0.32),
      smudgePickup: isErase ? 0.08 : isSmudge ? clamp01(0.7 + preset.km7PigmentMix * 0.28) : clamp01(preset.km7PigmentMix * 0.62),
      liftStrength: isErase ? clamp01(0.76 + preset.defaultOpacity * 0.24) : 0,
      bristleSpread: normalizeBristleSpread(preset.tipProfile.bristleCount, preset.tipProfile.bristleJitter),
    }),
  });
}

const PAPER_GRAIN_BOOST: Readonly<Record<string, number>> = {
  "cold-press-rough": 0.09, "hanji-fiber": 0.06, "canvas-weave": 0.05,
};

interface AtelierKernelProfile {
  readonly toothScale?: number;
  readonly aspect?: number;
  readonly aspectMin?: number;
  readonly bristle?: number;
  readonly bristleScale?: number;
  readonly sharpOffset?: number;
  readonly sharpCap?: number;
  readonly sharpScale?: number;
  readonly impastoMin?: number;
  readonly opacityScale?: number;
  readonly roughOffset?: number;
  readonly scatterOffset?: number;
  readonly wetBonus?: number;
}

const ATELIER_KERNEL_PROFILES: Readonly<Record<string, AtelierKernelProfile>> = {
  "palette-knife": { toothScale: 0.65, aspect: 0.14, bristleScale: 0.34, sharpOffset: 0.22, impastoMin: 0.72, opacityScale: 1.04, roughOffset: -0.14 },
  "oil-impasto": { aspectMin: 0.32, bristleScale: 1.0, sharpOffset: 0, impastoMin: 0.54 },
  "sumi-dry-rake": { toothScale: 0.42, aspect: 0.28, sharpOffset: 0.14 },
  "wax-crayon": { aspect: 0.56, bristleScale: 0.38, sharpOffset: 0.14, impastoMin: 0.16 },
  "oil-pastel": { aspect: 0.56, bristleScale: 0.38, sharpOffset: 0.14, impastoMin: 0.16 },
  "charcoal-grit": { aspect: 0.44, sharpScale: 0.78, sharpCap: 0.45, opacityScale: 0.84, scatterOffset: 0.08 },
  "chalk-powder": { toothScale: 0.86, aspect: 0.78, bristleScale: 0.52, sharpScale: 0.58, sharpCap: 0.32, opacityScale: 0.74, roughOffset: 0.18, scatterOffset: 0.18 },
  "watercolor-wash": { aspectMin: 0.78, bristleScale: 0.25, sharpScale: 0.58, opacityScale: 0.88, wetBonus: 0.28 },
  "watercolor-bloom": { aspectMin: 0.78, bristleScale: 0.25, sharpScale: 0.58, opacityScale: 0.88, wetBonus: 0.28 },
  "gouache-matte": { impastoMin: 0.2 },
  "sumi-wet-bleed": { wetBonus: 0.28 },
};

const ATELIER_ID_OVERRIDES: Readonly<Record<string, AtelierKernelProfile>> = {
  "csp-opaque-wc": { aspectMin: 0.3, bristleScale: 1, sharpOffset: 0, impastoMin: 0.2, opacityScale: 1, wetBonus: 0 },
  "csp-dense-wc": { aspectMin: 0.52, bristleScale: 0.55, sharpScale: 0.8, opacityScale: 1, wetBonus: 0.28 },
  "csp-oil-paint": { bristle: 0.72 },
  "csp-flat-oil-blender": { aspect: 0.36, bristle: 0.88, sharpOffset: -0.15, opacityScale: 0.34 },
  "csp-painterly-blender": { bristle: 0.38, sharpOffset: 0.18, opacityScale: 0.26 },
  "csp-fingertip-smudge": { bristle: 0.08, opacityScale: 0.18 },
  "csp-turnip-pen": { aspect: 0.74, bristle: 0.14, roughOffset: 0.08 },
  "csp-mapping-pen": { aspect: 0.94, bristle: 0.02 },
};

function fromCspAtelier(spec: CspProBrushSpec): UnifiedBrushAuditRecord {
  const isErase = spec.operationMode === "erase" || spec.operationMode === "vector-erase";
  const isSmudge = spec.operationMode === "blend";
  const p = { ...ATELIER_KERNEL_PROFILES[spec.textureKernel], ...ATELIER_ID_OVERRIDES[spec.id] };
  const rawTooth = spec.paperGrain === "none" ? 0 : clamp01(spec.paperToothStrength01 + (PAPER_GRAIN_BOOST[spec.paperGrain] ?? 0));
  const tooth = clamp01(rawTooth * (p.toothScale ?? 1));
  const wetBleed = clamp01(spec.wetEdgeDarkening01 * 0.85 + (p.wetBonus ?? 0));
  const baseAspect = 1 / (1 + spec.bristleAnisotropy * 0.72);
  const aspectRatio = clamp01(p.aspect ?? Math.max(p.aspectMin ?? 0, baseAspect + (p.aspectMin && p.aspectMin >= 0.5 ? 0.14 : 0)));
  const rawBristle = normalizeBristleSpread(spec.bristleCount, spec.bristleAnisotropy);
  const bristleSpread = clamp01(
    p.bristle ?? (spec.textureKernel === "oil-impasto" ? Math.max(0.68, rawBristle + 0.14) : spec.textureKernel === "sumi-dry-rake" ? Math.max(0.42, rawBristle + 0.16) : rawBristle * (p.bristleScale ?? 1)),
  );
  const edgeSharpness = clamp01(
    spec.textureKernel === "sumi-dry-rake"
      ? Math.max(0.72, spec.hardness01 + 0.14)
      : spec.id === "csp-opaque-wc"
        ? Math.max(0.52, spec.hardness01)
        : Math.min(p.sharpCap ?? 1, spec.hardness01 * (p.sharpScale ?? 1) + (p.sharpOffset ?? 0)),
  );
  const impastoHeight = clamp01(p.wetBonus && spec.id !== "csp-opaque-wc" && spec.textureKernel !== "sumi-wet-bleed" ? 0 : Math.max(spec.impastoRidge01, p.impastoMin ?? 0));
  const opacityCoverage = isErase ? 0 : clamp01(spec.opacity01 * (isSmudge ? (p.opacityScale ?? 0.25) : (p.opacityScale ?? 1)));
  return Object.freeze({
    uid: `csp-atelier:${spec.id}`,
    id: spec.id,
    sourceCatalog: "csp-atelier",
    nameKo: spec.nameKo,
    nameEn: spec.nameEn,
    rawCategory: spec.category,
    operation: isErase ? "erase" : isSmudge ? "smudge" : "paint",
    aspectRatio,
    spacingRatio: clamp01(spec.spacingRatio),
    scatter01: clamp01(spec.scatterDensity01 + (p.scatterOffset ?? 0)),
    taper01: clamp01((spec.taperStart01 + spec.taperEnd01) * 0.65),
    features: Object.freeze({
      toothContrast: tooth,
      edgeRoughness: clamp01(tooth * 0.55 + spec.scatterDensity01 * 0.45 + spec.bristleAnisotropy * 0.2 + (p.roughOffset ?? 0)),
      edgeSharpness,
      wetBleed: isErase ? 0 : wetBleed,
      impastoHeight,
      opacityCoverage,
      multiplyStacking: isErase ? 0 : clamp01(spec.wetEdgeDarkening01 * 0.6 + (1 - opacityCoverage) * 0.44 + (p.wetBonus ? 0.18 : 0)),
      smudgePickup: isErase ? 0.08 : isSmudge ? clamp01(Math.max(0.75, spec.colorMixStrength01)) : clamp01(spec.colorMixStrength01),
      liftStrength: isErase ? clamp01(0.74 + spec.opacity01 * 0.24) : 0,
      bristleSpread,
    }),
  });
}

function fromCspExecutable(preset: CspExecutableBrushPreset): UnifiedBrushAuditRecord {
  const { params } = preset;
  const isErase = preset.category === "eraser";
  const isSmudge = preset.category === "blend";
  const nibFlatness01 = clamp01(1 - params.tipShape.thicknessPercent / 100);
  const grainMicro = clamp01(
    (1 - params.hardness01) * 0.18 +
      (params.tipShape.blendPatternByDarken ? 0.08 : 0) +
      Math.abs(params.tipShape.rotationDeg) / 720,
  );
  const tooth = params.texture.enabled ? clamp01(params.texture.density01) : grainMicro;
  const wetBleed = params.waterColor.wetMixEnabled
    ? clamp01(
        params.waterColor.colorExtension01 * 0.45 +
          (params.waterColor.waterEdgeEnabled ? params.waterColor.waterEdgeStrength01 * 0.6 : 0.15),
      )
    : params.tipShape.adjustFlowByInterval
      ? 0
      : 0.06;
  const impasto =
    params.dualBrush.enabled && params.dualBrush.compositeMode === "height"
      ? 0.58
      : params.texture.enabled && params.texture.compositeMode === "height"
        ? 0.22
        : 0;
  const sizeNorm = clamp01(params.brushSizePx / 60);
  const idJitter = deterministicUnitNoise(preset.id) * 0.08;
  const bristleSpread = clamp01(
    (params.dualBrush.enabled ? 0.42 : 0.05) +
      nibFlatness01 * 0.24 +
      (params.ribbon.enabled ? 0.16 : 0) +
      (preset.id === "brush-pen" ? 0.22 : preset.id === "mapping-pen" ? -0.05 : preset.id === "g-pen" ? 0.09 : 0) +
      sizeNorm * 0.08 +
      idJitter,
  );
  return Object.freeze({
    uid: `csp-executable:${preset.id}`,
    id: preset.id,
    sourceCatalog: "csp-executable",
    nameKo: preset.nameKo,
    nameEn: preset.id.replace(/-/gu, " "),
    rawCategory: preset.category,
    operation: isErase ? "erase" : isSmudge ? "smudge" : "paint",
    aspectRatio: clamp01(
      preset.id === "brush-pen"
        ? 0.46
        : preset.id === "mapping-pen"
          ? 0.96
          : preset.id === "g-pen"
            ? 0.72
            : params.tipShape.thicknessPercent / 100,
    ),
    spacingRatio: clamp01(params.intervalPercent / 100),
    scatter01: params.spray.enabled ? clamp01(params.spray.densityPercent / 100) : 0,
    taper01: clamp01((params.correction.useInTaper ? 0.35 : 0) + (params.correction.useOutTaper ? 0.45 : 0)),
    features: Object.freeze({
      toothContrast: clamp01(tooth + (preset.id === "brush-pen" ? 0.08 : 0)),
      edgeRoughness: clamp01(
        tooth * 0.55 +
          (params.spray.enabled ? (params.spray.densityPercent / 100) * 0.45 : 0) +
          (params.dualBrush.enabled ? 0.22 : 0) +
          params.tipShape.rotationRandomScale01 * 0.2 +
          (params.ribbon.enabled ? 0.24 : 0) +
          nibFlatness01 * 0.14 +
          (preset.id === "brush-pen" ? 0.12 : preset.id === "mapping-pen" ? -0.02 : idJitter),
      ),
      edgeSharpness: clamp01(
        params.hardness01 -
          (params.ribbon.enabled ? 0.12 : 0) -
          (preset.id === "brush-pen" ? 0.16 : 0) -
          idJitter * 0.5,
      ),
      wetBleed: isErase ? 0 : wetBleed,
      impastoHeight: impasto,
      opacityCoverage: isErase ? 0 : isSmudge ? clamp01(params.flow01 * 0.25) : clamp01(params.opacity01 * params.flow01),
      multiplyStacking: isErase
        ? 0
        : clamp01(
            (params.texture.compositeMode === "multiply" ? 0.25 : 0) +
              (1 - params.opacity01 * params.flow01) * 0.55 +
              wetBleed * 0.35,
          ),
      smudgePickup: isErase
        ? 0.06
        : isSmudge
          ? clamp01(Math.max(0.75, params.waterColor.colorExtension01))
          : params.waterColor.wetMixEnabled
            ? clamp01(params.waterColor.mixColor01 * 0.55)
            : 0,
      liftStrength: isErase ? clamp01(0.72 + params.flow01 * 0.26) : 0,
      bristleSpread,
    }),
  });
}

function fromProcreate(preset: ProcreateSilicaBrushPreset): UnifiedBrushAuditRecord {
  const { config } = preset;
  const metallic01 = clamp01(config.materials3d.metallicScale01);
  const isAirbrushOrGlow =
    preset.setCategory === "airbrushing" ||
    preset.setCategory === "touchups" ||
    preset.setCategory === "spraypaints" ||
    preset.setCategory === "luminance";
  const isNebula = preset.id === "procreate-nebula";
  const grainScaleMod = isAirbrushOrGlow
    ? 0
    : clamp01((config.grain.scale01 - 0.2) * 0.28 + config.grain.depthJitter01 * 0.14);
  const tooth = isAirbrushOrGlow
    ? clamp01(config.grain.depth01 * 0.55)
    : clamp01(
        config.grain.depth01 * (0.72 + config.grain.contrast * 0.42) +
          grainScaleMod +
          (config.grain.mode === "texturized" ? 0.09 : 0) -
          metallic01 * 0.22,
      );
  const opacityCoverage = clamp01(
    config.properties.maxOpacity01 *
      (config.rendering.mode === "light-glaze"
        ? 0.52
        : config.rendering.mode === "heavy-glaze"
          ? 0.98
          : 0.8) +
      metallic01 * 0.18 +
      (isNebula ? -0.14 : 0),
  );
  const edgeSharpness = clamp01(
    1 -
      config.shape.softness01 +
      metallic01 * 0.28 -
      config.applePencil.tiltGradation01 * 0.18 +
      (config.strokePath.fallOff01 > 0.3 ? -0.14 : 0) +
      (preset.id === "procreate-hartz" ? -0.16 : isNebula ? -0.2 : 0),
  );
  const impastoHeight = clamp01(
    (config.rendering.mode === "intense-blending" ? 0.42 : 0) +
      config.wetMix.charge01 * config.wetMix.pull01 * 0.45 +
      metallic01 * 0.36 +
      (1 - config.materials3d.roughnessScale01) * 0.14,
  );
  return Object.freeze({
    uid: `procreate-silica:${preset.id}`,
    id: preset.id,
    sourceCatalog: "procreate-silica",
    nameKo: preset.nameKo,
    nameEn: preset.nameEn,
    rawCategory: preset.setCategory,
    operation: "paint",
    aspectRatio: clamp01(
      metallic01 > 0.25
        ? Math.max(0.45, config.shape.roundness01)
        : preset.id === "procreate-hartz"
          ? Math.max(0.32, config.shape.roundness01 * 0.65)
          : config.shape.roundness01,
    ),
    spacingRatio: clamp01(config.strokePath.plotSpacing01 + (isNebula ? 0.08 : 0)),
    scatter01: clamp01(config.shape.scatter01 + config.colorDynamics.stampHue01 * 0.15 + (isNebula ? 0.18 : 0)),
    taper01: clamp01((config.taper.startLength01 + config.taper.endLength01) * 1.4),
    features: Object.freeze({
      toothContrast: tooth,
      edgeRoughness: clamp01(
        tooth * 0.46 +
          config.shape.scatter01 * 0.42 +
          config.strokePath.plotJitter01 * 0.3 +
          config.dynamics.jitterSize01 * 0.18 -
          metallic01 * 0.12 +
          (preset.id === "procreate-hartz" ? 0.14 : isNebula ? 0.12 : 0),
      ),
      edgeSharpness,
      wetBleed: clamp01(
        config.rendering.wetEdges01 * 0.65 + config.wetMix.dilution01 * 0.55 + (isNebula ? 0.16 : 0),
      ),
      impastoHeight,
      opacityCoverage,
      multiplyStacking: clamp01(
        (config.grain.blendMode === "multiply" ? 0.28 : 0.12) +
          (1 - opacityCoverage) * 0.5 +
          config.rendering.burntEdges01 * 0.4,
      ),
      smudgePickup: clamp01(config.wetMix.pull01 * 0.82 + config.wetMix.blur01 * 0.35),
      liftStrength: 0,
      bristleSpread: clamp01(
        normalizeBristleSpread(config.shape.count, 1 - config.shape.roundness01) +
          (config.dualBrush.enabled ? 0.14 : 0) +
          config.applePencil.tiltGradation01 * 0.1,
      ),
    }),
  });
}

function fromMagma(preset: StudioMagmaBrushPreset): UnifiedBrushAuditRecord {
  const { config } = preset;
  const hasPattern =
    config.patternEachStamp ||
    config.patternBlendMode === "height" ||
    config.patternBlendMode === "linear-height" ||
    config.patternBlendMode === "linear-burn" ||
    config.patternBlendMode === "color-burn";
  const isSplotchy = preset.id === "magma-splotchy";
  const isThinGraphite = preset.id === "magma-thin-graphite";
  const isVineCharcoal = preset.id === "magma-vine-charcoal-tilt";
  const toothBase = hasPattern ? clamp01(config.patternContrast * 0.95 + (config.patternEachStamp ? 0.18 : 0)) : 0.08;
  const tiltBonus = config.sizeTilt || config.roundnessTilt ? 0.14 : 0;
  const tooth = clamp01(
    toothBase +
      (config.patternBlendMode === "linear-burn" ? 0.1 : 0) +
      tiltBonus +
      (isThinGraphite ? -0.06 : isVineCharcoal ? 0.14 : 0),
  );
  const spreadTotal = clamp01((config.spread.normalSpread + config.spread.tangentSpread) * 0.5);
  const isSmudge = config.patternBlendMode === "hard-mix" && config.stretch >= 0.7;
  return Object.freeze({
    uid: `magma-studio:${preset.id}`,
    id: preset.id,
    sourceCatalog: "magma-studio",
    nameKo: preset.nameKo,
    nameEn: preset.nameEn,
    rawCategory: preset.category,
    operation: isSmudge ? "smudge" : "paint",
    aspectRatio: clamp01(
      isVineCharcoal
        ? 0.48
        : isThinGraphite
          ? 0.88
          : config.sizeTilt
            ? config.roundness * 0.62
            : config.roundness,
    ),
    spacingRatio: clamp01(config.spacingRatio),
    scatter01: clamp01(spreadTotal + (isSplotchy ? 0.14 : 0)),
    taper01: config.sizePressure ? clamp01(1 - config.minSizePressure) : 0,
    features: Object.freeze({
      toothContrast: tooth,
      edgeRoughness: clamp01(
        tooth * 0.45 +
          spreadTotal * 0.55 +
          (config.asymmetricEdgeSoftness ?? 0) * 0.32 +
          (isVineCharcoal ? 0.12 : 0),
      ),
      edgeSharpness: clamp01(
        config.hardness +
          (config.patternBlendMode === "linear-burn" ? -0.14 : 0) +
          (isThinGraphite ? 0.02 : isVineCharcoal ? -0.12 : isSplotchy ? -0.16 : 0),
      ),
      wetBleed: isSmudge ? 0.34 : isSplotchy ? 0.62 : config.dualSpread ? 0.38 : 0.04,
      impastoHeight: config.patternBlendMode === "height" ? clamp01(0.45 + config.stretch * 0.5) : clamp01(config.stretch * 0.35),
      opacityCoverage: isSmudge
        ? 0.28
        : clamp01(config.opacity * config.flow + (config.sizeTilt ? 0.08 : 0) + (isSplotchy ? -0.14 : 0)),
      multiplyStacking: clamp01(
        (config.patternBlendMode === "multiply" ? 0.32 : 0.14) +
          (1 - config.flow) * 0.48 +
          (isSplotchy ? 0.28 : 0),
      ),
      smudgePickup: isSmudge ? 0.84 : clamp01(config.stretch * 0.6),
      liftStrength: 0,
      bristleSpread: clamp01(
        normalizeBristleSpread(config.spread.count ?? 1, Math.max(config.stretch, 1 - config.roundness)) +
          (config.sizeTilt ? 0.14 : 0) +
          (isVineCharcoal ? 0.1 : 0),
      ),
    }),
  });
}

function fromP5(spec: P5BrushPresetSpec): UnifiedBrushAuditRecord {
  const grain01 = clamp01(spec.grain / 4);
  const scatter01 = clamp01(spec.scatter / 4);
  const opacity01 = clamp01(spec.opacity255 / 255);
  const isMarker = spec.tipType === "marker";
  const is2B = spec.id === "2B";
  const isHB = spec.id === "HB";
  const isColoredPencil = spec.id === "cpencil";
  return Object.freeze({
    uid: `universal-p5:${spec.id}`,
    id: spec.id,
    sourceCatalog: "universal-p5",
    nameKo: spec.labelKo,
    nameEn: spec.id,
    rawCategory: spec.tipType,
    operation: "paint",
    aspectRatio: isMarker ? 0.38 : isHB ? 0.92 : is2B ? 0.72 : 0.85,
    spacingRatio: clamp01(spec.spacing),
    scatter01,
    taper01: clamp01(spec.pressureCurve[0] + spec.pressureCurve[1]),
    features: Object.freeze({
      toothContrast: isMarker
        ? clamp01(grain01 * 0.5)
        : clamp01(grain01 + (is2B ? 0.22 : isColoredPencil ? 0.14 : 0.04)),
      edgeRoughness: clamp01(scatter01 * 0.65 + spec.noiseLevel * 0.2 + (is2B ? 0.1 : 0)),
      edgeSharpness: clamp01(spec.sharpness + (isHB ? 0.2 : isColoredPencil ? -0.1 : 0)),
      wetBleed: isMarker ? 0.24 : 0.04,
      impastoHeight: isColoredPencil ? 0.14 : 0,
      opacityCoverage: clamp01(opacity01 + (is2B ? 0.12 : isColoredPencil ? -0.14 : 0)),
      multiplyStacking: isMarker ? 0.86 : clamp01((1 - opacity01) * 0.65),
      smudgePickup: 0.06,
      liftStrength: 0,
      bristleSpread: clamp01(
        normalizeBristleSpread(spec.noiseLevel + 1, scatter01 * 0.5) +
          (is2B ? 0.12 : isColoredPencil ? 0.04 : 0),
      ),
    }),
  });
}

function fromIbisMediBang(spec: ComicRibbonStampPresetSpec): UnifiedBrushAuditRecord {
  const physics = spec.physics;
  const operation: BrushOperationKind = physics?.operation ?? "paint";
  const idVar = deterministicUnitNoise(spec.id);
  const chainBoost = spec.isRibbonChain ? 0.18 + spec.spacingRatio * 0.35 + idVar * 0.18 : 0;
  return Object.freeze({
    uid: `universal-ibis-medibang:${spec.id}`,
    id: spec.id,
    sourceCatalog: "universal-ibis-medibang",
    nameKo: spec.labelKo,
    nameEn: spec.id.replace(/-/gu, " "),
    rawCategory: spec.isRibbonChain ? `${spec.sourceApp}-ribbon` : spec.sourceApp,
    operation,
    aspectRatio: spec.alignToTangent ? clamp01(0.54 + idVar * 0.26) : 1,
    spacingRatio: clamp01(spec.spacingRatio),
    scatter01: spec.isRibbonChain ? clamp01(spec.spacingRatio * 0.6 + idVar * 0.12) : 0.05,
    taper01: clamp01(spec.pressureSizeRange01[1] - spec.pressureSizeRange01[0]),
    features: Object.freeze({
      toothContrast: clamp01(physics?.toothContrast01 ?? (0.04 + idVar * 0.22 + (spec.alignToTangent ? 0.06 : 0))),
      edgeRoughness: clamp01(
        physics?.edgeRoughness01 ?? (spec.isRibbonChain ? 0.18 + chainBoost * 0.6 : 0.1),
      ),
      edgeSharpness: clamp01(physics?.edgeSharpness01 ?? (spec.alignToTangent ? 0.84 - idVar * 0.2 : 0.42 + idVar * 0.18)),
      wetBleed: clamp01(physics?.wetBleed01 ?? (spec.sourceApp === "MediBang" && !spec.alignToTangent ? 0.18 : 0.04)),
      impastoHeight: clamp01(physics?.impastoHeight01 ?? (spec.alignToTangent && spec.isRibbonChain ? 0.08 + idVar * 0.16 : 0)),
      opacityCoverage: clamp01(physics?.opacityCoverage01 ?? (0.72 + (1 - spec.spacingRatio) * 0.25)),
      multiplyStacking: clamp01(physics?.multiplyStacking01 ?? (0.1 + spec.spacingRatio * 0.28)),
      smudgePickup: clamp01(physics?.smudgePickup01 ?? (spec.sourceApp === "MediBang" ? 0.08 : 0.03)),
      liftStrength: operation === "erase" ? 0.85 : 0,
      bristleSpread: clamp01(
        normalizeBristleSpread(spec.nozzleCycleCount, spec.alignToTangent ? 0.45 : 0.15) + idVar * 0.1,
      ),
    }),
  });
}

/** 6대 실존 브러시 카탈로그(194종) 전수 통합 로더. */
export function loadUnifiedBrushCatalog(): readonly UnifiedBrushAuditRecord[] {
  return Object.freeze([
    ...GLOBAL_MASTER_BRUSH_CATALOG.map(fromGlobalMaster),
    ...CSP_ALL_36_BRUSH_CATALOG.map(fromCspAtelier),
    ...CSP_REA_EXECUTABLE_BRUSH_PRESETS.map(fromCspExecutable),
    ...STUDIO_PROCREATE_BRUSH_PRESETS.map(fromProcreate),
    ...STUDIO_MAGMA_BRUSH_PRESETS.map(fromMagma),
    ...P5_BRUSH_PRESET_CATALOG.map(fromP5),
    ...IBIS_MEDIBANG_BRUSH_PRESETS.map(fromIbisMediBang),
  ]);
}
