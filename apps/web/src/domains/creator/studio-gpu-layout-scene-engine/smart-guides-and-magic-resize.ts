/**
 * Canva·미리캔버스를 능가하는 스마트 자석 가이드·등간격 솔버,
 * 4대 포맷 매직 리사이즈 리플로우, 한국어 말풍선 식자 통합 모듈.
 */

import {
  NODE_FLAG_ACTIVE,
  NODE_FLAG_VISIBLE,
  SCENE_NODE_CODE_TO_KIND,
  clampFinite,
  type SceneNodeKindName,
  type SoaSceneGraph,
} from "./soa-scene-graph-and-hit-test";

export const DEFAULT_SNAP_TOLERANCE_PX = 6;
export const DEFAULT_EQUAL_SPACING_TOLERANCE_PX = 3;

export interface RectBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SnapNeighborRect extends RectBounds {
  readonly nodeIndex: number;
  readonly kind?: SceneNodeKindName;
}

export interface SmartSnapCanvasConfig {
  readonly width: number;
  readonly height: number;
  readonly marginPx?: number;
  readonly gutterPx?: number;
}

export interface SmartSnapOptions {
  readonly snapTolerancePx?: number;
  readonly equalSpacingTolerancePx?: number;
  readonly enableMarginSnap?: boolean;
  readonly enableGutterSnap?: boolean;
  readonly enableEqualSpacing?: boolean;
}

export type SmartGuideKind = "edge" | "center" | "canvas-margin" | "canvas-center" | "webtoon-gutter";

export interface SmartAlignmentGuide {
  readonly axis: "x" | "y";
  readonly position: number;
  readonly spanStart: number;
  readonly spanEnd: number;
  readonly kind: SmartGuideKind;
  readonly sourceNodeIndex: number | null;
}

export interface EqualSpacingSpan {
  readonly start: number;
  readonly end: number;
  readonly crossPos: number;
}

export interface SmartEqualSpacingGuide {
  readonly axis: "x" | "y";
  readonly gapPx: number;
  readonly label: string;
  readonly spans: readonly [EqualSpacingSpan, EqualSpacingSpan];
}

export interface SmartMagneticSnapResult {
  readonly snappedX: number;
  readonly snappedY: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly didSnapX: boolean;
  readonly didSnapY: boolean;
  readonly guides: readonly SmartAlignmentGuide[];
  readonly equalSpacingGuides: readonly SmartEqualSpacingGuide[];
}

interface AxisSnapCandidate {
  readonly delta: number;
  readonly priority: number;
  readonly guide: SmartAlignmentGuide;
}

const GUIDE_PRIORITY: Readonly<Record<SmartGuideKind, number>> = {
  "canvas-center": 0,
  center: 1,
  edge: 2,
  "canvas-margin": 3,
  "webtoon-gutter": 4,
};

function isValidRect(r: RectBounds): boolean {
  return (
    Number.isFinite(r.x)
    && Number.isFinite(r.y)
    && Number.isFinite(r.width)
    && Number.isFinite(r.height)
    && r.width > 0
    && r.height > 0
  );
}

function rectsOverlapOnRange(a0: number, a1: number, b0: number, b1: number, margin = 0): boolean {
  return a1 + margin >= b0 && b1 + margin >= a0;
}

function pickBestAxisCandidate(candidates: readonly AxisSnapCandidate[]): AxisSnapCandidate | null {
  let best: AxisSnapCandidate | null = null;
  for (const cand of candidates) {
    if (!best) {
      best = cand;
      continue;
    }
    const diff = Math.abs(cand.delta) - Math.abs(best.delta);
    if (diff < -1e-4) {
      best = cand;
    } else if (Math.abs(diff) <= 1e-4 && cand.priority < best.priority) {
      best = cand;
    }
  }
  return best;
}

/**
 * SoA 씬 그래프에서 회전각까지 반영한 정확한 월드 외접 AABB 이웃 목록을 추출한다.
 * 회전된 SFX 데칼·스티커도 실제 화면 경계와 정확히 스냅되도록 `hw|cos|+hh|sin|`을 사용한다.
 */
export function extractSnapNeighborsFromScene(
  graph: SoaSceneGraph,
  excludeIndices: ReadonlySet<number> = new Set(),
): SnapNeighborRect[] {
  const out: SnapNeighborRect[] = [];
  const span = graph.allocatedSpan;
  for (let i = 0; i < span; i += 1) {
    if (excludeIndices.has(i)) continue;
    const f = graph.flags[i] ?? 0;
    if ((f & NODE_FLAG_ACTIVE) === 0 || (f & NODE_FLAG_VISIBLE) === 0) continue;
    const kind = SCENE_NODE_CODE_TO_KIND[graph.kind[i] ?? 0] ?? "panel";
    if (kind === "group") continue;
    const rawX = graph.x[i] ?? 0;
    const rawY = graph.y[i] ?? 0;
    const rawW = graph.width[i] ?? 0;
    const rawH = graph.height[i] ?? 0;
    if (rawW <= 0 || rawH <= 0) continue;

    const rot = graph.rotationRad[i] ?? 0;
    if (Math.abs(rot) <= 1e-6) {
      out.push({ nodeIndex: i, kind, x: rawX, y: rawY, width: rawW, height: rawH });
    } else {
      const hw = rawW * 0.5;
      const hh = rawH * 0.5;
      const cx = rawX + hw;
      const cy = rawY + hh;
      const absCos = Math.abs(Math.cos(rot));
      const absSin = Math.abs(Math.sin(rot));
      const extX = hw * absCos + hh * absSin;
      const extY = hw * absSin + hh * absCos;
      out.push({ nodeIndex: i, kind, x: cx - extX, y: cy - extY, width: extX * 2, height: extY * 2 });
    }
  }
  return out;
}

function detectEqualSpacingOnAxis(
  axis: "x" | "y",
  proposedStart: number,
  proposedSize: number,
  crossStart: number,
  crossEnd: number,
  neighbors: readonly SnapNeighborRect[],
  tolerancePx: number,
): { readonly snappedStart: number; readonly delta: number; readonly guide: SmartEqualSpacingGuide } | null {
  const proposedEnd = proposedStart + proposedSize;
  const relevant = neighbors
    .filter((n) => {
      const nCross0 = axis === "x" ? n.y : n.x;
      const nCross1 = axis === "x" ? n.y + n.height : n.x + n.width;
      return rectsOverlapOnRange(crossStart, crossEnd, nCross0, nCross1, 24);
    })
    .map((n) => ({
      start: axis === "x" ? n.x : n.y,
      end: axis === "x" ? n.x + n.width : n.y + n.height,
      crossCenter: axis === "x" ? n.y + n.height * 0.5 : n.x + n.width * 0.5,
    }))
    .sort((a, b) => a.start - b.start);

  if (relevant.length < 2) return null;
  const crossMid = (crossStart + crossEnd) * 0.5;

  let bestDelta = Infinity;
  let bestMatch: { readonly snappedStart: number; readonly delta: number; readonly guide: SmartEqualSpacingGuide } | null = null;

  for (let i = 0; i < relevant.length; i += 1) {
    const left = relevant[i];
    if (!left || left.end > proposedStart + tolerancePx) continue;
    for (let j = i + 1; j < relevant.length; j += 1) {
      const right = relevant[j];
      if (!right || right.start < proposedEnd - tolerancePx) continue;
      const available = right.start - left.end;
      if (available < proposedSize) continue;
      const idealGap = (available - proposedSize) * 0.5;
      const idealStart = left.end + idealGap;
      const delta = idealStart - proposedStart;
      if (Math.abs(delta) <= tolerancePx && Math.abs(delta) < Math.abs(bestDelta)) {
        bestDelta = delta;
        bestMatch = {
          snappedStart: idealStart,
          delta,
          guide: {
            axis,
            gapPx: idealGap,
            label: `${Math.round(idealGap)}px`,
            spans: [
              { start: left.end, end: idealStart, crossPos: crossMid },
              { start: idealStart + proposedSize, end: right.start, crossPos: crossMid },
            ],
          },
        };
      }
    }
  }

  for (let i = 0; i + 1 < relevant.length; i += 1) {
    const first = relevant[i];
    const second = relevant[i + 1];
    if (!first || !second) continue;
    const existingGap = second.start - first.end;
    if (existingGap <= 0) continue;

    const idealAfter = second.end + existingGap;
    const deltaAfter = idealAfter - proposedStart;
    if (Math.abs(deltaAfter) <= tolerancePx && Math.abs(deltaAfter) < Math.abs(bestDelta)) {
      bestDelta = deltaAfter;
      bestMatch = {
        snappedStart: idealAfter,
        delta: deltaAfter,
        guide: {
          axis,
          gapPx: existingGap,
          label: `${Math.round(existingGap)}px`,
          spans: [
            { start: first.end, end: second.start, crossPos: (first.crossCenter + second.crossCenter) * 0.5 },
            { start: second.end, end: idealAfter, crossPos: crossMid },
          ],
        },
      };
    }

    const idealBefore = first.start - existingGap - proposedSize;
    const deltaBefore = idealBefore - proposedStart;
    if (Math.abs(deltaBefore) <= tolerancePx && Math.abs(deltaBefore) < Math.abs(bestDelta)) {
      bestDelta = deltaBefore;
      bestMatch = {
        snappedStart: idealBefore,
        delta: deltaBefore,
        guide: {
          axis,
          gapPx: existingGap,
          label: `${Math.round(existingGap)}px`,
          spans: [
            { start: idealBefore + proposedSize, end: first.start, crossPos: crossMid },
            { start: first.end, end: second.start, crossPos: (first.crossCenter + second.crossCenter) * 0.5 },
          ],
        },
      };
    }
  }

  return bestMatch;
}

/**
 * 스마트 자석 스냅 & 등간격 감지 단일 패스 솔버.
 * 이웃 경계·중심선·캔버스 여백·웹툰 거터·등간격(gapA ≈ gapB)을 계산하며,
 * 등간격 가이드는 실제로 등간격 스냅이 채택된 위치에만 출력한다.
 */
export function solveSmartMagneticGuides(
  proposed: RectBounds,
  neighbors: readonly SnapNeighborRect[],
  canvas: SmartSnapCanvasConfig,
  options?: SmartSnapOptions,
): SmartMagneticSnapResult {
  if (!isValidRect(proposed) || !Number.isFinite(canvas.width) || !Number.isFinite(canvas.height) || canvas.width <= 0 || canvas.height <= 0) {
    return {
      snappedX: Number.isFinite(proposed.x) ? proposed.x : 0,
      snappedY: Number.isFinite(proposed.y) ? proposed.y : 0,
      deltaX: 0,
      deltaY: 0,
      didSnapX: false,
      didSnapY: false,
      guides: [],
      equalSpacingGuides: [],
    };
  }

  const snapTol = clampFinite(options?.snapTolerancePx ?? DEFAULT_SNAP_TOLERANCE_PX, 0.5, 48, DEFAULT_SNAP_TOLERANCE_PX);
  const eqTol = clampFinite(options?.equalSpacingTolerancePx ?? DEFAULT_EQUAL_SPACING_TOLERANCE_PX, 0.5, 24, DEFAULT_EQUAL_SPACING_TOLERANCE_PX);
  const marginPx = clampFinite(canvas.marginPx ?? 32, 0, Math.min(canvas.width, canvas.height) * 0.4, 32);
  const gutterPx = clampFinite(canvas.gutterPx ?? 24, 0, 256, 24);
  const enableMargin = options?.enableMarginSnap ?? true;
  const enableGutter = options?.enableGutterSnap ?? true;
  const enableEqual = options?.enableEqualSpacing ?? true;

  const pLeft = proposed.x;
  const pRight = proposed.x + proposed.width;
  const pCx = proposed.x + proposed.width * 0.5;
  const pTop = proposed.y;
  const pBottom = proposed.y + proposed.height;
  const pCy = proposed.y + proposed.height * 0.5;

  const xCandidates: AxisSnapCandidate[] = [];
  const yCandidates: AxisSnapCandidate[] = [];

  const pushX = (delta: number, pos: number, spanStart: number, spanEnd: number, kind: SmartGuideKind, src: number | null) => {
    if (Math.abs(delta) <= snapTol) {
      xCandidates.push({
        delta,
        priority: GUIDE_PRIORITY[kind],
        guide: { axis: "x", position: pos, spanStart, spanEnd, kind, sourceNodeIndex: src },
      });
    }
  };
  const pushY = (delta: number, pos: number, spanStart: number, spanEnd: number, kind: SmartGuideKind, src: number | null) => {
    if (Math.abs(delta) <= snapTol) {
      yCandidates.push({
        delta,
        priority: GUIDE_PRIORITY[kind],
        guide: { axis: "y", position: pos, spanStart, spanEnd, kind, sourceNodeIndex: src },
      });
    }
  };

  const cMidX = canvas.width * 0.5;
  const cMidY = canvas.height * 0.5;
  pushX(cMidX - pCx, cMidX, 0, canvas.height, "canvas-center", null);
  pushY(cMidY - pCy, cMidY, 0, canvas.width, "canvas-center", null);

  if (enableMargin) {
    pushX(marginPx - pLeft, marginPx, 0, canvas.height, "canvas-margin", null);
    pushX(canvas.width - marginPx - pRight, canvas.width - marginPx, 0, canvas.height, "canvas-margin", null);
    pushY(marginPx - pTop, marginPx, 0, canvas.width, "canvas-margin", null);
    pushY(canvas.height - marginPx - pBottom, canvas.height - marginPx, 0, canvas.width, "canvas-margin", null);
  }

  const validNeighbors = neighbors.filter(isValidRect);
  for (const n of validNeighbors) {
    const nLeft = n.x;
    const nRight = n.x + n.width;
    const nCx = n.x + n.width * 0.5;
    const nTop = n.y;
    const nBottom = n.y + n.height;
    const nCy = n.y + n.height * 0.5;

    const spanY0 = Math.min(pTop, nTop);
    const spanY1 = Math.max(pBottom, nBottom);
    const spanX0 = Math.min(pLeft, nLeft);
    const spanX1 = Math.max(pRight, nRight);

    pushX(nLeft - pLeft, nLeft, spanY0, spanY1, "edge", n.nodeIndex);
    pushX(nRight - pRight, nRight, spanY0, spanY1, "edge", n.nodeIndex);
    pushX(nLeft - pRight, nLeft, spanY0, spanY1, "edge", n.nodeIndex);
    pushX(nRight - pLeft, nRight, spanY0, spanY1, "edge", n.nodeIndex);
    pushX(nCx - pCx, nCx, spanY0, spanY1, "center", n.nodeIndex);

    pushY(nTop - pTop, nTop, spanX0, spanX1, "edge", n.nodeIndex);
    pushY(nBottom - pBottom, nBottom, spanX0, spanX1, "edge", n.nodeIndex);
    pushY(nTop - pBottom, nTop, spanX0, spanX1, "edge", n.nodeIndex);
    pushY(nBottom - pTop, nBottom, spanX0, spanX1, "edge", n.nodeIndex);
    pushY(nCy - pCy, nCy, spanX0, spanX1, "center", n.nodeIndex);

    if (enableGutter && gutterPx > 0) {
      pushX(nRight + gutterPx - pLeft, nRight + gutterPx, spanY0, spanY1, "webtoon-gutter", n.nodeIndex);
      pushX(nLeft - gutterPx - pRight, nLeft - gutterPx, spanY0, spanY1, "webtoon-gutter", n.nodeIndex);
      pushY(nBottom + gutterPx - pTop, nBottom + gutterPx, spanX0, spanX1, "webtoon-gutter", n.nodeIndex);
      pushY(nTop - gutterPx - pBottom, nTop - gutterPx, spanX0, spanX1, "webtoon-gutter", n.nodeIndex);
    }
  }

  let bestX = pickBestAxisCandidate(xCandidates);
  let bestY = pickBestAxisCandidate(yCandidates);

  const equalSpacingGuides: SmartEqualSpacingGuide[] = [];
  let snappedX = bestX ? proposed.x + bestX.delta : proposed.x;
  let snappedY = bestY ? proposed.y + bestY.delta : proposed.y;
  let didSnapX = bestX !== null;
  let didSnapY = bestY !== null;

  if (enableEqual) {
    const eqX = detectEqualSpacingOnAxis("x", proposed.x, proposed.width, snappedY, snappedY + proposed.height, validNeighbors, eqTol);
    if (eqX && (!bestX || Math.abs(eqX.delta) <= Math.abs(bestX.delta) + 0.5)) {
      snappedX = eqX.snappedStart;
      didSnapX = true;
      bestX = null;
      equalSpacingGuides.push(eqX.guide);
    }
    const eqY = detectEqualSpacingOnAxis("y", proposed.y, proposed.height, snappedX, snappedX + proposed.width, validNeighbors, eqTol);
    if (eqY && (!bestY || Math.abs(eqY.delta) <= Math.abs(bestY.delta) + 0.5)) {
      snappedY = eqY.snappedStart;
      didSnapY = true;
      bestY = null;
      equalSpacingGuides.push(eqY.guide);
    }
  }

  const guides: SmartAlignmentGuide[] = [];
  if (bestX) guides.push(bestX.guide);
  if (bestY) guides.push(bestY.guide);

  return {
    snappedX,
    snappedY,
    deltaX: snappedX - proposed.x,
    deltaY: snappedY - proposed.y,
    didSnapX,
    didSnapY,
    guides,
    equalSpacingGuides,
  };
}

export {
  MAGIC_RESIZE_FORMATS,
  MAGIC_RESIZE_FORMAT_ORDER,
  MIN_READABLE_FONT_SIZE_PX,
  applyMagicResizeToSceneGraph,
  computeMagicResizeReflow,
  type MagicResizeDiagnostics,
  type MagicResizeFormatId,
  type MagicResizeFormatSpec,
  type MagicResizeReflowResult,
  type MagicResizeSourceSize,
  type ReflowSceneNodeInput,
  type ReflowedSceneNode,
} from "./magic-resize-reflow";

export {
  KOREAN_LINE_START_FORBIDDEN_CHARS,
  computeBalloonLineChordWidth,
  measureKoreanTextWidthPx,
  wrapKoreanTextInBalloonShape,
  type BalloonWrapInput,
  type KoreanBalloonWrapResult,
  type WrappedBalloonLine,
} from "./korean-balloon-typesetter";
