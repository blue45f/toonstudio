import { readStudioAbr, studioAbrPatternTiles } from "./brush/studio-abr-patterns";
import {
  DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS,
  normalizeStudioBrushDynamicsSettings,
  type NormalizedStudioBrushDynamicsMapping,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioBrushDynamicsSource,
} from "./brush/studio-brush-dynamics";
import { normalizeSignedDegrees } from "./brush/studio-brush-dynamics-normalize";
import {
  studioBrushEngineProgramSetFromOil,
  studioBrushWatercolorProgramSetFrom,
  type StudioBrushEngineProgramSet,
} from "./brush/studio-brush-engine-program-set";
import { fitStudioBrushGrainTile } from "./brush/studio-brush-grain-tile-fit";
import { studioHardCenterTip } from "./brush/studio-brush-hard-center-tip";
import {
  DEFAULT_STUDIO_BRUSH_SNAPSHOT,
  type StudioBrushSnapshot,
} from "./brush/studio-brush-library";
import {
  buildAbrProgramIr,
  mapAbrTextureBlendMode,
  mirrorStudioAbrR8Alpha,
  normalizedAbrId,
  normalizedAbrUnitFraction,
  posedAbrInputs,
  recordedAbrMinimum,
  recordedAbrShapeMinimum,
  resampleStudioAbrR8Alpha,
  type PosedAbrInputs,
  type StudioAbrDescriptorSummary,
} from "./brush/studio-brush-pack-abr-helpers";
import {
  DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS,
  normalizeStudioCspBrushExtensions,
} from "./brush/studio-brush-stroke-color-dynamics";
import { encodeStudioBrushTip } from "./brush/studio-brush-tip-picture-encoder";

import type { StudioBrushTextureDepthControlSourceV1 } from "./brush/studio-brush-texture-combine";
import type { BrushProgramIR } from "@toonstudio/studio-project-model";
import type { Abr, Brush, BrushDynamics, BrushShape, SampleInfo } from "ag-psd";

export { resampleStudioAbrR8Alpha, type StudioAbrDescriptorSummary } from "./brush/studio-brush-pack-abr-helpers";

export const STUDIO_ABR_IMPORT_LIMITS = Object.freeze({
  maxBytes: 32 * 1024 * 1024,
  maxBrushes: 256,
  maxSamples: 512,
  maxSamplePixels: 16 * 1024 * 1024,
  maxTotalSamplePixels: 64 * 1024 * 1024,
  maxNameLength: 96,
  outputTipMin: 8,
  /** 획이 담을 수 있는 가장 큰 촉(`studio-brush-tip-picture`). 더 큰 촉은 여기까지 줄인다. */
  outputTipMax: 256,
  /** Brush stroke width cap (previously 80px). */
  maxStrokeWidth: 500,
});

export type StudioAbrImportErrorCode =
  | "empty"
  | "file-type"
  | "file-size"
  | "signature"
  | "unsupported-version"
  | "limits"
  | "parse"
  | "no-brushes"
  | "worker"
  | "timeout"
  | "aborted";

const ERROR_MESSAGES: Record<StudioAbrImportErrorCode, string> = {
  empty: "ABR 파일이 비어 있어요.",
  "file-type": "Photoshop 브러시(.abr) 파일을 선택해 주세요.",
  "file-size": "ABR 파일은 32MB 이하여야 해요.",
  signature: "Photoshop ABR 파일 형식이 아니라서 읽지 못했어요.",
  "unsupported-version": "이 ABR 버전은 아직 지원하지 않아요. Photoshop에서 최신 ABR로 다시 저장해 주세요.",
  limits: "ABR 브러시나 펜촉 데이터가 안전하게 처리할 수 있는 한도를 넘었어요.",
  parse: "ABR 브러시 데이터를 읽지 못했어요.",
  "no-brushes": "ABR 파일에 가져올 수 있는 브러시가 없어요.",
  worker: "ABR 변환 작업을 시작하지 못했어요.",
  timeout: "ABR 변환이 너무 오래 걸려서 멈췄어요.",
  aborted: "ABR 가져오기를 취소했어요.",
};

export function isStudioAbrImportErrorCode(value: unknown): value is StudioAbrImportErrorCode {
  return typeof value === "string" && Object.hasOwn(ERROR_MESSAGES, value);
}

export class StudioAbrImportError extends Error {
  constructor(readonly code: StudioAbrImportErrorCode, options?: ErrorOptions) {
    super(ERROR_MESSAGES[code], options);
    this.name = "StudioAbrImportError";
  }
}

/** 그대로 옮기지 못해 안내에 적는 것. 가져오기는 언어를 모르는 Worker에서 돌아 이름만 돌려주고, 문구는 `studio-abr-import-client.ts`가 붙인다. */
export type StudioAbrApproximation =
  | "cursorSpacing"
  | "dualTipFlip"
  | "erodibleTip"
  | "fade"
  | "initialDirection"
  | "initialRotation"
  | "mixerBrush"
  | "penRotation"
  | "penTilt"
  | "penWheel"
  | "smudgeBrush"
  | "strokeColorControl"
  | "texturePattern"
  | "unknownControl";

export interface StudioAbrBrushCandidate {
  readonly name: string;
  readonly snapshot: StudioBrushSnapshot;
  readonly sourceShape: BrushShape["type"];
  readonly sourceSampleId: string | null;
  readonly approximatedFeatures: readonly StudioAbrApproximation[];
  readonly program?: BrushProgramIR;
  readonly descriptors?: StudioAbrDescriptorSummary;
}

export interface StudioAbrImportResult {
  readonly brushes: readonly StudioAbrBrushCandidate[];
  readonly sourceBrushCount: number;
  readonly sourceSampleCount: number;
  readonly skippedBrushCount: number;
  readonly approximatedBrushCount: number;
}

const SUPPORTED_ABR_VERSIONS = new Set([6, 7, 9, 10]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

function cleanName(value: unknown, index: number): string {
  const source = typeof value === "string" ? value.trim() : "";
  const printable = Array.from(source)
    .filter((character) => (character.codePointAt(0) ?? 0) >= 0x20)
    .join("")
    .trim();
  return (printable || `ABR 브러시 ${index + 1}`).slice(0, STUDIO_ABR_IMPORT_LIMITS.maxNameLength);
}

function stableSeed(value: string, index: number): number {
  let hash = 0x811c9dc5 ^ index;
  for (let cursor = 0; cursor < value.length; cursor++) {
    hash ^= value.charCodeAt(cursor);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function sampleLookup(samples: readonly SampleInfo[]): Map<string, SampleInfo> {
  const result = new Map<string, SampleInfo>();
  for (const sample of samples) {
    const key = normalizedAbrId(sample.id);
    if (key && !result.has(key)) result.set(key, sample);
  }
  return result;
}

/** Centres an arbitrary rectangular ABR sample in a square R8 alpha of at most `outputTipMax` cells. */
export function convertStudioAbrSampleToTip(sample: SampleInfo): { readonly alpha: Uint8Array; readonly size: number } {
  const { w: width, h: height } = sample.bounds;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > STUDIO_ABR_IMPORT_LIMITS.maxSamplePixels ||
    sample.alpha.length !== width * height
  ) {
    throw new StudioAbrImportError("limits");
  }
  const size = Math.round(clamp(
    Math.max(width, height),
    STUDIO_ABR_IMPORT_LIMITS.outputTipMin,
    STUDIO_ABR_IMPORT_LIMITS.outputTipMax,
  ));
  const scale = size / Math.max(width, height);
  const drawnWidth = Math.max(1, Math.round(width * scale));
  const drawnHeight = Math.max(1, Math.round(height * scale));
  const resized = resampleStudioAbrR8Alpha(sample.alpha, width, height, drawnWidth, drawnHeight);
  const offsetX = Math.floor((size - drawnWidth) / 2);
  const offsetY = Math.floor((size - drawnHeight) / 2);
  const alpha = new Uint8Array(size * size);
  let maximum = 0;
  let total = 0;
  for (let y = 0; y < drawnHeight; y++) {
    for (let x = 0; x < drawnWidth; x++) {
      const value = resized[y * drawnWidth + x] ?? 0;
      alpha[(offsetY + y) * size + offsetX + x] = value;
      maximum = Math.max(maximum, value);
      total += value;
    }
  }
  if (maximum < 8 || total < 32) throw new StudioAbrImportError("parse");
  return { alpha, size };
}

function dynamicsSource(value: BrushDynamics["control"]): StudioBrushDynamicsSource | null {
  if (value === "pen pressure") return "pressure";
  if (value === "pen tilt") return "tilt-magnitude";
  if (value === "stylus wheel") return "tangential-pressure";
  if (value === "direction" || value === "initial direction") return "direction";
  if (value === "rotation" || value === "initial rotation") return "twist";
  return null;
}

/** 어떤 필압에서도 같은 배율. */
const steadyMapping = (factor: number): NormalizedStudioBrushDynamicsMapping => ({
  source: "pressure", mode: "multiply", from: factor, to: factor, amount: 1, curve: 1, invert: false,
});

/** `minimum`에서 파일에 적힌 값까지 바꾸는 배율. 최솟값을 적지 않은 옛 파일(null)에서 필압은 0부터 듣는다. */
function multiplicativeMapping(
  dynamics: BrushDynamics | undefined,
  minimum: number | null,
  posed: PosedAbrInputs,
): NormalizedStudioBrushDynamicsMapping[] {
  const source = dynamics ? dynamicsSource(dynamics.control) : null;
  // 기울기, 회전, 휠은 모르는 장치가 많다. 0부터 듣게 하면 그런 장치로 그은 획이 사라지므로, 옛 파일에서는 끈 것으로 둔다.
  if (!source || (minimum === null && source !== "pressure")) return [];
  const from = minimum ?? 0, held = posed[source];
  return [held === undefined ? { source, mode: "multiply", from, to: 1, amount: 1, curve: 1, invert: false } : steadyMapping(from + (1 - from) * held)];
}

/**
 * 굵기, 원형도, 농도처럼 파일에 적힌 값에서 `minimum`까지 줄기만 하는 속성. 엔진의 흔들림은 가운데에서 위아래로 같은 폭이라,
 * 가운데를 낮춰 [1 − 폭, 1]을 만든다. 제어가 없는 속성은 늘 같은 배율에 그 가운데를 적는다.
 * 제어와 함께 쓰면 제어가 정한 값에서 줄이므로, 약하게 누른 도장은 `minimum`보다 폭만큼 더 줄 수 있다.
 */
function shrinkingDynamics(
  dynamics: BrushDynamics | undefined,
  minimum: number | null,
  posed: PosedAbrInputs,
): Pick<NormalizedStudioBrushDynamicsSettings["width"], "mappings" | "jitter"> {
  const mappings = multiplicativeMapping(dynamics, minimum, posed);
  const span = Math.min(clamp(dynamics?.jitter ?? 0, 0, 1), 1 - (minimum ?? 0));
  if (span <= 0) return { mappings, jitter: null };
  const middle = 1 - span / 2;
  return {
    mappings: (mappings.length > 0 ? mappings : [steadyMapping(1)]).map((mapping) => ({ ...mapping, from: mapping.from * middle, to: mapping.to * middle })),
    jitter: { mode: "multiply", amount: 1 / middle - 1 },
  };
}

/**
 * 각도 제어가 촉을 돌리는 폭(도, 시계 방향이 양수). 설명서는 모든 입력이 0~360도를 훑는다고 적는다. 공개된 화면에서
 * 필압은 세게 누를수록 시계 반대 방향으로 돌린다. 획 방향과 펜의 기울기·회전은 그 방향을 그대로 따른다. 휠은 없는 펜에서
 * 가운데 값이 들어오므로 가운데를 0도로 둔다. 획이 시작할 때의 값을 끝까지 붙들어 두는 입력은 엔진에 없어, 곧은 획에서 같은 그림이 되는
 * 지금 값을 따라간다.
 */
const ANGLE_SWEEPS: Partial<Record<BrushDynamics["control"], Pick<NormalizedStudioBrushDynamicsMapping, "source" | "from" | "to">>> = {
  "pen pressure": { source: "pressure", from: 0, to: -360 },
  "pen tilt": { source: "tilt-azimuth", from: 0, to: 360 },
  "stylus wheel": { source: "tangential-pressure", from: 180, to: -180 },
  direction: { source: "direction", from: 0, to: 360 },
  "initial direction": { source: "direction", from: 0, to: 360 },
  rotation: { source: "twist", from: 0, to: 360 },
  "initial rotation": { source: "twist", from: 0, to: 360 },
};

/** 촉에 적힌 각도와 그것을 돌리는 제어. 패널의 양수 각도는 시계 반대 방향이고, 우리 캔버스는 시계 방향이다. */
function turningDynamics(
  angle: number,
  dynamics: BrushDynamics | undefined,
  posed: PosedAbrInputs,
): Pick<NormalizedStudioBrushDynamicsSettings["angle"], "base" | "mappings"> {
  const sweep = dynamics && ANGLE_SWEEPS[dynamics.control];
  const held = sweep && posed[sweep.source];
  // 포즈가 고정한 입력을 읽는 제어는 촉을 늘 그만큼 돌려 둔다.
  if (sweep && held !== undefined) return { base: normalizeSignedDegrees(sweep.from + (sweep.to - sweep.from) * held - angle), mappings: [] };
  return { base: normalizeSignedDegrees(-angle), mappings: sweep ? [{ ...sweep, mode: "add", amount: 1, curve: 1, invert: false }] : [] };
}

type ApproximatedControls = Partial<Record<BrushDynamics["control"], StudioAbrApproximation>>;

/** 엔진에는 도장 수를 세는 입력이 없다. 굵기와 농도의 페이드는 획의 끝에서 줄이고, 나머지는 적힌 값에 둔다. */
const COUNTED_CONTROLS: ApproximatedControls = { fade: "fade" };
/** 굵기와 농도 같은 배율은 펜의 기울기, 회전, 휠을 모르는 장치에서 바뀌지 않는다. */
const SCALING_CONTROLS: ApproximatedControls = {
  ...COUNTED_CONTROLS, "pen tilt": "penTilt", "stylus wheel": "penWheel", rotation: "penRotation", "initial rotation": "penRotation",
};
/** 그런 장치에서는 Photoshop도 촉을 돌리지 않으므로, 각도에서는 처음 값을 붙들지 못하는 것만 다르다. */
const TURNING_CONTROLS: ApproximatedControls = { ...COUNTED_CONTROLS, "initial direction": "initialDirection", "initial rotation": "initialRotation" };
/** 획마다 한 번 바꾸는 색은 어떤 제어도 따르지 않는다. */
const STROKE_COLOR_CONTROLS: ApproximatedControls = {
  fade: "strokeColorControl", "pen pressure": "strokeColorControl", "pen tilt": "strokeColorControl", "stylus wheel": "strokeColorControl",
  direction: "strokeColorControl", "initial direction": "strokeColorControl", rotation: "strokeColorControl", "initial rotation": "strokeColorControl",
};

/** 그대로 옮기지 못한 제어의 이름. 포즈가 고정한 입력은 제 값으로 옮겨지므로 적지 않는다. */
function approximatedControl(
  { control }: BrushDynamics,
  names: ApproximatedControls,
  posed: PosedAbrInputs,
): StudioAbrApproximation | undefined {
  const source = dynamicsSource(control);
  if (!source && control !== "off" && control !== "fade") return "unknownControl";
  return source && posed[source] !== undefined ? undefined : names[control];
}

function proceduralTipFor(shape: BrushShape): NormalizedStudioBrushDynamicsSettings["tip"] {
  const hardness = shape.type === "computed"
    ? clamp(shape.hardness, 0, 1)
    : shape.type === "tips"
      ? clamp(shape.tipsHardness, 0, 1)
      : 0.58;
  const flat = shape.type === "dynamic" || shape.type === "tips"
    ? shape.shape.startsWith("flat")
    : false;
  return flat
    ? { shape: "bristle", softness: 1 - hardness, alphaMapBase64: null, alphaMapSize: 24 }
    : studioHardCenterTip(hardness);
}

/** 두 촉이 모두 그림이면 한 획의 몫을 나눠 쓴다. */
function hasPictureTips(brush: Brush): boolean {
  return brush.shape.type !== "computed" && brush.dualBrush !== undefined && brush.dualBrush.shape.type !== "computed";
}

function resolveBrushShapeTip(
  shape: BrushShape,
  samples: ReadonlyMap<string, SampleInfo>,
  approximated: StudioAbrApproximation[],
  paired: boolean,
): {
  readonly tip: NormalizedStudioBrushDynamicsSettings["tip"];
  readonly sampleId: string | null;
} | null {
  if (shape.type === "sampled") {
    const sample = samples.get(normalizedAbrId(shape.sampledData));
    if (!sample) return null;
    try {
      const { alpha, size } = convertStudioAbrSampleToTip(sample);
      // 늘 뒤집어 쓰는 촉은 그림을 미리 뒤집어 둔다. 촉이 두 개여도 저마다 자기 몫만 뒤집힌다.
      const picture = encodeStudioBrushTip(mirrorStudioAbrR8Alpha(alpha, size, shape), size, { paired });
      return { tip: { shape: "round", softness: 0, ...picture }, sampleId: sample.id };
    } catch {
      return null;
    }
  }
  if (shape.type === "tips" && shape.tipsErodibleTipHeightMap?.length && shape.tipsGridSize) {
    const grid = Math.trunc(shape.tipsGridSize);
    if (grid > 0 && shape.tipsErodibleTipHeightMap.length === grid * grid) {
      try {
        const { alpha, size } = convertStudioAbrSampleToTip({
          id: "tips-heightmap",
          bounds: { x: 0, y: 0, w: grid, h: grid },
          alpha: Uint8Array.from(shape.tipsErodibleTipHeightMap, (value) => clamp(value, 0, 255)),
        });
        return {
          tip: {
            shape: "bristle",
            softness: 1 - clamp(shape.tipsHardness, 0, 1),
            ...encodeStudioBrushTip(alpha, size, { paired }),
          },
          sampleId: null,
        };
      } catch {
        approximated.push("erodibleTip");
      }
    }
  }
  return { tip: proceduralTipFor(shape), sampleId: null };
}

function brushSnapshot(
  brush: Brush,
  name: string,
  index: number,
  tip: NormalizedStudioBrushDynamicsSettings["tip"],
  samples: ReadonlyMap<string, SampleInfo>,
  patternTileOf: ReturnType<typeof studioAbrPatternTiles>,
  approximated: StudioAbrApproximation[],
): {
  snapshot: StudioBrushSnapshot;
  descriptors: StudioAbrDescriptorSummary;
  size: number;
  opacity: number;
  spacingRatio: number;
} {
  const shape = brush.shape;
  const size = clamp(shape.size, 1, STUDIO_ABR_IMPORT_LIMITS.maxStrokeWidth);
  const pose = brush.brushPose, posed = posedAbrInputs(pose);
  const roundness = clamp(
    shape.type === "computed" || shape.type === "sampled"
      ? shape.roundness
      : shape.shape.startsWith("flat")
        ? 0.3
        : 1,
    0.08,
    1,
  );
  const spacingRatio = clamp(shape.spacing, 0.01, 16);
  const sizeDyn = brush.shapeDynamics?.sizeDynamics;
  const minimumDiameter = recordedAbrShapeMinimum(brush.shapeDynamics, "minimumDiameter");
  // 최소 원형도는 짧은 축과 긴 축의 비다. 촉의 원형도에 곱하는 배율로 바꾼다.
  const minimumRoundness = recordedAbrShapeMinimum(brush.shapeDynamics, "minimumRoundness");
  const minimumFlattening = minimumRoundness && Math.min(1, minimumRoundness / roundness);
  const opacityDyn = brush.transfer?.opacityDynamics ?? brush.toolOptions?.opacityDynamics;
  const flowDyn = brush.transfer?.flowDynamics ?? brush.toolOptions?.flowDynamics;
  const transferred = brush.transfer && Object.values(brush.transfer);
  const minimumOpacity = recordedAbrMinimum(opacityDyn?.minimum, transferred), minimumFlow = recordedAbrMinimum(flowDyn?.minimum, transferred);
  const width = shrinkingDynamics(sizeDyn, minimumDiameter, posed);
  const flattening = shrinkingDynamics(brush.shapeDynamics?.roundnessDynamics, minimumFlattening, posed);
  const turning = turningDynamics(shape.angle, brush.shapeDynamics?.angleDynamics, posed);
  // 360도에 대한 퍼센트만큼 양쪽으로 흔들린다. 50%면 이미 모든 방향이다.
  const angleJitter = clamp((brush.shapeDynamics?.angleDynamics.jitter ?? 0) * 360, 0, 180);
  // 흩어짐은 1000%까지 적힌다. 공개된 화면에서 100%는 지름의 절반까지 벗어난다.
  const scatterAmount = clamp(brush.scatter?.scatterDynamics.jitter ?? 0, 0, 10);
  // 옵션 막대의 값은 0~100으로 적혀 있다.
  const importedOpacity = clamp((brush.toolOptions?.opacity ?? 100) / 100, 0.05, 1);
  const importedFlow = clamp((brush.toolOptions?.flow ?? 100) / 100, 0, 1);
  const textureDepth = normalizedAbrUnitFraction(brush.texture?.depth, 0.75), minimumDepth = normalizedAbrUnitFraction(brush.texture?.depthMinimum, 0);
  // 뒤집기 흔들림은 도장마다 뒤집을지 새로 정한다. 확률은 설명서에 없어 반반으로 둔다. 둥근 촉은 뒤집어도 같다.
  const flips = {
    ...(shape.type !== "computed" && brush.shapeDynamics?.flipX ? { tipFlipX: 0.5 } : {}),
    ...(shape.type !== "computed" && brush.shapeDynamics?.flipY ? { tipFlipY: 0.5 } : {}),
  };
  const cd = brush.colorDynamics;

  if (brush.toolOptions?.type === "smudge brush") {
    // 문지르기는 촉의 그림과 질감까지만 쓰는 엔진으로 그린다. 제어마다 적지 않고 종류를 적는다.
    approximated.push("smudgeBrush");
  } else {
    // 도장을 바꿀 여지가 있는 설정만 적는다. 흩어짐이 0%인 브러시에 남은 페이드는 옮기지 못해도 그림이 같다.
    const note = (dynamics: BrushDynamics | undefined, changes: boolean, names: ApproximatedControls, held = posed) => {
      const name = dynamics && changes ? approximatedControl(dynamics, names, held) : undefined;
      if (name) approximated.push(name);
    };
    const round = shape.type === "computed" && roundness === 1 && !flattening.mappings.some(({ from }) => from < 1) && !brush.dualBrush;
    if (!shape.spacingOn) approximated.push("cursorSpacing");
    note(sizeDyn, minimumDiameter !== 1, SCALING_CONTROLS);
    note(opacityDyn, minimumOpacity !== 1, SCALING_CONTROLS);
    note(flowDyn, minimumFlow !== 1, SCALING_CONTROLS);
    note(brush.shapeDynamics?.roundnessDynamics, minimumFlattening !== 1, SCALING_CONTROLS);
    note(brush.shapeDynamics?.angleDynamics, !round, TURNING_CONTROLS);
    note(brush.scatter?.scatterDynamics, scatterAmount > 0, SCALING_CONTROLS);
    note(brush.scatter?.countDynamics, (brush.scatter?.count ?? 1) > 1, COUNTED_CONTROLS);
    note(brush.texture?.depthDynamics, brush.texture?.textureEachTip === true && textureDepth > 0 && minimumDepth < 1, SCALING_CONTROLS);
    note(cd?.foregroundBackground, true, cd?.perTip === false ? STROKE_COLOR_CONTROLS : COUNTED_CONTROLS, {});
    if (brush.dualBrush && Object.keys(flips).length > 0) approximated.push("dualTipFlip");
  }

  const dualBrushSettings = brush.dualBrush
    ? {
        enabled: true,
        tip: resolveBrushShapeTip(brush.dualBrush.shape, samples, approximated, hasPictureTips(brush))?.tip
          ?? proceduralTipFor(brush.dualBrush.shape),
        blendMode: (/screen|lighten|dodge/iu.test(brush.dualBrush.blendMode ?? "") ? "screen" : "multiply") as "screen" | "multiply",
        sizeRatio: clamp(brush.dualBrush.shape.size / Math.max(1, shape.size), 0.25, 2),
      }
    : undefined;

  const pattern = brush.texture ? patternTileOf(brush.texture.id, brush.texture.scale) : null;
  if (brush.texture && !pattern && textureDepth > 0) approximated.push("texturePattern");
  const grainSettings = brush.texture
    ? (() => {
        const depthSource = dynamicsSource(brush.texture.depthDynamics.control);
        // 포즈가 고정한 입력은 도장마다 입히는 질감의 깊이를 늘 그만큼으로 만든다.
        const held = depthSource && brush.texture.textureEachTip ? posed[depthSource] : undefined;
        const reach = held === undefined ? 1 : Math.max(minimumDepth, held), depth = textureDepth * reach;
        // 포토샵의 밝기는 -150~150, 대비는 -50~100이다.
        const brightness = clamp(brush.texture.brightness / 150, -1, 1), contrast = clamp(brush.texture.contrast / 100, -1, 1);
        return {
          space: (brush.texture.textureEachTip ? "stroke-fixed" : "canvas-fixed") as "stroke-fixed" | "canvas-fixed",
          amount: depth,
          // 무늬 그림이 없으면 절차적 노이즈로 대신한다. 무늬는 원래 밝기로 만나야 해서 노이즈처럼 대비를 키우지 않는다.
          ...(pattern
            ? { scale: pattern.scale, contrast: 0, tile: pattern.tile }
            : { scale: clamp(Math.max(0.05, brush.texture.scale) * 16, 0.25, 512), contrast: (contrast + 1) / 2 }),
          seed: stableSeed(brush.texture.id || brush.texture.name || name, index + 31),
          texture: {
            mode: mapAbrTextureBlendMode(brush.texture.blendMode),
            depth,
            depthJitter: clamp(brush.texture.depthDynamics.jitter, 0, 1),
            minimumDepth: minimumDepth / (reach || 1),
            brightness,
            contrast,
            invert: brush.texture.invert === true,
            ...(depthSource && held === undefined
              ? {
                  depthControl: {
                    source: depthSource as StudioBrushTextureDepthControlSourceV1,
                    strength: 1,
                    curve: 1,
                    invert: false,
                    // 도장마다 질감을 입히는 브러시만 도장의 펜 입력으로 깊이를 바꾼다. 획에 질감을 한 번 입히는
                    // 브러시는 도장별 깊이가 없어 값만 보관한다.
                    ...(brush.texture.textureEachTip ? { perDab: true } : {}),
                  },
                }
              : {}),
          },
        };
      })()
    : undefined;

  const colorDynamicsSettings = cd
    ? {
        foregroundBackgroundMix: recordedAbrMinimum(cd.foregroundBackground.minimum) ?? 0,
        // 도장마다 바꾸기를 끄면 획마다 한 번만 바꾼다. 색조, 채도, 밝기는 아래 strokeColorAndScale이 맡는다.
        ...(cd.perTip === false
          ? { strokeSecondaryJitter: normalizedAbrUnitFraction(cd.foregroundBackground.jitter, 0) }
          : {
              foregroundBackgroundJitter: normalizedAbrUnitFraction(cd.foregroundBackground.jitter, 0),
              hueJitter: clamp(normalizedAbrUnitFraction(cd.hue, 0) * 180, 0, 180),
              saturationJitter: normalizedAbrUnitFraction(cd.saturation, 0),
              valueJitter: normalizedAbrUnitFraction(cd.brightness, 0),
            }),
      }
    : undefined;

  const hasSizeFade = sizeDyn?.control === "fade";
  const hasOpacityFade = opacityDyn?.control === "fade" || flowDyn?.control === "fade";
  const taperSettings = hasSizeFade || hasOpacityFade
    ? {
        enabled: true,
        startLength: 0,
        endLength: 0.45,
        minSizeRatio: hasSizeFade ? minimumDiameter ?? 0 : 1,
        minOpacityRatio: hasOpacityFade ? (opacityDyn?.control === "fade" ? minimumOpacity : minimumFlow) ?? 0 : 1,
        curve: 1,
      }
    : undefined;

  const normalizedDynamics = normalizeStudioBrushDynamicsSettings({
    ...DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS,
    seed: stableSeed(name, index),
    // 최소 지름은 아래 굵기의 제어가 지킨다. 붓 계열의 최소 굵기(40%)가 파일의 값을 가리지 않게 한다. 기울기, 회전, 휠로 굵기를 바꾸는 브러시는
    // 그것을 모르는 장치에서 실처럼 가늘어지므로 계열의 값을 남긴다.
    ...(width.mappings.every(({ source }) => source === "pressure") ? { minimumDiameterRatio: 0 } : {}),
    spacingRatio,
    scatterRatio: scatterAmount > 0 ? scatterAmount / 2 : null,
    // 양축을 끄면 획의 옆으로만 흩어진다.
    ...(brush.scatter && !brush.scatter.bothAxes ? { scatterLinear: 0 } : {}),
    // ag-psd parses Scattering `Cnt ` (1..16) and its count dynamics; the normalizer clamps both.
    ...(brush.scatter
      ? { stampsPerPosition: brush.scatter.count, stampsPerPositionJitter: brush.scatter.countDynamics.jitter }
      : {}),
    // 촉이 두 개면 두 그림을 겹친 뒤에 뒤집게 되어 둘째 촉까지 뒤집히므로 뺀다.
    ...(brush.dualBrush ? {} : flips),
    ...(taperSettings ? { taper: taperSettings } : {}),
    tip,
    ...(dualBrushSettings ? { dualBrush: dualBrushSettings } : {}),
    ...(grainSettings ? { grain: grainSettings } : {}),
    ...(colorDynamicsSettings ? { colorDynamics: colorDynamicsSettings } : {}),
    width: {
      ...DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS.width,
      base: size,
      ...width,
    },
    // 옵션 막대의 불투명도는 획 전체에 한 번만 곱한다(brushOpacity). 도장에도 곱하면 60%가 36%로 찍힌다.
    opacity: {
      ...DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS.opacity,
      base: 1,
      ...shrinkingDynamics(opacityDyn, minimumOpacity, posed),
    },
    flow: {
      ...DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS.flow,
      base: importedFlow,
      ...shrinkingDynamics(flowDyn, minimumFlow, posed),
    },
    scatter: {
      ...DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS.scatter,
      mappings: multiplicativeMapping(brush.scatter?.scatterDynamics, recordedAbrMinimum(brush.scatter?.scatterDynamics.minimum), posed),
    },
    angle: {
      ...DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS.angle,
      ...turning,
      jitter: angleJitter > 0 ? { mode: "add", amount: angleJitter } : null,
    },
    roundness: {
      ...DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS.roundness,
      base: roundness,
      ...flattening,
    },
  });

  const dynamics: NormalizedStudioBrushDynamicsSettings = cd && cd.perTip === false
    ? {
        ...normalizedDynamics,
        cspBrushExtensions: normalizeStudioCspBrushExtensions({
          ...DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS,
          strokeColorAndScale: {
            perStrokeColorJitter: true,
            strokeHueJitterDeg: clamp(normalizedAbrUnitFraction(cd.hue, 0) * 180, 0, 180),
            strokeSaturationJitter: normalizedAbrUnitFraction(cd.saturation, 0),
            strokeValueJitter: normalizedAbrUnitFraction(cd.brightness, 0),
          },
        }),
      }
    : normalizedDynamics;

  let brushId = "ink-particle";
  let enginePrograms: StudioBrushEngineProgramSet | null = null;
  if (brush.toolOptions?.type === "smudge brush") {
    brushId = "web-smudge-trail";
  } else if (brush.toolOptions?.type === "mixer brush") {
    brushId = "oil";
    enginePrograms = studioBrushEngineProgramSetFromOil({
      bristlePhysics: true,
      bristleLoadDynamics: true,
      impastoRelief: false,
    });
  } else if (brush.wetEdges) {
    enginePrograms = studioBrushWatercolorProgramSetFrom({ wetEdgeBloomProgramId: "edge-bloom" });
  }

  const descriptors: StudioAbrDescriptorSummary = {
    hasDualBrush: Boolean(brush.dualBrush),
    hasTexture: Boolean(brush.texture),
    hasColorDynamics: Boolean(brush.colorDynamics),
    wetEdges: Boolean(brush.wetEdges),
    hasScatter: Boolean(brush.scatter),
    hasBrushPose: Boolean(pose),
    hasTransfer: Boolean(brush.transfer),
    ...(pose
      ? {
          brushPose: {
            overrideAngle: Boolean(pose.overrideAngle),
            overrideTiltX: Boolean(pose.overrideTiltX),
            overrideTiltY: Boolean(pose.overrideTiltY),
            overridePressure: Boolean(pose.overridePressure),
            tiltX: clamp(pose.tiltX, -90, 90),
            tiltY: clamp(pose.tiltY, -90, 90),
            angle: clamp(pose.angle, -180, 180),
            pressure: normalizedAbrUnitFraction(pose.pressure, 1),
          },
        }
      : {}),
  };

  return {
    snapshot: {
      ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
      brushId,
      strokeWidth: size,
      brushOpacity: importedOpacity,
      stabilizer: clamp((brush.toolOptions?.smoothingValue ?? 0) / 10, 0, 10),
      postCorrection: clamp((brush.toolOptions?.smooth ?? 0) / 10, 0, 10),
      tiltEnabled: Boolean(pose?.overrideTiltX || pose?.overrideTiltY || DEFAULT_STUDIO_BRUSH_SNAPSHOT.tiltEnabled),
      tipAngle: turning.base,
      tipRoundness: roundness,
      // 촉 그림과 무늬가 획 하나의 저장 한도를 함께 쓴다.
      brushDynamics: fitStudioBrushGrainTile(dynamics),
      enginePrograms,
    },
    descriptors,
    size,
    opacity: importedOpacity,
    spacingRatio,
  };
}

/** Convert a parsed ABR document without DOM or worker dependencies. */
export function convertStudioAbrDocument(document: Abr): StudioAbrImportResult {
  if (!document || !Array.isArray(document.brushes) || !Array.isArray(document.samples)) {
    throw new StudioAbrImportError("parse");
  }
  if (
    document.brushes.length > STUDIO_ABR_IMPORT_LIMITS.maxBrushes ||
    document.samples.length > STUDIO_ABR_IMPORT_LIMITS.maxSamples
  ) {
    throw new StudioAbrImportError("limits");
  }
  let totalSamplePixels = 0;
  for (const sample of document.samples) {
    const pixels = sample.bounds.w * sample.bounds.h;
    if (!Number.isSafeInteger(pixels) || pixels < 1 || pixels > STUDIO_ABR_IMPORT_LIMITS.maxSamplePixels) {
      throw new StudioAbrImportError("limits");
    }
    totalSamplePixels += pixels;
    if (totalSamplePixels > STUDIO_ABR_IMPORT_LIMITS.maxTotalSamplePixels) {
      throw new StudioAbrImportError("limits");
    }
  }
  const samples = sampleLookup(document.samples), patternTileOf = studioAbrPatternTiles(document.patterns);
  const brushes: StudioAbrBrushCandidate[] = [];
  let skippedBrushCount = 0;
  let approximatedBrushCount = 0;
  for (let index = 0; index < document.brushes.length; index++) {
    const brush = document.brushes[index]!;
    const approximated: StudioAbrApproximation[] = [];
    const shape = resolveBrushShapeTip(brush.shape, samples, approximated, hasPictureTips(brush));
    if (!shape) {
      skippedBrushCount++;
      continue;
    }
    const name = cleanName(brush.name, index);
    const built = brushSnapshot(brush, name, index, shape.tip, samples, patternTileOf, approximated);
    const program = buildAbrProgramIr(
      brush,
      name,
      index,
      stableSeed(name, index),
      built.size,
      built.opacity,
      built.spacingRatio,
      shape.sampleId,
    );
    // 혼합 브러시는 촉도 제어도 쓰지 않는 엔진으로 그리므로 종류만 적는다.
    const approximatedFeatures: readonly StudioAbrApproximation[] = brush.toolOptions?.type === "mixer brush" ? ["mixerBrush"] : [...new Set(approximated)];
    if (approximatedFeatures.length > 0) approximatedBrushCount++;
    brushes.push(Object.freeze({
      name,
      snapshot: built.snapshot,
      sourceShape: brush.shape.type,
      sourceSampleId: shape.sampleId,
      approximatedFeatures: Object.freeze(approximatedFeatures),
      program,
      descriptors: built.descriptors,
    }));
  }
  if (brushes.length === 0) throw new StudioAbrImportError("no-brushes");
  return Object.freeze({
    brushes: Object.freeze(brushes),
    sourceBrushCount: document.brushes.length,
    sourceSampleCount: document.samples.length,
    skippedBrushCount,
    approximatedBrushCount,
  });
}

export function assertStudioAbrEnvelope(bytes: Uint8Array): void {
  if (bytes.byteLength === 0) throw new StudioAbrImportError("empty");
  if (bytes.byteLength > STUDIO_ABR_IMPORT_LIMITS.maxBytes) throw new StudioAbrImportError("file-size");
  if (bytes.byteLength < 4) throw new StudioAbrImportError("signature");
  const version = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(0, false);
  if (version === 1 || version === 2) throw new StudioAbrImportError("unsupported-version");
  if (!SUPPORTED_ABR_VERSIONS.has(version)) throw new StudioAbrImportError("signature");
}

/** `ag-psd` stays outside the Studio eager graph and is loaded only inside the ABR worker/fallback. */
export async function parseStudioAbrBuffer(bytes: ArrayBuffer): Promise<StudioAbrImportResult> {
  const view = new Uint8Array(bytes);
  assertStudioAbrEnvelope(view);
  try {
    const { readAbr } = await import("ag-psd");
    return convertStudioAbrDocument(readStudioAbr(view, readAbr));
  } catch (error) {
    if (error instanceof StudioAbrImportError) throw error;
    throw new StudioAbrImportError("parse", { cause: error });
  }
}

export function studioAbrImportErrorMessage(error: unknown): string {
  return error instanceof StudioAbrImportError ? error.message : ERROR_MESSAGES.parse;
}
