/**
 * 배경 컷 카메라 투시(1/2/3점 · 수평선 · 앙각 · 화각) 온디바이스 추정기 및
 * `/studio/bg3d?refCamera=<uuid>` 단일 소비 핸드오프.
 *
 * - 순수 Sobel 그래디언트 + 지배 소실점/수평선 투표 기반이라 Three.js나 외부 서버 없이
 *   기기 안에서 즉시(수 ms) 동작하며 단위 테스트로 결정적 검증이 가능하다.
 * - `StudioBg3dViewPanel.tsx` 에서 정적 import 되어도 렌더러 역의존이나 동적 청크를 만들지 않는다.
 */

import type {
  StageCameraAngleId,
  StageCameraLensCategoryId,
  StageCameraOrbitDirId,
  StageCameraShotSizeId,
} from "../bg3d/studio-bg3d-camera-matrix";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

export type BackgroundPerspectiveKind = "one-point" | "two-point" | "three-point";

export interface BackgroundPerspectiveEstimate {
  readonly perspectiveKind: BackgroundPerspectiveKind;
  /** 이미지 상단(0)에서 하단(1) 기준 추정 수평선 비율. */
  readonly horizonYRatio: number;
  /** 카메라 앙각(도). 양수는 위에서 내려다보는 하이앵글, 음수는 아래에서 올려다보는 로우앵글. */
  readonly pitchDeg: number;
  readonly angleId: StageCameraAngleId;
  readonly fovDegrees: number;
  readonly lensId: StageCameraLensCategoryId;
  /** 0~1 추정 신뢰도. 직선 단서가 부족하면 낮게 내려간다. */
  readonly confidence: number;
}

export const BG3D_REF_CAMERA_QUERY = "refCamera";
export const BG3D_REF_CAMERA_TTL_MS = 5 * 60 * 1_000;

const BG3D_REF_CAMERA_STORAGE_PREFIX = "toonstudio:reverse-kit:bg3d-camera:";
const UUID_PATTERN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;

const VALID_PERSPECTIVE_KINDS = new Set<BackgroundPerspectiveKind>([
  "one-point",
  "two-point",
  "three-point",
]);
const VALID_ANGLE_IDS = new Set<StageCameraAngleId>([
  "birds-eye",
  "high",
  "eye-level",
  "low",
  "worms-eye",
]);
const VALID_LENS_IDS = new Set<StageCameraLensCategoryId>(["telephoto", "standard", "wide"]);
const VALID_SHOT_IDS = new Set<StageCameraShotSizeId>([
  "extreme-closeup",
  "closeup",
  "bust",
  "waist",
  "knee",
  "full",
  "long",
]);
const VALID_ORBIT_IDS = new Set<StageCameraOrbitDirId>([
  "front",
  "front-left",
  "left",
  "back-left",
  "back",
  "back-right",
  "right",
  "front-right",
]);

export interface Bg3dCameraHandoffPayload {
  readonly schema: "toonstudio.bg3d-ref-camera";
  readonly version: 1;
  readonly id: string;
  readonly labelKo: string;
  readonly estimate: BackgroundPerspectiveEstimate;
  readonly shotId: StageCameraShotSizeId;
  readonly orbitId: StageCameraOrbitDirId;
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface StageBg3dCameraHandoffInput {
  readonly labelKo?: string;
  readonly estimate: BackgroundPerspectiveEstimate;
  readonly shotId?: StageCameraShotSizeId;
  readonly orbitId?: StageCameraOrbitDirId;
  readonly projectId?: string | null;
  readonly now?: () => number;
  readonly generateId?: () => string;
}

interface EdgeSample {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly mag: number;
  /** 수평선 기준 예각(라디안, 0..PI/2). */
  readonly slopeAbsRad: number;
}

interface IntersectionVote {
  readonly vx: number;
  readonly vy: number;
  readonly weight: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolveCameraAngleIdFromPitch(pitchDeg: number): StageCameraAngleId {
  if (pitchDeg >= 42) return "birds-eye";
  if (pitchDeg >= 14) return "high";
  if (pitchDeg <= -36) return "worms-eye";
  if (pitchDeg <= -12) return "low";
  return "eye-level";
}

export function resolveCameraLensIdFromFov(fovDegrees: number): StageCameraLensCategoryId {
  if (fovDegrees >= 54) return "wide";
  if (fovDegrees <= 30) return "telephoto";
  return "standard";
}

function fallbackNeutralEstimate(confidence = 0.08): BackgroundPerspectiveEstimate {
  return Object.freeze({
    perspectiveKind: "one-point",
    horizonYRatio: 0.5,
    pitchDeg: 0,
    angleId: "eye-level",
    fovDegrees: 40,
    lensId: "standard",
    confidence: roundTo(clamp(confidence, 0, 1), 3),
  });
}

function downsampleToGrayscale(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  maxSide: number,
): { readonly w: number; readonly h: number; readonly gray: Float32Array } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.max(4, Math.round(width * scale));
  const h = Math.max(4, Math.round(height * scale));
  const gray = new Float32Array(w * h);
  const stepX = width / w;
  const stepY = height / h;
  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * stepY));
    const rowOffset = sy * width;
    for (let x = 0; x < w; x += 1) {
      const sx = Math.min(width - 1, Math.floor((x + 0.5) * stepX));
      const idx = (rowOffset + sx) * 4;
      const r = rgba[idx] ?? 0;
      const g = rgba[idx + 1] ?? 0;
      const b = rgba[idx + 2] ?? 0;
      gray[y * w + x] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }
  return { w, h, gray };
}

/**
 * 배경 RGBA 래스터에서 Sobel 엣지 방향과 소실점 투표를 통해 카메라 투시와 화각을 추정한다.
 */
export function estimateBackgroundCameraPerspective(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): BackgroundPerspectiveEstimate {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 8 || height < 8) {
    return fallbackNeutralEstimate(0);
  }
  if (rgba.length < width * height * 4) {
    return fallbackNeutralEstimate(0);
  }

  const { w, h, gray: rawGray } = downsampleToGrayscale(rgba, width, height, 180);
  // 5-탭 이항(Gaussian 근사) 평활화로 계단형 픽셀 선분에서도 연속적인 Sobel 접선 각도를 복원한다.
  const tmpGray = new Float32Array(w * h);
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const xm2 = rawGray[row + Math.max(0, x - 2)]!;
      const xm1 = rawGray[row + Math.max(0, x - 1)]!;
      const x0 = rawGray[row + x]!;
      const xp1 = rawGray[row + Math.min(w - 1, x + 1)]!;
      const xp2 = rawGray[row + Math.min(w - 1, x + 2)]!;
      tmpGray[row + x] = (xm2 + 4 * xm1 + 6 * x0 + 4 * xp1 + xp2) / 16;
    }
  }
  for (let y = 0; y < h; y += 1) {
    const ym2 = Math.max(0, y - 2) * w;
    const ym1 = Math.max(0, y - 1) * w;
    const y0 = y * w;
    const yp1 = Math.min(h - 1, y + 1) * w;
    const yp2 = Math.min(h - 1, y + 2) * w;
    for (let x = 0; x < w; x += 1) {
      gray[y0 + x] = (tmpGray[ym2 + x]! + 4 * tmpGray[ym1 + x]! + 6 * tmpGray[y0 + x]! + 4 * tmpGray[yp1 + x]! + tmpGray[yp2 + x]!) / 16;
    }
  }

  const magGrid = new Float32Array(w * h);
  const gxGrid = new Float32Array(w * h);
  const gyGrid = new Float32Array(w * h);

  let magSum = 0;
  let magCount = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const tl = gray[i - w - 1]!;
      const tc = gray[i - w]!;
      const tr = gray[i - w + 1]!;
      const ml = gray[i - 1]!;
      const mr = gray[i + 1]!;
      const bl = gray[i + w - 1]!;
      const bc = gray[i + w]!;
      const br = gray[i + w + 1]!;
      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.hypot(gx, gy);
      gxGrid[i] = gx;
      gyGrid[i] = gy;
      magGrid[i] = mag;
      magSum += mag;
      magCount += 1;
    }
  }

  const meanMag = magCount > 0 ? magSum / magCount : 0;
  const edgeThreshold = Math.max(24, meanMag * 1.6);

  const diagonals: EdgeSample[] = [];
  let leftVertDxSum = 0;
  let leftVertDySum = 0;
  let leftVertWeight = 0;
  let rightVertDxSum = 0;
  let rightVertDySum = 0;
  let rightVertWeight = 0;
  let verticalCount = 0;

  for (let y = 2; y < h - 2; y += 1) {
    for (let x = 2; x < w - 2; x += 1) {
      const i = y * w + x;
      const mag = magGrid[i]!;
      if (mag < edgeThreshold) continue;
      // 비최대 억제 근사: 인접 4방향 중 가장 강한 능선만 취해 노이즈를 줄인다.
      if (
        mag < magGrid[i - 1]! && mag < magGrid[i + 1]!
        && mag < magGrid[i - w]! && mag < magGrid[i + w]!
      ) {
        continue;
      }
      const gx = gxGrid[i]!;
      const gy = gyGrid[i]!;
      // 엣지 접선 방향 = 그래디언트에 수직 (-gy, gx), 위쪽 방향(dy < 0)으로 정렬.
      let dx = -gy / mag;
      let dy = gx / mag;
      if (dy > 0) {
        dx = -dx;
        dy = -dy;
      }
      const angleFromVertical = Math.atan2(dx, -dy); // -PI/2..PI/2, 0 = 수직선
      const absFromVertDeg = Math.abs((angleFromVertical * 180) / Math.PI);
      const slopeAbsRad = Math.atan2(Math.abs(dy), Math.abs(dx)); // 0=수평, PI/2=수직
      const slopeDeg = (slopeAbsRad * 180) / Math.PI;

      // 근사 수직선 (수직 ±24° 이내): 방향 벡터 합산으로 계단 오차 없이 기울기 복원
      if (absFromVertDeg <= 24) {
        verticalCount += 1;
        if (x < w * 0.45) {
          leftVertDxSum += dx * mag;
          leftVertDySum += dy * mag;
          leftVertWeight += mag;
        } else if (x > w * 0.55) {
          rightVertDxSum += dx * mag;
          rightVertDySum += dy * mag;
          rightVertWeight += mag;
        }
      } else if (slopeDeg >= 7 && slopeDeg <= 66) {
        // 투시 사선(수평 7° 이상, 수직 근사 구간과 완전히 분리)
        diagonals.push({ x, y, dx, dy, mag, slopeAbsRad });
      }
    }
  }

  if (diagonals.length < 8) {
    return fallbackNeutralEstimate(diagonals.length / 40);
  }

  // 결정적 균등 샘플링(최대 160개 사선 픽셀 -> 최대 ~12,720 쌍, < 3ms)
  const maxSamples = 160;
  const sampled: EdgeSample[] = [];
  if (diagonals.length <= maxSamples) {
    sampled.push(...diagonals);
  } else {
    const stride = diagonals.length / maxSamples;
    for (let k = 0; k < maxSamples; k += 1) {
      sampled.push(diagonals[Math.floor(k * stride)]!);
    }
  }

  const votes: IntersectionVote[] = [];
  const yBinCount = 36;
  const yMin = -0.35 * h;
  const yMax = 1.35 * h;
  const yHist = new Float64Array(yBinCount);

  for (let i = 0; i < sampled.length; i += 1) {
    const a = sampled[i]!;
    for (let j = i + 1; j < sampled.length; j += 1) {
      const b = sampled[j]!;
      const det = a.dx * b.dy - a.dy * b.dx;
      // 평행선 근사 제외 (각도 차이 >= ~14°)
      if (Math.abs(det) < 0.24) continue;
      const rx = b.x - a.x;
      const ry = b.y - a.y;
      const t = (rx * b.dy - ry * b.dx) / det;
      const vx = a.x + t * a.dx;
      const vy = a.y + t * a.dy;
      if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
      if (Math.abs(vx - w * 0.5) > w * 4.5 || vy < yMin || vy > yMax) continue;
      const weight = Math.sqrt(a.mag * b.mag) * Math.min(1, Math.abs(det) * 1.4);
      votes.push({ vx, vy, weight });
      const bin = clamp(Math.floor(((vy - yMin) / (yMax - yMin)) * yBinCount), 0, yBinCount - 1);
      yHist[bin] = (yHist[bin] ?? 0) + weight;
    }
  }

  if (votes.length < 6) {
    return fallbackNeutralEstimate(0.15);
  }

  // 3-bin 이동합으로 가장 뚜렷한 수평선 밴드를 찾는다.
  let bestBin = Math.floor(yBinCount / 2);
  let bestBinWeight = -1;
  let totalYWeight = 0;
  for (let b = 0; b < yBinCount; b += 1) {
    totalYWeight += yHist[b]!;
    const smooth = (yHist[b - 1] ?? 0) * 0.6 + yHist[b]! + (yHist[b + 1] ?? 0) * 0.6;
    if (smooth > bestBinWeight) {
      bestBinWeight = smooth;
      bestBin = b;
    }
  }

  const roughHorizonY = yMin + ((bestBin + 0.5) / yBinCount) * (yMax - yMin);
  const bandHalf = h * 0.16;
  let horizonYNum = 0;
  let horizonWeight = 0;
  const horizonVotes: IntersectionVote[] = [];
  for (const vote of votes) {
    if (Math.abs(vote.vy - roughHorizonY) <= bandHalf) {
      horizonYNum += vote.vy * vote.weight;
      horizonWeight += vote.weight;
      horizonVotes.push(vote);
    }
  }

  const refinedHorizonY = horizonWeight > 0 ? horizonYNum / horizonWeight : roughHorizonY;
  const horizonYRatio = roundTo(clamp(refinedHorizonY / h, 0.06, 0.94), 3);

  // 수평선 위의 X 분포로 1점 vs 2점 투시를 분류한다.
  let leftXSum = 0;
  let leftXWeight = 0;
  let centerXWeight = 0;
  let rightXSum = 0;
  let rightXWeight = 0;
  for (const vote of horizonVotes) {
    const nx = vote.vx / w;
    if (nx < 0.25) {
      leftXSum += nx * vote.weight;
      leftXWeight += vote.weight;
    } else if (nx > 0.75) {
      rightXSum += nx * vote.weight;
      rightXWeight += vote.weight;
    } else {
      centerXWeight += vote.weight;
    }
  }

  const totalHorizonXWeight = Math.max(1e-6, leftXWeight + centerXWeight + rightXWeight);
  const centerShare = centerXWeight / totalHorizonXWeight;
  const leftShare = leftXWeight / totalHorizonXWeight;
  const rightShare = rightXWeight / totalHorizonXWeight;

  // 3점 투시 감지: 좌측 수직선과 우측 수직선이 서로 반대 방향으로 뚜렷하게 기울어 수렴하는지 확인한다.
  const leftVertDeg = leftVertWeight > 0 ? (Math.atan2(leftVertDxSum, -leftVertDySum) * 180) / Math.PI : 0;
  const rightVertDeg = rightVertWeight > 0 ? (Math.atan2(rightVertDxSum, -rightVertDySum) * 180) / Math.PI : 0;
  const oppositeVerticalTilt = leftVertDeg * rightVertDeg < 0
    && Math.abs(leftVertDeg) >= 2.4
    && Math.abs(rightVertDeg) >= 2.4;
  const verticalConvergenceDeg = Math.abs(leftVertDeg - rightVertDeg);
  // 3점 투시 수직 수렴 방향은 수평선 위치와 물리적으로 모순되지 않아야 한다(위 수렴=로우앵글, 아래 수렴=하이앵글).
  const tiltDirection = leftVertDeg > 0 && rightVertDeg < 0 ? -1 : 1;
  const horizonPitchSign = horizonYRatio < 0.38 ? 1 : horizonYRatio > 0.62 ? -1 : 0;
  const tiltConsistentWithHorizon = horizonPitchSign === 0 || tiltDirection === horizonPitchSign;
  const hasStrongThreePoint = verticalCount >= 18
    && leftVertWeight > 0
    && rightVertWeight > 0
    && oppositeVerticalTilt
    && verticalConvergenceDeg >= 5.5
    && tiltConsistentWithHorizon;

  let perspectiveKind: BackgroundPerspectiveKind;
  if (hasStrongThreePoint) {
    perspectiveKind = "three-point";
  } else if (leftShare >= 0.22 && rightShare >= 0.22 && centerShare < 0.56) {
    perspectiveKind = "two-point";
  } else if (centerShare >= 0.45) {
    perspectiveKind = "one-point";
  } else {
    perspectiveKind = leftShare >= 0.15 && rightShare >= 0.15 ? "two-point" : "one-point";
  }

  // 화각(FOV) 추정: 사선 기울기 분산 + 2점 소실점 간격 + 3점 수직 수렴 강도 반영
  let avgSlopeRad = 0;
  let slopeWeight = 0;
  for (const sample of sampled) {
    avgSlopeRad += sample.slopeAbsRad * sample.mag;
    slopeWeight += sample.mag;
  }
  const meanSlopeDeg = slopeWeight > 0 ? ((avgSlopeRad / slopeWeight) * 180) / Math.PI : 35;

  let rawFov = 24 + clamp((meanSlopeDeg - 16) / 38, 0, 1) * 44;
  if (perspectiveKind === "two-point" && leftXWeight > 0 && rightXWeight > 0) {
    const vpSpan = Math.abs(rightXSum / rightXWeight - leftXSum / leftXWeight);
    // 소실점 간격이 좁을수록 광각(FOV 큼), 멀수록 망원(FOV 작음)
    const spanFov = clamp(82 - vpSpan * 24, 24, 72);
    rawFov = rawFov * 0.45 + spanFov * 0.55;
  } else if (perspectiveKind === "three-point") {
    rawFov = Math.max(rawFov, clamp(46 + verticalConvergenceDeg * 1.1, 46, 74));
  }
  const fovDegrees = Math.round(clamp(rawFov, 20, 76));
  const lensId = resolveCameraLensIdFromFov(fovDegrees);

  // 수평선이 위(horizonYRatio < 0.5)에 있으면 카메라가 위에서 내려다보는 하이앵글(+pitchDeg)
  let pitchDeg = (0.5 - horizonYRatio) * fovDegrees * 1.45;
  if (hasStrongThreePoint) {
    const tiltPitch = tiltDirection * clamp(verticalConvergenceDeg * 1.4, 14, 48);
    if (Math.abs(pitchDeg) < 12) {
      pitchDeg = tiltPitch;
    } else {
      pitchDeg = pitchDeg * 0.6 + tiltPitch * 0.4;
    }
  }
  const roundedPitchDeg = Math.round(clamp(pitchDeg, -55, 62));
  const angleId = resolveCameraAngleIdFromPitch(roundedPitchDeg);

  const concentration = totalYWeight > 0 ? clamp(horizonWeight / totalYWeight, 0, 1) : 0;
  const sampleRichness = clamp(diagonals.length / 120, 0, 1);
  const confidence = roundTo(clamp(concentration * 0.65 + sampleRichness * 0.35, 0.12, 0.96), 3);

  return Object.freeze({
    perspectiveKind,
    horizonYRatio,
    pitchDeg: roundedPitchDeg,
    angleId,
    fovDegrees,
    lensId,
    confidence,
  });
}

export function parseBackgroundPerspectiveEstimate(
  value: unknown,
): BackgroundPerspectiveEstimate | null {
  if (!isRecord(value)) return null;
  if (typeof value.perspectiveKind !== "string" || !VALID_PERSPECTIVE_KINDS.has(value.perspectiveKind as BackgroundPerspectiveKind)) {
    return null;
  }
  if (typeof value.horizonYRatio !== "number" || !Number.isFinite(value.horizonYRatio)) return null;
  if (typeof value.pitchDeg !== "number" || !Number.isFinite(value.pitchDeg)) return null;
  if (typeof value.fovDegrees !== "number" || !Number.isFinite(value.fovDegrees)) return null;
  if (typeof value.confidence !== "number" || !Number.isFinite(value.confidence)) return null;
  if (typeof value.angleId !== "string" || !VALID_ANGLE_IDS.has(value.angleId as StageCameraAngleId)) {
    return null;
  }
  if (typeof value.lensId !== "string" || !VALID_LENS_IDS.has(value.lensId as StageCameraLensCategoryId)) {
    return null;
  }
  return Object.freeze({
    perspectiveKind: value.perspectiveKind as BackgroundPerspectiveKind,
    horizonYRatio: roundTo(clamp(value.horizonYRatio, 0, 1), 3),
    pitchDeg: Math.round(clamp(value.pitchDeg, -65, 75)),
    angleId: value.angleId as StageCameraAngleId,
    fovDegrees: Math.round(clamp(value.fovDegrees, 18, 90)),
    lensId: value.lensId as StageCameraLensCategoryId,
    confidence: roundTo(clamp(value.confidence, 0, 1), 3),
  });
}

export function describePerspectiveEstimateKo(estimate: BackgroundPerspectiveEstimate): string {
  const kindKo = estimate.perspectiveKind === "three-point"
    ? "3점 투시"
    : estimate.perspectiveKind === "two-point"
      ? "2점 투시"
      : "1점 투시";
  const angleKo = estimate.angleId === "birds-eye"
    ? "버즈아이"
    : estimate.angleId === "high"
      ? "하이앵글"
      : estimate.angleId === "low"
        ? "로우앵글"
        : estimate.angleId === "worms-eye"
          ? "웜즈아이"
          : "눈높이";
  return `${kindKo} · ${angleKo} · 화각 ${estimate.fovDegrees}° (신뢰도 ${Math.round(estimate.confidence * 100)}%)`;
}

function bg3dCameraStorageKey(id: string): string {
  return `${BG3D_REF_CAMERA_STORAGE_PREFIX}${id}`;
}

/**
 * 추정한 배경 카메라 투시 값을 `/studio/bg3d?refCamera=<uuid>` 단일 소비 슬롯에 저장한다.
 */
export function stageBg3dCameraHandoff(
  storage: Storage,
  input: StageBg3dCameraHandoffInput,
): { readonly id: string; readonly href: string; readonly expiresAt: number } {
  const estimate = parseBackgroundPerspectiveEstimate(input.estimate);
  if (!estimate) {
    throw new Error("유효한 배경 카메라 추정 결과가 없어 3D 배경으로 보낼 수 없어요.");
  }
  const now = Math.max(0, Math.floor((input.now ?? Date.now)()));
  const id = input.generateId
    ? input.generateId()
    : createSecureRandomUuid("3D 배경 카메라 전달 ID를 만들지 못했어요.");
  if (!UUID_PATTERN.test(id)) {
    throw new Error("3D 배경 카메라 전달 ID 형식이 올바르지 않아요.");
  }
  const shotId: StageCameraShotSizeId = input.shotId && VALID_SHOT_IDS.has(input.shotId)
    ? input.shotId
    : "long";
  const orbitId: StageCameraOrbitDirId = input.orbitId && VALID_ORBIT_IDS.has(input.orbitId)
    ? input.orbitId
    : "front";
  const labelKo = (input.labelKo ?? "추정 배경 카메라").replace(/\s+/gu, " ").trim().slice(0, 80) || "추정 배경 카메라";
  const expiresAt = now + BG3D_REF_CAMERA_TTL_MS;
  const payload: Bg3dCameraHandoffPayload = Object.freeze({
    schema: "toonstudio.bg3d-ref-camera",
    version: 1,
    id,
    labelKo,
    estimate,
    shotId,
    orbitId,
    createdAt: now,
    expiresAt,
  });
  storage.setItem(bg3dCameraStorageKey(id), JSON.stringify(payload));
  const query = new URLSearchParams();
  if (input.projectId?.trim()) query.set("project", input.projectId.trim());
  query.set(BG3D_REF_CAMERA_QUERY, id);
  return {
    id,
    href: `/studio/bg3d?${query.toString()}`,
    expiresAt,
  };
}

/**
 * `?refCamera=<uuid>` 페이로드를 읽고 즉시 삭제한다(단일 소비 · 5분 만료).
 */
export function consumeBg3dCameraHandoff(
  storage: Storage,
  id: string | null | undefined,
  now: number = Date.now(),
): Bg3dCameraHandoffPayload | null {
  if (!id || !UUID_PATTERN.test(id.trim())) return null;
  const key = bg3dCameraStorageKey(id.trim());
  const raw = storage.getItem(key);
  if (!raw) return null;
  storage.removeItem(key);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    void error;
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.schema !== "toonstudio.bg3d-ref-camera" || parsed.version !== 1) return null;
  if (typeof parsed.id !== "string" || !UUID_PATTERN.test(parsed.id)) return null;
  if (typeof parsed.labelKo !== "string" || !parsed.labelKo.trim()) return null;
  if (typeof parsed.createdAt !== "number" || !Number.isSafeInteger(parsed.createdAt)) return null;
  if (typeof parsed.expiresAt !== "number" || !Number.isSafeInteger(parsed.expiresAt)) return null;
  if (now >= parsed.expiresAt) return null;
  const estimate = parseBackgroundPerspectiveEstimate(parsed.estimate);
  if (!estimate) return null;
  const shotId: StageCameraShotSizeId = typeof parsed.shotId === "string" && VALID_SHOT_IDS.has(parsed.shotId as StageCameraShotSizeId)
    ? (parsed.shotId as StageCameraShotSizeId)
    : "long";
  const orbitId: StageCameraOrbitDirId = typeof parsed.orbitId === "string" && VALID_ORBIT_IDS.has(parsed.orbitId as StageCameraOrbitDirId)
    ? (parsed.orbitId as StageCameraOrbitDirId)
    : "front";
  return Object.freeze({
    schema: "toonstudio.bg3d-ref-camera",
    version: 1,
    id: parsed.id,
    labelKo: parsed.labelKo.replace(/\s+/gu, " ").trim().slice(0, 80),
    estimate,
    shotId,
    orbitId,
    createdAt: parsed.createdAt,
    expiresAt: parsed.expiresAt,
  });
}
