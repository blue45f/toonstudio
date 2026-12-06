/**
 * 64×32 결정론적 브러시 스트로크 지문 합성 및 RMSE 비교 순수 모듈.
 * 무거운 카탈로그 프리셋 모듈을 정적 import하지 않아 UI 미리보기/지연 경로에서 독립 재사용된다.
 */

import type {
  BrushMediaCategoryId,
  BrushOperationKind,
  BrushPhysicalFeatureVector,
} from "./brush-category-physical-strategies";

export const FINGERPRINT_WIDTH = 64;
export const FINGERPRINT_HEIGHT = 32;

export type BrushCatalogSourceId =
  | "global-master"
  | "csp-atelier"
  | "csp-executable"
  | "procreate-silica"
  | "magma-studio"
  | "universal-p5"
  | "universal-ibis-medibang";

export interface UnifiedBrushAuditRecord {
  readonly uid: string;
  readonly id: string;
  readonly sourceCatalog: BrushCatalogSourceId;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly rawCategory: string;
  readonly operation: BrushOperationKind;
  readonly aspectRatio: number;
  readonly spacingRatio: number;
  readonly scatter01: number;
  readonly taper01: number;
  readonly features: BrushPhysicalFeatureVector;
}

export interface BrushFingerprintMetrics {
  readonly meanCoverage: number;
  readonly toothContrast: number;
  readonly edgeSharpness: number;
  readonly edgeRoughness: number;
  readonly wetRimRatio: number;
  readonly activePixelRatio: number;
}

export interface BrushStrokeFingerprint64x32 {
  readonly uid: string;
  readonly width: number;
  readonly height: number;
  readonly pixels: Float32Array;
  readonly metrics: BrushFingerprintMetrics;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function paperToothAt(x: number, y: number): number {
  const macro =
    0.5 +
    0.26 * Math.sin(x * 0.52 + Math.cos(y * 0.44)) +
    0.24 * Math.cos(y * 0.68 - x * 0.27);
  return clamp01(macro * 0.58 + hash2d(Math.floor(x * 2), Math.floor(y * 2)) * 0.42);
}

function measureFingerprintPixels(
  pixels: Float32Array,
  width: number,
  height: number,
): BrushFingerprintMetrics {
  let activeCount = 0;
  let sum = 0;
  let sumSq = 0;
  let gradSum = 0;
  let gradCount = 0;
  let rimSum = 0;
  let rimCount = 0;
  let coreSum = 0;
  let coreCount = 0;
  let perimeterTransitions = 0;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const val = pixels[y * width + x];
      if (val > 0.03) {
        activeCount += 1;
        sum += val;
        sumSq += val * val;
      }
      const grad =
        Math.hypot(
          pixels[y * width + (x + 1)] - pixels[y * width + (x - 1)],
          pixels[(y + 1) * width + x] - pixels[(y - 1) * width + x],
        ) * 0.5;
      if (val > 0.08 && val < 0.82) {
        gradSum += grad;
        gradCount += 1;
        rimSum += val;
        rimCount += 1;
      } else if (val >= 0.4) {
        coreSum += val;
        coreCount += 1;
      }
      if ((pixels[y * width + (x - 1)] > 0.12) !== (pixels[y * width + (x + 1)] > 0.12)) {
        perimeterTransitions += 1;
      }
    }
  }

  const meanCoverage = activeCount > 0 ? sum / activeCount : 0;
  const variance = activeCount > 0 ? Math.max(0, sumSq / activeCount - meanCoverage * meanCoverage) : 0;
  const coreMean = coreCount > 0 ? coreSum / coreCount : meanCoverage;
  const rimMean = rimCount > 0 ? rimSum / rimCount : 0;
  return Object.freeze({
    meanCoverage,
    toothContrast: clamp01(Math.sqrt(variance) * 2.8),
    edgeSharpness: gradCount > 0 ? clamp01((gradSum / gradCount) * 2.4) : 0,
    edgeRoughness: activeCount > 0 ? clamp01(perimeterTransitions / Math.max(1, activeCount * 0.65)) : 0,
    wetRimRatio: coreMean > 0.02 ? rimMean / coreMean : 0,
    activePixelRatio: activeCount / (width * height),
  });
}

/** 64×32 결정론적 스트로크 지문(Float32Array 2048px)과 픽셀 기반 질감 지표를 합성한다. */
export function synthesizeBrushFingerprint64x32(
  record: UnifiedBrushAuditRecord,
): BrushStrokeFingerprint64x32 {
  const width = FINGERPRINT_WIDTH;
  const height = FINGERPRINT_HEIGHT;
  const pixels = new Float32Array(width * height);
  const f = record.features;
  const isErase = record.operation === "erase" || f.liftStrength >= 0.45;
  const isSmudge = !isErase && (record.operation === "smudge" || f.smudgePickup >= 0.65);

  const stepCount = Math.round(40 - clamp01(record.spacingRatio) * 22);
  const targetMax = isErase
    ? 0.45 + f.liftStrength * 0.45
    : isSmudge
      ? 0.22 + f.smudgePickup * 0.42
      : 0.28 + f.opacityCoverage * 0.68;

  for (let s = 0; s <= stepCount; s += 1) {
    const t = s / Math.max(1, stepCount);
    const jitterAngle = (hash2d(s * 1.7, 3.1) - 0.5) * record.scatter01 * 5.2;
    const cx = 5 + t * (width - 10);
    const cy = height * 0.5 + Math.sin(t * Math.PI * 2) * 5.4 + jitterAngle;
    const tangent = Math.atan2(Math.cos(t * Math.PI * 2) * 5.4 * Math.PI * 2, width - 10);
    const cosA = Math.cos(-tangent);
    const sinA = Math.sin(-tangent);

    const pressure = 0.22 + 0.78 * Math.sin(Math.PI * t);
    const taperFactor = 1 - record.taper01 * 0.68 * (1 - Math.sin(Math.PI * t));
    const rx = (3.4 + 3.6 * pressure) * Math.max(0.24, taperFactor);
    const ry = Math.max(1.1, rx * Math.max(0.24, record.aspectRatio));

    for (let y = Math.max(0, Math.floor(cy - rx - 2)); y <= Math.min(height - 1, Math.ceil(cy + rx + 2)); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - rx - 2)); x <= Math.min(width - 1, Math.ceil(cx + rx + 2)); x += 1) {
        const dx = x - cx;
        const dy = y - cy;
        const lx = dx * cosA - dy * sinA;
        const ly = dx * sinA + dy * cosA;
        const dist = Math.hypot(lx / rx, ly / ry);
        if (dist > 1.3) continue;

        const tooth = paperToothAt(x, y);
        const grit = hash2d(x + s * 0.17, y + s * 0.11);
        const effDist = dist + (grit - 0.5) * f.edgeRoughness * 0.52;
        if (effDist > 1.15) continue;

        const falloffPow = 0.55 + f.edgeSharpness * 4.8;
        let alpha =
          effDist <= 0.12 ? 1 : clamp01(1 - Math.pow(clamp01((effDist - 0.12) / 0.96), falloffPow));
        if (f.toothContrast > 0.04) {
          const threshold = (0.46 - pressure * 0.22) * f.toothContrast;
          const toothMask = clamp01((tooth - threshold) / Math.max(0.18, 1 - threshold));
          alpha *= 1 - f.toothContrast * 0.84 + f.toothContrast * 0.84 * toothMask;
        }
        if (f.bristleSpread > 0.14) {
          const stripe = 0.5 + 0.5 * Math.sin(ly * (2.6 + f.bristleSpread * 7.2) + grit * 0.5);
          alpha *= 1 - f.bristleSpread * 0.48 + f.bristleSpread * 0.48 * stripe;
        }
        if (f.wetBleed > 0.1 && dist > 0.52 && dist < 1.08) {
          const haloWave = Math.sin(((dist - 0.52) / 0.56) * Math.PI);
          alpha = clamp01(alpha * (1 + f.wetBleed * (0.85 + f.multiplyStacking * 0.38) * haloWave));
        }
        if (f.impastoHeight > 0.1) {
          alpha = clamp01(alpha + ((lx + ly) / Math.max(1, rx)) * 0.38 * f.impastoHeight * alpha);
        }
        if (isSmudge) {
          const streak = 0.72 + 0.28 * Math.sin(lx * 0.9 - s * 0.45);
          alpha = clamp01(alpha * streak * (0.78 + f.smudgePickup * 0.42));
        }

        const idx = y * width + x;
        if (isErase) {
          const base = pixels[idx] === 0 ? 0.55 : pixels[idx];
          pixels[idx] = clamp01(base - alpha * f.liftStrength * (0.3 + 0.7 * tooth) * 0.34);
        } else {
          const sampleVal = clamp01(alpha * targetMax);
          if (f.multiplyStacking >= 0.52) {
            pixels[idx] = clamp01(1 - (1 - pixels[idx]) * (1 - sampleVal * 0.28));
          } else {
            pixels[idx] = clamp01(Math.max(pixels[idx], sampleVal * 0.78) + sampleVal * 0.14 * (1 - pixels[idx]));
          }
        }
      }
    }
  }

  if (f.multiplyStacking >= 0.55 && !isErase && !isSmudge) {
    for (let x = 24; x < 40; x += 1) {
      for (let y = 10; y < 22; y += 1) {
        const idx = y * width + x;
        if (pixels[idx] > 0.04) {
          pixels[idx] = clamp01(1 - (1 - pixels[idx]) * (1 - f.multiplyStacking * 0.34));
        }
      }
    }
  }

  return Object.freeze({
    uid: record.uid,
    width,
    height,
    pixels,
    metrics: measureFingerprintPixels(pixels, width, height),
  });
}

/** 두 64×32 스트로크 지문 사이의 픽셀 RMSE 계산. */
export function computeFingerprintRmse(
  a: BrushStrokeFingerprint64x32,
  b: BrushStrokeFingerprint64x32,
): number {
  const len = Math.min(a.pixels.length, b.pixels.length);
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    const diff = a.pixels[i] - b.pixels[i];
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / len);
}

export interface VisualDedupeAuditClusterRecord {
  readonly clusterId: string;
  readonly resolution: "merged-canonical" | "differentiated-parameters";
  readonly canonicalBrushId: string;
  readonly canonicalLabelKo: string;
  readonly variantBrushIds: readonly string[];
  readonly baselineRmse: number;
  readonly mediaCategory: BrushMediaCategoryId;
  readonly noteKo: string;
}

/**
 * 카탈로그 마운트 시 O(N²) 전체 감사를 동기 실행하지 않도록 사전 정제된 16개 시각 중복 클러스터 정본 매핑.
 */
export const PRECOMPUTED_VISUAL_DEDUPE_CLUSTER_RECORDS: readonly VisualDedupeAuditClusterRecord[] = Object.freeze([
  {
    clusterId: "dup-cluster-01",
    resolution: "differentiated-parameters",
    canonicalBrushId: "g-pen-flex",
    canonicalLabelKo: "리얼 G펜 프로",
    variantBrushIds: ["gm-webtoon-real-gpen-pro", "gm-webtoon-felt-cartoon-liner", "paint-gouache", "gouache"],
    baselineRmse: 0.02198,
    mediaCategory: "gpen-ink",
    noteKo: "웹툰 펜선·펠트 라이너·과슈 경도 및 강모 분산 차별화",
  },
  {
    clusterId: "dup-cluster-02",
    resolution: "differentiated-parameters",
    canonicalBrushId: "ink-wash",
    canonicalLabelKo: "한지 먹 번짐 붓",
    variantBrushIds: ["gm-oriental-hanji-bleed-ink", "gm-dry-colored-pencil-shading"],
    baselineRmse: 0.02224,
    mediaCategory: "watercolor",
    noteKo: "한지 습식 모세관 번짐과 건식 색연필 지면 걸림 분리",
  },
  {
    clusterId: "dup-cluster-03",
    resolution: "merged-canonical",
    canonicalBrushId: "calligraphy-brush",
    canonicalLabelKo: "동양화 붓끝 평붓",
    variantBrushIds: ["gm-oriental-bold-flat-calligraphy", "procreate-shale-brush", "shale-brush"],
    baselineRmse: 0.02379,
    mediaCategory: "gpen-ink",
    noteKo: "교차 카탈로그 평붓·셰일 붓 정본 1종 통합 및 별칭 ID 유지",
  },
  {
    clusterId: "dup-cluster-04",
    resolution: "differentiated-parameters",
    canonicalBrushId: "blending-stump",
    canonicalLabelKo: "습식 수채 블렌더",
    variantBrushIds: ["gm-blend-wet-watercolor-blender", "procreate-touchup-noise"],
    baselineRmse: 0.02228,
    mediaCategory: "blending-stump",
    noteKo: "진행 방향 섬유 문지름과 에어브러시 분무 입자 분리",
  },
  {
    clusterId: "dup-cluster-05",
    resolution: "differentiated-parameters",
    canonicalBrushId: "oil-paint",
    canonicalLabelKo: "유화 임파스토",
    variantBrushIds: [
      "csp-oil-paint", "csp-dense-wc", "csp-palette-knife",
      "csp-flat-oil-blender", "csp-painterly-blender", "csp-fingertip-smudge",
    ],
    baselineRmse: 0.01706,
    mediaCategory: "oil-impasto",
    noteKo: "유화 돈모·진한 수채 번짐·나이프 각진 리지·블렌더 3종 물리 분리",
  },
  {
    clusterId: "dup-cluster-06",
    resolution: "merged-canonical",
    canonicalBrushId: "g-pen",
    canonicalLabelKo: "만화 G펜",
    variantBrushIds: ["csp-g-pen", "csp-mapping-pen", "csp-turnip-pen", "gm-webtoon-real-gpen-pro"],
    baselineRmse: 0.02409,
    mediaCategory: "gpen-ink",
    noteKo: "G펜·마루펜·순무펜 탄성/종횡비 및 정본 펜선 매핑",
  },
  {
    clusterId: "dup-cluster-07",
    resolution: "differentiated-parameters",
    canonicalBrushId: "charcoal-rough",
    canonicalLabelKo: "거친 목탄",
    variantBrushIds: ["csp-charcoal", "csp-wax-crayon", "csp-chalk"],
    baselineRmse: 0.01333,
    mediaCategory: "charcoal",
    noteKo: "목탄 섬유·밀랍 크레용 왁스 리지·분필 파우더 가루 분리",
  },
  {
    clusterId: "dup-cluster-08",
    resolution: "differentiated-parameters",
    canonicalBrushId: "pencil-grain",
    canonicalLabelKo: "리얼 연필",
    variantBrushIds: ["csp-real-pencil", "csp-dry-sumi"],
    baselineRmse: 0.0241,
    mediaCategory: "pencil",
    noteKo: "연필 지면 흑연 마찰과 갈필 묵붓 강모 갈라짐 분리",
  },
  {
    clusterId: "dup-cluster-09",
    resolution: "differentiated-parameters",
    canonicalBrushId: "pencil-6b",
    canonicalLabelKo: "6B 연필 · 금속 구아슈",
    variantBrushIds: ["procreate-6b-pencil", "procreate-hartz", "procreate-heavy-metal"],
    baselineRmse: 0.00591,
    mediaCategory: "pencil",
    noteKo: "6B 미세 흑연·하츠 거친 암반 목탄·금속성 반사 안료 분리",
  },
  {
    clusterId: "dup-cluster-10",
    resolution: "differentiated-parameters",
    canonicalBrushId: "airbrush-soft",
    canonicalLabelKo: "네뷸라·첨탑 효과",
    variantBrushIds: ["procreate-abstract-spires", "procreate-nebula"],
    baselineRmse: 0.02174,
    mediaCategory: "airbrush",
    noteKo: "성운 확산 산포도와 첨탑 선명도·불투명도 분리",
  },
  {
    clusterId: "dup-cluster-11",
    resolution: "merged-canonical",
    canonicalBrushId: "pixel-pen",
    canonicalLabelKo: "정밀 1px 도트 펜",
    variantBrushIds: ["dot-pen", "magma-pixel-crisp-1px", "g-pen", "mapping-pen", "ribbon-lace"],
    baselineRmse: 0.01544,
    mediaCategory: "gpen-ink",
    noteKo: "픽셀 도트 펜 1종 정본 통합 및 레이스 리본 장식 분리",
  },
  {
    clusterId: "dup-cluster-12",
    resolution: "differentiated-parameters",
    canonicalBrushId: "calligraphy-pen",
    canonicalLabelKo: "캘리그래피 평펜",
    variantBrushIds: ["brush-pen", "calligraphy-pen"],
    baselineRmse: 0.33251,
    mediaCategory: "gpen-ink",
    noteKo: "붓펜 강모 갈라짐과 캘리 평촉 기울기 비율 분리",
  },
  {
    clusterId: "dup-cluster-13",
    resolution: "differentiated-parameters",
    canonicalBrushId: "charcoal-rough",
    canonicalLabelKo: "거친 목탄 기울기",
    variantBrushIds: ["magma-rough", "magma-rougher", "magma-vine-charcoal-tilt"],
    baselineRmse: 0.02274,
    mediaCategory: "charcoal",
    noteKo: "틸트 목탄 요철 깊이와 파스텔 낱알 거칠기 분리",
  },
  {
    clusterId: "dup-cluster-14",
    resolution: "differentiated-parameters",
    canonicalBrushId: "pencil-hb",
    canonicalLabelKo: "연필 경도 계열(2B·HB·색연필)",
    variantBrushIds: ["2B", "HB", "cpencil"],
    baselineRmse: 0.01891,
    mediaCategory: "pencil",
    noteKo: "2B 농밀 흑연·HB 선명 제도심·색연필 왁스 입자 분리",
  },
  {
    clusterId: "dup-cluster-15",
    resolution: "differentiated-parameters",
    canonicalBrushId: "decor-ribbon-group",
    canonicalLabelKo: "리본 장식 4종",
    variantBrushIds: ["ribbon-sparkle-star", "ribbon-cloud-cluster", "ribbon-lace-frill", "ribbon-halftone-strip"],
    baselineRmse: 0.06793,
    mediaCategory: "airbrush",
    noteKo: "스탬프 노즐 주기·접선 정렬·에지 선명도 분리",
  },
  {
    clusterId: "dup-cluster-16",
    resolution: "differentiated-parameters",
    canonicalBrushId: "decor-foliage-group",
    canonicalLabelKo: "꽃잎·나뭇잎·집중선 체인",
    variantBrushIds: ["ribbon-petal-chain", "ribbon-leaf-foliage", "speed-line-flash"],
    baselineRmse: 0.03895,
    mediaCategory: "acrylic-gouache",
    noteKo: "리본 체인 간격 및 집중선 강모 이방성 분리",
  },
]);

