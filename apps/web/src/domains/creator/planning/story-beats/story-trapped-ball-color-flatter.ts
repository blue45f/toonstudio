/**
 * Trapped-Ball 형태학적 선화 틈새 봉합(1~5px 열린 외곽선 누수 차단) · 연결 요소 영역 분할 ·
 * 캐릭터 바이블 팔레트 + 8밴드 Kubelka-Munk 분광 무드 글레이즈 기반 온디바이스 밑색 자동 플래팅(Flatting) 엔진.
 */
import { PLOTR_LIGHTING_MOOD_PRESETS, inferCutLightingMood } from "./story-beat-visual-cut-renderer";
import {
  buildSyntheticCutRgbaBuffer,
  storyCutLocalEditSource,
  type RawRgbaBuffer,
} from "./story-cut-canvas-edit-engine";
import type { RgbByte } from "./story-cut-pixel-kernels";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl, parseOklchToSrgbBytes } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { writeKubelkaMunkMixedRgbBytes } from "./story-spectral-and-spline-kernels";
import type {
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrDocumentState,
  StoryCutImage,
} from "./story-beat-types";

export interface TrappedBallFlattingPalette {
  readonly skyTopRgb: RgbByte;
  readonly skyBottomRgb: RgbByte;
  readonly groundRgb: RgbByte;
  readonly hairRgb: RgbByte;
  readonly skinRgb: RgbByte;
  readonly outfitRgb: RgbByte;
  readonly accentGlazeRgb: RgbByte;
}

export interface TrappedBallFlattingResult {
  readonly pixels: Uint8Array;
  readonly enclosedRegionCount: number;
  readonly exteriorPixelCount: number;
  readonly interiorPixelCount: number;
}

const INF_DIST_SQ = 1e9;

function retainCutHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

/** 이진 벽 마스크까지의 2D 정확 제곱 유클리드 거리장(`outDistSq`)을 O(W*H) 무할당 2패스로 계산한다. */
function computeExactSquaredDistanceField(
  wallMask: Uint8Array,
  w: number,
  h: number,
  outDistSq: Float32Array,
  scratch1D: Float32Array,
  vParabola: Int32Array,
  zBound: Float32Array,
): void {
  for (let x = 0; x < w; x += 1) {
    let lastWallY = -10_000;
    for (let y = 0; y < h; y += 1) {
      if ((wallMask[y * w + x] ?? 0) > 0) lastWallY = y;
      const dy = y - lastWallY;
      outDistSq[y * w + x] = lastWallY < 0 ? INF_DIST_SQ : dy * dy;
    }
    lastWallY = -10_000;
    for (let y = h - 1; y >= 0; y -= 1) {
      if ((wallMask[y * w + x] ?? 0) > 0) lastWallY = y;
      if (lastWallY >= 0) {
        const dy = lastWallY - y;
        const d2 = dy * dy;
        if (d2 < (outDistSq[y * w + x] ?? INF_DIST_SQ)) outDistSq[y * w + x] = d2;
      }
    }
  }

  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) scratch1D[x] = outDistSq[rowOff + x] ?? INF_DIST_SQ;

    let k = 0;
    vParabola[0] = 0;
    zBound[0] = -INF_DIST_SQ;
    zBound[1] = INF_DIST_SQ;

    for (let q = 1; q < w; q += 1) {
      const fq = scratch1D[q] ?? INF_DIST_SQ;
      let s = 0;
      while (k >= 0) {
        const vk = vParabola[k] ?? 0;
        const fvk = scratch1D[vk] ?? INF_DIST_SQ;
        s = (fq + q * q - (fvk + vk * vk)) / (2 * (q - vk));
        if (s > (zBound[k] ?? -INF_DIST_SQ)) break;
        k -= 1;
      }
      k += 1;
      vParabola[k] = q;
      zBound[k] = s;
      zBound[k + 1] = INF_DIST_SQ;
    }

    k = 0;
    for (let q = 0; q < w; q += 1) {
      while ((zBound[k + 1] ?? INF_DIST_SQ) < q) k += 1;
      const vk = vParabola[k] ?? 0;
      const dx = q - vk;
      outDistSq[rowOff + q] = dx * dx + (scratch1D[vk] ?? INF_DIST_SQ);
    }
  }
}

/**
 * 정준 Trapped-Ball 구 중심 자유 공간(`distSq > gapR^2`) 연결 요소 BFS + 워터셰드 경계 확장으로
 * 지름 `2 * gapRadiusPx` 미만의 모든 선화 틈새 누수를 차단하고 다중 밑색과 원본 먹선을 합성한다.
 */
export function applyTrappedBallLineArtFlattingRgba(
  source: KernelRgbaBuffer,
  palette: TrappedBallFlattingPalette,
  options?: { readonly gapRadiusPx?: number; readonly inkThreshold?: number },
): TrappedBallFlattingResult {
  const { width: w, height: h, pixels } = source;
  const total = w * h;
  const gapR = Math.max(1, Math.min(6, options?.gapRadiusPx ?? 2.6));
  const inkThresh = Math.max(36, Math.min(200, Math.round(options?.inkThreshold ?? 112)));

  const maxDim = Math.max(w, h) + 2;
  const inkWall = new Uint8Array(total);
  const distSq = new Float32Array(total);
  const scratch1D = new Float32Array(maxDim);
  const vParabola = new Int32Array(maxDim);
  const zBound = new Float32Array(maxDim + 1);
  const lumaBuf = new Float32Array(total);

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    const lum = (pixels[p] ?? 255) * 0.2126 + (pixels[p + 1] ?? 255) * 0.7152 + (pixels[p + 2] ?? 255) * 0.0722;
    lumaBuf[i] = lum;
    if ((pixels[p + 3] ?? 255) > 32 && lum <= inkThresh) inkWall[i] = 1;
  }

  // 반지름 gapR인 구(Ball)의 중심은 먹선과의 거리가 gapR 초과인 자유 공간만 이동하므로 지름 2*gapR 미만 틈새를 절대 통과하지 못함
  const rSq = gapR * gapR;
  computeExactSquaredDistanceField(inkWall, w, h, distSq, scratch1D, vParabola, zBound);

  // 0: 구 중심 자유 공간(미방문), -1: 먹선 또는 협곡 칼라(워터셰드 확장 대기), 1: 외부 배경, >=2: 내부 닫힌 셀
  const labels = new Int32Array(total);
  for (let i = 0; i < total; i += 1) {
    if ((inkWall[i] ?? 0) > 0 || (distSq[i] ?? 0) <= rSq) labels[i] = -1;
  }

  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;
  const pushExteriorSeed = (idx: number) => {
    if (labels[idx] === 0) {
      labels[idx] = 1;
      queue[qTail] = idx;
      qTail += 1;
    }
  };
  for (let x = 0; x < w; x += 1) {
    pushExteriorSeed(x);
    pushExteriorSeed((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y += 1) {
    pushExteriorSeed(y * w);
    pushExteriorSeed(y * w + (w - 1));
  }

  const floodBfs = (assignLabel: number) => {
    while (qHead < qTail) {
      const curr = queue[qHead] ?? 0;
      qHead += 1;
      const cx = curr % w;
      const cy = (curr - cx) / w;
      if (cx > 0 && labels[curr - 1] === 0) { labels[curr - 1] = assignLabel; queue[qTail] = curr - 1; qTail += 1; }
      if (cx + 1 < w && labels[curr + 1] === 0) { labels[curr + 1] = assignLabel; queue[qTail] = curr + 1; qTail += 1; }
      if (cy > 0 && labels[curr - w] === 0) { labels[curr - w] = assignLabel; queue[qTail] = curr - w; qTail += 1; }
      if (cy + 1 < h && labels[curr + w] === 0) { labels[curr + w] = assignLabel; queue[qTail] = curr + w; qTail += 1; }
    }
  };
  floodBfs(1);

  let nextRegionLabel = 2;
  const maxRegions = Math.min(4096, total + 4);
  for (let i = 0; i < total; i += 1) {
    if (labels[i] !== 0) continue;
    const lbl = nextRegionLabel < maxRegions ? nextRegionLabel : maxRegions - 1;
    if (nextRegionLabel < maxRegions) nextRegionLabel += 1;
    qHead = 0;
    qTail = 0;
    labels[i] = lbl;
    queue[qTail] = i;
    qTail += 1;
    floodBfs(lbl);
  }

  // 구 중심 코어들로부터 먹선 직전까지 다중 소스 워터셰드 BFS 확장(틈새 중앙에서 외/내부가 절반씩 맞닿아 누수 0건 보장)
  qHead = 0;
  qTail = 0;
  for (let i = 0; i < total; i += 1) {
    if ((labels[i] ?? 0) > 0) { queue[qTail] = i; qTail += 1; }
  }
  while (qHead < qTail) {
    const curr = queue[qHead] ?? 0;
    qHead += 1;
    const lbl = labels[curr] ?? 1;
    const cx = curr % w;
    const cy = (curr - cx) / w;
    if (cx > 0 && labels[curr - 1] === -1 && (inkWall[curr - 1] ?? 0) === 0) {
      labels[curr - 1] = lbl; queue[qTail] = curr - 1; qTail += 1;
    }
    if (cx + 1 < w && labels[curr + 1] === -1 && (inkWall[curr + 1] ?? 0) === 0) {
      labels[curr + 1] = lbl; queue[qTail] = curr + 1; qTail += 1;
    }
    if (cy > 0 && labels[curr - w] === -1 && (inkWall[curr - w] ?? 0) === 0) {
      labels[curr - w] = lbl; queue[qTail] = curr - w; qTail += 1;
    }
    if (cy + 1 < h && labels[curr + w] === -1 && (inkWall[curr + w] ?? 0) === 0) {
      labels[curr + w] = lbl; queue[qTail] = curr + w; qTail += 1;
    }
  }

  const regionSumY = new Float64Array(maxRegions);
  const regionArea = new Int32Array(maxRegions);
  let minInY = h;
  let maxInY = 0;
  for (let i = 0; i < total; i += 1) {
    const lbl = labels[i] ?? 0;
    if (lbl >= 2) {
      const py = Math.floor(i / w);
      regionSumY[lbl] = (regionSumY[lbl] ?? 0) + py;
      regionArea[lbl] = (regionArea[lbl] ?? 0) + 1;
      if (py < minInY) minInY = py;
      if (py > maxInY) maxInY = py;
    }
  }
  const inSpanY = Math.max(1, maxInY - minInY);

  const out = new Uint8Array(total * 4);
  const kmScratch = new Uint8Array(3);
  const horizonY = Math.round(h * 0.72);
  let exteriorPixelCount = 0;
  let interiorPixelCount = 0;

  for (let y = 0; y < h; y += 1) {
    const skyT = Math.min(1, y / Math.max(1, horizonY));
    const bgR = y >= horizonY ? palette.groundRgb.r : Math.round(palette.skyTopRgb.r + (palette.skyBottomRgb.r - palette.skyTopRgb.r) * skyT);
    const bgG = y >= horizonY ? palette.groundRgb.g : Math.round(palette.skyTopRgb.g + (palette.skyBottomRgb.g - palette.skyTopRgb.g) * skyT);
    const bgB = y >= horizonY ? palette.groundRgb.b : Math.round(palette.skyTopRgb.b + (palette.skyBottomRgb.b - palette.skyTopRgb.b) * skyT);

    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      const lum = lumaBuf[idx] ?? 255;

      if ((inkWall[idx] ?? 0) > 0) {
        const inkBlend = Math.max(0, Math.min(1, lum / Math.max(1, inkThresh))) * 0.35;
        out[p] = Math.round(20 * (1 - inkBlend) + (pixels[p] ?? 20) * inkBlend);
        out[p + 1] = Math.round(24 * (1 - inkBlend) + (pixels[p + 1] ?? 24) * inkBlend);
        out[p + 2] = Math.round(34 * (1 - inkBlend) + (pixels[p + 2] ?? 34) * inkBlend);
        out[p + 3] = 255;
        continue;
      }

      const lbl = labels[idx] ?? 1;
      if (lbl <= 1) {
        exteriorPixelCount += 1;
        out[p] = bgR;
        out[p + 1] = bgG;
        out[p + 2] = bgB;
        out[p + 3] = 255;
      } else {
        interiorPixelCount += 1;
        const area = Math.max(1, regionArea[lbl] ?? 1);
        const centroidRelY = ((regionSumY[lbl] ?? y) / area - minInY) / inSpanY;
        const localRelY = (y - minInY) / inSpanY;
        const bandPos = area > total * 0.08 ? localRelY : centroidRelY;
        const baseColor = bandPos < 0.24 ? palette.hairRgb : bandPos < 0.46 ? palette.skinRgb : palette.outfitRgb;

        writeKubelkaMunkMixedRgbBytes(baseColor, palette.accentGlazeRgb, 0.16, kmScratch, 0);
        out[p] = kmScratch[0] ?? baseColor.r;
        out[p + 1] = kmScratch[1] ?? baseColor.g;
        out[p + 2] = kmScratch[2] ?? baseColor.b;
        out[p + 3] = 255;
      }
    }
  }

  return {
    pixels: out,
    enclosedRegionCount: Math.max(0, nextRegionLabel - 2),
    exteriorPixelCount,
    interiorPixelCount,
  };
}

/** 선택 컷의 선화 틈새를 봉합해 배경 누수 없이 캐릭터 바이블 밑색을 자동 플래팅하고 기기에 저장한다. */
export function bakeCutTrappedBallFlattingOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  gapRadiusPx = 2.6,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;

  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지의 형식이나 크기는 로컬 편집에서 지원하지 않아요. 원본은 변경하지 않았어요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: true });

  const moodId = inferCutLightingMood(target, doc.helper.worldSettingNote, doc.helper.mood);
  const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const primaryChar: PlotrConsistencyAsset | undefined =
    doc.assets.find((a) => a.category === "character" && target.referencedAssetIds.includes(a.id)) ??
    doc.assets.find((a) => a.category === "character");

  const palette: TrappedBallFlattingPalette = {
    skyTopRgb: parseOklchToSrgbBytes(mood.skyTopOklch),
    skyBottomRgb: parseOklchToSrgbBytes(mood.skyBottomOklch),
    groundRgb: parseOklchToSrgbBytes(mood.groundOklch),
    hairRgb: parseOklchToSrgbBytes(primaryChar?.characterBible?.palette.hairOklch ?? "oklch(0.28 0.05 260)"),
    skinRgb: { r: 244, g: 222, b: 206 },
    outfitRgb: parseOklchToSrgbBytes(
      primaryChar?.characterBible?.palette.outfitOklch ?? primaryChar?.swatchOklch ?? mood.accentOklch,
    ),
    accentGlazeRgb: parseOklchToSrgbBytes(mood.rimLightOklch),
  };

  const flatted = applyTrappedBallLineArtFlattingRgba(source, palette, { gapRadiusPx });
  const dataUrl = encodeRgbaPixelsToPngDataUrl(source.width, source.height, flatted.pixels);

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: source.width,
    height: source.height,
    model: "local-trapped-ball-flatter",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[선화 틈새 봉합·밑색 자동 채색(r=${gapRadiusPx}px)] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      flattingGapRadius: gapRadiusPx,
    }),
  });
  const retained = retainCutHistory(target);

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? { ...c, generatedImage: rendered, renderReady: true, ...(retained ? { sourceImages: retained } : {}) }
        : c,
    ),
  };
}
