import * as Y from "yjs";
import {
  STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION,
  hasValidStudioBrushEngineProgramExtension,
} from "@toonstudio/contracts/studio-brush-material-program-contract";
import {
  STUDIO_INK_INPUT_V2_MAX_CONTACT_DIMENSION,
  STUDIO_INK_INPUT_V2_MAX_TIME_OFFSET_MS,
  isStudioInkInputContractV2,
  normalizeStudioInkInputContract,
} from "@toonstudio/contracts/studio-ink-input-contract";
import {
  STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION,
  hasValidStudioLegacyPigmentArchiveStroke,
} from "@toonstudio/contracts/studio-legacy-pigment-archive";
import { parseStudioLinked3dCorrectionProvenance } from "@toonstudio/contracts/studio-linked-3d-correction";
import { isBoundedStudioCrdtId } from "./studio-crdt-identifiers";
import { hasValidStudioPsdElementMetadata } from "./studio-crdt-psd-metadata";
import {
  STUDIO_CRDT_MAX_COORDINATE,
  boundedExactText,
  boundedString,
  encodedJsonByteLength,
  finiteNumberInRange,
  hasOnlyKeys,
  isBoundedJsonValue,
} from "./studio-crdt-root-schema-primitives";
import {
  STUDIO_CRDT_LAYERED_FLOW_STROKE_PAYLOAD_VERSION,
  STUDIO_CRDT_LEGACY_STROKE_PAYLOAD_VERSION,
  STUDIO_CRDT_MATERIAL_PRESSURE_MODEL,
  STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION,
  STUDIO_CRDT_SEGMENTED_CAUSAL_DEPOSIT_PIPELINES,
  STUDIO_CRDT_STROKE_BASE_SAMPLE_KEYS,
  STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS,
  STUDIO_CRDT_STROKE_JSON_KEYS,
  STUDIO_CRDT_STROKE_METADATA_MAX_BYTES,
  STUDIO_CRDT_STROKE_OPTIONAL_STRING_KEYS,
  STUDIO_CRDT_STROKE_OPTIONAL_STRING_LIMITS,
  STUDIO_CRDT_STROKE_RECORD_KEYS,
  STUDIO_CRDT_STROKE_SAMPLE_KEYS,
  STUDIO_CRDT_STROKE_SAMPLE_MAX_COUNT,
  STUDIO_CRDT_STROKE_WIDTH_MAX,
  STUDIO_CRDT_TAPER_SPACING_STROKE_PAYLOAD_VERSION,
  hasValidStudioCrdtStrokePaintContract,
  rendererSignificantR8GrainAdmission,
  strokePayloadSupportsContinuation,
} from "./studio-crdt-root-schema-stroke-paint";

/** Validates a single Studio CRDT stroke record and its sample channel arrays. */
export function validateStrokeRecordRoot(id: string, record: Y.Map<unknown>): boolean {
  const strokeWidth = record.get("strokeWidth");
  const payloadVersion = record.get("payloadVersion");
  const rawExtensions = record.get("extensions");
  const archive = payloadVersion === STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION && rawExtensions !== null && typeof rawExtensions === "object" && Object.hasOwn(rawExtensions, "legacyPigmentArchive");
  if (
    !hasOnlyKeys(record, STUDIO_CRDT_STROKE_RECORD_KEYS) ||
    record.get("id") !== id ||
    !isBoundedStudioCrdtId(record.get("pageId")) ||
    !isBoundedStudioCrdtId(record.get("layerId")) ||
    (record.get("status") !== "drawing" && record.get("status") !== "finalized") ||
    (record.has("deleted") && typeof record.get("deleted") !== "boolean") ||
    (payloadVersion !== STUDIO_CRDT_LEGACY_STROKE_PAYLOAD_VERSION &&
      payloadVersion !== STUDIO_CRDT_LAYERED_FLOW_STROKE_PAYLOAD_VERSION &&
      payloadVersion !== STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION &&
      !strokePayloadSupportsContinuation(payloadVersion)) ||
    record.get("type") !== "draw" ||
    (!(archive && !record.has("mode")) && record.get("mode") !== "pen" && record.get("mode") !== "eraser") ||
    (!(archive && !record.has("kind")) && !boundedExactText(record.get("kind"), 80)) ||
    !boundedExactText(record.get("stroke"), 256) ||
    !finiteNumberInRange(strokeWidth, 0.01, STUDIO_CRDT_STROKE_WIDTH_MAX)
  ) {
    return false;
  }
  const opacity = record.get("opacity");
  if (record.has("opacity") && !finiteNumberInRange(opacity, 0, 1)) return false;
  const sampleSpacing = record.get("sampleSpacing");
  if (
    record.has("sampleSpacing") &&
    !finiteNumberInRange(sampleSpacing, 0, STUDIO_CRDT_STROKE_WIDTH_MAX)
  ) return false;
  for (const key of STUDIO_CRDT_STROKE_OPTIONAL_STRING_KEYS) {
    const value = record.get(key);
    if (
      record.has(key)
      && (
        !boundedExactText(value, STUDIO_CRDT_STROKE_OPTIONAL_STRING_LIMITS[key]) || (key === "fillRule" && value !== "evenodd")
        || ((key === "brushCatalogId" || key === "brushCatalogName") && value.trim() !== value)
      )
    ) return false;
  }
  for (const key of STUDIO_CRDT_STROKE_JSON_KEYS) {
    const value = record.get(key);
    if (
      record.has(key) &&
      (value === null || typeof value !== "object" || Array.isArray(value) ||
        !isBoundedJsonValue(value))
    ) return false;
  }
  const extensionsValue = record.get("extensions");
  const extensions = extensionsValue !== null && typeof extensionsValue === "object"
    && !Array.isArray(extensionsValue)
    ? extensionsValue as Record<string, unknown>
    : undefined;
  if (extensions && Object.hasOwn(extensions, "frameClipId") && !isBoundedStudioCrdtId(extensions.frameClipId)) return false;
  const brushDynamicsValue = record.get("brushDynamics");
  const brushDynamics = brushDynamicsValue !== null
    && typeof brushDynamicsValue === "object"
    && !Array.isArray(brushDynamicsValue)
    ? brushDynamicsValue as Record<string, unknown>
    : undefined;
  if (!hasValidStudioBrushEngineProgramExtension(payloadVersion, extensions?.brushEnginePrograms)) return false;
  if (!hasValidStudioLegacyPigmentArchiveStroke({ version: payloadVersion, type: record.get("type"),
    kind: record.get("kind"), mode: record.get("mode"), extensions })) return false;
  if (payloadVersion === STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION && (!hasValidStudioPsdElementMetadata(extensions ?? {}, boundedExactText, boundedString)
    || (extensions?.colorizeMaskEnabled !== undefined && typeof extensions.colorizeMaskEnabled !== "boolean")
    || (extensions?.colorizeMask !== undefined && (!extensions.colorizeMask || typeof extensions.colorizeMask !== "object" || Array.isArray(extensions.colorizeMask)))
    || (extensions?.linked3dCorrection !== undefined && !parseStudioLinked3dCorrectionProvenance(extensions.linked3dCorrection)))) return false;
  const hasMaterialPressureModel = extensions !== undefined
    && Object.prototype.hasOwnProperty.call(extensions, "materialPressureModel");
  const hasMaterialMinimumDiameterRatio = extensions !== undefined
    && Object.prototype.hasOwnProperty.call(extensions, "materialMinimumDiameterRatio");
  const hasDynamicMinimumDiameterRatio = brushDynamics !== undefined
    && Object.prototype.hasOwnProperty.call(brushDynamics, "minimumDiameterRatio");
  if (
    brushDynamics?.depositPipeline === "causal-deposit-v4-taper-spacing"
    && payloadVersion !== STUDIO_CRDT_TAPER_SPACING_STROKE_PAYLOAD_VERSION
    && payloadVersion !== STUDIO_BRUSH_ENGINE_PROGRAM_STROKE_VERSION
    && payloadVersion !== STUDIO_LEGACY_PIGMENT_ARCHIVE_STROKE_VERSION
  ) return false;
  const hasSegmentedCausalDeposit =
    STUDIO_CRDT_SEGMENTED_CAUSAL_DEPOSIT_PIPELINES.has(brushDynamics?.depositPipeline);
  const r8GrainAdmission = rendererSignificantR8GrainAdmission(brushDynamicsValue);
  if (
    payloadVersion !== STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION
    && !strokePayloadSupportsContinuation(payloadVersion)
    && (
      hasMaterialPressureModel
      || hasMaterialMinimumDiameterRatio
      || hasDynamicMinimumDiameterRatio
    )
  ) return false;
  if (
    (
      payloadVersion === STUDIO_CRDT_MATERIAL_STROKE_PAYLOAD_VERSION
      || strokePayloadSupportsContinuation(payloadVersion)
    )
    && (
      hasMaterialPressureModel !== hasMaterialMinimumDiameterRatio
      || (hasMaterialPressureModel
        && extensions?.materialPressureModel !== STUDIO_CRDT_MATERIAL_PRESSURE_MODEL)
      || (hasMaterialMinimumDiameterRatio
        && !finiteNumberInRange(extensions?.materialMinimumDiameterRatio, 0, 1))
      || (hasDynamicMinimumDiameterRatio
        && !finiteNumberInRange(brushDynamics?.minimumDiameterRatio, 0, 1))
    )
  ) return false;
  if (
    hasSegmentedCausalDeposit
    && !strokePayloadSupportsContinuation(payloadVersion)
  ) return false;
  if (
    r8GrainAdmission === "invalid"
    || (
      r8GrainAdmission === "valid"
      && !strokePayloadSupportsContinuation(payloadVersion)
    )
  ) return false;
  const paintModel = extensions?.paintModel;
  if (
    paintModel !== undefined
    && !hasValidStudioCrdtStrokePaintContract({
      brushEnginePrograms: extensions?.brushEnginePrograms,
      payloadVersion,
      paintModel,
      kind: record.get("kind"),
      mode: record.get("mode"),
      brush: record.get("brush"),
      sampleSpacing: record.get("sampleSpacing"),
      pressureModel: extensions?.pressureModel,
      fill: record.get("fill"),
      brushDynamics: brushDynamicsValue,
      stampPipeline: extensions?.stampPipeline,
      watercolorPipeline: extensions?.watercolorPipeline,
      symmetry: record.get("symmetry"),
    })
  ) return false;
  const inkInput = extensions?.inkInput;
  const normalizedInkInput = inkInput === undefined
    ? null
    : normalizeStudioInkInputContract(inkInput);
  if (
    inkInput !== undefined
    && normalizedInkInput === null
  ) return false;
  const requiresExtendedInkChannels =
    !archive && isStudioInkInputContractV2(normalizedInkInput);
  const metadata: Record<string, unknown> = {
    version: payloadVersion,
    type: "draw",
    kind: record.get("kind"),
    mode: record.get("mode"),
    stroke: record.get("stroke"),
    strokeWidth,
  };
  for (const key of [
    "opacity",
    "sampleSpacing",
    ...STUDIO_CRDT_STROKE_OPTIONAL_STRING_KEYS,
    ...STUDIO_CRDT_STROKE_JSON_KEYS,
  ]) {
    if (record.has(key)) metadata[key] = record.get(key);
  }
  const metadataBytes = encodedJsonByteLength(metadata);
  if (metadataBytes === null || metadataBytes > STUDIO_CRDT_STROKE_METADATA_MAX_BYTES) return false;

  const arrays = Object.fromEntries(
    STUDIO_CRDT_STROKE_SAMPLE_KEYS.map((key) => [key, record.get(key)])
  ) as Record<(typeof STUDIO_CRDT_STROKE_SAMPLE_KEYS)[number], unknown>;
  if (
    STUDIO_CRDT_STROKE_BASE_SAMPLE_KEYS.some(
      (key) => !(archive && key !== "points" && arrays[key] === undefined) && !(arrays[key] instanceof Y.Array),
    )
    || (
      requiresExtendedInkChannels
      && STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS.some(
        (key) => !(arrays[key] instanceof Y.Array),
      )
    )
    || STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS.some(
      (key) => arrays[key] !== undefined && !(arrays[key] instanceof Y.Array),
    )
  ) {
    return false;
  }
  const points = arrays.points as Y.Array<unknown>;
  if (
    points.length % 2 !== 0 ||
    points.length / 2 > STUDIO_CRDT_STROKE_SAMPLE_MAX_COUNT
  ) return false;
  const sampleCount = points.length / 2;
  if (
    STUDIO_CRDT_STROKE_BASE_SAMPLE_KEYS.slice(1).some(
      (key) => arrays[key] instanceof Y.Array && (arrays[key] as Y.Array<unknown>).length !== sampleCount
    )
    || STUDIO_CRDT_STROKE_EXTENDED_INK_SAMPLE_KEYS.some(
      (key) => (
        arrays[key] instanceof Y.Array
        && arrays[key].length !== sampleCount
      ),
    )
  ) return false;
  const ranges: Record<(typeof STUDIO_CRDT_STROKE_SAMPLE_KEYS)[number], readonly [number, number]> = {
    points: [-STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE],
    pressures: [0, 1],
    tiltXs: [-90, 90],
    tiltYs: [-90, 90],
    twists: [0, 359],
    speeds: [0, 1_000_000],
    tangentialPressures: [-1, 1],
    altitudeAngles: [0, Math.PI / 2],
    azimuthAngles: [0, Math.PI * 2],
    contactWidths: [0, STUDIO_INK_INPUT_V2_MAX_CONTACT_DIMENSION],
    contactHeights: [0, STUDIO_INK_INPUT_V2_MAX_CONTACT_DIMENSION],
    sampleTimeOffsets: [0, STUDIO_INK_INPUT_V2_MAX_TIME_OFFSET_MS],
  };
  for (const key of STUDIO_CRDT_STROKE_SAMPLE_KEYS) {
    if (!(arrays[key] instanceof Y.Array)) continue;
    const [minimum, maximum] = ranges[key];
    const values = arrays[key].toArray();
    if (
      values.some(
        (value) => (
          !finiteNumberInRange(value, minimum, maximum)
          || (key === "azimuthAngles" && value === maximum)
        )
      )
    ) return false;
  }
  const sampleTimeOffsets = arrays.sampleTimeOffsets;
  if (sampleTimeOffsets instanceof Y.Array) {
    const values = sampleTimeOffsets.toArray();
    if (requiresExtendedInkChannels && sampleCount > 0 && values[0] !== 0) {
      return false;
    }
    for (let index = 1; index < values.length; index += 1) {
      if ((values[index] as number) < (values[index - 1] as number)) return false;
    }
  }
  return true;
}
