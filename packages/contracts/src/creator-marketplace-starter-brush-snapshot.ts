import type { CreatorMarketplaceJsonValue } from "./creator-marketplace-resource-contract";

export function buildStarterBrushSnapshot(patch: {
  readonly sourcePresetId: string;
  readonly sourcePresetName: string;
  readonly brushId: string;
  readonly strokeWidth: number;
  readonly brushOpacity: number;
  readonly color: string;
  readonly stabilizer: number;
  readonly pressureCurve?: number;
  readonly pressureMinSize: number;
}): Record<string, CreatorMarketplaceJsonValue> {
  return {
    sourcePresetId: patch.sourcePresetId,
    sourcePresetName: patch.sourcePresetName,
    brushId: patch.brushId,
    strokeWidth: patch.strokeWidth,
    brushOpacity: patch.brushOpacity,
    color: patch.color,
    stabilizer: patch.stabilizer,
    stabilizerMode: "adaptive",
    postCorrection: 0,
    preserveCorners: true,
    pressureCurve: patch.pressureCurve ?? 1,
    pressureMinSize: patch.pressureMinSize,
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
      taper: {
        enabled: false,
        startLength: 0.12,
        endLength: 0.18,
        minSizeRatio: 0.2,
        minOpacityRatio: 0.55,
        curve: 1,
      },
      tip: {
        shape: "round",
        softness: 0.35,
        alphaMapBase64: null,
        alphaMapSize: 128,
      },
      colorDynamics: {
        backgroundColor: null,
        foregroundBackgroundMix: 0,
        foregroundBackgroundJitter: 0,
        hueJitter: 0,
        saturationJitter: 0,
        valueJitter: 0,
      },
      grain: {
        space: "canvas-fixed",
        amount: 0,
        scale: 8,
        contrast: 0.35,
        seed: 1,
      },
      tipLayers: [],
      width: {
        base: 6,
        min: 0.05,
        max: 4096,
        mappings: [
          {
            source: "pressure",
            mode: "multiply",
            from: 0.3,
            to: 1.7,
            amount: 1,
            curve: 1,
            invert: false,
          },
        ],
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
        mappings: [
          {
            source: "direction",
            mode: "add",
            from: 0,
            to: 360,
            amount: 1,
            curve: 1,
            invert: false,
          },
        ],
        jitter: null,
      },
      roundness: { base: 1, min: 0.08, max: 1, mappings: [], jitter: null },
    },
    stampTuning: null,
    enginePrograms: null,
  };
}
