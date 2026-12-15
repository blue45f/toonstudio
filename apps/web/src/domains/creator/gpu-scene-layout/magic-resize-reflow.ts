/**
 * 웹툰 4대 실무 크리에이터 포맷(웹툰 세로 · 인스타 4:5 · 쇼츠 9:16 · 단행본 B5)
 * 매직 리사이즈(Magic-Resize) 자동 리플로우 엔진.
 *
 * - 원본 안전 영역(source safe rect) → 목표 안전 영역(target safe rect) 매핑으로 동일 포맷 재적용 시 완전 멱등(idempotent)하다.
 * - 히어로 아트워크 비율 보호, 회전 노드 외접 AABB 클리핑 차단, 말풍선 겹침 해소, 글꼴 12~240px 클램핑을 보장한다.
 * - `applyMagicResizeToSceneGraph`는 리플로우 후 그룹 노드의 경계·피벗을 자손 노드의 외접 AABB로 재계산한다.
 */

import {
  NODE_FLAG_ACTIVE,
  NODE_FLAG_PROTECT_ASPECT,
  NO_PARENT_INDEX,
  SCENE_NODE_CODE_TO_KIND,
  SCENE_NODE_KIND_TO_CODE,
  clampFinite,
  type SceneNodeKindName,
  type SoaSceneGraph,
} from "./soa-scene-graph-and-hit-test";

export const MIN_READABLE_FONT_SIZE_PX = 12;
export const MAX_READABLE_FONT_SIZE_PX = 240;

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

export interface MagicResizeSourceSize {
  readonly width: number;
  readonly height: number;
  readonly safeMarginPx?: number;
  readonly bottomUiReservePx?: number;
}

export interface ReflowSceneNodeInput {
  readonly nodeIndex: number;
  readonly kind: SceneNodeKindName;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotationRad?: number;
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
  readonly rotationRad: number;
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

function resolveSourceSafeRect(sourceSize: MagicResizeSourceSize, srcW: number, srcH: number): {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
} {
  let matchedSpec: MagicResizeFormatSpec | null = null;
  for (const id of MAGIC_RESIZE_FORMAT_ORDER) {
    const candidate = MAGIC_RESIZE_FORMATS[id];
    if (candidate.width === srcW && candidate.height === srcH) {
      matchedSpec = candidate;
      break;
    }
  }
  const margin = clampFinite(
    sourceSize.safeMarginPx ?? matchedSpec?.safeMarginPx ?? 0,
    0,
    Math.min(srcW, srcH) * 0.4,
    0,
  );
  const bottomReserve = clampFinite(
    sourceSize.bottomUiReservePx ?? matchedSpec?.bottomUiReservePx ?? margin,
    0,
    srcH * 0.4,
    margin,
  );
  return {
    left: margin,
    top: margin,
    width: Math.max(64, srcW - margin * 2),
    height: Math.max(64, srcH - margin - bottomReserve),
  };
}

function rotatedHalfExtents(width: number, height: number, rotationRad: number): { readonly extX: number; readonly extY: number } {
  const hw = width * 0.5;
  const hh = height * 0.5;
  if (Math.abs(rotationRad) <= 1e-6) return { extX: hw, extY: hh };
  const absCos = Math.abs(Math.cos(rotationRad));
  const absSin = Math.abs(Math.sin(rotationRad));
  return {
    extX: hw * absCos + hh * absSin,
    extY: hw * absSin + hh * absCos,
  };
}

/** 4대 실무 크리에이터 포맷 매직 리사이즈 자동 리플로우를 계산한다(동일 포맷 재호출 시 멱등). */
export function computeMagicResizeReflow(
  sourceSize: MagicResizeSourceSize,
  targetFormat: MagicResizeFormatId,
  nodes: readonly ReflowSceneNodeInput[],
): MagicResizeReflowResult {
  const spec = MAGIC_RESIZE_FORMATS[targetFormat];
  const srcW = clampFinite(sourceSize.width, 64, 32_768, 800);
  const srcH = clampFinite(sourceSize.height, 64, 32_768, 2400);
  const srcSafe = resolveSourceSafeRect(sourceSize, srcW, srcH);

  const margin = spec.safeMarginPx;
  const safeLeft = margin;
  const safeTop = margin;
  const safeW = Math.max(64, spec.width - margin * 2);
  const safeH = Math.max(64, spec.height - margin - spec.bottomUiReservePx);
  const scaleX = safeW / srcSafe.width;
  const scaleY = safeH / srcSafe.height;
  const uniformScale = Math.min(scaleX, scaleY);

  interface MutableReflowNode {
    nodeIndex: number;
    kind: SceneNodeKindName;
    x: number;
    y: number;
    width: number;
    height: number;
    rotationRad: number;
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
    const rotationRad = Number.isFinite(node.rotationRad) ? (node.rotationRad ?? 0) : 0;
    const protectAspect = node.protectAspectRatio === true || node.kind === "artwork-frame";
    const origAspect = node.width / node.height;
    const rawFont = clampFinite(node.fontSizePx ?? 18, 6, MAX_READABLE_FONT_SIZE_PX, 18);
    const fontScale = Math.abs(uniformScale - 1) < 1e-6 ? 1 : Math.max(uniformScale, 0.72);
    const fontSizePx = clampFinite(
      Math.round(rawFont * fontScale),
      MIN_READABLE_FONT_SIZE_PX,
      MAX_READABLE_FONT_SIZE_PX,
      MIN_READABLE_FONT_SIZE_PX,
    );

    const relCx = (node.x + node.width * 0.5 - srcSafe.left) / srcSafe.width;
    const relCy = (node.y + node.height * 0.5 - srcSafe.top) / srcSafe.height;
    let newW: number;
    let newH: number;

    if (protectAspect) {
      newW = node.width * uniformScale;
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
      const maxBalloonH = Math.max(24, safeH * 0.45);
      const minBalloonW = Math.min(fontSizePx * 7, safeW);
      const minBalloonH = Math.min(fontSizePx * 3.2, maxBalloonH);
      newW = clampFinite(node.width * balloonScale, minBalloonW, safeW, minBalloonW);
      newH = clampFinite(node.height * balloonScale, minBalloonH, maxBalloonH, minBalloonH);
    } else {
      newW = clampFinite(node.width * scaleX, Math.min(24, safeW), safeW, Math.min(64, safeW));
      newH = clampFinite(node.height * scaleY, Math.min(24, safeH), safeH, Math.min(64, safeH));
    }

    // 회전된 노드도 꼭짓점이 안전 영역 밖으로 나가지 않도록 외접 반폭 기준으로 클램핑
    const { extX, extY } = rotatedHalfExtents(newW, newH, rotationRad);
    const desiredCx = safeLeft + relCx * safeW;
    const desiredCy = safeTop + relCy * safeH;
    const minCx = Math.min(safeLeft + safeW * 0.5, safeLeft + extX);
    const maxCx = Math.max(safeLeft + safeW * 0.5, safeLeft + safeW - extX);
    const minCy = Math.min(safeTop + safeH * 0.5, safeTop + extY);
    const maxCy = Math.max(safeTop + safeH * 0.5, safeTop + safeH - extY);
    const clampedCx = clampFinite(desiredCx, minCx, maxCx, safeLeft + safeW * 0.5);
    const clampedCy = clampFinite(desiredCy, minCy, maxCy, safeTop + safeH * 0.5);

    working.push({
      nodeIndex: node.nodeIndex,
      kind: node.kind,
      x: clampedCx - newW * 0.5,
      y: clampedCy - newH * 0.5,
      width: newW,
      height: newH,
      rotationRad,
      origAspect,
      protectAspect,
      fontSizePx,
      clampedInsideCanvas: Math.abs(clampedCx - desiredCx) > 1e-4 || Math.abs(clampedCy - desiredCy) > 1e-4,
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
    const { extX, extY } = rotatedHalfExtents(n.width, n.height, n.rotationRad);
    const cx = n.x + n.width * 0.5;
    const cy = n.y + n.height * 0.5;
    const clipped = cx - extX < -0.5 || cy - extY < -0.5 || cx + extX > spec.width + 0.5 || cy + extY > spec.height + 0.5;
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
      rotationRad: n.rotationRad,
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

/** SoA 씬 그래프 전체를 목표 포맷으로 매직 리사이즈하고 그룹 경계까지 자손 기준으로 재계산한다. */
export function applyMagicResizeToSceneGraph(
  graph: SoaSceneGraph,
  sourceSize: MagicResizeSourceSize,
  targetFormat: MagicResizeFormatId,
): MagicResizeReflowResult {
  const inputs: ReflowSceneNodeInput[] = [];
  const groupIndices: number[] = [];

  for (const idx of graph.listActiveIndices()) {
    const kind = SCENE_NODE_CODE_TO_KIND[graph.kind[idx] ?? 0] ?? "panel";
    if (kind === "group") {
      groupIndices.push(idx);
      continue;
    }
    const meta = graph.getMetadata(idx);
    inputs.push({
      nodeIndex: idx,
      kind,
      x: graph.x[idx] ?? 0,
      y: graph.y[idx] ?? 0,
      width: graph.width[idx] ?? 1,
      height: graph.height[idx] ?? 1,
      rotationRad: graph.rotationRad[idx] ?? 0,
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

  // 리플로우 완료 후 모든 그룹 노드의 경계와 피벗을 자손 노드의 외접 AABB로 갱신
  const span = graph.allocatedSpan;
  const groupKindCode = SCENE_NODE_KIND_TO_CODE.group;
  for (const groupIdx of groupIndices) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let foundChild = false;

    for (let i = 0; i < span; i += 1) {
      if (i === groupIdx || ((graph.flags[i] ?? 0) & NODE_FLAG_ACTIVE) === 0) continue;
      if (graph.kind[i] === groupKindCode) continue;
      let cur = graph.parentIndex[i] ?? NO_PARENT_INDEX;
      let belongs = false;
      for (let depth = 0; depth < span && cur !== NO_PARENT_INDEX; depth += 1) {
        if (cur === groupIdx) {
          belongs = true;
          break;
        }
        cur = graph.parentIndex[cur] ?? NO_PARENT_INDEX;
      }
      if (!belongs) continue;
      const w = graph.width[i] ?? 0;
      const h = graph.height[i] ?? 0;
      const cx = (graph.x[i] ?? 0) + w * 0.5;
      const cy = (graph.y[i] ?? 0) + h * 0.5;
      const { extX, extY } = rotatedHalfExtents(w, h, graph.rotationRad[i] ?? 0);
      minX = Math.min(minX, cx - extX);
      minY = Math.min(minY, cy - extY);
      maxX = Math.max(maxX, cx + extX);
      maxY = Math.max(maxY, cy + extY);
      foundChild = true;
    }

    if (foundChild && Number.isFinite(minX) && Number.isFinite(maxX)) {
      graph.x[groupIdx] = minX;
      graph.y[groupIdx] = minY;
      graph.width[groupIdx] = Math.max(1, maxX - minX);
      graph.height[groupIdx] = Math.max(1, maxY - minY);
      graph.rotationRad[groupIdx] = 0;
      graph.revision[groupIdx] = ((graph.revision[groupIdx] ?? 0) + 1) >>> 0;
    }
  }

  return result;
}
