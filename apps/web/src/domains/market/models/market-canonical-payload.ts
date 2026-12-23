import type {
  CreatorMarketplaceJsonValue,
  CreatorMarketplaceResourceEngine,
} from "@/shared/lib/creator-marketplace-resource-contract";

export const STUDIO_CANONICAL_FILTER_PRESET_SPECS = [
  { id: "film-camera-style", label: "필름 카메라", defaultValues: { amount: 72, scale: 88, detail: 124, seed: 1975 } },
  { id: "god-rays", label: "빛줄기 글로우", defaultValues: { amount: 64, scale: 7, detail: 148, centerX: 50, centerY: 22 } },
  { id: "vignette", label: "비네트", defaultValues: { darkness: 42, size: 62, roundness: 75, feather: 55 } },
  { id: "duotone", label: "세피아 / 듀오톤", defaultValues: { shadow: "#172038", highlight: "#f4cf9a" } },
  { id: "noise-add", label: "노이즈 추가", defaultValues: { amount: 18, seed: 2718 } },
] as const;

export const STUDIO_CANONICAL_TEMPLATE_OPTIONS = [
  { id: "webtoon-vertical-standard-4cut", label: "웹툰 표준 세로 4단 연출" },
  { id: "rofan-climax-splash-cut", label: "로판 전면 컷 & 대화 클라이맥스" },
  { id: "confession", label: "고백 장면" },
  { id: "action-impact", label: "액션 컷" },
  { id: "daily-talk", label: "일상 대화 2컷" },
  { id: "school-exam-silence", label: "시험 종료의 정적" },
] as const;

export function buildCanonicalBrushSnapshotFromMarketInput(input: {
  readonly presetFamily?: string;
  readonly name?: string;
  readonly slug?: string;
  readonly strokeWidth: number;
  readonly stabilizer: number;
  readonly color?: string;
}): Record<string, CreatorMarketplaceJsonValue> {
  const family = (input.presetFamily || "").toLowerCase();
  const brushId = family.includes("pencil")
    ? "pencil-2b"
    : family.includes("marker")
      ? "marker"
      : family.includes("watercolor") || family.includes("wash")
        ? "ink-wash"
        : family.includes("sparkle") || family.includes("fx")
          ? "sparkle-star"
          : "gpen";
  const clampedWidth = Math.max(1, Math.min(80, Math.round(input.strokeWidth || 7)));
  const clampedStabilizer = Math.max(0, Math.min(10, Math.round((input.stabilizer > 10 ? input.stabilizer / 10 : input.stabilizer) || 0)));
  const color = typeof input.color === "string" && /^#[0-9a-f]{6}$/iu.test(input.color)
    ? input.color.toLowerCase()
    : "#18181b";
  return {
    ...(input.slug ? { sourcePresetId: input.slug.slice(0, 120) } : {}),
    ...(input.name ? { sourcePresetName: input.name.slice(0, 80) } : {}),
    brushId,
    strokeWidth: clampedWidth,
    brushOpacity: brushId === "marker" ? 0.72 : brushId === "ink-wash" ? 0.75 : 1,
    color,
    stabilizer: clampedStabilizer,
    stabilizerMode: "adaptive",
    postCorrection: 0,
    preserveCorners: true,
    pressureCurve: brushId === "gpen" ? 0.9 : 1,
    pressureMinSize: brushId === "gpen" ? 0.08 : 0.15,
    useVelocityPressure: true,
    velocitySensitivity: 0.65,
    tiltEnabled: true,
    tipAngle: -30,
    tipRoundness: 0.24,
    brushDynamics: {
      version: 1,
      seed: 1,
      fallbackPressure: 0.5,
      maxSpeed: 1.6,
      spacingRatio: 0.34,
      scatterRatio: null,
      taper: { enabled: false, startLength: 0.12, endLength: 0.18, minSizeRatio: 0.2, minOpacityRatio: 0.55, curve: 1 },
      tip: { shape: "round", softness: 0.35, alphaMapBase64: null, alphaMapSize: 128 },
      colorDynamics: { backgroundColor: null, foregroundBackgroundMix: 0, foregroundBackgroundJitter: 0, hueJitter: 0, saturationJitter: 0, valueJitter: 0 },
      grain: { space: "canvas-fixed", amount: 0, scale: 8, contrast: 0.35, seed: 1 },
      tipLayers: [],
      width: {
        base: 6,
        min: 0.05,
        max: 4096,
        mappings: [{ source: "pressure", mode: "multiply", from: 0.3, to: 1.7, amount: 1, curve: 1, invert: false }],
        jitter: null,
      },
      opacity: { base: 1, min: 0, max: 1, mappings: [], jitter: null },
      flow: { base: 1, min: 0, max: 1, mappings: [], jitter: null },
      spacing: { base: 2.04, min: 0.25, max: 4096, mappings: [], jitter: null },
      scatter: { base: 0, min: 0, max: 4096, mappings: [], jitter: null },
      angle: {
        base: 0,
        min: -180,
        max: 180,
        mappings: [{ source: "direction", mode: "add", from: 0, to: 360, amount: 1, curve: 1, invert: false }],
        jitter: null,
      },
      roundness: { base: 1, min: 0.08, max: 1, mappings: [], jitter: null },
    },
    stampTuning: null,
    enginePrograms: null,
  };
}

export function buildCanonicalFilterDefinitionFromMarketInput(input: {
  readonly filterEngine: string;
  readonly filterStrength: number;
  readonly filterWarmth: number;
}): Record<string, CreatorMarketplaceJsonValue> {
  const engineKey = input.filterEngine.trim().toLowerCase();
  const matched = STUDIO_CANONICAL_FILTER_PRESET_SPECS.find((spec) => spec.id === engineKey)
    ?? STUDIO_CANONICAL_FILTER_PRESET_SPECS[0];
  const strength = Math.max(1, Math.min(100, Math.round(input.filterStrength || 70)));
  const warmth = Math.max(-100, Math.min(100, Math.round(input.filterWarmth || 0)));
  if (matched.id === "film-camera-style") {
    return {
      engine: matched.id,
      values: { amount: strength, scale: Math.max(10, Math.min(150, 80 + Math.round(warmth * 0.7))), detail: 120, seed: 1975 },
    };
  }
  if (matched.id === "god-rays") {
    return {
      engine: matched.id,
      values: { amount: strength, scale: 7, detail: Math.max(40, Math.min(240, 150 - Math.round(warmth * 0.4))), centerX: 50, centerY: 22 },
    };
  }
  if (matched.id === "vignette") {
    return {
      engine: matched.id,
      values: { darkness: strength, size: 60, roundness: 75, feather: 55 },
    };
  }
  if (matched.id === "noise-add") {
    return {
      engine: matched.id,
      values: { amount: strength, seed: 2718 },
    };
  }
  return {
    engine: matched.id,
    values: { shadow: warmth >= 0 ? "#2b1d0e" : "#172038", highlight: warmth >= 0 ? "#ffe9c9" : "#d9ecff" },
  };
}

export function normalizeCanonicalTemplateId(raw: string): string {
  const trimmed = raw.trim();
  const found = STUDIO_CANONICAL_TEMPLATE_OPTIONS.find((item) => item.id === trimmed);
  return found ? found.id : STUDIO_CANONICAL_TEMPLATE_OPTIONS[0].id;
}

export function defaultStudioEnginesForKind(kind: string): readonly CreatorMarketplaceResourceEngine[] {
  if (kind === "3d-asset" || kind === "3d-preset") return ["webgl2", "webgpu", "three"];
  if (kind === "filter") return ["canvas2d", "webgl2"];
  return ["canvas2d"];
}
