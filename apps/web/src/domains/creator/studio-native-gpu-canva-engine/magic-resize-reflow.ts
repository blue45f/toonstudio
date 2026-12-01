/**
 * 웹툰 4대 실무 크리에이터 포맷(웹툰 세로 · 인스타 4:5 · 쇼츠 9:16 · 단행본 B5)
 * 매직 리사이즈(Magic-Resize) 자동 리플로우 엔진.
 *
 * - 히어로 아트워크 비율 엄격 보호
 * - 말풍선 캔버스 이탈·겹침 방지
 * - 최소 가독 글꼴 크기(>= 12px) 강제 클램핑
 */

import {
  NODE_FLAG_PROTECT_ASPECT,
  SCENE_NODE_CODE_TO_KIND,
  clampFinite,
  type SceneNodeKindName,
  type SoaSceneGraph,
} from "./soa-scene-graph-and-hit-test";

export const MIN_READABLE_FONT_SIZE_PX = 12;

export type MagicResizeFormatId = "webtoon-vertical" | "insta-4x5" | "shorts-9x16" | "print-b5";

export interface MagicResizeFormatSpec {
  readonly id: MagicResizeFormatId;
  readonly labelKo: string;
  readonly width: number;
  readonly height: number;
  readonly safeMarginPx: number;
  readonly gutterPx: number;
  readonly bottomUiReservePx: number;
  readonly layoutMode: "vertical-stack" | "editorial-card" | "vertical-hero" | "print-page";
}

export const MAGIC_RESIZE_FORMATS: Readonly<Record<MagicResizeFormatId, MagicResizeFormatSpec>> = Object.freeze({
  "webtoon-vertical": {
    id: "webtoon-vertical",
    labelKo: "웹툰 세로",
    width: 800,
    height: 2400,
    safeMarginPx: 32,
    gutterPx: 28,
    bottomUiReservePx: 32,
    layoutMode: "vertical-stack",
  },
  "insta-4x5": {
    id: "insta-4x5",
    labelKo: "인스타 4:5",
    width: 1080,
    height: 1350,
    safeMarginPx: 48,
    gutterPx: 24,
    bottomUiReservePx: 48,
    layoutMode: "editorial-card",
  },
  "shorts-9x16": {
    id: "shorts-9x16",
    labelKo: "쇼츠 9:16",
    width: 1080,
    height: 1920,
    safeMarginPx: 54,
    gutterPx: 26,
    bottomUiReservePx: 140,
    layoutMode: "vertical-hero",
  },
  "print-b5": {
    id: "print-b5",
    labelKo: "단행본 B5",
    width: 1820,
    height: 2570,
    safeMarginPx: 96,
    gutterPx: 36,
    bottomUiReservePx: 96,
    layoutMode: "print-page",
  },
});

export const MAGIC_RESIZE_FORMAT_ORDER: readonly MagicResizeFormatId[] = Object.freeze([
  "webtoon-vertical",
  "insta-4x5",
  "shorts-9x16",
  "print-b5",
]);

export interface ReflowSceneNodeInput {
  readonly nodeIndex: number;
  readonly kind: SceneNodeKindName;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly protectAspectRatio?: boolean;
  readonly fontSizePx?: number;
}

export interface ReflowedSceneNode {
  readonly nodeIndex: number;
  readonly kind: SceneNodeKindName;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fontSizePx: number;
  readonly aspectRatioPreserved: boolean;
  readonly clampedInsideCanvas: boolean;
  readonly overlapResolved: boolean;
}

export interface MagicResizeDiagnostics {
  readonly clippedNodeCount: number;
  readonly remainingBalloonOverlaps: number;
  readonly minFontSizePx: number;
  readonly maxAspectDrift: number;
}

export interface MagicResizeReflowResult {
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly targetFormat: MagicResizeFormatId;
  readonly targetWidth: number;
  readonly targetHeight: number;
  readonly safeMarginPx: number;
  readonly nodes: readonly ReflowedSceneNode[];
  readonly diagnostics: MagicResizeDiagnostics;
}

function rectsIntersectStrict(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  gap = 0,
): boolean {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
}

/** 4대 실무 크리에이터 포맷 매직 리사이즈 자동 리플로우를 계산한다. */
export function computeMagicResizeReflow(
  sourceSize: { readonly width: number; readonly height: number },
  targetFormat: MagicResizeFormatId,
  nodes: readonly ReflowSceneNodeInput[],
): MagicResizeReflowResult {
  const spec = MAGIC_RESIZE_FORMATS[targetFormat];
  const srcW = clampFinite(sourceSize.width, 64, 32_768, 800);
  const srcH = clampFinite(sourceSize.height, 64, 32_768, 2400);
  const margin = spec.safeMarginPx;
  const safeLeft = margin;
  const safeTop = margin;
  const safeW = Math.max(64, spec.width - margin * 2);
  const safeH = Math.max(64, spec.height - margin - spec.bottomUiReservePx);
  const scaleX = safeW / srcW;
  const scaleY = safeH / srcH;
  const uniformScale = Math.min(scaleX, scaleY);

  interface MutableReflowNode {
    nodeIndex: number;
    kind: SceneNodeKindName;
    x: number;
    y: number;
    width: number;
    height: number;
    origAspect: number;
    protectAspect: boolean;
    fontSizePx: number;
    clampedInsideCanvas: boolean;
    overlapResolved: boolean;
  }

  const working: MutableReflowNode[] = [];
  for (const node of nodes) {
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y) || !Number.isFinite(node.width) || !Number.isFinite(node.height) || node.width <= 0 || node.height <= 0) {
      continue;
    }
    const protectAspect = node.protectAspectRatio === true || node.kind === "artwork-frame";
    const origAspect = node.width / node.height;
    const rawFont = clampFinite(node.fontSizePx ?? 18, 6, 200, 18);
    const fontSizePx = Math.max(MIN_READABLE_FONT_SIZE_PX, Math.round(rawFont * Math.max(uniformScale, 0.72)));

    const relCx = (node.x + node.width * 0.5) / srcW;
    const relCy = (node.y + node.height * 0.5) / srcH;
    let newW: number;
    let newH: number;

    if (protectAspect) {
      const targetFitScale = Math.min(scaleX, scaleY);
      newW = node.width * targetFitScale;
      newH = newW / origAspect;
      if (newW > safeW) {
        newW = safeW;
        newH = newW / origAspect;
      }
      if (newH > safeH) {
        newH = safeH;
        newW = newH * origAspect;
      }
    } else if (node.kind === "speech-balloon" || node.kind === "text-caption") {
      const balloonScale = clampFinite(Math.sqrt(scaleX * scaleY), 0.65, 2.2, 1);
      newW = clampFinite(node.width * balloonScale, fontSizePx * 7, safeW, fontSizePx * 8);
      newH = clampFinite(node.height * balloonScale, fontSizePx * 3.2, safeH * 0.45, fontSizePx * 4);
    } else {
      newW = clampFinite(node.width * scaleX, 24, safeW, 64);
      newH = clampFinite(node.height * scaleY, 24, safeH, 64);
    }

    const desiredX = safeLeft + relCx * safeW - newW * 0.5;
    const desiredY = safeTop + relCy * safeH - newH * 0.5;
    const clampedX = clampFinite(desiredX, safeLeft, Math.max(safeLeft, safeLeft + safeW - newW), safeLeft);
    const clampedY = clampFinite(desiredY, safeTop, Math.max(safeTop, safeTop + safeH - newH), safeTop);

    working.push({
      nodeIndex: node.nodeIndex,
      kind: node.kind,
      x: clampedX,
      y: clampedY,
      width: newW,
      height: newH,
      origAspect,
      protectAspect,
      fontSizePx,
      clampedInsideCanvas: clampedX !== desiredX || clampedY !== desiredY,
      overlapResolved: false,
    });
  }

  const balloons = working
    .filter((n) => n.kind === "speech-balloon" || n.kind === "text-caption")
    .sort((a, b) => (a.y - b.y) || (a.x - b.x) || (a.nodeIndex - b.nodeIndex));
  const clearance = Math.max(10, Math.round(spec.gutterPx * 0.5));
  const maxYLimit = safeTop + safeH;
  const maxXLimit = safeLeft + safeW;

  for (let pass = 0; pass < 4; pass += 1) {
    let anyMoved = false;
    for (let i = 0; i < balloons.length; i += 1) {
      const prev = balloons[i];
      if (!prev) continue;
      for (let j = i + 1; j < balloons.length; j += 1) {
        const curr = balloons[j];
        if (!curr || !rectsIntersectStrict(prev, curr, clearance)) continue;
        const pushDownY = prev.y + prev.height + clearance;
        if (pushDownY + curr.height <= maxYLimit) {
          curr.y = pushDownY;
          curr.overlapResolved = true;
          anyMoved = true;
        } else {
          const pushRightX = prev.x + prev.width + clearance;
          const pushLeftX = prev.x - curr.width - clearance;
          if (pushRightX + curr.width <= maxXLimit) {
            curr.x = pushRightX;
            curr.overlapResolved = true;
            anyMoved = true;
          } else if (pushLeftX >= safeLeft) {
            curr.x = pushLeftX;
            curr.overlapResolved = true;
            anyMoved = true;
          } else {
            const pushUpY = prev.y - curr.height - clearance;
            if (pushUpY >= safeTop) {
              curr.y = pushUpY;
              curr.overlapResolved = true;
              anyMoved = true;
            }
          }
        }
        curr.x = clampFinite(curr.x, safeLeft, Math.max(safeLeft, maxXLimit - curr.width), safeLeft);
        curr.y = clampFinite(curr.y, safeTop, Math.max(safeTop, maxYLimit - curr.height), safeTop);
      }
    }
    if (!anyMoved) break;
  }

  let clippedNodeCount = 0;
  let remainingBalloonOverlaps = 0;
  let minFontSizePx = Infinity;
  let maxAspectDrift = 0;

  for (let i = 0; i < balloons.length; i += 1) {
    const a = balloons[i];
    if (!a) continue;
    for (let j = i + 1; j < balloons.length; j += 1) {
      const b = balloons[j];
      if (b && rectsIntersectStrict(a, b, 0)) remainingBalloonOverlaps += 1;
    }
  }

  const finalized: ReflowedSceneNode[] = working.map((n) => {
    const clipped = n.x < -0.5 || n.y < -0.5 || n.x + n.width > spec.width + 0.5 || n.y + n.height > spec.height + 0.5;
    if (clipped) clippedNodeCount += 1;
    if (n.fontSizePx < minFontSizePx) minFontSizePx = n.fontSizePx;
    const newAspect = n.width / n.height;
    const drift = n.protectAspect ? Math.abs(newAspect - n.origAspect) / Math.max(1e-6, n.origAspect) : 0;
    if (drift > maxAspectDrift) maxAspectDrift = drift;
    return {
      nodeIndex: n.nodeIndex,
      kind: n.kind,
      x: n.x,
      y: n.y,
      width: n.width,
      height: n.height,
      fontSizePx: n.fontSizePx,
      aspectRatioPreserved: !n.protectAspect || drift < 1e-3,
      clampedInsideCanvas: !clipped,
      overlapResolved: n.overlapResolved,
    };
  });

  return {
    sourceWidth: srcW,
    sourceHeight: srcH,
    targetFormat,
    targetWidth: spec.width,
    targetHeight: spec.height,
    safeMarginPx: margin,
    nodes: finalized,
    diagnostics: {
      clippedNodeCount,
      remainingBalloonOverlaps,
      minFontSizePx: Number.isFinite(minFontSizePx) ? minFontSizePx : MIN_READABLE_FONT_SIZE_PX,
      maxAspectDrift,
    },
  };
}

/** SoA 씬 그래프 전체를 목표 포맷으로 매직 리사이즈하고 인플레이스 반영한다. */
export function applyMagicResizeToSceneGraph(
  graph: SoaSceneGraph,
  sourceSize: { readonly width: number; readonly height: number },
  targetFormat: MagicResizeFormatId,
): MagicResizeReflowResult {
  const inputs: ReflowSceneNodeInput[] = [];
  for (const idx of graph.listActiveIndices()) {
    const kind = SCENE_NODE_CODE_TO_KIND[graph.kind[idx] ?? 0] ?? "panel";
    if (kind === "group") continue;
    const meta = graph.getMetadata(idx);
    inputs.push({
      nodeIndex: idx,
      kind,
      x: graph.x[idx] ?? 0,
      y: graph.y[idx] ?? 0,
      width: graph.width[idx] ?? 1,
      height: graph.height[idx] ?? 1,
      protectAspectRatio: ((graph.flags[idx] ?? 0) & NODE_FLAG_PROTECT_ASPECT) !== 0,
      fontSizePx: meta?.fontSizePx,
    });
  }
  const result = computeMagicResizeReflow(sourceSize, targetFormat, inputs);
  for (const node of result.nodes) {
    graph.x[node.nodeIndex] = node.x;
    graph.y[node.nodeIndex] = node.y;
    graph.width[node.nodeIndex] = node.width;
    graph.height[node.nodeIndex] = node.height;
    graph.revision[node.nodeIndex] = ((graph.revision[node.nodeIndex] ?? 0) + 1) >>> 0;
    const meta = graph.getMetadata(node.nodeIndex);
    if (meta) {
      graph.setMetadata(node.nodeIndex, { ...meta, fontSizePx: node.fontSizePx });
    }
  }
  return result;
}
