import {
  STUDIO_BRUSH_DYNAMICS_PRESETS,
  normalizeStudioBrushDynamicsSettings,
  studioBrushDynamicsPresetSettings,
  studioBrushDynamicsSettingsEqual,
  type NormalizedStudioBrushDynamicsMapping,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioBrushDynamicsMappingSettings,
  type StudioBrushDynamicsPresetId,
  type StudioBrushDynamicsSource,
  type StudioBrushTaperSettings,
} from "./studio-brush-dynamics";
import {
  normalizeStudioBrushColorDynamicsSettings,
  normalizeStudioBrushGrainSettings,
  type StudioBrushColorDynamicsSettings,
  type StudioBrushGrainSettings,
} from "./studio-brush-material-dynamics";
import { normalizeStudioBrushDualBrushSettings, type StudioBrushDualBrushSettings } from "./studio-brush-tip-composition";
import { fitStudioBrushTipPair } from "./studio-brush-tip-picture-encoder";
import {
  normalizeStudioBrushTipSettings,
  type StudioBrushTipSettings,
} from "./studio-brush-tip-stamp";
import { normalizeStudioBrushDensityProfile, type StudioBrushDensityProfileSettings } from "./studio-brush-density-profile";
import { fitStudioBrushGrainTile } from "./studio-brush-grain-tile-fit";

export type StudioBrushDynamicsPropertyKey =
  | "width"
  | "opacity"
  | "flow"
  | "spacing"
  | "scatter"
  | "angle"
  | "roundness";

export function studioBrushDynamicsPresetMatch(
  settings: unknown
): StudioBrushDynamicsPresetId | null {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  // Toolbar and panel selection mint the causal stamp-grid v2 pin at the brush-id variant seam,
  // while `STUDIO_BRUSH_DYNAMICS_PRESETS` stays unpinned. The pin marks a render lattice rule,
  // not an authored tweak, so ignore it when deciding which preset lights up as active.
  const comparable = normalized.causalStampGridRule === undefined
    ? normalized
    : normalizeStudioBrushDynamicsSettings({ ...normalized, causalStampGridRule: undefined });
  for (const preset of STUDIO_BRUSH_DYNAMICS_PRESETS) {
    if (studioBrushDynamicsSettingsEqual(comparable, studioBrushDynamicsPresetSettings(preset.id))) {
      return preset.id;
    }
  }
  return null;
}

export function studioBrushDynamicsActiveMappingCount(settings: unknown): number {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return (
    normalized.width.mappings.length
    + normalized.opacity.mappings.length
    + normalized.flow.mappings.length
    + normalized.spacing.mappings.length
    + normalized.scatter.mappings.length
    + normalized.angle.mappings.length
    + normalized.roundness.mappings.length
  );
}

export function findStudioBrushDynamicsMapping(
  settings: unknown,
  property: StudioBrushDynamicsPropertyKey,
  source: StudioBrushDynamicsSource
): NormalizedStudioBrushDynamicsMapping | null {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return normalized[property].mappings.find((mapping) => mapping.source === source) ?? null;
}

export function updateStudioBrushDynamicsMapping(
  settings: unknown,
  property: StudioBrushDynamicsPropertyKey,
  source: StudioBrushDynamicsSource,
  patch: Partial<StudioBrushDynamicsMappingSettings>,
  fallback: StudioBrushDynamicsMappingSettings = { source, from: 0, to: 1 }
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  const currentProperty = normalized[property];
  const existing = currentProperty.mappings.find((mapping) => mapping.source === source);
  const nextMapping: StudioBrushDynamicsMappingSettings = {
    ...fallback,
    ...existing,
    ...patch,
    source,
  };
  const mappings = existing
    ? currentProperty.mappings.map((mapping) => mapping.source === source ? nextMapping : mapping)
    : [...currentProperty.mappings, nextMapping];
  return normalizeStudioBrushDynamicsSettings({
    ...normalized,
    [property]: { ...currentProperty, mappings },
  });
}

export function removeStudioBrushDynamicsMapping(
  settings: unknown,
  property: StudioBrushDynamicsPropertyKey,
  source: StudioBrushDynamicsSource
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  const currentProperty = normalized[property];
  return normalizeStudioBrushDynamicsSettings({
    ...normalized,
    [property]: {
      ...currentProperty,
      mappings: currentProperty.mappings.filter((mapping) => mapping.source !== source),
    },
  });
}

export function updateStudioBrushDynamicsPropertyBase(
  settings: unknown,
  property: StudioBrushDynamicsPropertyKey,
  base: number
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return normalizeStudioBrushDynamicsSettings({
    ...normalized,
    [property]: { ...normalized[property], base },
  });
}

export function updateStudioBrushDynamicsRatio(
  settings: unknown,
  property: "spacing" | "scatter",
  ratio: number | null
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  const key = property === "spacing" ? "spacingRatio" : "scatterRatio";
  return normalizeStudioBrushDynamicsSettings({ ...normalized, [key]: ratio });
}

/**
 * Updates the per-position stamp count and/or its seeded jitter. Values are clamped by the
 * normalizer; returning to one stamp and zero jitter drops both keys again.
 */
export function updateStudioBrushDynamicsScatterCount(
  settings: unknown,
  patch: Readonly<{ count?: number; jitter?: number; lateral?: number; linear?: number; flipX?: number; flipY?: number }>
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return normalizeStudioBrushDynamicsSettings({
    ...normalized,
    ...(patch.count === undefined ? {} : { stampsPerPosition: patch.count }),
    ...(patch.jitter === undefined ? {} : { stampsPerPositionJitter: patch.jitter }),
    ...(patch.lateral === undefined ? {} : { scatterLateral: patch.lateral }),
    ...(patch.linear === undefined ? {} : { scatterLinear: patch.linear }),
    ...(patch.flipX === undefined ? {} : { tipFlipX: patch.flipX }),
    ...(patch.flipY === undefined ? {} : { tipFlipY: patch.flipY }),
  });
}

export function updateStudioBrushDynamicsJitter(
  settings: unknown,
  property: StudioBrushDynamicsPropertyKey,
  amount: number,
  mode: "multiply" | "add" = "multiply"
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return normalizeStudioBrushDynamicsSettings({
    ...normalized,
    [property]: {
      ...normalized[property],
      jitter: amount > 0 ? { mode, amount } : null,
    },
  });
}

export function updateStudioBrushDynamicsTaper(
  settings: unknown,
  patch: Partial<StudioBrushTaperSettings>
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return normalizeStudioBrushDynamicsSettings({
    ...normalized,
    taper: { ...normalized.taper, ...patch },
  });
}

/** Patches the distance density curve; values stay while it is off (studio-brush-density-profile). */
export function updateStudioBrushDynamicsDensityProfile(
  settings: unknown,
  patch: StudioBrushDensityProfileSettings,
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return normalizeStudioBrushDynamicsSettings({
    ...normalized,
    densityProfile: { ...normalizeStudioBrushDensityProfile(normalized.densityProfile), ...patch },
  });
}

export function updateStudioBrushDynamicsGrain(
  settings: unknown,
  patch: Partial<StudioBrushGrainSettings>
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return fitStudioBrushGrainTile(normalizeStudioBrushDynamicsSettings({
    ...normalized,
    grain: normalizeStudioBrushGrainSettings({ ...normalized.grain, ...patch }),
  }));
}

export function updateStudioBrushDynamicsTip(
  settings: unknown,
  patch: Partial<StudioBrushTipSettings>
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings), { dualBrush } = normalized;
  const [tip, secondTip] = fitStudioBrushTipPair(
    normalizeStudioBrushTipSettings({ ...normalized.tip, ...patch }), dualBrush?.tip ?? normalizeStudioBrushTipSettings(),
  );
  return fitStudioBrushGrainTile(normalizeStudioBrushDynamicsSettings({
    ...normalized, tip, ...(dualBrush ? { dualBrush: { ...dualBrush, tip: secondTip } } : {}),
  }));
}

/** 듀얼 브러시의 둘째 촉·섞는 방식·크기를 바꾼다. */
export function updateStudioBrushDynamicsDualBrush(
  settings: unknown,
  patch: Partial<StudioBrushDualBrushSettings>
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  const dualBrush = { ...normalizeStudioBrushDualBrushSettings(normalized.dualBrush, normalized.tip), ...patch };
  const [tip, secondTip] = fitStudioBrushTipPair(normalized.tip, normalizeStudioBrushTipSettings(dualBrush.tip));
  return fitStudioBrushGrainTile(normalizeStudioBrushDynamicsSettings({
    ...normalized, tip, dualBrush: { ...dualBrush, tip: secondTip },
  }));
}

export function updateStudioBrushDynamicsColorDynamics(
  settings: unknown,
  patch: Partial<StudioBrushColorDynamicsSettings>
): NormalizedStudioBrushDynamicsSettings {
  const normalized = normalizeStudioBrushDynamicsSettings(settings);
  return normalizeStudioBrushDynamicsSettings({
    ...normalized,
    colorDynamics: normalizeStudioBrushColorDynamicsSettings({
      ...normalized.colorDynamics,
      ...patch,
    }),
  });
}

/** Krita Smooth Pressure-style amount 0..1; 0 removes the key (studio-brush-pressure-smoothing). */
export function updateStudioBrushDynamicsPressureSmoothing(
  settings: unknown,
  pressureSmoothing: number
): NormalizedStudioBrushDynamicsSettings {
  return normalizeStudioBrushDynamicsSettings({ ...normalizeStudioBrushDynamicsSettings(settings), pressureSmoothing });
}

/** Procreate Fall Off amount 0..1; 0 removes the key (studio-brush-stroke-falloff). */
export function updateStudioBrushDynamicsStrokeFalloff(
  settings: unknown,
  strokeFalloff: number
): NormalizedStudioBrushDynamicsSettings {
  return normalizeStudioBrushDynamicsSettings({ ...normalizeStudioBrushDynamicsSettings(settings), strokeFalloff });
}

/** 펜 떼기 꼬리 세기 0..1; 0 removes the key (studio-brush-lift-tail). */
export function updateStudioBrushDynamicsLiftTail(
  settings: unknown,
  liftTail: number
): NormalizedStudioBrushDynamicsSettings {
  return normalizeStudioBrushDynamicsSettings({ ...normalizeStudioBrushDynamicsSettings(settings), liftTail });
}

/** Procreate Motion Filtering amount·Expression 0..1; amount 0 removes both keys (studio-brush-motion-filter). */
export function updateStudioBrushDynamicsMotionFilter(
  settings: unknown,
  patch: { readonly motionFilter?: number; readonly motionFilterExpression?: number },
): NormalizedStudioBrushDynamicsSettings {
  return normalizeStudioBrushDynamicsSettings({ ...normalizeStudioBrushDynamicsSettings(settings), ...patch });
}
