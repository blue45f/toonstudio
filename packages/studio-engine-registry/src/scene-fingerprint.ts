/** 장면의 짜임을 재어 비슷한 장면끼리 같은 열쇠를 준다. */

import { quantizePow2Bucket } from "./tournament";

import type { SceneFingerprint } from "./tournament-execution";
import type { SceneIR, SceneNodeIR } from "@toonstudio/studio-project-model";

/**
 * Dynamic V12 fingerprint observations that cannot be recovered faithfully
 * from the stable SceneIR alone. Supplying this complete object opts into the
 * v3 bucket. Omitting it deliberately preserves the persisted v2 bucket and
 * leaves these metrics null instead of inventing evidence.
 */
export interface SceneFingerprintV12Metrics {
  changedPathRatio: number;
  glyphCount: number;
  uniqueFontCount: number;
  imageCount: number;
  externalTextureCount: number;
  layerCount: number;
  maskDepth: number;
  filterNodeCount: number;
  maxFilterRadius: number;
  visibleBoundsRatio: number;
  animationRate: number;
  expectedOverdraw: number;
}

const pow2Bucket = quantizePow2Bucket;

function assertFingerprintCount(label: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer, got ${value}`);
  }
}

function assertFingerprintRange(
  label: string,
  value: number,
  minimum: number,
  maximum: number,
): void {
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    throw new RangeError(
      `${label} must be finite and within [${minimum}, ${maximum}], got ${value}`,
    );
  }
}

function assertFingerprintNonNegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number, got ${value}`);
  }
}

/** Sixteenth-step ratio bucket, inclusive 0..16. */
export function quantizeUnitRatioBucket(value: number): number {
  assertFingerprintRange("ratio", value, 0, 1);
  return Math.round(value * 16);
}

/** Fixed-resolution non-negative bucket used for rates and overdraw. */
export function quantizeFixedBucket(value: number, unitsPerOne: number): number {
  assertFingerprintNonNegative("value", value);
  if (!Number.isSafeInteger(unitsPerOne) || unitsPerOne <= 0) {
    throw new RangeError(`unitsPerOne must be a positive safe integer, got ${unitsPerOne}`);
  }
  const bucket = Math.round(value * unitsPerOne);
  if (!Number.isSafeInteger(bucket)) {
    throw new RangeError(`quantized value exceeds the safe integer range`);
  }
  return bucket;
}

function validateSceneFingerprintV12Metrics(metrics: SceneFingerprintV12Metrics): void {
  assertFingerprintRange("changedPathRatio", metrics.changedPathRatio, 0, 1);
  assertFingerprintCount("glyphCount", metrics.glyphCount);
  assertFingerprintCount("uniqueFontCount", metrics.uniqueFontCount);
  assertFingerprintCount("imageCount", metrics.imageCount);
  assertFingerprintCount("externalTextureCount", metrics.externalTextureCount);
  assertFingerprintCount("layerCount", metrics.layerCount);
  assertFingerprintCount("maskDepth", metrics.maskDepth);
  assertFingerprintCount("filterNodeCount", metrics.filterNodeCount);
  assertFingerprintNonNegative("maxFilterRadius", metrics.maxFilterRadius);
  assertFingerprintRange("visibleBoundsRatio", metrics.visibleBoundsRatio, 0, 1);
  assertFingerprintNonNegative("animationRate", metrics.animationRate);
  assertFingerprintNonNegative("expectedOverdraw", metrics.expectedOverdraw);
}

export function computeSceneFingerprint(
  scene: SceneIR,
  v12Metrics?: SceneFingerprintV12Metrics,
): SceneFingerprint {
  if (v12Metrics) validateSceneFingerprintV12Metrics(v12Metrics);
  let nodeCount = 0;
  let pathCount = 0;
  let pathSegmentCount = 0;
  let lineSegmentCount = 0;
  let curveSegmentCount = 0;
  let quadraticSegmentCount = 0;
  let cubicSegmentCount = 0;
  let closeCount = 0;
  let maxPathSegmentCount = 0;
  let strokeCount = 0;
  let fillCount = 0;
  let evenOddFillCount = 0;
  let gradientCount = 0;
  let linearGradientCount = 0;
  let radialGradientCount = 0;
  let sweepGradientCount = 0;
  let gradientStopCount = 0;
  let blendLayerCount = 0;
  let nonOpaqueNodeCount = 0;
  let groupDepth = 0;
  let maxGroupChildCount = 0;
  let clipPathCount = 0;
  let clipPathSegmentCount = 0;
  let textCount = 0;
  let textCodePointCount = 0;

  const countPath = (node: Extract<SceneNodeIR, { kind: "fill-path" | "stroke-path" }>): void => {
    let nodeSegments = 0;
    for (const verb of node.path.verbs) {
      switch (verb.v) {
        case "L":
          lineSegmentCount += 1;
          pathSegmentCount += 1;
          nodeSegments += 1;
          break;
        case "Q":
          quadraticSegmentCount += 1;
          curveSegmentCount += 1;
          pathSegmentCount += 1;
          nodeSegments += 1;
          break;
        case "C":
          cubicSegmentCount += 1;
          curveSegmentCount += 1;
          pathSegmentCount += 1;
          nodeSegments += 1;
          break;
        case "Z":
          closeCount += 1;
          break;
        case "M":
          break;
      }
    }
    maxPathSegmentCount = Math.max(maxPathSegmentCount, nodeSegments);
  };

  const countClipPath = (node: Extract<SceneNodeIR, { kind: "group" }>): void => {
    if (!node.clip) return;
    clipPathCount += 1;
    for (const verb of node.clip.verbs) {
      if (verb.v === "L" || verb.v === "Q" || verb.v === "C") {
        clipPathSegmentCount += 1;
      }
    }
  };

  const visit = (nodes: SceneNodeIR[], depth: number): void => {
    for (const node of nodes) {
      nodeCount += 1;
      if (node.blend !== "src-over") blendLayerCount += 1;
      if (node.opacity < 1) nonOpaqueNodeCount += 1;
      switch (node.kind) {
        case "fill-path":
        case "stroke-path": {
          pathCount += 1;
          if (node.kind === "stroke-path") strokeCount += 1;
          else {
            fillCount += 1;
            if (node.fillRule === "evenodd") evenOddFillCount += 1;
          }
          countPath(node);
          if (node.paint.kind !== "solid") {
            gradientCount += 1;
            gradientStopCount += node.paint.stops.length;
            if (node.paint.kind === "linear-gradient") linearGradientCount += 1;
            if (node.paint.kind === "radial-gradient") radialGradientCount += 1;
            if (node.paint.kind === "sweep-gradient") sweepGradientCount += 1;
          }
          break;
        }
        case "text":
          textCount += 1;
          textCodePointCount += Array.from(node.text).length;
          break;
        case "group":
          groupDepth = Math.max(groupDepth, depth + 1);
          maxGroupChildCount = Math.max(maxGroupChildCount, node.children.length);
          countClipPath(node);
          visit(node.children, depth + 1);
          break;
      }
    }
  };
  visit(scene.nodes, 0);

  const canvasArea = scene.width * scene.height;
  const bucketParts = [
    v12Metrics ? "v3" : "v2",
    `a${pow2Bucket(canvasArea)}`,
    `w${pow2Bucket(scene.width)}`,
    `h${pow2Bucket(scene.height)}`,
    `n${pow2Bucket(nodeCount)}`,
    `s${pow2Bucket(pathSegmentCount)}`,
    `l${pow2Bucket(lineSegmentCount)}`,
    `c${pow2Bucket(curveSegmentCount)}`,
    `x${pow2Bucket(clipPathSegmentCount)}`,
    `g${pow2Bucket(gradientCount)}`,
    `p${pow2Bucket(gradientStopCount)}`,
    `b${pow2Bucket(blendLayerCount)}`,
    `o${pow2Bucket(nonOpaqueNodeCount)}`,
    `t${pow2Bucket(textCount)}`,
    `u${pow2Bucket(textCodePointCount)}`,
    `d${groupDepth}`,
  ];
  if (v12Metrics) {
    bucketParts.push(
      `cp${quantizeUnitRatioBucket(v12Metrics.changedPathRatio)}`,
      `gl${pow2Bucket(v12Metrics.glyphCount)}`,
      `uf${pow2Bucket(v12Metrics.uniqueFontCount)}`,
      `im${pow2Bucket(v12Metrics.imageCount)}`,
      `xt${pow2Bucket(v12Metrics.externalTextureCount)}`,
      `ly${pow2Bucket(v12Metrics.layerCount)}`,
      `md${pow2Bucket(v12Metrics.maskDepth)}`,
      `fn${pow2Bucket(v12Metrics.filterNodeCount)}`,
      `fr${pow2Bucket(v12Metrics.maxFilterRadius)}`,
      `vb${quantizeUnitRatioBucket(v12Metrics.visibleBoundsRatio)}`,
      `ar${quantizeFixedBucket(v12Metrics.animationRate, 10)}`,
      `od${quantizeFixedBucket(v12Metrics.expectedOverdraw, 4)}`,
    );
  }
  const bucket = bucketParts.join("|");

  return {
    fingerprintVersion: v12Metrics ? 3 : 2,
    canvasWidth: scene.width,
    canvasHeight: scene.height,
    nodeCount,
    pathCount,
    pathSegmentCount,
    lineSegmentCount,
    curveSegmentCount,
    quadraticSegmentCount,
    cubicSegmentCount,
    closeCount,
    maxPathSegmentCount,
    strokeCount,
    fillCount,
    evenOddFillCount,
    gradientCount,
    linearGradientCount,
    radialGradientCount,
    sweepGradientCount,
    gradientStopCount,
    blendLayerCount,
    nonOpaqueNodeCount,
    groupDepth,
    maxGroupChildCount,
    clipPathCount,
    clipPathSegmentCount,
    textCount,
    textCodePointCount,
    changedPathRatio: v12Metrics?.changedPathRatio ?? null,
    glyphCount: v12Metrics?.glyphCount ?? null,
    uniqueFontCount: v12Metrics?.uniqueFontCount ?? null,
    imageCount: v12Metrics?.imageCount ?? null,
    externalTextureCount: v12Metrics?.externalTextureCount ?? null,
    layerCount: v12Metrics?.layerCount ?? null,
    maskDepth: v12Metrics?.maskDepth ?? null,
    filterNodeCount: v12Metrics?.filterNodeCount ?? null,
    maxFilterRadius: v12Metrics?.maxFilterRadius ?? null,
    visibleBoundsRatio: v12Metrics?.visibleBoundsRatio ?? null,
    animationRate: v12Metrics?.animationRate ?? null,
    expectedOverdraw: v12Metrics?.expectedOverdraw ?? null,
    canvasArea,
    bucket,
  };
}
