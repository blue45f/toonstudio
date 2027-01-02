import {
  isStudioDynamicBrushCausalDepositPipeline,
  normalizeStudioBrushDynamicsSettings,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsSeedFromKey,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "../../brush/studio-brush-dynamics";
import {
  studioBrushSymmetryTransforms,
  transformStudioBrushSymmetryPoint,
  type StudioBrushSymmetrySpec,
} from "../../brush/studio-brush-symmetry";
import { resolveStudioDynamicBrushMaterialIdentity } from "../../brush/studio-dry-media-dynamic-bridge";
import {
  resolveStudioPaperBrushMedium,
  resolveStudioPaperBrushResponse,
} from "../../brush/studio-paper-brush-response";
import {
  resolveStudioDocumentPaperSurface,
  studioPaperGranulationIsActive,
} from "../../brush/studio-paper-granulation-runtime";
import {
  normalizeStudioPaperSubstrateModel,
  studioPaperUsesContactTooth,
} from "../../brush/studio-paper-substrate-model";
import { isStudioBoundedFlowPaintModelCompatible } from "../../brush/studio-stroke-paint-model";
import type { DrawEl } from "../../studio-element-model";
import { studioWebDrawingKitOwnsStrokeGeometry } from "../../workspace/web-drawing-stroke-bridge";
import {
  clamp,
  clamp01,
  finiteCoordinate,
  finiteNumber,
  type DetachedDynamicStrokeStyle,
  type DynamicSourceSample,
  type DynamicStrokeSource,
} from "./contracts";

export function detachedSymmetry(value: DrawEl["symmetry"]): StudioBrushSymmetrySpec {
  return value
    ? {
        type: value.type,
        centerX: finiteNumber(value.centerX, 0),
        centerY: finiteNumber(value.centerY, 0),
        radialCount: value.radialCount,
      }
    : { type: "none", centerX: 0, centerY: 0 };
}

export function sourceSampleAt(
  element: DrawEl,
  index: number,
  fallbackPressure: number,
): DynamicSourceSample | null {
  const x = finiteCoordinate(element.points[index * 2]);
  const y = finiteCoordinate(element.points[index * 2 + 1]);
  if (x === null || y === null) return null;
  return {
    x,
    y,
    pressure: clamp01(finiteNumber(element.pressures?.[index], fallbackPressure)),
    tangentialPressure: clamp(
      finiteNumber(element.tangentialPressures?.[index], 0),
      -1,
      1,
    ),
    speed: clamp(finiteNumber(element.speeds?.[index], 0), 0, 64),
    tiltX: clamp(finiteNumber(element.tiltXs?.[index], 0), -90, 90),
    tiltY: clamp(finiteNumber(element.tiltYs?.[index], 0), -90, 90),
    twist: clamp(finiteNumber(element.twists?.[index], 0), 0, 359),
  };
}

export function appendSourceSample(source: DynamicStrokeSource, sample: DynamicSourceSample): void {
  source.points.push(sample.x, sample.y);
  source.pressures.push(sample.pressure);
  source.tangentialPressures.push(sample.tangentialPressure);
  source.speeds.push(sample.speed);
  source.tiltXs.push(sample.tiltX);
  source.tiltYs.push(sample.tiltY);
  source.twists.push(sample.twist);
}

export function detachedSource(source: DynamicStrokeSource): DynamicStrokeSource {
  return {
    points: [...source.points],
    pressures: [...source.pressures],
    tangentialPressures: [...source.tangentialPressures],
    speeds: [...source.speeds],
    tiltXs: [...source.tiltXs],
    tiltYs: [...source.tiltYs],
    twists: [...source.twists],
  };
}

export function dynamicSourceFromElement(
  element: DrawEl,
  fallbackPressure: number,
): DynamicStrokeSource | null {
  const source: DynamicStrokeSource = {
    points: [],
    pressures: [],
    tangentialPressures: [],
    speeds: [],
    tiltXs: [],
    tiltYs: [],
    twists: [],
  };
  const total = Math.floor(element.points.length / 2);
  for (let index = 0; index < total; index += 1) {
    const sample = sourceSampleAt(element, index, fallbackPressure);
    if (!sample) return null;
    appendSourceSample(source, sample);
  }
  return source;
}

export function dynamicSourceMatchesElement(
  source: DynamicStrokeSource,
  element: DrawEl,
  fallbackPressure: number,
): boolean {
  const total = Math.floor(element.points.length / 2);
  if (source.points.length !== total * 2) return false;
  for (let index = 0; index < total; index += 1) {
    const sample = sourceSampleAt(element, index, fallbackPressure);
    if (!sample) return false;
    if (
      source.points[index * 2] !== sample.x
      || source.points[index * 2 + 1] !== sample.y
      || source.pressures[index] !== sample.pressure
      || source.tangentialPressures[index] !== sample.tangentialPressure
      || source.speeds[index] !== sample.speed
      || source.tiltXs[index] !== sample.tiltX
      || source.tiltYs[index] !== sample.tiltY
      || source.twists[index] !== sample.twist
    ) return false;
  }
  return true;
}

export function dynamicStyleForSourceOrigin(
  style: DetachedDynamicStrokeStyle,
  source: DynamicStrokeSource,
): DetachedDynamicStrokeStyle | null {
  const firstX = finiteCoordinate(source.points[0]);
  const firstY = finiteCoordinate(source.points[1]);
  if (firstX === null || firstY === null) return null;
  return {
    ...style,
    strokeOrigins: style.transforms.map((transform) => {
      const [x, y] = transformStudioBrushSymmetryPoint(firstX, firstY, transform);
      return Object.freeze({ x, y });
    }),
  };
}

export function styleIdentityMatches(element: DrawEl, style: DetachedDynamicStrokeStyle): boolean {
  const dynamicsMatches = element.brushDynamics === style.sourceDynamics
    || serializeStudioBrushDynamicsSettingsCanonical(element.brushDynamics) === style.dynamicsSignature;
  return element.id === style.strokeId && element.brush === style.brushId
    && element.brushCatalogId === style.materialIdentity.brushCatalogId && element.stroke === style.color
    && Math.max(1, finiteNumber(element.strokeWidth, 1)) === style.width
    && clamp01(finiteNumber(element.opacity, 1)) === style.opacity
    && dynamicsMatches && JSON.stringify(detachedSymmetry(element.symmetry)) === style.symmetrySignature
    && (element.mode === "eraser") === style.erasing && element.paintModel === "bounded-flow-v2";
}

export function studioLiveDynamicBrushOverlaySupportsElement(element: DrawEl): boolean {
  return isStudioBoundedFlowPaintModelCompatible(element) && typeof element.brushDynamics === "object"
    && element.brushDynamics !== null && typeof element.stroke === "string" && element.stroke.length > 0
    && Number.isFinite(element.strokeWidth) && element.strokeWidth > 0
    && Number.isFinite(element.opacity ?? 1) && (element.opacity ?? 1) > 0
    && resolveStudioDynamicBrushMaterialIdentity(element.brush, element.brushCatalogId) !== null;
}

export function styleFromElement(element: DrawEl): DetachedDynamicStrokeStyle | null {
  if (!studioLiveDynamicBrushOverlaySupportsElement(element)) return null;
  const firstX = finiteCoordinate(element.points[0]), firstY = finiteCoordinate(element.points[1]);
  const sourceDynamics = element.brushDynamics;
  const materialIdentity = resolveStudioDynamicBrushMaterialIdentity(element.brush, element.brushCatalogId);
  if (!materialIdentity) return null;
  const normalized = normalizeStudioBrushDynamicsSettings(sourceDynamics);
  const width = Math.max(1, finiteNumber(element.strokeWidth, 1));
  const seed = studioBrushDynamicsSeedFromKey(`${element.id}:${normalized.seed}`);
  const dynamics = normalizeStudioBrushDynamicsSettings({ ...normalized, seed, width: { ...normalized.width, base: width } });
  const symmetry = detachedSymmetry(element.symmetry), symmetrySignature = JSON.stringify(symmetry);
  const transforms = studioBrushSymmetryTransforms(symmetry);
  const strokeOrigins = firstX === null || firstY === null ? [] : transforms.map((transform) => {
    const [x, y] = transformStudioBrushSymmetryPoint(firstX, firstY, transform);
    return Object.freeze({ x, y });
  });
  const paperBrushId = typeof element.brush === "string" && element.brush ? element.brush : "dry-media";
  const livePaperModel = normalizeStudioPaperSubstrateModel(element.paperModel);
  const livePaperMedium = studioPaperUsesContactTooth(livePaperModel) ? resolveStudioPaperBrushMedium(paperBrushId) : null;
  const paperResponse = resolveStudioPaperBrushResponse(
    paperBrushId, undefined, livePaperModel === undefined ? undefined : { model: livePaperModel, medium: livePaperMedium },
  );
  const paper = studioPaperGranulationIsActive(paperResponse)
    ? Object.freeze({ response: paperResponse, surface: resolveStudioDocumentPaperSurface(), ...(livePaperModel !== undefined ? { model: livePaperModel } : {}), ...(livePaperMedium !== null ? { medium: livePaperMedium } : {}) })
    : undefined;
  return {
    strokeId: element.id, brushId: element.brush!, materialIdentity, color: element.stroke, width,
    opacity: clamp01(finiteNumber(element.opacity, 1)), erasing: element.mode === "eraser", seed, dynamics, sourceDynamics,
    dynamicsSignature: serializeStudioBrushDynamicsSettingsCanonical(sourceDynamics), symmetry, symmetrySignature, transforms, strokeOrigins,
    ...(paper ? { paper } : {}),
  };
}

/** Kit-owned web brushes keep the shared kit planner, even when the catalogue snapshot is causal. */
export function liveUsesCausalDepositPipeline(
  style: Pick<DetachedDynamicStrokeStyle, "brushId" | "dynamics">,
): boolean {
  return isStudioDynamicBrushCausalDepositPipeline(style.dynamics.depositPipeline)
    && !studioWebDrawingKitOwnsStrokeGeometry(style.brushId);
}

/** 도장 자리와 끝 가늘기를 획 전체 길이로 정하는 브러시: 가져온 브러시와 예전 스냅샷. */
export function plansFromWholePath(style: DetachedDynamicStrokeStyle): boolean {
  return !liveUsesCausalDepositPipeline(style) && !studioWebDrawingKitOwnsStrokeGeometry(style.brushId);
}

export function wholePathInput(style: DetachedDynamicStrokeStyle, source: DynamicStrokeSource) {
  return { ...source, baseWidth: style.width, baseOpacity: style.dynamics.opacity.base, seed: style.seed };
}

/** 자라는 획의 끝은 아직 진짜 끝이 아니므로, 획 길이로 재는 가늘기를 뺀다. */
export function growingDynamics(dynamics: NormalizedStudioBrushDynamicsSettings): NormalizedStudioBrushDynamicsSettings {
  const csp = dynamics.cspBrushExtensions;
  return {
    ...dynamics, taper: { ...dynamics.taper, enabled: false },
    ...(csp ? { cspBrushExtensions: { ...csp, inOutTaper: { ...csp.inOutTaper, useOut: false } } } : {}),
  };
}

/** 획이 길어져도 그대로인 도장인지. 획 길이에 대한 비율과 앞 도장의 기록은 보지 않는다. */
export function sameStamp(painted: StudioDynamicBrushDab, finished: StudioDynamicBrushDab | undefined): boolean {
  return finished !== undefined && (Object.keys({ ...painted, ...finished }) as (keyof StudioDynamicBrushDab)[]).every((key) => {
    const a = painted[key], b = finished[key];
    return key === "progress" || key === "segmentStartFrame"
      || (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-6 : JSON.stringify(a) === JSON.stringify(b));
  });
}
