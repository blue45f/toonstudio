import { type Page, type Locator } from "playwright";

import { resolveStudioCc0MypaintStampTuning } from "../apps/web/src/domains/creator/assets/cc0-mypaint-preset-import";
import { type StudioBrushCatalogItem } from "../apps/web/src/domains/creator/brush/studio-brush-catalog";
import { type StudioBrushCatalogSelection, materializeStudioBrushCatalogSelection } from "../apps/web/src/domains/creator/brush/studio-brush-selection";

import { type EraserLiftRatio } from "./lib/studio-brush-eraser-evidence";
import { hasMeaningfulPixelChange } from "./lib/studio-brush-history-evidence";
import { enabledStudioHistoryControl } from "./lib/studio-verify-history-controls.mjs";
import { invariant, type PixelDiff, type PixelCoverage, verifierBaselinePaintItem, verifierBrushOperation, log } from "./verify-studio-brushes-catalog.mts";
import { waitForPersistedSelectedOperation, waitForPersistedDrawElements } from "./verify-studio-brushes-persistence.mts";
import { selectDesktopBrush } from "./verify-studio-brushes-session.mts";

export async function enabledHistoryButton(page: Page, ariaLabel: "실행취소" | "다시실행"): Promise<Locator> {
  return enabledStudioHistoryControl(page, ariaLabel === "실행취소" ? "undo" : "redo");
}

/**
 * Deterministic 32-bit FNV-1a over an id. The gesture below is derived from THIS and nothing else,
 * which is the whole point: a brush's verdict must not move when a different brush is added or
 * delisted. The previous scheme keyed the grid cell AND the direction off the preset's INDEX in
 * the listed catalogue, so delisting one id shifted every later preset onto a different cell and a
 * different dy sign — a gate whose result changes when an unrelated brush is delisted is not
 * measuring the brush. (The length lesson had already been learned here; the direction and the
 * cell had not.) Hashing the id also makes `TOONSPECTRUM_BRUSH_VERIFY_IDS=<id>` reproduce the full
 * run's gesture exactly, which the index scheme could not: a focused run put every preset at
 * index 0.
 */
function strokeIdentityHash(seed: string): number {
  let hash = 0x811c_9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x0100_0193);
  }
  return hash >>> 0;
}

/** Independent [0,1) streams off one id, salted so cell/direction/shape never correlate. */
function strokeIdentityUnit(presetId: string, salt: string): number {
  return strokeIdentityHash(`${salt}:${presetId}`) / 0x1_0000_0000;
}

/** The historical continuous flick: 9 px of travel with a 2-3 px cross component. */
const CONTINUOUS_GESTURE_LENGTH_PX = 9;
/** The historical discrete reach (6 x the flick). No carrier's gesture may fall below it. */
const DISCRETE_GESTURE_MINIMUM_LENGTH_PX = 54;
/**
 * Stations a discrete carrier's gesture must span — the first mark plus two more. Three is the
 * smallest count that survives the failure this replaces: with one station the verdict is decided
 * by where that single dab's scatter and radius jitter happened to land, which is exactly how
 * mypaint-cc0--splatter (spacing 4 diameters = 168 px at its 42 px default width) produced ZERO
 * changed pixels under both a 54 px and a 90 px flick. Three stations also make the short route no
 * weaker than the long route, which already proves that carrier paints over 300 px.
 */
const DISCRETE_GESTURE_STATIONS = 3;

/**
 * Distance between two of a discrete carrier's own marks, in CSS px, from the preset's own
 * authored spacing — never a flat multiplier. The engine walks `2 · pressureRadius · spacingRatio`,
 * so full-pressure spacing is `diameter · spacingRatio`; taking the full-size (pressure 1) value
 * is the conservative end, since a smaller radius only packs the marks closer together.
 */
function discreteStationSpacingPx(
  presetId: string,
  selection: StudioBrushCatalogSelection,
): number {
  const cc0 = resolveStudioCc0MypaintStampTuning(presetId);
  if (cc0) return selection.defaultWidth * cc0.spacingRatio;
  const dynamics = selection.brushDynamics;
  // `spacing.base` is already the px projection of the dab spacing (width.base · spacingRatio).
  if (dynamics && dynamics.spacing.base > 0) return dynamics.spacing.base;
  if (dynamics?.spacingRatio) return selection.defaultWidth * dynamics.spacingRatio;
  // No authored spacing to read: fall back to one diameter, which is the very threshold the
  // discrete classifiers use, so the fallback can never claim a denser carrier than reality.
  return selection.defaultWidth;
}

/**
 * Keeps one axis of the gesture inside the exposed paper WITHOUT shortening it. The measurement is
 * the gesture; the cell only spreads the matrix over the paper, so when a cell has no room the
 * cell moves, never the length. Fails loudly if the paper cannot hold the gesture at all — a gate
 * that silently truncated it would quietly stop proving what it claims.
 */
function fitStrokeAxis(
  start: number,
  delta: number,
  low: number,
  high: number,
  presetId: string,
): { start: number; delta: number } {
  invariant(
    Math.abs(delta) <= high - low,
    `${presetId}: gesture needs ${Math.abs(delta).toFixed(0)}px but the exposed paper offers `
      + `${(high - low).toFixed(0)}px on this axis`,
  );
  if (start + delta >= low && start + delta <= high) return { start, delta };
  if (start - delta >= low && start - delta <= high) return { start, delta: -delta };
  return { start: delta > 0 ? high - delta : low - delta, delta };
}

export function strokePoint(
  box: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
  preset: StudioBrushCatalogItem,
  selection: StudioBrushCatalogSelection,
  /**
   * Intentionally discrete carriers (splatter, glint, repeated stamps) place scatter stations
   * along the path instead of a continuous bed, so a 9 px flick can legitimately land between two
   * stations and deposit nothing. Those presets get a longer — still one fast, undwelt move —
   * gesture so the visibility assertion keeps its meaning instead of being skipped.
   */
  intentionalDiscreteCarrier = false,
): { x: number; y: number; dx: number; dy: number } {
  // Konva intentionally extends behind the side inspectors and bottom dock. Keep evidence in the
  // central exposed surface; elementFromPoint below additionally proves every gesture hits canvas.
  // The evidence clip is clamped to this same rectangle, so the two cannot drift apart.
  const {
    left: safeLeft,
    right: safeRight,
    top: safeTop,
    bottom: safeBottom,
  } = canvasSafeRect(box, viewport);
  invariant(safeRight - safeLeft >= 260, "visible canvas is too narrow for the brush grid");
  invariant(safeBottom - safeTop >= 220, "visible canvas is too short for the brush grid");
  const length = intentionalDiscreteCarrier
    ? Math.max(
        DISCRETE_GESTURE_MINIMUM_LENGTH_PX,
        Math.ceil(
          (DISCRETE_GESTURE_STATIONS - 1) * discreteStationSpacingPx(preset.id, selection),
        ),
      )
    : CONTINUOUS_GESTURE_LENGTH_PX;
  // The two shapes the matrix has always drawn (9x3 and 9x-2), now chosen by identity instead of
  // by `index % 3`, and scaled to the length above so a sparse carrier's gesture is the same
  // picture, just long enough to contain its own stations.
  const slope = strokeIdentityUnit(preset.id, "slope") < 0.5 ? 3 / 9 : 2 / 9;
  const signedLength = strokeIdentityUnit(preset.id, "dx") < 0.5 ? length : -length;
  const signedCross = Math.max(1, Math.round(length * slope))
    * (strokeIdentityUnit(preset.id, "dy") < 0.5 ? 1 : -1);
  const cell = {
    x: safeLeft + (safeRight - safeLeft) * strokeIdentityUnit(preset.id, "column"),
    y: safeTop + (safeBottom - safeTop) * strokeIdentityUnit(preset.id, "row"),
  };
  const horizontal = fitStrokeAxis(cell.x, signedLength, safeLeft, safeRight, preset.id);
  const vertical = fitStrokeAxis(cell.y, signedCross, safeTop, safeBottom, preset.id);
  return {
    x: Math.round(horizontal.start),
    y: Math.round(vertical.start),
    dx: horizontal.delta,
    dy: vertical.delta,
  };
}

/**
 * The exposed paper — the rectangle strokePoint aims into. Konva extends behind the side
 * inspectors and the bottom dock, so this trims the editor chrome that overlaps the stage.
 */
export function canvasSafeRect(
  box: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; right: number; top: number; bottom: number } {
  return {
    left: Math.max(Math.max(0, box.x) + 52, viewport.width * 0.32),
    right: Math.min(Math.min(viewport.width, box.x + box.width) - 52, viewport.width * 0.68),
    top: Math.max(Math.max(0, box.y) + 70, viewport.height * 0.2),
    bottom: Math.min(box.y + box.height - 50, viewport.height * 0.65),
  };
}

export function strokeEvidenceClip(
  point: { x: number; y: number; dx: number; dy: number },
  viewport: { width: number; height: number },
  safe: { left: number; right: number; top: number; bottom: number } | null,
): { x: number; y: number; width: number; height: number } {
  // Compare only the painted neighbourhood. Element screenshots include fixed UI chrome that
  // visually overlaps the canvas; focus rings in that chrome legitimately change after Undo.
  // Clamping to the safe rectangle rather than the viewport is what keeps that chrome out: on the
  // top row the 40px margin otherwise reached into the floating control at the stage's top-right,
  // and a repaint of THAT was read as "Undo left perceptible stroke pixels behind".
  const margin = 40;
  const lowX = safe ? Math.max(0, safe.left) : 0;
  const lowY = safe ? Math.max(0, safe.top) : 0;
  const highX = safe ? Math.min(viewport.width, safe.right) : viewport.width;
  const highY = safe ? Math.min(viewport.height, safe.bottom) : viewport.height;
  const strokeLeft = Math.min(point.x, point.x + point.dx);
  const strokeRight = Math.max(point.x, point.x + point.dx);
  const strokeTop = Math.min(point.y, point.y + point.dy);
  const strokeBottom = Math.max(point.y, point.y + point.dy);
  // Only the MARGIN is trimmed at the safe boundary — never the stroke. Column 6 starts exactly on
  // safeRight and its gesture legitimately reaches 9px beyond, so clamping the whole clip there
  // left the ink outside its own measurement window and read as "produced no visible pixels".
  const left = Math.min(strokeLeft, Math.max(lowX, strokeLeft - margin));
  const top = Math.min(strokeTop, Math.max(lowY, strokeTop - margin));
  const right = Math.max(strokeRight, Math.min(highX, strokeRight + margin));
  const bottom = Math.max(strokeBottom, Math.min(highY, strokeBottom + margin));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function sanitizeEvidenceClip(
  clip: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  const clampedX = Math.max(0, Math.min(viewport.width - 2, clip.x));
  const clampedY = Math.max(0, Math.min(viewport.height - 2, clip.y));
  const maxWidth = Math.max(2, viewport.width - clampedX);
  const maxHeight = Math.max(2, viewport.height - clampedY);
  return {
    x: clampedX,
    y: clampedY,
    width: Math.max(2, Math.min(Math.max(2, clip.width), maxWidth)),
    height: Math.max(2, Math.min(Math.max(2, clip.height), maxHeight)),
  };
}

export async function reanchorEvidenceClip(
  stage: Locator,
  initialStageBox: { x: number; y: number; width: number; height: number },
  clip: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
): Promise<{ x: number; y: number; width: number; height: number }> {
  const currentStageBox = await stage.boundingBox();
  if (!currentStageBox) return clip;
  return sanitizeEvidenceClip({
    x: currentStageBox.x + (clip.x - initialStageBox.x),
    y: currentStageBox.y + (clip.y - initialStageBox.y),
    width: clip.width,
    height: clip.height,
  }, viewport);
}

export async function compareScreenshotPixelsWithinReferenceDelta(
  page: Page,
  baseline: Buffer,
  candidate: Buffer,
  reference: Buffer,
  channelTolerance = 2,
): Promise<PixelDiff> {
  return page.evaluate(async ({ baselineBase64, candidateBase64, referenceBase64, tolerance }) => {
    const [baselineResponse, candidateResponse, referenceResponse] = await Promise.all([
      fetch(`data:image/png;base64,${baselineBase64}`),
      fetch(`data:image/png;base64,${candidateBase64}`),
      fetch(`data:image/png;base64,${referenceBase64}`),
    ]);
    const [baselineBitmap, candidateBitmap, referenceBitmap] = await Promise.all([
      baselineResponse.blob().then((blob) => createImageBitmap(blob)),
      candidateResponse.blob().then((blob) => createImageBitmap(blob)),
      referenceResponse.blob().then((blob) => createImageBitmap(blob)),
    ]);
    const width = Math.min(baselineBitmap.width, candidateBitmap.width, referenceBitmap.width);
    const height = Math.min(baselineBitmap.height, candidateBitmap.height, referenceBitmap.height);
    const baselineCanvas = new OffscreenCanvas(width, height);
    const candidateCanvas = new OffscreenCanvas(width, height);
    const referenceCanvas = new OffscreenCanvas(width, height);
    const baselineContext = baselineCanvas.getContext("2d", { willReadFrequently: true });
    const candidateContext = candidateCanvas.getContext("2d", { willReadFrequently: true });
    const referenceContext = referenceCanvas.getContext("2d", { willReadFrequently: true });
    if (!baselineContext || !candidateContext || !referenceContext) {
      throw new Error("could not decode reference-masked screenshot pixels");
    }
    baselineContext.drawImage(baselineBitmap, 0, 0);
    candidateContext.drawImage(candidateBitmap, 0, 0);
    referenceContext.drawImage(referenceBitmap, 0, 0);
    const baselinePixels = baselineContext.getImageData(0, 0, width, height).data;
    const candidatePixels = candidateContext.getImageData(0, 0, width, height).data;
    const referencePixels = referenceContext.getImageData(0, 0, width, height).data;
    baselineBitmap.close();
    candidateBitmap.close();
    referenceBitmap.close();
    let changedPixels = 0;
    let maxChannelDelta = 0;
    let referenceChangedPixels = 0;
    for (let offset = 0; offset < baselinePixels.length; offset += 4) {
      let referenceDelta = 0;
      let candidateDelta = 0;
      for (let channel = 0; channel < 4; channel += 1) {
        referenceDelta = Math.max(
          referenceDelta,
          Math.abs(referencePixels[offset + channel]! - baselinePixels[offset + channel]!),
        );
        candidateDelta = Math.max(
          candidateDelta,
          Math.abs(candidatePixels[offset + channel]! - baselinePixels[offset + channel]!),
        );
      }
      if (referenceDelta <= tolerance) continue;
      referenceChangedPixels += 1;
      maxChannelDelta = Math.max(maxChannelDelta, candidateDelta);
      if (candidateDelta > tolerance) changedPixels += 1;
    }
    return {
      changedPixels,
      totalPixels: referenceChangedPixels,
      maxChannelDelta,
    };
  }, {
    baselineBase64: baseline.toString("base64"),
    candidateBase64: candidate.toString("base64"),
    referenceBase64: reference.toString("base64"),
    tolerance: channelTolerance,
  });
}

export function compareScreenshotPixels(
  page: Page,
  first: Buffer,
  second: Buffer,
  channelTolerance = 2,
): Promise<PixelDiff> {
  return page.evaluate(async ({ firstBase64, secondBase64, tolerance }) => {
    const [firstResponse, secondResponse] = await Promise.all([
      fetch(`data:image/png;base64,${firstBase64}`),
      fetch(`data:image/png;base64,${secondBase64}`),
    ]);
    const [firstBitmap, secondBitmap] = await Promise.all([
      firstResponse.blob().then((blob) => createImageBitmap(blob)),
      secondResponse.blob().then((blob) => createImageBitmap(blob)),
    ]);
    const firstCanvas = new OffscreenCanvas(firstBitmap.width, firstBitmap.height);
    const secondCanvas = new OffscreenCanvas(secondBitmap.width, secondBitmap.height);
    const firstContext = firstCanvas.getContext("2d", { willReadFrequently: true });
    const secondContext = secondCanvas.getContext("2d", { willReadFrequently: true });
    if (!firstContext || !secondContext) throw new Error("could not decode screenshot pixels");
    firstContext.drawImage(firstBitmap, 0, 0);
    secondContext.drawImage(secondBitmap, 0, 0);
    const a = {
      width: firstCanvas.width,
      height: firstCanvas.height,
      data: firstContext.getImageData(0, 0, firstCanvas.width, firstCanvas.height).data,
    };
    const b = {
      width: secondCanvas.width,
      height: secondCanvas.height,
      data: secondContext.getImageData(0, 0, secondCanvas.width, secondCanvas.height).data,
    };
    firstBitmap.close();
    secondBitmap.close();
    if (a.width !== b.width || a.height !== b.height) {
      return {
        changedPixels: Math.max(a.width * a.height, b.width * b.height),
        totalPixels: Math.max(a.width * a.height, b.width * b.height),
        maxChannelDelta: 255,
      };
    }
    let changedPixels = 0;
    let maxChannelDelta = 0;
    for (let offset = 0; offset < a.data.length; offset += 4) {
      let pixelDelta = 0;
      for (let channel = 0; channel < 4; channel += 1) {
        pixelDelta = Math.max(pixelDelta, Math.abs(a.data[offset + channel]! - b.data[offset + channel]!));
      }
      maxChannelDelta = Math.max(maxChannelDelta, pixelDelta);
      if (pixelDelta > tolerance) changedPixels += 1;
    }
    return { changedPixels, totalPixels: a.width * a.height, maxChannelDelta };
  }, {
    firstBase64: first.toString("base64"),
    secondBase64: second.toString("base64"),
    tolerance: channelTolerance,
  });
}

export async function measureEraserLiftRatio(
  page: Page,
  empty: Buffer,
  painted: Buffer,
  erased: Buffer,
): Promise<EraserLiftRatio> {
  return page.evaluate(async ({ emptyBase64, paintedBase64, erasedBase64 }) => {
    const [emptyResponse, paintedResponse, erasedResponse] = await Promise.all([
      fetch(`data:image/png;base64,${emptyBase64}`),
      fetch(`data:image/png;base64,${paintedBase64}`),
      fetch(`data:image/png;base64,${erasedBase64}`),
    ]);
    const [emptyBitmap, paintedBitmap, erasedBitmap] = await Promise.all([
      emptyResponse.blob().then((blob) => createImageBitmap(blob)),
      paintedResponse.blob().then((blob) => createImageBitmap(blob)),
      erasedResponse.blob().then((blob) => createImageBitmap(blob)),
    ]);
    const emptyCanvas = new OffscreenCanvas(emptyBitmap.width, emptyBitmap.height);
    const paintedCanvas = new OffscreenCanvas(paintedBitmap.width, paintedBitmap.height);
    const erasedCanvas = new OffscreenCanvas(erasedBitmap.width, erasedBitmap.height);
    const emptyContext = emptyCanvas.getContext("2d", { willReadFrequently: true });
    const paintedContext = paintedCanvas.getContext("2d", { willReadFrequently: true });
    const erasedContext = erasedCanvas.getContext("2d", { willReadFrequently: true });
    if (!emptyContext || !paintedContext || !erasedContext) {
      throw new Error("could not decode eraser evidence pixels");
    }
    emptyContext.drawImage(emptyBitmap, 0, 0);
    paintedContext.drawImage(paintedBitmap, 0, 0);
    erasedContext.drawImage(erasedBitmap, 0, 0);
    const emptyPixels = emptyContext.getImageData(0, 0, emptyCanvas.width, emptyCanvas.height);
    const paintedPixels = paintedContext.getImageData(0, 0, paintedCanvas.width, paintedCanvas.height);
    const erasedPixels = erasedContext.getImageData(0, 0, erasedCanvas.width, erasedCanvas.height);
    emptyBitmap.close();
    paintedBitmap.close();
    erasedBitmap.close();
    if (
      emptyCanvas.width !== paintedCanvas.width
      || emptyCanvas.height !== paintedCanvas.height
      || emptyCanvas.width !== erasedCanvas.width
      || emptyCanvas.height !== erasedCanvas.height
    ) return { affectedPixels: 0, residualEnergyRatio: 0, lowerQuartileResidual: 0 };

    const residuals: number[] = [];
    let baselineEnergy = 0;
    let residualEnergy = 0;
    for (let offset = 0; offset < emptyPixels.data.length; offset += 4) {
      let paintedFromEmpty = 0;
      let erasedFromPainted = 0;
      let erasedFromEmpty = 0;
      for (let channel = 0; channel < 3; channel += 1) {
        paintedFromEmpty += Math.abs(
          paintedPixels.data[offset + channel]! - emptyPixels.data[offset + channel]!,
        );
        erasedFromPainted += Math.abs(
          erasedPixels.data[offset + channel]! - paintedPixels.data[offset + channel]!,
        );
        erasedFromEmpty += Math.abs(
          erasedPixels.data[offset + channel]! - emptyPixels.data[offset + channel]!,
        );
      }
      if (paintedFromEmpty < 24 || erasedFromPainted < 6) continue;
      residuals.push(erasedFromEmpty / paintedFromEmpty);
      baselineEnergy += paintedFromEmpty;
      residualEnergy += erasedFromEmpty;
    }
    residuals.sort((a, b) => a - b);
    return {
      affectedPixels: residuals.length,
      lowerQuartileResidual: residuals[Math.floor(residuals.length / 4)] ?? 0,
      residualEnergyRatio: baselineEnergy > 0 ? residualEnergy / baselineEnergy : 0,
    };
  }, {
    emptyBase64: empty.toString("base64"),
    paintedBase64: painted.toString("base64"),
    erasedBase64: erased.toString("base64"),
  });
}

export async function compareScreenshotCoverage(
  page: Page,
  first: Buffer,
  second: Buffer,
  segmentCount = 6,
  channelTolerance = 3,
  segmentXRange?: Readonly<{ start: number; end: number }>,
): Promise<PixelCoverage> {
  return page.evaluate(async ({
    firstBase64,
    secondBase64,
    segments,
    tolerance,
    segmentStartX,
    segmentEndX,
  }) => {
    const [firstResponse, secondResponse] = await Promise.all([
      fetch(`data:image/png;base64,${firstBase64}`),
      fetch(`data:image/png;base64,${secondBase64}`),
    ]);
    const [firstBitmap, secondBitmap] = await Promise.all([
      firstResponse.blob().then((blob) => createImageBitmap(blob)),
      secondResponse.blob().then((blob) => createImageBitmap(blob)),
    ]);
    const width = firstBitmap.width;
    const height = firstBitmap.height;
    if (width !== secondBitmap.width || height !== secondBitmap.height) {
      firstBitmap.close();
      secondBitmap.close();
      return {
        changedPixels: Math.max(width * height, secondBitmap.width * secondBitmap.height),
        totalPixels: Math.max(width * height, secondBitmap.width * secondBitmap.height),
        maxChannelDelta: 255,
        visibleSegments: segments,
        segmentChangedPixels: Array.from({ length: segments }, () => 1),
        bounds: { left: 0, top: 0, right: Math.max(width, secondBitmap.width) - 1, bottom: Math.max(height, secondBitmap.height) - 1 },
      };
    }
    const firstCanvas = new OffscreenCanvas(width, height);
    const secondCanvas = new OffscreenCanvas(width, height);
    const firstContext = firstCanvas.getContext("2d", { willReadFrequently: true });
    const secondContext = secondCanvas.getContext("2d", { willReadFrequently: true });
    if (!firstContext || !secondContext) throw new Error("could not decode screenshot coverage pixels");
    firstContext.drawImage(firstBitmap, 0, 0);
    secondContext.drawImage(secondBitmap, 0, 0);
    const a = firstContext.getImageData(0, 0, width, height).data;
    const b = secondContext.getImageData(0, 0, width, height).data;
    firstBitmap.close();
    secondBitmap.close();

    const segmentChangedPixels = Array.from({ length: segments }, () => 0);
    const resolvedSegmentStartX = Number.isFinite(segmentStartX)
      ? Number(segmentStartX)
      : 0;
    const resolvedSegmentEndX = Number.isFinite(segmentEndX)
      ? Number(segmentEndX)
      : width;
    let changedPixels = 0;
    let maxChannelDelta = 0;
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        let pixelDelta = 0;
        for (let channel = 0; channel < 4; channel += 1) {
          pixelDelta = Math.max(pixelDelta, Math.abs(a[offset + channel]! - b[offset + channel]!));
        }
        maxChannelDelta = Math.max(maxChannelDelta, pixelDelta);
        if (pixelDelta <= tolerance) continue;
        changedPixels += 1;
        const segmentProgress = (
          x - resolvedSegmentStartX
        ) / Math.max(1, resolvedSegmentEndX - resolvedSegmentStartX);
        const segment = Math.min(
          segments - 1,
          Math.max(0, Math.floor(segmentProgress * segments)),
        );
        segmentChangedPixels[segment]! += 1;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
    return {
      changedPixels,
      totalPixels: width * height,
      maxChannelDelta,
      visibleSegments: segmentChangedPixels.filter((count) => count > 0).length,
      segmentChangedPixels,
      bounds: right >= left && bottom >= top ? { left, top, right, bottom } : null,
    };
  }, {
    firstBase64: first.toString("base64"),
    secondBase64: second.toString("base64"),
    segments: Math.max(1, Math.trunc(segmentCount)),
    tolerance: channelTolerance,
    segmentStartX: segmentXRange?.start ?? null,
    segmentEndX: segmentXRange?.end ?? null,
  });
}

export async function captureStableEvidence(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<Buffer> {
  const viewport = page.viewportSize();
  const safeClip = viewport
    ? sanitizeEvidenceClip(clip, viewport)
    : clip;
  let fallbackToFull = false;
  const takeScreenshot = async (): Promise<Buffer> => {
    if (fallbackToFull) return page.screenshot({ animations: "disabled" });
    try {
      return await page.screenshot({ animations: "disabled", clip: safeClip });
    } catch {
      fallbackToFull = true;
      return page.screenshot({ animations: "disabled" });
    }
  };
  let current = await takeScreenshot();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.waitForTimeout(80);
    const next = await takeScreenshot();
    const diff = await compareScreenshotPixels(page, current, next);
    if (diff.changedPixels <= 3) return next;
    current = next;
  }
  return current;
}

export interface VerifierStrokeRoute {
  start: { x: number; y: number };
  end: { x: number; y: number };
}

async function drawVerifierStrokeRoute(
  page: Page,
  route: VerifierStrokeRoute,
): Promise<void> {
  await page.mouse.move(route.start.x, route.start.y);
  await page.mouse.down();
  await page.mouse.move(route.end.x, route.end.y);
  await page.mouse.up();
  await page.mouse.move(4, 4);
}

export async function prepareVisibleEraserBaseline(
  page: Page,
  route: VerifierStrokeRoute,
  clip: { x: number; y: number; width: number; height: number },
): Promise<{
  empty: Buffer;
  painted: Buffer;
}> {
  const empty = await captureStableEvidence(page, clip);
  const baselineItem = verifierBaselinePaintItem();
  const baselineSelection = await materializeStudioBrushCatalogSelection(baselineItem.id);
  invariant(baselineSelection, "eraser baseline paint selection did not materialize");
  invariant(
    verifierBrushOperation(baselineSelection) === "paint",
    `${baselineItem.id}: eraser baseline resolved to a destructive operation`,
  );
  await selectDesktopBrush(page, baselineItem, baselineSelection);
  await drawVerifierStrokeRoute(page, route);
  await page.waitForTimeout(280);
  const persisted = await waitForPersistedSelectedOperation(
    page,
    baselineSelection,
    "paint",
    1,
    false,
  );
  invariant(
    persisted.stroke.mode === "pen",
    `${baselineItem.id}: eraser baseline did not persist as paint`,
  );
  const painted = await captureStableEvidence(page, clip);
  const paintDiff = await compareScreenshotPixels(page, empty, painted);
  invariant(
    hasMeaningfulPixelChange(paintDiff),
    `${baselineItem.id}: eraser baseline produced no visible paint`,
  );
  return { empty, painted };
}

/** Rapid hatch lines must remain five history entries even before the idle commit fires. */
export async function verifyRetainedStrokeHatching(page: Page, point: { x: number; y: number }): Promise<void> {
  for (let line = 0; line < 5; line += 1) {
    await page.mouse.move(point.x, point.y + line * 3);
    await page.mouse.down();
    await page.mouse.move(point.x + 12, point.y + line * 3 + 2, { steps: 2 });
    await page.mouse.up();
  }
  await page.keyboard.press("Meta+z");
  await waitForPersistedDrawElements(page, draws => draws.length === 4,
    "pencil: one Undo must remove only the last of five rapid retained strokes");
  await page.keyboard.press("Meta+Shift+z");
  await waitForPersistedDrawElements(page, draws => draws.length === 5,
    "pencil: Redo must restore the fifth retained stroke");
  for (let line = 0; line < 5; line += 1) await page.keyboard.press("Meta+z");
  await waitForPersistedDrawElements(page, draws => draws.length === 0,
    "pencil: five Undo steps must clear all five retained strokes");
  log("pencil: rapid five-stroke hatch / individual Undo / Redo / full cleanup OK");
}
