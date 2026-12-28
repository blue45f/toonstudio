/**
 * Per-(motif, seed) specialized custom tip field compiler for Studio brush packs.
 *
 * Precomputes all loop-invariant trigonometry, segment vectors, and pseudorandom hashes once per
 * tip rasterization and returns a compact monomorphic evaluator closure that V8 TurboFan inlines
 * directly into the 2×2 supersampled rasterizer loop while preserving 0-ULP IEEE-754 parity.
 */

export const STUDIO_BRUSH_PACK_CUSTOM_TIP_MOTIFS = [
  "square",
  "chisel",
  "line-block",
  "rake",
  "leaf",
  "leaf-cluster",
  "grass",
  "oval-stack",
  "checker",
  "hair",
  "stripe",
  "footstep",
  "heart",
  "cross-hatch",
  "halftone",
  "weave",
  "fold",
  "pine",
  "fan-bristle",
  "knife-edge",
  "salt-crystal",
  "bloom-ring",
  "ribbon-fold",
  "chain-link",
  "lace-scallop",
  "stitch-dash",
  "knit-loop",
  "metal-scratch",
  "smoke-wisp",
  "flame-tongue",
  "bokeh-ring",
  "flower-petal",
  "rock-shard",
  "brick",
  "curl",
  "sesame",
  "focus-ray",
] as const;

export type StudioBrushPackCustomTipMotif =
  (typeof STUDIO_BRUSH_PACK_CUSTOM_TIP_MOTIFS)[number];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothEdge(distance: number, inner: number, outer: number): number {
  if (distance <= inner) return 1;
  if (distance >= outer) return 0;
  const amount = (outer - distance) / Math.max(0.0001, outer - inner);
  return amount * amount * (3 - 2 * amount);
}

function hashUnit(x: number, y: number, seed: number): number {
  let hash = Math.imul((x | 0) ^ seed, 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16) ^ (y | 0), 0x45d9f3b);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 0xffff_ffff;
}

function fastHypot2(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 0;
  const s = dx * dx + dy * dy;
  return s > 1e-300 && s < 1e300 ? Math.sqrt(s) : Math.hypot(dx, dy);
}

function axisEllipseAlpha(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
): number {
  const localX = (x - centerX) / radiusX;
  const localY = (y - centerY) / radiusY;
  const rSq = localX * localX + localY * localY;
  if (rSq > 1.000001) return 0;
  return smoothEdge(Math.sqrt(rSq), 0.76, 1);
}

function pretrigEllipseAlpha(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  cosine: number,
  sine: number,
): number {
  const offsetX = x - centerX;
  const offsetY = y - centerY;
  const localX = (offsetX * cosine + offsetY * sine) / radiusX;
  const localY = (-offsetX * sine + offsetY * cosine) / radiusY;
  const rSq = localX * localX + localY * localY;
  if (rSq > 1.000001) return 0;
  return smoothEdge(Math.sqrt(rSq), 0.76, 1);
}

function segmentDistancePrecomputed(
  x: number,
  y: number,
  startX: number,
  startY: number,
  segX: number,
  segY: number,
  lenSq: number,
): number {
  const amount = lenSq > 0 ? clamp01(((x - startX) * segX + (y - startY) * segY) / lenSq) : 0;
  const dx = x - (startX + segX * amount);
  const dy = y - (startY + segY * amount);
  return Math.sqrt(dx * dx + dy * dy);
}

function segmentSmoothEdgePrecomputed(
  x: number,
  y: number,
  startX: number,
  startY: number,
  segX: number,
  segY: number,
  lenSq: number,
  inner: number,
  outer: number,
  outerSqSkip: number,
): number {
  const amount = lenSq > 0 ? clamp01(((x - startX) * segX + (y - startY) * segY) / lenSq) : 0;
  const dx = x - (startX + segX * amount);
  const dy = y - (startY + segY * amount);
  const dSq = dx * dx + dy * dy;
  if (dSq > outerSqSkip) return 0;
  return smoothEdge(Math.sqrt(dSq), inner, outer);
}

const COS_LEAF_L = Math.cos(-0.58), SIN_LEAF_L = Math.sin(-0.58);
const COS_LEAF_R = Math.cos(0.6), SIN_LEAF_R = Math.sin(0.6);
const COS_LEAF_T = Math.cos(0.04), SIN_LEAF_T = Math.sin(0.04);
const COS_OVAL_B = Math.cos(-0.2), SIN_OVAL_B = Math.sin(-0.2);
const COS_OVAL_M = Math.cos(0.12), SIN_OVAL_M = Math.sin(0.12);
const COS_OVAL_F = Math.cos(0.28), SIN_OVAL_F = Math.sin(0.28);
const COS_NEG_028 = Math.cos(-0.28), SIN_NEG_028 = Math.sin(-0.28);
const COS_CHAIN_0 = Math.cos(-0.48), SIN_CHAIN_0 = Math.sin(-0.48);
const COS_CHAIN_1 = Math.cos(0.48), SIN_CHAIN_1 = Math.sin(0.48);
const COS_BOKEH = Math.cos(-0.4), SIN_BOKEH = Math.sin(-0.4);
const COS_SHARD = Math.cos(0.45), SIN_SHARD = Math.sin(0.45);
const SHARD_SEG_AX = 0.62, SHARD_SEG_AY = 0.32, SHARD_LEN_A = SHARD_SEG_AX * SHARD_SEG_AX + SHARD_SEG_AY * SHARD_SEG_AY;
const SHARD_SEG_BX = 0.36, SHARD_SEG_BY = -0.58, SHARD_LEN_B = SHARD_SEG_BX * SHARD_SEG_BX + SHARD_SEG_BY * SHARD_SEG_BY;
const CURL_SEG_X = 0.88 - 0.72, CURL_SEG_Y = -0.72 - -0.2, CURL_LEN_SQ = CURL_SEG_X * CURL_SEG_X + CURL_SEG_Y * CURL_SEG_Y;

/** Compile one `(motif, variant)` pair into an inlineable zero-branch-switch field evaluator. */
export function compileStudioBrushPackCustomTipEvaluator(
  motif: StudioBrushPackCustomTipMotif,
  variant: number,
): (x: number, y: number) => number {
  const phase = (variant % 11) * 0.17;

  switch (motif) {
    case "square": {
      const skew = ((variant % 3) - 1) * 0.06;
      return (x, y) => smoothEdge(Math.max(Math.abs(x + y * skew), Math.abs(y)), 0.72, 0.9);
    }
    case "chisel": {
      const skew = 0.18 + (variant % 4) * 0.035;
      return (x, y) => smoothEdge(Math.max(Math.abs(x + y * skew) * 0.58, Math.abs(y) * 1.48), 0.72, 0.96);
    }
    case "rake": {
      const countMinusOne = 3 + (variant % 4);
      const outer = 0.18 + (variant % 2) * 0.025;
      return (x, y) => {
        const absY = Math.abs(y);
        if (absY >= 0.94) return 0;
        const position = ((x + 0.92) / 1.84) * countMinusOne;
        const line = smoothEdge(Math.abs(position - Math.round(position)), 0.07, outer);
        return line * smoothEdge(fastHypot2(x * 0.92, y), 0.78, 0.98);
      };
    }
    case "line-block":
      return (x, y) => {
        const absY = Math.abs(y);
        const thinLine = smoothEdge(Math.max(Math.abs(x + 0.26) / 0.7, absY / 0.075), 0.72, 1);
        const block = smoothEdge(Math.max(Math.abs(x - 0.45) / 0.28, absY / 0.52), 0.76, 1);
        return Math.max(thinLine, block);
      };
    case "leaf": {
      const bellyScale = 0.48 + (variant % 4) * 0.055, veinOuter = 0.045 + (variant % 2) * 0.012;
      let ry0 = Number.NaN, ry1 = Number.NaN, nextSlot = 0;
      const cachedBelly = new Float64Array(2), cachedInner = new Float64Array(2), cachedEdgeY = new Float64Array(2);
      return (x, y) => {
        const absY = Math.abs(y);
        if (absY >= 0.96) return 0;
        let slot = y === ry0 ? 0 : y === ry1 ? 1 : -1;
        if (slot < 0) {
          slot = nextSlot; nextSlot ^= 1;
          if (slot === 0) ry0 = y; else ry1 = y;
          const b = Math.pow(Math.max(0, 1 - absY / 0.96), 0.58) * bellyScale;
          cachedBelly[slot] = b; cachedInner[slot] = Math.max(0, b - 0.1); cachedEdgeY[slot] = smoothEdge(absY, 0.82, 0.98);
        }
        const absX = Math.abs(x);
        const body = smoothEdge(absX, cachedInner[slot]!, cachedBelly[slot]!);
        const vein = smoothEdge(absX, 0, veinOuter) * 0.35;
        return clamp01(Math.max(body, vein) * cachedEdgeY[slot]!);
      };
    }
    case "leaf-cluster":
      return (x, y) => {
        const left = pretrigEllipseAlpha(x, y, -0.28, 0.12, 0.28, 0.62, COS_LEAF_L, SIN_LEAF_L);
        const right = pretrigEllipseAlpha(x, y, 0.3, 0.08, 0.29, 0.65, COS_LEAF_R, SIN_LEAF_R);
        const top = pretrigEllipseAlpha(x, y, 0, -0.34, 0.25, 0.55, COS_LEAF_T, SIN_LEAF_T);
        const stem = smoothEdge(Math.abs(x + y * 0.08), 0.018, 0.055) * smoothEdge(Math.abs(y - 0.34), 0.45, 0.72);
        return clamp01(Math.max(left, right, top, stem));
      };
    case "grass": {
      const count = 3 + (variant % 3), step = 1.24 / Math.max(1, count - 1), bendMag = 0.14 + (variant % 5) * 0.018;
      const bases = new Float64Array(count), bends = new Float64Array(count), targets = new Float64Array(count * 2);
      for (let blade = 0; blade < count; blade += 1) {
        bases[blade] = -0.62 + blade * step; bends[blade] = (blade % 2 === 0 ? -1 : 1) * bendMag;
      }
      let ry0 = Number.NaN, ry1 = Number.NaN, nextSlot = 0;
      const rowMeta = new Float64Array(6);
      return (x, y) => {
        const absY = Math.abs(y);
        if (absY >= 1) return 0;
        let slot = y === ry0 ? 0 : y === ry1 ? 1 : -1;
        if (slot < 0) {
          slot = nextSlot; nextSlot ^= 1;
          if (slot === 0) ry0 = y; else ry1 = y;
          const progress = clamp01((1 - y) / 1.9), pSq = progress * progress, wave = Math.sin(progress * 4 + phase) * 0.025;
          const width = 0.055 * (1 - progress * 0.72) + 0.012, mOff = slot * 3, tOff = slot * count;
          rowMeta[mOff] = width; rowMeta[mOff + 1] = width * 0.35; rowMeta[mOff + 2] = smoothEdge(absY, 0.82, 1);
          for (let b = 0; b < count; b += 1) targets[tOff + b] = bases[b]! + bends[b]! * pSq + wave;
        }
        const mOff = slot * 3, width = rowMeta[mOff]!, inner = rowMeta[mOff + 1]!, tOff = slot * count;
        let alpha = 0;
        for (let b = 0; b < count; b += 1) {
          const a = smoothEdge(Math.abs(x - targets[tOff + b]!), inner, width);
          if (a > alpha) alpha = a;
        }
        return alpha * rowMeta[mOff + 2]!;
      };
    }
    case "checker": {
      const cells = 4 + (variant % 3);
      return (x, y) => {
        if (Math.max(Math.abs(x), Math.abs(y)) >= 0.94) return 0;
        const gx = ((x + 1) / 2) * cells, gy = ((y + 1) / 2) * cells;
        if ((Math.floor(gx) + Math.floor(gy) + variant) % 2 !== 0) return 0;
        return smoothEdge(Math.max(Math.abs((gx % 1) - 0.5), Math.abs((gy % 1) - 0.5)), 0.36, 0.48);
      };
    }
    case "hair": {
      const count = 5 + (variant % 4), step = 1.36 / Math.max(1, count - 1);
      const origins = new Float64Array(count), freqs = new Float64Array(count);
      const phases = new Float64Array(count), widths = new Float64Array(count), targets = new Float64Array(count * 2);
      for (let strand = 0; strand < count; strand += 1) {
        origins[strand] = -0.68 + strand * step; freqs[strand] = 2.2 + strand * 0.13;
        phases[strand] = phase + strand; widths[strand] = 0.018 + ((strand + variant) % 3) * 0.009;
      }
      let ry0 = Number.NaN, ry1 = Number.NaN, nextSlot = 0;
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq > 1.000001) return 0;
        let slot = y === ry0 ? 0 : y === ry1 ? 1 : -1;
        if (slot < 0) {
          slot = nextSlot; nextSlot ^= 1;
          if (slot === 0) ry0 = y; else ry1 = y;
          const tOff = slot * count;
          for (let s = 0; s < count; s += 1) targets[tOff + s] = origins[s]! + Math.sin(y * freqs[s]! + phases[s]!) * 0.055;
        }
        const tOff = slot * count;
        let alpha = 0;
        for (let strand = 0; strand < count; strand += 1) {
          const w = widths[strand]!, a = smoothEdge(Math.abs(x - targets[tOff + strand]!), w * 0.25, w);
          if (a > alpha) alpha = a;
        }
        return alpha * smoothEdge(Math.sqrt(rSq), 0.82, 1);
      };
    }
    case "stripe": {
      const count = 3 + (variant % 5), seed = variant + 71;
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq >= 1) return 0;
        const radius = Math.sqrt(rSq);
        const position = ((x + 0.9) / 1.8) * count;
        const stripeDistance = Math.abs(position - Math.round(position));
        const roughness = 0.82 + hashUnit(Math.round(x * 31), Math.round(y * 31), seed) * 0.18;
        return smoothEdge(stripeDistance, 0.08, 0.2) * smoothEdge(radius, 0.82, 1) * roughness;
      };
    }
    case "oval-stack":
      return (x, y) => {
        const back = pretrigEllipseAlpha(x, y, -0.28, 0.12, 0.48, 0.25, COS_OVAL_B, SIN_OVAL_B);
        const middle = pretrigEllipseAlpha(x, y, 0.04, -0.08, 0.58, 0.29, COS_OVAL_M, SIN_OVAL_M);
        const front = pretrigEllipseAlpha(x, y, 0.38, 0.14, 0.4, 0.22, COS_OVAL_F, SIN_OVAL_F);
        return clamp01(Math.max(back * 0.62, middle * 0.82, front));
      };
    case "cross-hatch": {
      const frequency = 3 + (variant % 3);
      const lineWidth = 0.045 + (variant % 4) * 0.008, innerWidth = lineWidth * 0.35;
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 0.98) return 0;
        const firstPosition = ((x + y + 2) * frequency) / 4;
        const secondPosition = ((x - y + 2) * frequency) / 4;
        const lines = Math.max(
          smoothEdge(Math.abs(firstPosition - Math.round(firstPosition)), innerWidth, lineWidth),
          smoothEdge(Math.abs(secondPosition - Math.round(secondPosition)), innerWidth, lineWidth),
        );
        return lines * smoothEdge(box, 0.82, 0.98);
      };
    }
    case "halftone": {
      const cells = 4 + (variant % 3);
      const dotRadius = 0.22 + (variant % 5) * 0.025, dotInner = dotRadius * 0.72;
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 0.98) return 0;
        const gridX = ((x + 1) / 2) * cells, gridY = ((y + 1) / 2) * cells;
        const localX = gridX - Math.floor(gridX) - 0.5, localY = gridY - Math.floor(gridY) - 0.5;
        return smoothEdge(Math.sqrt(localX * localX + localY * localY), dotInner, dotRadius) * smoothEdge(box, 0.84, 0.98);
      };
    }
    case "weave": {
      const frequency = 5 + (variant % 3);
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 0.98) return 0;
        const gridX = ((x + 1) / 2) * frequency, gridY = ((y + 1) / 2) * frequency;
        const column = Math.floor(gridX), row = Math.floor(gridY);
        const even = (column + row) % 2 === 0;
        const vertical = smoothEdge(Math.abs(gridX - column - 0.5), 0.08, 0.22) * (even ? 1 : 0.48);
        const horizontal = smoothEdge(Math.abs(gridY - row - 0.5), 0.08, 0.22) * (even ? 0.48 : 1);
        return Math.max(vertical, horizontal) * smoothEdge(box, 0.84, 0.98);
      };
    }
    case "fold": {
      const count = 3 + (variant % 4), step = 1.36 / Math.max(1, count - 1);
      const origins = new Float64Array(count), freqs = new Float64Array(count);
      const amps = new Float64Array(count), widths = new Float64Array(count), curves = new Float64Array(count * 2);
      for (let fold = 0; fold < count; fold += 1) {
        origins[fold] = -0.68 + fold * step; freqs[fold] = 1.4 + fold * 0.18;
        amps[fold] = 0.08 + fold * 0.012; widths[fold] = 0.035 + ((fold + variant) % 3) * 0.012;
      }
      let ry0 = Number.NaN, ry1 = Number.NaN, nextSlot = 0;
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 0.99) return 0;
        let slot = y === ry0 ? 0 : y === ry1 ? 1 : -1;
        if (slot < 0) {
          slot = nextSlot; nextSlot ^= 1;
          if (slot === 0) ry0 = y; else ry1 = y;
          const yPlus1 = y + 1, cOff = slot * count;
          for (let f = 0; f < count; f += 1) curves[cOff + f] = Math.sin(yPlus1 * freqs[f]! + phase) * amps[f]!;
        }
        const cOff = slot * count;
        let alpha = 0;
        for (let fold = 0; fold < count; fold += 1) {
          const w = widths[fold]!, a = smoothEdge(Math.abs(x - origins[fold]! - curves[cOff + fold]!), w * 0.35, w);
          if (a > alpha) alpha = a;
        }
        return alpha * smoothEdge(box, 0.84, 0.99);
      };
    }
    case "pine": {
      const count = 5 + (variant % 3), segCount = count * 2;
      const sx = new Float64Array(segCount), dx = new Float64Array(segCount);
      const dy = new Float64Array(segCount), lenSq = new Float64Array(segCount);
      const outerSqSkip = 0.038 * 0.038 * 1.0001;
      for (let needle = 0; needle < count; needle += 1) {
        const originX = -0.65 + needle * (1.3 / Math.max(1, count - 1));
        const length = 0.42 + ((needle + variant) % 3) * 0.08;
        const lean = 0.14 + (needle % 2) * 0.05;
        const segX = originX + lean - originX;
        const i0 = needle * 2, i1 = i0 + 1;
        sx[i0] = originX; dx[i0] = segX; dy[i0] = -length; lenSq[i0] = segX * segX + (-length) * (-length);
        sx[i1] = originX; dx[i1] = segX; dy[i1] = length; lenSq[i1] = segX * segX + length * length;
      }
      return (x, y) => {
        const absX = Math.abs(x), absY = Math.abs(y), box = Math.max(absX, absY);
        if (box >= 1) return 0;
        let alpha = smoothEdge(absY, 0.018, 0.055) * smoothEdge(absX, 0.72, 0.9);
        for (let i = 0; i < segCount; i += 1) {
          const a = segmentSmoothEdgePrecomputed(x, y, sx[i]!, 0, dx[i]!, dy[i]!, lenSq[i]!, 0.012, 0.038, outerSqSkip);
          if (a > alpha) alpha = a;
        }
        return alpha * smoothEdge(box, 0.86, 1);
      };
    }
    case "fan-bristle": {
      const count = 6 + (variant % 3);
      const dx = new Float64Array(count), dy = new Float64Array(count);
      const lenSq = new Float64Array(count), widths = new Float64Array(count), outerSq = new Float64Array(count);
      for (let bristle = 0; bristle < count; bristle += 1) {
        const amount = count === 1 ? 0.5 : bristle / (count - 1);
        const endX = -0.82 + amount * 1.64, endY = -0.7 + Math.abs(amount - 0.5) * 0.16;
        const sX = endX - 0, sY = endY - 0.72, w = 0.018 + ((bristle + variant) % 3) * 0.008;
        dx[bristle] = sX; dy[bristle] = sY; lenSq[bristle] = sX * sX + sY * sY;
        widths[bristle] = w; outerSq[bristle] = w * w * 1.0001;
      }
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq > 1.04 * 1.04 * 1.000001) return 0;
        let alpha = 0;
        for (let bristle = 0; bristle < count; bristle += 1) {
          const w = widths[bristle]!;
          const a = segmentSmoothEdgePrecomputed(x, y, 0, 0.72, dx[bristle]!, dy[bristle]!, lenSq[bristle]!, w * 0.28, w, outerSq[bristle]!);
          if (a > alpha) alpha = a;
        }
        const ferrule = axisEllipseAlpha(x, y, 0, 0.66, 0.28, 0.16);
        return clamp01(Math.max(alpha, ferrule * 0.7) * smoothEdge(Math.sqrt(rSq), 0.9, 1.04));
      };
    }
    case "knife-edge": {
      const angle = -0.24 + (variant % 4) * 0.025;
      const cosine = Math.cos(angle), sine = Math.sin(angle);
      return (x, y) => {
        const localX = x * cosine + y * sine, localY = -x * sine + y * cosine;
        const blade = smoothEdge(Math.max(Math.abs(localX + 0.05) / 0.88, Math.abs(localY) / 0.105), 0.72, 1);
        const loadedCorner = pretrigEllipseAlpha(localX, localY, 0.63, 0.08, 0.24, 0.18, COS_NEG_028, SIN_NEG_028);
        const scrapedGap = axisEllipseAlpha(localX, localY, -0.14, -0.015, 0.18, 0.055);
        return clamp01(Math.max(blade, loadedCorner * 0.92) * (1 - scrapedGap * 0.72));
      };
    }
    case "salt-crystal": {
      const crystalCount = 5 + (variant % 3);
      const cxArr = new Float64Array(crystalCount), cyArr = new Float64Array(crystalCount), armArr = new Float64Array(crystalCount);
      const hSx = new Float64Array(crystalCount), hDx = new Float64Array(crystalCount), hLen = new Float64Array(crystalCount);
      const vSy = new Float64Array(crystalCount), vDy = new Float64Array(crystalCount), vLen = new Float64Array(crystalCount);
      const dSx = new Float64Array(crystalCount), dSy = new Float64Array(crystalCount);
      const dDx = new Float64Array(crystalCount), dDy = new Float64Array(crystalCount), dLen = new Float64Array(crystalCount);
      for (let crystal = 0; crystal < crystalCount; crystal += 1) {
        const turn = crystal * 2.399_963 + phase;
        const orbit = crystal === 0 ? 0 : 0.26 + (crystal % 3) * 0.19;
        const cx = Math.cos(turn) * orbit, cy = Math.sin(turn) * orbit;
        const arm = 0.1 + (crystal % 2) * 0.035, armDiag = arm * 0.7;
        cxArr[crystal] = cx; cyArr[crystal] = cy; armArr[crystal] = arm + 0.041;
        const hx0 = cx - arm, hx1 = cx + arm, hSeg = hx1 - hx0;
        hSx[crystal] = hx0; hDx[crystal] = hSeg; hLen[crystal] = hSeg * hSeg;
        const vy0 = cy - arm, vy1 = cy + arm, vSeg = vy1 - vy0;
        vSy[crystal] = vy0; vDy[crystal] = vSeg; vLen[crystal] = vSeg * vSeg;
        const dx0 = cx - armDiag, dy0 = cy - armDiag, dx1 = cx + armDiag, dy1 = cy + armDiag;
        const dSegX = dx1 - dx0, dSegY = dy1 - dy0;
        dSx[crystal] = dx0; dSy[crystal] = dy0; dDx[crystal] = dSegX; dDy[crystal] = dSegY;
        dLen[crystal] = dSegX * dSegX + dSegY * dSegY;
      }
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq > 1.000001) return 0;
        let alpha = 0;
        for (let c = 0; c < crystalCount; c += 1) {
          const reach = armArr[c]!;
          if (Math.abs(x - cxArr[c]!) > reach || Math.abs(y - cyArr[c]!) > reach) continue;
          const h = segmentDistancePrecomputed(x, y, hSx[c]!, cyArr[c]!, hDx[c]!, 0, hLen[c]!);
          const v = segmentDistancePrecomputed(x, y, cxArr[c]!, vSy[c]!, 0, vDy[c]!, vLen[c]!);
          const d = segmentDistancePrecomputed(x, y, dSx[c]!, dSy[c]!, dDx[c]!, dDy[c]!, dLen[c]!);
          const a = smoothEdge(Math.min(h, v, d), 0.012, 0.04);
          if (a > alpha) alpha = a;
        }
        return alpha * smoothEdge(Math.sqrt(rSq), 0.84, 1);
      };
    }
    case "bloom-ring": {
      const lobes = 5 + (variant % 3), seed = variant + 0x3d;
      return (x, y) => {
        const radius = fastHypot2(x, y), angle = Math.atan2(y, x);
        const irregularRadius = 0.62 + Math.sin(angle * lobes + phase) * 0.08 + Math.sin(angle * 3 - phase) * 0.035;
        const ring = smoothEdge(Math.abs(radius - irregularRadius), 0.025, 0.11);
        const pigmentPool = smoothEdge(radius, 0.05, irregularRadius * 0.88) * 0.18;
        const brokenEdge = 0.72 + hashUnit(Math.round(x * 37), Math.round(y * 37), seed) * 0.28;
        return clamp01(Math.max(ring * brokenEdge, pigmentPool));
      };
    }
    case "ribbon-fold": {
      const freq = 2.2 + (variant % 3) * 0.18;
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 1) return 0;
        const wave = Math.sin((y + 1) * freq + phase) * 0.28;
        const band = smoothEdge(Math.abs(x - wave), 0.16, 0.28);
        const highlight = smoothEdge(Math.abs(x - wave + 0.09), 0.012, 0.045) * 0.42;
        const foldShadow = smoothEdge(Math.abs(x - wave - Math.sin(y * 5 + phase) * 0.035), 0.04, 0.09)
          * (0.42 + clamp01((y + 1) / 2) * 0.36);
        return clamp01(Math.max(band * (0.62 + foldShadow), highlight)) * smoothEdge(box, 0.86, 1);
      };
    }
    case "chain-link":
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq > 1.04 * 1.04 * 1.000001) return 0;
        const o0 = pretrigEllipseAlpha(x, y, -0.27, 0.18, 0.42, 0.25, COS_CHAIN_0, SIN_CHAIN_0);
        const i0 = pretrigEllipseAlpha(x, y, -0.27, 0.18, 0.26, 0.105, COS_CHAIN_0, SIN_CHAIN_0);
        const o1 = pretrigEllipseAlpha(x, y, 0.28, -0.18, 0.42, 0.25, COS_CHAIN_1, SIN_CHAIN_1);
        const i1 = pretrigEllipseAlpha(x, y, 0.28, -0.18, 0.26, 0.105, COS_CHAIN_1, SIN_CHAIN_1);
        return Math.max(o0 * (1 - i0 * 0.96), o1 * (1 - i1 * 0.96)) * smoothEdge(Math.sqrt(rSq), 0.86, 1.04);
      };
    case "lace-scallop":
      return (x, y) => {
        const absX = Math.abs(x), absY = Math.abs(y), box = Math.max(absX, absY);
        if (box >= 1) return 0;
        let alpha = smoothEdge(Math.abs(y + 0.34), 0.018, 0.05) * smoothEdge(absX, 0.82, 0.98);
        const dyRing = (y - 0.02) / 0.32;
        const lowerHalf = y >= -0.06 ? 1 : smoothEdge(Math.abs(y + 0.06), 0, 0.08);
        for (let scallop = 0; scallop < 4; scallop += 1) {
          const centerX = -0.66 + scallop * 0.44;
          const rxRing = (x - centerX) / 0.23;
          const ringRadius = Math.sqrt(rxRing * rxRing + dyRing * dyRing);
          const ringA = smoothEdge(Math.abs(ringRadius - 1), 0.03, 0.12) * lowerHalf;
          if (ringA > alpha) alpha = ringA;
          const dotA = axisEllipseAlpha(x, y, centerX, 0.48, 0.055, 0.055) * 0.86;
          if (dotA > alpha) alpha = dotA;
        }
        return alpha * smoothEdge(box, 0.88, 1);
      };
    case "stitch-dash": {
      const sx = new Float64Array(4), sy = new Float64Array(4), dx = new Float64Array(4), dy = new Float64Array(4);
      const lenSq = new Float64Array(4), dot0X = new Float64Array(4), dot1X = new Float64Array(4), dot1Y = new Float64Array(4);
      const outerSqSkip = 0.055 * 0.055 * 1.0001;
      for (let s = 0; s < 4; s += 1) {
        const cy = -0.72 + s * 0.48, off = s % 2 === 0 ? -0.08 : 0.08;
        const x0 = -0.52 + off, x1 = 0.52 + off, y1 = cy + 0.06;
        const segX = x1 - x0, segY = y1 - cy;
        sx[s] = x0; sy[s] = cy; dx[s] = segX; dy[s] = segY; lenSq[s] = segX * segX + segY * segY;
        dot0X[s] = -0.55 + off; dot1X[s] = 0.55 + off; dot1Y[s] = y1;
      }
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 1) return 0;
        let alpha = 0;
        for (let s = 0; s < 4; s += 1) {
          const a0 = segmentSmoothEdgePrecomputed(x, y, sx[s]!, sy[s]!, dx[s]!, dy[s]!, lenSq[s]!, 0.018, 0.055, outerSqSkip);
          if (a0 > alpha) alpha = a0;
          const a1 = axisEllipseAlpha(x, y, dot0X[s]!, sy[s]!, 0.06, 0.06);
          if (a1 > alpha) alpha = a1;
          const a2 = axisEllipseAlpha(x, y, dot1X[s]!, dot1Y[s]!, 0.06, 0.06);
          if (a2 > alpha) alpha = a2;
        }
        return alpha * smoothEdge(box, 0.88, 1);
      };
    }
    case "knit-loop": {
      const cxArr = new Float64Array(9), cyArr = new Float64Array(9);
      const lSx = new Float64Array(9), lSy = new Float64Array(9), lDx = new Float64Array(9), lDy = new Float64Array(9), lLen = new Float64Array(9);
      const rSx = new Float64Array(9), rDx = new Float64Array(9), rLen = new Float64Array(9);
      let idx = 0;
      for (let row = 0; row < 3; row += 1) {
        for (let column = 0; column < 3; column += 1) {
          const cx = -0.58 + column * 0.58 + (row % 2) * 0.08, cy = -0.58 + row * 0.58;
          const lx0 = cx - 0.2, rx0 = cx + 0.2, y0 = cy - 0.2, y1 = cy + 0.23;
          const ldX = cx - lx0, ldY = y1 - y0, rdX = cx - rx0;
          cxArr[idx] = cx; cyArr[idx] = cy;
          lSx[idx] = lx0; lSy[idx] = y0; lDx[idx] = ldX; lDy[idx] = ldY; lLen[idx] = ldX * ldX + ldY * ldY;
          rSx[idx] = rx0; rDx[idx] = rdX; rLen[idx] = rdX * rdX + ldY * ldY;
          idx += 1;
        }
      }
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 1) return 0;
        let alpha = 0;
        for (let i = 0; i < 9; i += 1) {
          const cy = cyArr[i]!;
          if (Math.abs(x - cxArr[i]!) > 0.256 || y < cy - 0.256 || y > cy + 0.286) continue;
          const left = segmentDistancePrecomputed(x, y, lSx[i]!, lSy[i]!, lDx[i]!, lDy[i]!, lLen[i]!);
          const right = segmentDistancePrecomputed(x, y, rSx[i]!, lSy[i]!, rDx[i]!, lDy[i]!, rLen[i]!);
          const a = smoothEdge(Math.min(left, right), 0.018, 0.055);
          if (a > alpha) alpha = a;
        }
        return alpha * smoothEdge(box, 0.87, 1);
      };
    }
    case "metal-scratch": {
      const count = 6 + (variant % 4);
      const sx = new Float64Array(count), sy = new Float64Array(count), dx = new Float64Array(count), dy = new Float64Array(count);
      const lenSq = new Float64Array(count), widths = new Float64Array(count), outerSq = new Float64Array(count);
      for (let s = 0; s < count; s += 1) {
        const cy = -0.72 + s * (1.44 / Math.max(1, count - 1));
        const startX = -0.78 + hashUnit(s, variant, 91) * 0.35;
        const length = 0.72 + hashUnit(s, variant, 193) * 0.82;
        const rise = ((s + variant) % 3 - 1) * 0.12;
        const endX = Math.min(0.88, startX + length), endY = cy + rise;
        const segX = endX - startX, segY = endY - cy, w = 0.014 + (s % 3) * 0.007;
        sx[s] = startX; sy[s] = cy; dx[s] = segX; dy[s] = segY; lenSq[s] = segX * segX + segY * segY;
        widths[s] = w; outerSq[s] = w * w * 1.0001;
      }
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 1) return 0;
        let alpha = 0;
        for (let s = 0; s < count; s += 1) {
          const w = widths[s]!;
          const a = segmentSmoothEdgePrecomputed(x, y, sx[s]!, sy[s]!, dx[s]!, dy[s]!, lenSq[s]!, w * 0.25, w, outerSq[s]!);
          if (a > alpha) alpha = a;
        }
        return alpha * smoothEdge(box, 0.86, 1);
      };
    }
    case "smoke-wisp":
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 1) return 0;
        const yPlus1 = y + 1, taper = (1 - clamp01(yPlus1 / 2)) * 0.04;
        let alpha = 0;
        for (let strand = 0; strand < 3; strand += 1) {
          const wave = (strand - 1) * 0.28 + Math.sin(yPlus1 * (2.3 + strand * 0.37) + phase + strand) * (0.16 + strand * 0.025);
          const width = 0.09 + strand * 0.035 + taper;
          const a = smoothEdge(Math.abs(x - wave), width * 0.28, width) * (0.52 + strand * 0.16);
          if (a > alpha) alpha = a;
        }
        const hxS = x * 0.84;
        const haze = smoothEdge(Math.sqrt(hxS * hxS + y * y), 0.35, 0.96) * 0.18;
        return clamp01(Math.max(alpha, haze) * smoothEdge(box, 0.88, 1));
      };
    case "flame-tongue":
      return (x, y) => {
        const normalizedY = clamp01((y + 0.92) / 1.84);
        const halfWidth = Math.max(0.04, Math.sin(normalizedY * Math.PI) * 0.52 * (1 - normalizedY * 0.48));
        const center = Math.sin(normalizedY * 5.2 + phase) * (0.05 + normalizedY * 0.14);
        const body = smoothEdge(Math.abs(x - center), halfWidth * 0.66, halfWidth);
        const inner = smoothEdge(fastHypot2((x + 0.08) / 0.22, (y - 0.3) / 0.5), 0.45, 1) * 0.36;
        const spark = pretrigEllipseAlpha(x, y, 0.56, -0.55, 0.055, 0.12, COS_NEG_028, SIN_NEG_028) * 0.82;
        return clamp01(Math.max(body * smoothEdge(Math.abs(y), 0.78, 0.98), inner, spark));
      };
    case "bokeh-ring":
      return (x, y) => {
        const radius = fastHypot2(x, y), irregularity = Math.sin(Math.atan2(y, x) * 6 + phase) * 0.015;
        const ring = smoothEdge(Math.abs(radius - 0.64 - irregularity), 0.035, 0.11);
        const highlight = pretrigEllipseAlpha(x, y, -0.3, -0.34, 0.11, 0.07, COS_BOKEH, SIN_BOKEH) * 0.7;
        return clamp01(Math.max(ring, highlight, smoothEdge(radius, 0, 0.54) * 0.1));
      };
    case "flower-petal": {
      const petalCount = 5 + (variant % 2);
      const cxArr = new Float64Array(petalCount), cyArr = new Float64Array(petalCount);
      const cosArr = new Float64Array(petalCount), sinArr = new Float64Array(petalCount);
      for (let petal = 0; petal < petalCount; petal += 1) {
        const turn = -Math.PI / 2 + petal * ((Math.PI * 2) / petalCount) + phase * 0.08;
        cxArr[petal] = Math.cos(turn) * 0.38;
        cyArr[petal] = Math.sin(turn) * 0.38;
        const ang = turn + Math.PI / 2;
        cosArr[petal] = Math.cos(ang);
        sinArr[petal] = Math.sin(ang);
      }
      return (x, y) => {
        let alpha = 0;
        for (let p = 0; p < petalCount; p += 1) {
          const a = pretrigEllipseAlpha(x, y, cxArr[p]!, cyArr[p]!, 0.2, 0.43, cosArr[p]!, sinArr[p]!);
          if (a > alpha) alpha = a;
        }
        return clamp01(Math.max(alpha * 0.86, smoothEdge(fastHypot2(x, y), 0.08, 0.2)));
      };
    }
    case "rock-shard":
      return (x, y) => {
        const outer = smoothEdge(
          Math.max(Math.abs(x + y * 0.22) / (0.72 - y * 0.08), Math.abs(y + x * 0.09) / (0.78 + x * 0.05)),
          0.72,
          0.98,
        );
        const cracks = Math.max(
          segmentSmoothEdgePrecomputed(x, y, -0.5, -0.2, SHARD_SEG_AX, SHARD_SEG_AY, SHARD_LEN_A, 0.012, 0.045, 0.045 * 0.045 * 1.0001),
          segmentSmoothEdgePrecomputed(x, y, 0.12, 0.12, SHARD_SEG_BX, SHARD_SEG_BY, SHARD_LEN_B, 0.012, 0.04, 0.04 * 0.04 * 1.0001),
        );
        const chip = pretrigEllipseAlpha(x, y, 0.54, 0.52, 0.17, 0.12, COS_SHARD, SIN_SHARD);
        return clamp01(Math.max(outer * (1 - cracks * 0.82), chip * 0.74));
      };
    case "brick": {
      const seed = variant + 0x51;
      return (x, y) => {
        const box = Math.max(Math.abs(x), Math.abs(y));
        if (box >= 1) return 0;
        const gridX = ((x + 1) / 2) * 3, gridY = ((y + 1) / 2) * 4;
        const row = Math.floor(gridY);
        const shiftedX = gridX + (row % 2 === 0 ? 0 : 0.5);
        const mortar = Math.max(
          smoothEdge(Math.abs(shiftedX - Math.round(shiftedX)), 0.025, 0.095),
          smoothEdge(Math.abs(gridY - Math.round(gridY)), 0.025, 0.095),
        );
        const faceNoise = 0.5 + hashUnit(Math.floor(shiftedX), row, seed) * 0.34;
        return clamp01(Math.max(mortar, faceNoise * 0.28)) * smoothEdge(box, 0.88, 1);
      };
    }
    case "curl": {
      const turns = 1.55 + (variant % 3) * 0.12, denom = Math.PI * 2 * turns;
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq >= 1) return 0;
        const radius = Math.sqrt(rSq);
        const polarAngle = Math.atan2(y, x);
        let alpha = 0;
        for (let turn = 0; turn < 3; turn += 1) {
          const targetRadius = 0.12 + ((polarAngle + turn * Math.PI * 2) / denom) * 0.76;
          if (targetRadius < 0 || targetRadius > 0.96) continue;
          const a = smoothEdge(Math.abs(radius - targetRadius), 0.018, 0.055);
          if (a > alpha) alpha = a;
        }
        const tail = segmentSmoothEdgePrecomputed(x, y, 0.72, -0.2, CURL_SEG_X, CURL_SEG_Y, CURL_LEN_SQ, 0.016, 0.05, 0.05 * 0.05 * 1.0001);
        return Math.max(alpha, tail) * smoothEdge(radius, 0.88, 1);
      };
    }
    case "sesame": {
      const seedCount = 7 + (variant % 4);
      const cxArr = new Float64Array(seedCount), cyArr = new Float64Array(seedCount);
      const rxArr = new Float64Array(seedCount), cosArr = new Float64Array(seedCount), sinArr = new Float64Array(seedCount);
      for (let i = 0; i < seedCount; i += 1) {
        const turn = i * 2.399_963 + phase, orbit = 0.18 + (i % 4) * 0.18, ang = turn + 0.4;
        cxArr[i] = Math.cos(turn) * orbit;
        cyArr[i] = Math.sin(turn) * orbit;
        rxArr[i] = 0.07 + (i % 2) * 0.012;
        cosArr[i] = Math.cos(ang);
        sinArr[i] = Math.sin(ang);
      }
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq > 1.000001) return 0;
        let alpha = 0;
        for (let i = 0; i < seedCount; i += 1) {
          const a = pretrigEllipseAlpha(x, y, cxArr[i]!, cyArr[i]!, rxArr[i]!, 0.16, cosArr[i]!, sinArr[i]!);
          if (a > alpha) alpha = a;
        }
        return alpha * smoothEdge(Math.sqrt(rSq), 0.88, 1);
      };
    }
    case "focus-ray": {
      const rayCount = 7 + (variant % 3);
      const sx = new Float64Array(rayCount), sy = new Float64Array(rayCount), dx = new Float64Array(rayCount), dy = new Float64Array(rayCount);
      const lenSq = new Float64Array(rayCount), widths = new Float64Array(rayCount), outerSq = new Float64Array(rayCount);
      for (let ray = 0; ray < rayCount; ray += 1) {
        const turn = -0.86 + ray * (1.72 / Math.max(1, rayCount - 1));
        const r0 = 0.18 + (ray % 3) * 0.07, cosT = Math.cos(turn), sinT = Math.sin(turn);
        const x0 = cosT * r0, y0 = sinT * r0, x1 = cosT * 0.94, y1 = sinT * 0.94;
        const segX = x1 - x0, segY = y1 - y0, w = 0.012 + (ray % 3) * 0.006;
        sx[ray] = x0; sy[ray] = y0; dx[ray] = segX; dy[ray] = segY; lenSq[ray] = segX * segX + segY * segY;
        widths[ray] = w; outerSq[ray] = w * w * 1.0001;
      }
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq > 1.000001) return 0;
        let alpha = 0;
        for (let ray = 0; ray < rayCount; ray += 1) {
          const w = widths[ray]!;
          const a = segmentSmoothEdgePrecomputed(x, y, sx[ray]!, sy[ray]!, dx[ray]!, dy[ray]!, lenSq[ray]!, w * 0.25, w, outerSq[ray]!);
          if (a > alpha) alpha = a;
        }
        return alpha * smoothEdge(Math.sqrt(rSq), 0.86, 1);
      };
    }
    case "footstep":
      return (x, y) => {
        let alpha = 0;
        for (let stepIdx = 0; stepIdx < 2; stepIdx += 1) {
          const centerX = stepIdx === 0 ? -0.3 : 0.3, centerY = stepIdx === 0 ? 0.3 : -0.3, mirror = stepIdx === 0 ? 1 : -1;
          const localX = (x - centerX) * mirror, localY = y - centerY;
          const soleA = smoothEdge(fastHypot2((localX + 0.04) / 0.2, (localY + 0.01) / 0.34), 0.7, 1);
          if (soleA > alpha) alpha = soleA;
          for (let toe = 0; toe < 4; toe += 1) {
            const off = Math.abs(toe - 1.5), toeX = -0.16 + toe * 0.1, toeY = -0.4 - off * 0.018, toeRadius = 0.055 - off * 0.006;
            const toeA = smoothEdge(fastHypot2(localX - toeX, localY - toeY), toeRadius * 0.48, toeRadius);
            if (toeA > alpha) alpha = toeA;
          }
        }
        return alpha;
      };
    case "heart":
      return (x, y) => {
        const rSq = x * x + y * y;
        if (rSq > 1.02 * 1.02 * 1.000001) return 0;
        const hx = x * 1.04, hy = -(y + 0.08) * 1.06;
        const hx2 = hx * hx, hy2 = hy * hy, heartT = hx2 + hy2 - 0.58;
        const implicit = heartT * heartT * heartT - hx2 * hy2 * hy;
        if (implicit > 0.04) return 0;
        return smoothEdge(implicit, -0.08, 0.04) * smoothEdge(Math.sqrt(rSq), 0.86, 1.02);
      };
  }
}
