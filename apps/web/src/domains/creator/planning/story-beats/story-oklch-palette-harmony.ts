/**
 * 참조 PNG 픽셀 기반 지각 색공간 OKLab K-Means++(제로 힙 할당 루프) 3색 캐릭터 팔레트 추출기 및
 * 등장인물·배경 간 색채 겹침(Camouflage) 감사 & 황금각(137.5°) 보색 분리 솔버.
 */
import {
  resolveCharacterBibleSpec,
  updateCharacterBibleOnAsset,
} from "./story-beat-character-sheet-model";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";
import type {
  PlotrCharacterPalette,
  PlotrConsistencyAsset,
  PlotrDocumentState,
} from "./story-beat-types";

interface OklchComponents {
  readonly L: number;
  readonly C: number;
  readonly H: number;
  readonly a: number;
  readonly b: number;
}

function rgbBytesToOklab(rByte: number, gByte: number, bByte: number, out: Float64Array, off: number): void {
  const r = srgbByteToLinear(rByte);
  const g = srgbByteToLinear(gByte);
  const b = srgbByteToLinear(bByte);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[off] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[off + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[off + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

function formatOklabAsOklchToken(L: number, a: number, b: number): string {
  const safeL = Math.max(0.22, Math.min(0.9, L));
  const safeC = Math.max(0.03, Math.min(0.26, Math.hypot(a, b)));
  const rawHue = (Math.atan2(b, a) * 180) / Math.PI;
  const safeH = Math.round(((rawHue % 360) + 360) % 360);
  return `oklch(${safeL.toFixed(2)} ${safeC.toFixed(2)} ${safeH})`;
}

export function parseOklchTokenComponents(token: string): OklchComponents {
  const m = /oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/iu.exec(token);
  const L = m ? Math.max(0, Math.min(1, Number(m[1]))) : 0.62;
  const C = m ? Math.max(0, Math.min(0.35, Number(m[2]))) : 0.14;
  const H = m ? ((Number(m[3]) % 360) + 360) % 360 : 250;
  const rad = (H * Math.PI) / 180;
  return {
    L,
    C,
    H,
    a: C * Math.cos(rad),
    b: C * Math.sin(rad),
  };
}

/**
 * 참조 PNG DataURL의 유효 전경 픽셀(종이 여백·먹선·피부톤 제외)을 결정론적 OKLab K-Means(`k=3`, 8회 반복)로
 * 클러스터링해 인물 대표 3색(`hairOklch`, `eyeOklch`, `outfitOklch`)을 추출한다.
 */
export function extractCharacterPaletteFromPngDataUrl(
  pngDataUrl: string | undefined | null,
  labelPrefixKo = "참조 이미지 추출",
): PlotrCharacterPalette | null {
  const decoded = decodePngDataUrlToRgba(pngDataUrl);
  if (!decoded) return null;
  const { width, height, pixels } = decoded;
  const totalPixels = width * height;
  const stride = Math.max(1, Math.floor(totalPixels / 2048));
  const maxSamples = Math.ceil(totalPixels / stride);

  const sampleLab = new Float64Array(maxSamples * 3);
  const sampleYNorm = new Float64Array(maxSamples);
  const scratch = new Float64Array(3);
  let sampleCount = 0;

  for (let idx = 0; idx < totalPixels; idx += stride) {
    const p = idx * 4;
    if ((pixels[p + 3] ?? 0) < 96) continue;
    rgbBytesToOklab(pixels[p] ?? 0, pixels[p + 1] ?? 0, pixels[p + 2] ?? 0, scratch, 0);
    const L = scratch[0] ?? 0;
    const a = scratch[1] ?? 0;
    const b = scratch[2] ?? 0;
    const C = Math.hypot(a, b);
    // 종이 흰색 배경 및 먹선 검은색 제외
    if (L > 0.93 && C < 0.03) continue;
    if (L < 0.16 && C < 0.04) continue;
    // 전형적인 밝은 피부톤 대역 제외해 머리·눈·의상 고유색만 집중 포착
    const hueDeg = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    if (L >= 0.76 && L <= 0.91 && C >= 0.02 && C <= 0.07 && hueDeg >= 42 && hueDeg <= 86) {
      continue;
    }

    const base = sampleCount * 3;
    sampleLab[base] = L;
    sampleLab[base + 1] = a;
    sampleLab[base + 2] = b;
    sampleYNorm[sampleCount] = Math.floor(idx / width) / Math.max(1, height);
    sampleCount += 1;
  }

  if (sampleCount < 3) return null;

  // 결정론적 Farthest-First K-Means++ 중심 초기화 (k = 3)
  const centroids = new Float64Array(9);
  centroids[0] = sampleLab[0] ?? 0.5;
  centroids[1] = sampleLab[1] ?? 0;
  centroids[2] = sampleLab[2] ?? 0;

  for (let c = 1; c < 3; c += 1) {
    let bestIdx = 0;
    let bestDist2 = -1;
    for (let i = 0; i < sampleCount; i += 1) {
      const sL = sampleLab[i * 3] ?? 0;
      const sA = sampleLab[i * 3 + 1] ?? 0;
      const sB = sampleLab[i * 3 + 2] ?? 0;
      let minD2 = Infinity;
      for (let prev = 0; prev < c; prev += 1) {
        const dL = sL - (centroids[prev * 3] ?? 0);
        const dA = sA - (centroids[prev * 3 + 1] ?? 0);
        const dB = sB - (centroids[prev * 3 + 2] ?? 0);
        const d2 = dL * dL + 2.2 * (dA * dA + dB * dB);
        if (d2 < minD2) minD2 = d2;
      }
      if (minD2 > bestDist2) {
        bestDist2 = minD2;
        bestIdx = i;
      }
    }
    centroids[c * 3] = sampleLab[bestIdx * 3] ?? 0.5;
    centroids[c * 3 + 1] = sampleLab[bestIdx * 3 + 1] ?? 0;
    centroids[c * 3 + 2] = sampleLab[bestIdx * 3 + 2] ?? 0;
  }

  const sums = new Float64Array(9);
  const ySums = new Float64Array(3);
  const counts = new Int32Array(3);

  for (let iter = 0; iter < 8; iter += 1) {
    sums.fill(0);
    ySums.fill(0);
    counts.fill(0);

    for (let i = 0; i < sampleCount; i += 1) {
      const sL = sampleLab[i * 3] ?? 0;
      const sA = sampleLab[i * 3 + 1] ?? 0;
      const sB = sampleLab[i * 3 + 2] ?? 0;
      let bestK = 0;
      let bestD2 = Infinity;
      for (let k = 0; k < 3; k += 1) {
        const dL = sL - (centroids[k * 3] ?? 0);
        const dA = sA - (centroids[k * 3 + 1] ?? 0);
        const dB = sB - (centroids[k * 3 + 2] ?? 0);
        const d2 = dL * dL + 2.2 * (dA * dA + dB * dB);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestK = k;
        }
      }
      sums[bestK * 3] = (sums[bestK * 3] ?? 0) + sL;
      sums[bestK * 3 + 1] = (sums[bestK * 3 + 1] ?? 0) + sA;
      sums[bestK * 3 + 2] = (sums[bestK * 3 + 2] ?? 0) + sB;
      ySums[bestK] = (ySums[bestK] ?? 0) + (sampleYNorm[i] ?? 0.5);
      counts[bestK] = (counts[bestK] ?? 0) + 1;
    }

    for (let k = 0; k < 3; k += 1) {
      const cnt = counts[k] ?? 0;
      if (cnt > 0) {
        centroids[k * 3] = (sums[k * 3] ?? 0) / cnt;
        centroids[k * 3 + 1] = (sums[k * 3 + 1] ?? 0) / cnt;
        centroids[k * 3 + 2] = (sums[k * 3 + 2] ?? 0) / cnt;
      }
    }
  }

  // 세로 위치(상단=머리, 하단 넓은 면적=의상) 및 채도(고채도 소면적=눈동자/포인트)로 역할 배정
  const clusters = [0, 1, 2].map((k) => {
    const cnt = Math.max(1, counts[k] ?? 1);
    const L = centroids[k * 3] ?? 0.5;
    const a = centroids[k * 3 + 1] ?? 0;
    const b = centroids[k * 3 + 2] ?? 0;
    return {
      k,
      count: counts[k] ?? 0,
      meanY: (ySums[k] ?? 0.5) / cnt,
      chroma: Math.hypot(a, b),
      token: formatOklabAsOklchToken(L, a, b),
    };
  });

  const sortedByTop = [...clusters].sort((x, y) => x.meanY - y.meanY);
  const hairCluster = sortedByTop[0]!;
  const remaining = clusters.filter((c) => c.k !== hairCluster.k);
  const outfitCluster =
    remaining[0]!.count >= remaining[1]!.count ? remaining[0]! : remaining[1]!;
  const eyeCluster = remaining.find((c) => c.k !== outfitCluster.k) ?? outfitCluster;

  return Object.freeze({
    hairOklch: hairCluster.token,
    eyeOklch: eyeCluster.token,
    outfitOklch: outfitCluster.token,
    presetLabelKo: `${labelPrefixKo} 3색 팔레트`,
  });
}

export interface CastColorCollisionPair {
  readonly firstAssetId: string;
  readonly firstName: string;
  readonly secondAssetId: string;
  readonly secondName: string;
  readonly deltaE: number;
}

export interface CastColorSeparationReport {
  readonly collisionPairs: readonly CastColorCollisionPair[];
  readonly collisionCount: number;
  readonly minDeltaE: number;
}

function oklabDistance(c1: OklchComponents, c2: OklchComponents): number {
  return Math.hypot(c1.L - c2.L, c1.a - c2.a, c1.b - c2.b);
}

function primarySwatchForAsset(
  asset: PlotrConsistencyAsset,
  allAssets: readonly PlotrConsistencyAsset[],
  fallbackIndex: number,
): string {
  if (asset.category === "character") {
    return resolveCharacterBibleSpec(asset, allAssets, fallbackIndex).palette.outfitOklch;
  }
  return asset.swatchOklch;
}

/**
 * 등장인물 대표 의상색 및 주요 배경 스워치 사이의 지각 색차(`ΔE_OK`)를 전수 계산해
 * 375px 모바일에서 인물이 서로 섞이거나 배경에 묻히는 색채 충돌(`ΔE_OK < 0.12`)을 검출한다.
 */
export function auditCastColorSeparation(
  assets: readonly PlotrConsistencyAsset[],
): CastColorSeparationReport {
  const parsed: { readonly asset: PlotrConsistencyAsset; readonly comp: OklchComponents }[] = [];
  assets.forEach((asset, idx) => {
    if (asset.category !== "character" && asset.category !== "location") return;
    parsed.push({
      asset,
      comp: parseOklchTokenComponents(primarySwatchForAsset(asset, assets, idx)),
    });
  });

  if (parsed.length < 2) {
    return { collisionPairs: [], collisionCount: 0, minDeltaE: 1 };
  }

  const collisionPairs: CastColorCollisionPair[] = [];
  let minDeltaE = Infinity;
  for (let i = 0; i < parsed.length; i += 1) {
    for (let j = i + 1; j < parsed.length; j += 1) {
      const left = parsed[i]!;
      const right = parsed[j]!;
      const de = Number(oklabDistance(left.comp, right.comp).toFixed(4));
      if (de < minDeltaE) minDeltaE = de;
      if (de < 0.12) {
        collisionPairs.push({
          firstAssetId: left.asset.id,
          firstName: left.asset.name,
          secondAssetId: right.asset.id,
          secondName: right.asset.name,
          deltaE: de,
        });
      }
    }
  }

  return {
    collisionPairs,
    collisionCount: collisionPairs.length,
    minDeltaE: Number.isFinite(minDeltaE) ? minDeltaE : 1,
  };
}

const CHARACTER_L_TIERS = [0.42, 0.64, 0.8] as const;
const LOCATION_L_TIERS = [0.3, 0.46] as const;

/**
 * 주인공(첫 번째 인물)의 시그니처 색은 고정한 채, 겹치는 조연·상대역·배경 스워치를
 * OKLCH 황금각(`137.5°`) 및 명도 계층 분리로 재배치해 인물-배경 식별성을 극대화한다.
 */
export function harmonizeCastColorSeparation(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: CastColorSeparationReport;
  readonly afterReport: CastColorSeparationReport;
  readonly adjustedAssetCount: number;
} {
  const beforeReport = auditCastColorSeparation(doc.assets);
  if (beforeReport.collisionCount === 0) {
    return {
      nextDocument: doc,
      beforeReport,
      afterReport: beforeReport,
      adjustedAssetCount: 0,
    };
  }

  const lockedComps: OklchComponents[] = [];
  let workingAssets = [...doc.assets];
  let adjustedAssetCount = 0;

  for (let idx = 0; idx < workingAssets.length; idx += 1) {
    const asset = workingAssets[idx]!;
    if (asset.category !== "character" && asset.category !== "location") continue;
    const currentToken = primarySwatchForAsset(asset, workingAssets, idx);
    const currentComp = parseOklchTokenComponents(currentToken);

    const collides = lockedComps.some((prev) => oklabDistance(prev, currentComp) < 0.13);
    if (!collides) {
      lockedComps.push(currentComp);
      continue;
    }

    let bestToken = currentToken;
    let bestComp = currentComp;
    let bestMinDist = -1;
    const tiers = asset.category === "location" ? LOCATION_L_TIERS : CHARACTER_L_TIERS;

    for (let step = 1; step <= 12; step += 1) {
      const candH = Math.round((currentComp.H + step * 137.5) % 360);
      const candL = tiers[(idx + step) % tiers.length]!;
      const candC =
        asset.category === "location"
          ? Math.max(0.08, Math.min(0.16, currentComp.C || 0.11))
          : Math.max(0.15, Math.min(0.22, currentComp.C));
      const token = `oklch(${candL.toFixed(2)} ${candC.toFixed(2)} ${candH})`;
      const comp = parseOklchTokenComponents(token);
      let minDist = Infinity;
      for (const prev of lockedComps) {
        const d = oklabDistance(prev, comp);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestToken = token;
        bestComp = comp;
      }
    }

    lockedComps.push(bestComp);
    adjustedAssetCount += 1;

    if (asset.category === "character") {
      const prevSpec = resolveCharacterBibleSpec(asset, workingAssets, idx);
      const nextPalette: PlotrCharacterPalette = {
        hairOklch: prevSpec.palette.hairOklch,
        eyeOklch: prevSpec.palette.eyeOklch,
        outfitOklch: bestToken,
        presetLabelKo: `${asset.name} 보색 대비 팔레트`,
      };
      workingAssets = [...updateCharacterBibleOnAsset(workingAssets, asset.id, { palette: nextPalette })];
    } else {
      workingAssets[idx] = { ...asset, swatchOklch: bestToken };
    }
  }

  const nextDocument = adjustedAssetCount > 0 ? { ...doc, assets: workingAssets } : doc;
  const afterReport = auditCastColorSeparation(nextDocument.assets);
  return {
    nextDocument,
    beforeReport,
    afterReport,
    adjustedAssetCount,
  };
}
