import type { CreatorMarketplaceJsonValue } from "@/shared/lib/creator-marketplace-resource-contract";

import { buildCanonicalBrushSnapshotFromMarketInput } from "./market-canonical-payload";

const ALLOWED_STUDIO_BRUSH_SNAPSHOT_KEYS = new Set([
  "sourcePresetId", "sourcePresetName", "brushId", "strokeWidth", "brushOpacity",
  "color", "stabilizer", "stabilizerMode", "postCorrection", "preserveCorners",
  "pressureCurve", "pressureMinSize", "useVelocityPressure", "velocitySensitivity",
  "tiltEnabled", "tipAngle", "tipRoundness", "brushDynamics", "stampTuning",
  "enginePrograms", "operation",
]);

const STROKE_BLEND_MAP: Readonly<Record<string, string | undefined>> = {
  normal: undefined,
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  add: "lighter",
  subtract: "subtract",
  darken: "darken",
  lighten: "lighten",
};

const MAPPING_SOURCE_MAP: Readonly<Record<string, string | undefined>> = {
  pressure: "pressure",
  velocity: "speed",
  direction: "direction",
  "tilt-x": "tilt",
  "tilt-y": "tilt",
  "tilt-magnitude": "tilt-magnitude",
  twist: "twist",
  random: "stroke-random",
};

const DYNAMICS_TARGET_MAP: Readonly<
  Record<string, "width" | "opacity" | "flow" | "spacing" | "scatter" | "angle" | "roundness">
> = {
  size: "width",
  opacity: "opacity",
  flow: "flow",
  spacing: "spacing",
  scatter: "scatter",
  angle: "angle",
  roundness: "roundness",
};

const PROPERTY_LIMITS = {
  width: { min: 0.05, max: 4096 },
  opacity: { min: 0, max: 1 },
  flow: { min: 0, max: 1 },
  spacing: { min: 0.25, max: 4096 },
  scatter: { min: 0, max: 4096 },
  angle: { min: -180, max: 180 },
  roundness: { min: 0.08, max: 1 },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function asJsonValue(
  value: unknown,
  fallback: CreatorMarketplaceJsonValue,
): CreatorMarketplaceJsonValue {
  try {
    return JSON.parse(JSON.stringify(value)) as CreatorMarketplaceJsonValue;
  } catch {
    return fallback;
  }
}

function normalizeSignedDegrees(value: number): number {
  return ((value + 180) % 360 + 360) % 360 - 180;
}

function curveExponent(curvePoints: unknown): number {
  if (!Array.isArray(curvePoints) || curvePoints.length < 3) return 1;
  const numeric = curvePoints.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  if (numeric.length < 3) return 1;
  const midIndex = Math.floor((numeric.length - 1) / 2);
  const x = midIndex / (numeric.length - 1);
  const y = numeric[midIndex];
  if (x <= 0 || x >= 1 || y === undefined || y <= 0.001 || y >= 0.999) return 1;
  const exponent = Math.log(y) / Math.log(x);
  if (!Number.isFinite(exponent)) return 1;
  return Number(clamp(exponent, 0.05, 8).toFixed(4));
}

function extractImportedSnapshot(
  candidates: readonly unknown[],
): Record<string, unknown> | null {
  for (const candidate of candidates) {
    if (
      !isRecord(candidate)
      || typeof candidate.brushId !== "string"
      || !isRecord(candidate.brushDynamics)
    ) {
      continue;
    }
    const cleaned: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(candidate)) {
      if (!ALLOWED_STUDIO_BRUSH_SNAPSHOT_KEYS.has(key) || entryValue === undefined) continue;
      cleaned[key] =
        key === "sourcePresetId" && typeof entryValue === "string"
          ? entryValue.replace(/:/gu, "--")
          : cloneJson(entryValue);
    }
    if (Object.keys(cleaned).length >= 17) return cleaned;
  }
  return null;
}

function updatePropertyBase(
  dynamics: Record<string, unknown>,
  propName: keyof typeof PROPERTY_LIMITS,
  nextBase: number,
  jitterAmount?: number | null,
): void {
  const limits = PROPERTY_LIMITS[propName];
  const existing = isRecord(dynamics[propName]) ? dynamics[propName] : {};
  const firstBound = clamp(finiteNumber(existing.min) ?? limits.min, limits.min, limits.max);
  const secondBound = clamp(finiteNumber(existing.max) ?? limits.max, limits.min, limits.max);
  const min = Math.min(firstBound, secondBound);
  const max = Math.max(firstBound, secondBound);
  const updated: Record<string, unknown> = {
    ...existing,
    base: clamp(nextBase, min, max),
    min,
    max,
    mappings: Array.isArray(existing.mappings) ? existing.mappings : [],
    jitter:
      jitterAmount === undefined || jitterAmount === null
        ? (existing.jitter ?? null)
        : jitterAmount > 0
          ? { mode: "multiply", amount: clamp(jitterAmount, 0, 1) }
          : null,
  };
  dynamics[propName] = updated;
}

function buildDynamicsMapping(
  raw: Record<string, unknown>,
  propName: keyof typeof PROPERTY_LIMITS,
): Record<string, unknown> | null {
  const source = MAPPING_SOURCE_MAP[text(raw.channel)];
  if (!source) return null;
  const mode = propName === "angle" ? "add" : "multiply";
  const maxBound = mode === "multiply" ? 8 : 8192;
  const minBound = mode === "multiply" ? 0 : -8192;
  return {
    source,
    mode,
    from: clamp(finiteNumber(raw.min) ?? 0, minBound, maxBound),
    to: clamp(finiteNumber(raw.max) ?? 1, minBound, maxBound),
    amount: 1,
    curve: curveExponent(raw.curve),
    invert: raw.invert === true,
  };
}

function applyEngineNodeMappings(
  dynamics: Record<string, unknown>,
  enabledNodes: readonly Record<string, unknown>[],
): void {
  if (!enabledNodes.some((node) => Array.isArray(node.mappings))) return;

  const grouped: Record<keyof typeof PROPERTY_LIMITS, Record<string, unknown>[]> = {
    width: [],
    opacity: [],
    flow: [],
    spacing: [],
    scatter: [],
    angle: [],
    roundness: [],
  };

  for (const node of enabledNodes) {
    if (!Array.isArray(node.mappings)) continue;
    for (const raw of node.mappings) {
      if (!isRecord(raw) || raw.enabled === false) continue;
      const propName = DYNAMICS_TARGET_MAP[text(raw.target)];
      if (!propName) continue;
      const mapped = buildDynamicsMapping(raw, propName);
      if (mapped && grouped[propName].length < 24) {
        grouped[propName].push(mapped);
      }
    }
  }

  for (const propName of ["width", "opacity", "flow", "spacing", "scatter", "roundness"] as const) {
    const existing = isRecord(dynamics[propName]) ? dynamics[propName] : {};
    const limits = PROPERTY_LIMITS[propName];
    const min = finiteNumber(existing.min) ?? limits.min;
    const max = finiteNumber(existing.max) ?? limits.max;
    dynamics[propName] = {
      ...existing,
      base: clamp(finiteNumber(existing.base) ?? limits.min, min, max),
      min,
      max,
      mappings: grouped[propName],
      jitter: existing.jitter ?? null,
    };
  }

  if (grouped.angle.length > 0) {
    const existingAngle = isRecord(dynamics.angle) ? dynamics.angle : {};
    dynamics.angle = {
      ...existingAngle,
      base: clamp(finiteNumber(existingAngle.base) ?? 0, -180, 180),
      min: -180,
      max: 180,
      mappings: grouped.angle,
      jitter: existingAngle.jitter ?? null,
    };
  }
}

function applyEngineNodeTipLayers(
  dynamics: Record<string, unknown>,
  enabledNodes: readonly Record<string, unknown>[],
): void {
  if (!enabledNodes.some((node) => Array.isArray(node.tipLayers))) return;
  const collected: Record<string, unknown>[] = [];
  for (const node of enabledNodes) {
    if (!Array.isArray(node.tipLayers)) continue;
    for (const layer of node.tipLayers) {
      if (!isRecord(layer)) continue;
      const procedural = text(layer.source) === "procedural";
      collected.push({
        tip: {
          shape: procedural ? "soft" : "round",
          softness: procedural ? 0.55 : 0.35,
          alphaMapBase64: null,
          alphaMapSize: 128,
        },
        scale: clamp(finiteNumber(layer.scale) ?? 1, 0.1, 4),
        opacity: clamp(finiteNumber(layer.opacity) ?? 1, 0, 1),
        offsetX: 0,
        offsetY: 0,
        angle: normalizeSignedDegrees(finiteNumber(layer.rotationDeg) ?? 0),
        roundness: 1,
      });
      if (collected.length >= 2) break;
    }
    if (collected.length >= 2) break;
  }
  dynamics.tipLayers = collected;
}

function applyColorAndGrainDynamics(
  dynamics: Record<string, unknown>,
  enabledNodes: readonly Record<string, unknown>[],
): void {
  const color = isRecord(dynamics.colorDynamics) ? { ...dynamics.colorDynamics } : null;
  if (!color) return;
  let updated = false;
  for (const node of enabledNodes) {
    if (!Array.isArray(node.mappings)) continue;
    for (const raw of node.mappings) {
      if (!isRecord(raw) || raw.enabled === false) continue;
      const span = Math.abs((finiteNumber(raw.max) ?? 1) - (finiteNumber(raw.min) ?? 0));
      const target = text(raw.target);
      if (target === "color-hue") {
        color.hueJitter = clamp(span * 180, 0, 180);
        updated = true;
      } else if (target === "color-saturation") {
        color.saturationJitter = clamp(span, 0, 1);
        updated = true;
      } else if (target === "color-lightness") {
        color.valueJitter = clamp(span, 0, 1);
        updated = true;
      }
    }
  }
  if (updated) dynamics.colorDynamics = color;
}

function applyEngineNodeOverrides(
  snapshot: Record<string, unknown>,
  dynamics: Record<string, unknown>,
  enabledNodes: readonly Record<string, unknown>[],
): void {
  const primaryNode = enabledNodes[0];
  if (!primaryNode) return;

  if (enabledNodes.some((node) => text(node.engine) === "eraser")) {
    snapshot.operation = "erase";
  }

  const maxStrokeWidth =
    isRecord(snapshot.enginePrograms) && snapshot.enginePrograms.material ? 240 : 80;
  const minOpacity =
    isRecord(snapshot.enginePrograms) && snapshot.enginePrograms.material ? 0 : 0.05;

  if (isRecord(primaryNode.parameters)) {
    const params = primaryNode.parameters;
    const size = finiteNumber(params.size);
    const jitter = finiteNumber(params.jitter);
    if (size !== null) {
      const clampedSize = clamp(size, 1, maxStrokeWidth);
      snapshot.strokeWidth = clampedSize;
      updatePropertyBase(dynamics, "width", clampedSize, jitter);
    } else if (jitter !== null) {
      const currentWidth = finiteNumber(snapshot.strokeWidth) ?? 6;
      updatePropertyBase(dynamics, "width", currentWidth, jitter);
    }

    const opacity = finiteNumber(params.opacity);
    if (opacity !== null) {
      snapshot.brushOpacity = clamp(opacity, minOpacity, 1);
      updatePropertyBase(dynamics, "opacity", opacity);
    }

    const flow = finiteNumber(params.flow);
    if (flow !== null) updatePropertyBase(dynamics, "flow", flow);

    const widthBase =
      isRecord(dynamics.width) && finiteNumber(dynamics.width.base) !== null
        ? (dynamics.width.base as number)
        : (finiteNumber(snapshot.strokeWidth) ?? 6);
    const spacing = finiteNumber(params.spacing);
    if (spacing !== null) {
      const ratio = clamp(spacing, 0.01, 16);
      dynamics.spacingRatio = ratio;
      updatePropertyBase(dynamics, "spacing", widthBase * ratio);
    }

    const scatter = finiteNumber(params.scatter);
    if (scatter !== null) {
      const ratio = clamp(scatter, 0, 16);
      dynamics.scatterRatio = ratio;
      updatePropertyBase(dynamics, "scatter", widthBase * ratio);
    }

    const hardness = finiteNumber(params.hardness);
    if (hardness !== null && isRecord(dynamics.tip)) {
      dynamics.tip = { ...dynamics.tip, softness: clamp(1 - hardness, 0, 1) };
    }
  }

  if (typeof primaryNode.blend === "string") {
    const mappedBlend = STROKE_BLEND_MAP[text(primaryNode.blend)];
    if (mappedBlend) dynamics.strokeBlendMode = mappedBlend;
    else delete dynamics.strokeBlendMode;
  }

  const dualNode = enabledNodes.find((node) => text(node.engine) === "dual-brush");
  if (dualNode && enabledNodes.length >= 2) {
    const secondary = dualNode === primaryNode ? enabledNodes[1]! : dualNode;
    const scaleFromLayer =
      Array.isArray(secondary.tipLayers)
      && isRecord(secondary.tipLayers[0])
      && finiteNumber(secondary.tipLayers[0].scale) !== null
        ? (secondary.tipLayers[0].scale as number)
        : 1;
    dynamics.dualBrush = {
      enabled: true,
      tip: {
        shape: "round",
        softness: 0.35,
        alphaMapBase64: null,
        alphaMapSize: 128,
      },
      blendMode: text(secondary.blend) === "screen" ? "screen" : "multiply",
      sizeRatio: clamp(scaleFromLayer, 0.25, 2),
    };
  }

  applyEngineNodeMappings(dynamics, enabledNodes);
  applyEngineNodeTipLayers(dynamics, enabledNodes);
  applyColorAndGrainDynamics(dynamics, enabledNodes);
}

function isDefaultIntendedUse(intendedUse: readonly string[]): boolean {
  return intendedUse.length === 0 || (intendedUse.length === 1 && intendedUse[0] === "inking");
}

function applyPresetAndIntendedUseMetadata(
  snapshot: Record<string, unknown>,
  brush: Record<string, unknown>,
  title: string,
): void {
  const family = text(brush.presetFamily).replace(/:/gu, "--");
  const intendedUse = Array.isArray(brush.intendedUse)
    ? brush.intendedUse
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim().replace(/:/gu, "--"))
      .filter(Boolean)
    : [];
  const rawPresetId = text(snapshot.sourcePresetId).replace(/:/gu, "--");
  const basePrefix = rawPresetId.replace(/--family--.*$/u, "").replace(/^family--.*$/u, "");
  const isFixtureDefault =
    (!family || family === "custom" || family === "inking")
    && isDefaultIntendedUse(intendedUse);

  if (rawPresetId && isFixtureDefault) {
    snapshot.sourcePresetId = rawPresetId;
  } else {
    const suffixParts = [
      family ? `family--${family}` : "",
      intendedUse.length > 0 ? `use--${intendedUse.join(",")}` : "",
    ].filter(Boolean);

    if (suffixParts.length > 0) {
      const prefix = basePrefix ? `${basePrefix}--` : "";
      snapshot.sourcePresetId = `${prefix}${suffixParts.join("--")}`.slice(0, 120);
    }
  }
  if (!text(snapshot.sourcePresetName) && title) {
    snapshot.sourcePresetName = Array.from(title).slice(0, 80).join("");
  }
}

export function buildAuthoringBrushSnapshot(
  value: Record<string, unknown>,
): CreatorMarketplaceJsonValue {
  const brush = isRecord(value.brush) ? value.brush : {};
  const source = isRecord(value.source) ? value.source : {};
  const resource = isRecord(value.resource) ? value.resource : {};
  const title = text(resource.title);

  const rawNodes = Array.isArray(brush.engineNodes) ? brush.engineNodes.filter(isRecord) : [];
  const enabledNodes = rawNodes.filter((node) => node.enabled !== false);
  const primaryParams =
    enabledNodes[0] && isRecord(enabledNodes[0].parameters)
      ? enabledNodes[0].parameters
      : null;

  const base =
    extractImportedSnapshot([brush.studioSnapshot, brush.originalSnapshot, source.studioSnapshot])
    ?? buildCanonicalBrushSnapshotFromMarketInput({
      presetFamily: text(brush.presetFamily) || "gpen",
      name: title || undefined,
      slug: text(brush.presetFamily) || text(resource.draftId) || undefined,
      strokeWidth:
        finiteNumber(brush.strokeWidth)
        ?? (primaryParams ? finiteNumber(primaryParams.size) : null)
        ?? 7,
      stabilizer: finiteNumber(brush.stabilizer) ?? 3,
      color: typeof brush.color === "string" ? brush.color : undefined,
    });

  const snapshot: Record<string, unknown> = { ...base };
  const dynamics: Record<string, unknown> = isRecord(snapshot.brushDynamics)
    ? cloneJson(snapshot.brushDynamics)
    : {};

  const deterministicSeed = finiteNumber(brush.deterministicSeed);
  if (deterministicSeed !== null) {
    dynamics.seed = Math.trunc(deterministicSeed) >>> 0;
  }

  const rootStabilizer = finiteNumber(brush.stabilizer);
  if (rootStabilizer !== null) {
    snapshot.stabilizer = Math.max(
      0,
      Math.min(10, Math.round(rootStabilizer > 10 ? rootStabilizer / 10 : rootStabilizer)),
    );
  }
  const rootWidth = finiteNumber(brush.strokeWidth);
  if (rootWidth !== null) {
    snapshot.strokeWidth = clamp(rootWidth, 1, 80);
    updatePropertyBase(dynamics, "width", rootWidth);
  }
  if (typeof brush.color === "string" && /^#[0-9a-f]{6}$/iu.test(brush.color.trim())) {
    snapshot.color = brush.color.trim().toLowerCase();
  }

  if (enabledNodes.length > 0) {
    applyEngineNodeOverrides(snapshot, dynamics, enabledNodes);
  }

  snapshot.brushDynamics = dynamics;
  applyPresetAndIntendedUseMetadata(snapshot, brush, title);

  return asJsonValue(snapshot, {});
}
