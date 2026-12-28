import type { FrameFolderFrameLike, SharedGutterSegment } from "../studio-frame-folder";

/** Max gap treated as a "shared gutter" candidate (generous for panel-split gutters). */
export const FRAME_FOLDER_SHARED_GUTTER_MAX_GAP_PX = 120;
/** Edge coplanarity / touch epsilon (px). */
export const FRAME_FOLDER_SHARED_GUTTER_EPSILON_PX = 1.5;
/** Minimum overlap along the shared edge axis to count as a gutter (px). */
export const FRAME_FOLDER_SHARED_GUTTER_MIN_OVERLAP_PX = 8;

export function absoluteFramePolygon(frame: FrameFolderFrameLike): number[] {
  if (frame.points && frame.points.length >= 6) {
    const out = new Array<number>(frame.points.length);
    for (let i = 0; i < frame.points.length; i += 2) {
      out[i] = frame.x + frame.points[i]!;
      out[i + 1] = frame.y + frame.points[i + 1]!;
    }
    return out;
  }
  const { x, y, width, height } = frame;
  return [x, y, x + width, y, x + width, y + height, x, y + height];
}

export function rangeOverlap(
  a0: number,
  a1: number,
  b0: number,
  b1: number
): { from: number; to: number; length: number } | null {
  const from = Math.max(a0, b0);
  const to = Math.min(a1, b1);
  const length = to - from;
  if (!(length > 0)) return null;
  return { from, to, length };
}

interface FrameEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function frameEdges(frame: FrameFolderFrameLike): FrameEdge[] {
  const poly = absoluteFramePolygon(frame);
  const edges: FrameEdge[] = [];
  const n = Math.floor(poly.length / 2);
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    edges.push({
      x1: poly[i * 2]!,
      y1: poly[i * 2 + 1]!,
      x2: poly[j * 2]!,
      y2: poly[j * 2 + 1]!,
    });
  }
  return edges;
}

function tryGutterFromParallelEdges(
  edgeA: FrameEdge,
  edgeB: FrameEdge,
  frameAId: string,
  frameBId: string,
  maxGap: number,
  epsilon: number,
  minOverlap: number
): SharedGutterSegment | null {
  const adx = edgeA.x2 - edgeA.x1;
  const ady = edgeA.y2 - edgeA.y1;
  const bdx = edgeB.x2 - edgeB.x1;
  const bdy = edgeB.y2 - edgeB.y1;
  const alen = Math.hypot(adx, ady);
  const blen = Math.hypot(bdx, bdy);
  if (alen < minOverlap || blen < minOverlap) return null;
  // Parallel when |cross| of unit dirs is small.
  const cross = Math.abs(adx * bdy - ady * bdx) / (alen * blen);
  if (cross > 0.12) return null; // ~7°

  const dirX = adx / alen;
  const dirY = ady / alen;
  let nx = -dirY;
  let ny = dirX;
  const midAx = (edgeA.x1 + edgeA.x2) / 2;
  const midAy = (edgeA.y1 + edgeA.y2) / 2;
  const midBx = (edgeB.x1 + edgeB.x2) / 2;
  const midBy = (edgeB.y1 + edgeB.y2) / 2;
  let gap = (midBx - midAx) * nx + (midBy - midAy) * ny;
  let aId = frameAId;
  let bId = frameBId;
  if (gap < 0) {
    gap = -gap;
    nx = -nx;
    ny = -ny;
  }
  if (gap > maxGap + epsilon) return null;
  if (gap < -epsilon) return null;
  gap = Math.max(0, gap);

  // Overlap along edge direction.
  const proj = (x: number, y: number) => x * dirX + y * dirY;
  const a0 = proj(edgeA.x1, edgeA.y1);
  const a1 = proj(edgeA.x2, edgeA.y2);
  const b0 = proj(edgeB.x1, edgeB.y1);
  const b1 = proj(edgeB.x2, edgeB.y2);
  const overlap = rangeOverlap(
    Math.min(a0, a1),
    Math.max(a0, a1),
    Math.min(b0, b1),
    Math.max(b0, b1)
  );
  if (!overlap || overlap.length < minOverlap) return null;

  // Midline along the average normal position between the two edges.
  const midN =
    ((midAx * nx + midAy * ny) + (midBx * nx + midBy * ny)) / 2;
  const x1 = overlap.from * dirX + midN * nx;
  const y1 = overlap.from * dirY + midN * ny;
  const x2 = overlap.to * dirX + midN * nx;
  const y2 = overlap.to * dirY + midN * ny;

  const axisAligned =
    (Math.abs(nx) > 0.98 && Math.abs(ny) < 0.15) ||
    (Math.abs(ny) > 0.98 && Math.abs(nx) < 0.15);
  if (axisAligned) {
    if (Math.abs(nx) > Math.abs(ny)) {
      // Vertical gutter: normal points left -> right (+x)
      if (nx < 0) {
        const tmp = aId;
        aId = bId;
        bId = tmp;
      }
      const minY = Math.min(y1, y2);
      const maxY = Math.max(y1, y2);
      const posX = (x1 + x2) / 2;
      return {
        axis: "v",
        pos: posX,
        from: minY,
        to: maxY,
        x1: posX,
        y1: minY,
        x2: posX,
        y2: maxY,
        nx: 1,
        ny: 0,
        frameAId: aId,
        frameBId: bId,
        gap,
      };
    }
    // Horizontal gutter: normal points top -> bottom (+y)
    if (ny < 0) {
      const tmp = aId;
      aId = bId;
      bId = tmp;
    }
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const posY = (y1 + y2) / 2;
    return {
      axis: "h",
      pos: posY,
      from: minX,
      to: maxX,
      x1: minX,
      y1: posY,
      x2: maxX,
      y2: posY,
      nx: 0,
      ny: 1,
      frameAId: aId,
      frameBId: bId,
      gap,
    };
  }

  return {
    axis: "d",
    pos: midN,
    from: overlap.from,
    to: overlap.to,
    x1,
    y1,
    x2,
    y2,
    nx,
    ny,
    frameAId: aId,
    frameBId: bId,
    gap,
  };
}

/**
 * Detect frame pairs that share a near-touching edge with a gutter gap.
 * Supports axis-aligned AABB pairs and diagonal/poly cuts (FrameEl.points).
 */
export function planSharedGutterSegments(
  frames: readonly FrameFolderFrameLike[],
  options: {
    maxGapPx?: number;
    epsilonPx?: number;
    minOverlapPx?: number;
  } = {}
): readonly SharedGutterSegment[] {
  const maxGap = options.maxGapPx ?? FRAME_FOLDER_SHARED_GUTTER_MAX_GAP_PX;
  const epsilon = options.epsilonPx ?? FRAME_FOLDER_SHARED_GUTTER_EPSILON_PX;
  const minOverlap = options.minOverlapPx ?? FRAME_FOLDER_SHARED_GUTTER_MIN_OVERLAP_PX;
  if (frames.length < 2 || !(maxGap >= 0)) return Object.freeze([]);

  const valid = frames.filter(
    (frame) =>
      frame.id &&
      Number.isFinite(frame.x) &&
      Number.isFinite(frame.y) &&
      Number.isFinite(frame.width) &&
      Number.isFinite(frame.height) &&
      frame.width > 0 &&
      frame.height > 0
  );
  const segments: SharedGutterSegment[] = [];
  const seen = new Set<string>();

  const pushUnique = (segment: SharedGutterSegment) => {
    const key = `${segment.axis}:${segment.frameAId}:${segment.frameBId}`;
    const keySwap = `${segment.axis}:${segment.frameBId}:${segment.frameAId}`;
    if (seen.has(key) || seen.has(keySwap)) return;
    seen.add(key);
    segments.push(segment);
  };

  for (let i = 0; i < valid.length; i += 1) {
    const a = valid[i]!;
    for (let j = i + 1; j < valid.length; j += 1) {
      const b = valid[j]!;
      // Prefer poly edge pairing when either frame is non-rect (diagonal split).
      const edgesA = frameEdges(a);
      const edgesB = frameEdges(b);
      for (const edgeA of edgesA) {
        for (const edgeB of edgesB) {
          const found = tryGutterFromParallelEdges(
            edgeA,
            edgeB,
            a.id,
            b.id,
            maxGap,
            epsilon,
            minOverlap
          );
          if (found) pushUnique(found);
        }
      }
    }
  }

  return Object.freeze(segments);
}

