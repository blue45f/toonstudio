/**
 * 만화 컷 역공학 카메라 스포이드 (`Shot-Reverse Camera Dropper`) 순수 기하·영상 분석 엔진.
 *
 * 참고 만화 컷/이미지의 2D 픽셀 휘도(Rec.709)·Sobel 수평/수직 엣지·전경 바운딩 점유율에서
 * 수평선 비율(`horizonRatio`), 앙각/부감 각도(`pitchDeg`), 인물 프레임 점유율(`occupancyRatio`)을
 * 핀홀 투영 기하로 역산해 ToonStudio 3D 무대 카메라 파라미터로 변환한다.
 */

import { createStudioBg3dCameraUpForDutchRoll } from "../contracts/studio-bg3d-camera-orientation";
import { computeForeshorteningCameraPlan } from "./studio-stage-anatomy-croquis";
import { verticalFovDegToFocalLengthMm } from "./studio-stage-focal-ink-coupling";

export interface ShotReverseObservationInput {
  /** 화면 위(0.0) → 아래(1.0) 기준 수평선 위치. 0.5가 아이레벨, >0.5가 로우앵글(앙각), <0.5가 하이앵글(부감) */
  readonly horizonRatio: number;
  /** 피사체 프레임 면적/높이 점유율 (0.05 ~ 0.92) */
  readonly occupancyRatio: number;
  /** 전경 인물 중심 가로 위치 (-0.5 왼쪽 ~ +0.5 오른쪽) */
  readonly subjectOffsetX?: number;
  /** 외곽 대각 수렴 강도 기반 광각/망원 추정 보정 (0.0 망원 ~ 1.0 초광각) */
  readonly perspectiveSpread?: number;
  /** 더치 롤 기울기 각도 (-35° ~ +35°) */
  readonly dutchRollDegrees?: number;
  /** 기준 인물 신장 (m, 기본 1.65m) */
  readonly subjectHeightMeters?: number;
  /** 인물을 옮기지 않고 현재 배치 위치를 기준으로 구도를 잡는다. */
  readonly subjectBase?: readonly [number, number, number];
}

export interface ShotReversePixelAnalysisResult {
  readonly width: number;
  readonly height: number;
  readonly horizonRatio: number;
  readonly occupancyRatio: number;
  readonly subjectOffsetX: number;
  readonly perspectiveSpread: number;
  readonly dutchRollDegrees: number;
  readonly subjectBoundsNorm: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  };
  readonly meanLuminance: number;
  readonly edgeDensity: number;
}

export interface ShotReverseSolvedCamera {
  readonly presetId: string | null;
  readonly labelKo: string;
  readonly equivalentFocalMm: number;
  readonly fovDegrees: number;
  readonly pitchDeg: number;
  readonly horizonRatio: number;
  readonly occupancyRatio: number;
  readonly cameraHeightMeters: number;
  readonly distanceMeters: number;
  readonly foreshorteningStrength: number;
  readonly dutchRollDegrees: number;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly framingBadgeKo: string;
  readonly summaryKo: string;
}

export interface ShotReverseDirectingPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly hintKo: string;
  readonly observation: ShotReverseObservationInput;
}

export const SHOT_REVERSE_PRESETS: readonly ShotReverseDirectingPreset[] = Object.freeze([
  {
    id: "hero-low-angle",
    labelKo: "로우앵글 위압 컷",
    labelEn: "Hero Low Angle",
    badgeKo: "24mm · 앙각 +16°",
    hintKo: "수평선을 아래로 내려 인물 위압감과 발끝 원근을 키워요.",
    observation: {
      horizonRatio: 0.78,
      occupancyRatio: 0.48,
      subjectOffsetX: 0,
      perspectiveSpread: 0.78,
      dutchRollDegrees: 0,
    },
  },
  {
    id: "eye-level-dialogue",
    labelKo: "아이레벨 대화 정석",
    labelEn: "Eye-Level Dialogue",
    badgeKo: "50mm · 수평 0°",
    hintKo: "눈높이 수평선으로 자연스럽고 안정된 일상 대화를 담아요.",
    observation: {
      horizonRatio: 0.5,
      occupancyRatio: 0.36,
      subjectOffsetX: -0.08,
      perspectiveSpread: 0.38,
      dutchRollDegrees: 0,
    },
  },
  {
    id: "telephoto-closeup",
    labelKo: "망원 감정 클로즈업",
    labelEn: "Telephoto Close-Up",
    badgeKo: "85mm · 표정 집중",
    hintKo: "얼굴 왜곡을 줄이고 배경을 압축해 감정선을 강조해요.",
    observation: {
      horizonRatio: 0.54,
      occupancyRatio: 0.68,
      subjectOffsetX: 0,
      perspectiveSpread: 0.14,
      dutchRollDegrees: 0,
    },
  },
  {
    id: "high-angle-isolation",
    labelKo: "부감 공간 고립 컷",
    labelEn: "High-Angle Isolation",
    badgeKo: "35mm · 부감 -20°",
    hintKo: "수평선을 상단으로 올려 바닥 공간과 고립감을 강조해요.",
    observation: {
      horizonRatio: 0.22,
      occupancyRatio: 0.24,
      subjectOffsetX: 0.06,
      perspectiveSpread: 0.56,
      dutchRollDegrees: 0,
    },
  },
  {
    id: "wide-action-dutch",
    labelKo: "광각 액션 대각 컷",
    labelEn: "Wide Dutch Action",
    badgeKo: "28mm · 기울기 -10°",
    hintKo: "대각선 기울기와 광각 단축법으로 타격·추격 박력을 살려요.",
    observation: {
      horizonRatio: 0.66,
      occupancyRatio: 0.44,
      subjectOffsetX: 0.05,
      perspectiveSpread: 0.74,
      dutchRollDegrees: -10,
    },
  },
]);

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/**
 * RGBA 2D 캔버스 버퍼에서 Rec.709 휘도, Sobel 수평/수직 엣지, 수평선 비율 및 전경 피사체 점유율을 추출한다.
 */
export function analyzeReferenceImagePixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): ShotReversePixelAnalysisResult {
  const w = Math.max(4, Math.floor(width));
  const h = Math.max(4, Math.floor(height));
  const pixelCount = w * h;

  if (rgba.length < pixelCount * 4) {
    return {
      width: w,
      height: h,
      horizonRatio: 0.5,
      occupancyRatio: 0.36,
      subjectOffsetX: 0,
      perspectiveSpread: 0.4,
      dutchRollDegrees: 0,
      subjectBoundsNorm: { minX: 0.25, minY: 0.18, maxX: 0.75, maxY: 0.85 },
      meanLuminance: 0.5,
      edgeDensity: 0,
    };
  }

  // 1. Rec.709 휘도맵 & 상/하/좌우 배경 경계 휘도 산출
  const luma = new Float32Array(pixelCount);
  let lumaSum = 0;
  let topBorderSum = 0;
  let bottomBorderSum = 0;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      const yVal = (0.2126 * rgba[p]! + 0.7152 * rgba[p + 1]! + 0.0722 * rgba[p + 2]!) / 255;
      luma[idx] = yVal;
      lumaSum += yVal;
      if (y === 0) topBorderSum += yVal;
      if (y === h - 1) bottomBorderSum += yVal;
    }
  }

  const meanLuminance = lumaSum / pixelCount;
  const topBorderLuma = topBorderSum / w;
  const bottomBorderLuma = bottomBorderSum / w;

  // 2. Sobel 엣지 + 전경 Saliency 마스크 + 행별 수평선 점수
  const rowEdgeHoriz = new Float64Array(h);
  const fgMask = new Uint8Array(pixelCount);

  let edgeTotal = 0;
  let diagEdgeEnergy = 0;
  let orthoEdgeEnergy = 0;
  let signedDiagTiltSum = 0;
  let fgCount = 0;
  let fgWeightedX = 0;
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;

  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      const tl = luma[(y - 1) * w + (x - 1)]!;
      const tc = luma[(y - 1) * w + x]!;
      const tr = luma[(y - 1) * w + (x + 1)]!;
      const ml = luma[y * w + (x - 1)]!;
      const mr = luma[y * w + (x + 1)]!;
      const bl = luma[(y + 1) * w + (x - 1)]!;
      const bc = luma[(y + 1) * w + x]!;
      const br = luma[(y + 1) * w + (x + 1)]!;

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const absGx = Math.abs(gx);
      const absGy = Math.abs(gy);
      const mag = Math.hypot(gx, gy);

      edgeTotal += mag;

      if (mag > 0.16) {
        const minComponent = Math.min(absGx, absGy);
        const maxComponent = Math.max(absGx, absGy);
        if (minComponent > maxComponent * 0.42) {
          diagEdgeEnergy += mag;
          signedDiagTiltSum += Math.sign(gx * gy) * mag;
        } else {
          orthoEdgeEnergy += mag;
        }
      }

      // 전경 분리: 상/하단 및 같은 행 좌·우 배경 경계 휘도 모두와 다른 중앙 피사체만 전경으로 인식
      const val = luma[idx]!;
      const rowEdgeBg = (luma[y * w]! + luma[y * w + (w - 1)]!) * 0.5;
      const bgRefDiff = Math.min(
        Math.abs(val - topBorderLuma),
        Math.abs(val - bottomBorderLuma),
        Math.abs(val - rowEdgeBg),
      );
      const cxBias = 1 - Math.abs(x / (w - 1) - 0.5) * 0.45;
      const salience = bgRefDiff * 1.3 + mag * 0.25;
      if (salience * cxBias > 0.22) {
        fgMask[idx] = 1;
        fgCount += 1;
        fgWeightedX += x / (w - 1);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // 배경 픽셀과 외곽 좌/우 여백을 우선 가중해 전경 머리·어깨 상단을 수평선으로 오인하지 않도록 계산한다.
  for (let y = 1; y < h - 1; y += 1) {
    let signedHorizGy = 0;
    let horizSupportCols = 0;
    let vertCrossSum = 0;
    let bandDiffSigned = 0;
    let weightSum = 0;
    const upperY = Math.max(0, y - 2);
    const lowerY = Math.min(h - 1, y + 2);

    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      const isFg = fgMask[idx] === 1;
      const xNorm = x / (w - 1);
      const outerWeight = xNorm < 0.25 || xNorm > 0.75 ? 2.0 : 1.0;
      const colWeight = (isFg ? 0.15 : 1.0) * outerWeight;

      const tl = luma[(y - 1) * w + (x - 1)]!;
      const tc = luma[(y - 1) * w + x]!;
      const tr = luma[(y - 1) * w + (x + 1)]!;
      const ml = luma[y * w + (x - 1)]!;
      const mr = luma[y * w + (x + 1)]!;
      const bl = luma[(y + 1) * w + (x - 1)]!;
      const bc = luma[(y + 1) * w + x]!;
      const br = luma[(y + 1) * w + (x + 1)]!;

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;

      signedHorizGy += gy * colWeight;
      vertCrossSum += Math.abs(gx) * colWeight;
      if (Math.abs(gy) > 0.08 && !isFg) {
        horizSupportCols += outerWeight;
      }
      bandDiffSigned += (luma[lowerY * w + x]! - luma[upperY * w + x]!) * colWeight;
      weightSum += colWeight;
    }

    const norm = Math.max(1, weightSum);
    const coherentGy = Math.abs(signedHorizGy) / norm;
    const coherentContrast = Math.abs(bandDiffSigned) / norm;
    const dominance = coherentGy / (vertCrossSum / norm + 0.05);
    const spanScore = horizSupportCols / norm;
    rowEdgeHoriz[y] = coherentGy * (0.6 + dominance * 0.4) + coherentContrast * 1.8 + spanScore * 0.5;
  }

  // 3. 수평선 피크 탐색 (상하 8% 경계 노이즈 제외)
  const startRow = Math.max(1, Math.floor(h * 0.08));
  const endRow = Math.min(h - 2, Math.ceil(h * 0.92));
  let bestRow = Math.floor(h * 0.5);
  let bestScore = -1;
  for (let y = startRow; y <= endRow; y += 1) {
    if (rowEdgeHoriz[y]! > bestScore) {
      bestScore = rowEdgeHoriz[y]!;
      bestRow = y;
    }
  }
  const horizonRatio = bestScore > 0.03 ? clamp(bestRow / (h - 1), 0.08, 0.92) : 0.5;

  // 4. 전경 점유율 & 바운딩
  const innerCount = Math.max(1, (w - 2) * (h - 2));
  const areaOccupancy = fgCount / innerCount;
  const hasBox = fgCount >= 4 && maxY > minY && maxX > minX;
  const minXNorm = hasBox ? clamp(minX / (w - 1), 0, 1) : 0.28;
  const maxXNorm = hasBox ? clamp(maxX / (w - 1), 0, 1) : 0.72;
  const minYNorm = hasBox ? clamp(minY / (h - 1), 0, 1) : 0.2;
  const maxYNorm = hasBox ? clamp(maxY / (h - 1), 0, 1) : 0.85;
  const boxHeightRatio = maxYNorm - minYNorm;

  const occupancyRatio = clamp(areaOccupancy * 0.55 + boxHeightRatio * 0.45, 0.08, 0.92);
  const subjectOffsetX = fgCount > 0 ? clamp(fgWeightedX / fgCount - 0.5, -0.45, 0.45) : 0;

  // 5. 원근 수렴 강도 & 더치 롤 추정
  const totalOriented = diagEdgeEnergy + orthoEdgeEnergy;
  const perspectiveSpread = totalOriented > 0.01
    ? clamp(diagEdgeEnergy / totalOriented, 0.08, 0.95)
    : 0.4;

  const tiltRatio = totalOriented > 0.5 ? signedDiagTiltSum / totalOriented : 0;
  const dutchRollDegrees = Math.abs(tiltRatio) > 0.35
    ? roundTo(clamp(tiltRatio * 18, -20, 20), 1)
    : 0;

  return {
    width: w,
    height: h,
    horizonRatio: roundTo(horizonRatio, 3),
    occupancyRatio: roundTo(occupancyRatio, 3),
    subjectOffsetX: roundTo(subjectOffsetX, 3),
    perspectiveSpread: roundTo(perspectiveSpread, 3),
    dutchRollDegrees,
    subjectBoundsNorm: {
      minX: roundTo(minXNorm, 3),
      minY: roundTo(minYNorm, 3),
      maxX: roundTo(maxXNorm, 3),
      maxY: roundTo(maxYNorm, 3),
    },
    meanLuminance: roundTo(meanLuminance, 3),
    edgeDensity: roundTo(edgeTotal / innerCount, 3),
  };
}

/**
 * 수평선 위치(`horizonRatio`), 프레임 점유율(`occupancyRatio`), 원근 수렴 강도에서
 * ToonStudio 3D 스테이지 카메라 좌표(`position`, `target`, `fovDegrees`, `up`)를 역산한다.
 */
export function solveCameraFromShotObservation(
  observation: ShotReverseObservationInput,
  meta: { readonly presetId?: string | null; readonly labelKo?: string } = {},
): ShotReverseSolvedCamera {
  const horizonRatio = clamp(observation.horizonRatio, 0.08, 0.92);
  const occupancyRatio = clamp(observation.occupancyRatio, 0.06, 0.92);
  const subjectOffsetX = clamp(observation.subjectOffsetX ?? 0, -0.45, 0.45);
  const spread = clamp(observation.perspectiveSpread ?? 0.42, 0.05, 0.98);
  const dutchRollDegrees = roundTo(clamp(observation.dutchRollDegrees ?? 0, -35, 35), 1);
  const subjectHeightMeters = clamp(observation.subjectHeightMeters ?? 1.65, 0.8, 2.4);

  // 1. 점유율 + 원근 수렴도로 35mm 환산 초점거리(16~120mm)와 수직 FOV 결정
  // 원근 수렴도가 크면 광각(작은 mm, 큰 FOV), 점유율이 크고 평행선이 많으면 망원(큰 mm, 작은 FOV)
  const rawFovDeg = 22 + spread * 48 + (0.45 - occupancyRatio) * 18;
  const fovDegrees = roundTo(clamp(rawFovDeg, 16, 84), 1);
  const equivalentFocalMm = verticalFovDegToFocalLengthMm(fovDegrees);
  const foreshorteningPlan = computeForeshorteningCameraPlan(fovDegrees, subjectHeightMeters, 38);

  // 2. 핀홀 투영 역산: horizonRatio -> 피치 각도(deg)
  // horizonRatio > 0.5 (수평선이 화면 아래) -> 카메라가 위를 올려다봄(앙각, +pitch)
  // horizonRatio < 0.5 (수평선이 화면 위) -> 카메라가 아래를 내려다봄(부감, -pitch)
  const halfFovRad = (fovDegrees * Math.PI) / 360;
  const pitchRad = Math.atan((2 * horizonRatio - 1) * Math.tan(halfFovRad));
  const pitchDeg = roundTo((pitchRad * 180) / Math.PI, 1);

  // 3. 피사체 점유율에 따른 타깃 높이(전신/바스트/클로즈업) 및 카메라 거리(m)
  const targetY = occupancyRatio >= 0.58
    ? subjectHeightMeters * 0.86 // 얼굴·어깨 클로즈업
    : occupancyRatio >= 0.34
      ? subjectHeightMeters * 0.72 // 상반신·바스트샷
      : subjectHeightMeters * 0.54; // 전신·원경 샷

  const visibleVerticalMeters = occupancyRatio >= 0.58
    ? 0.65
    : occupancyRatio >= 0.34
      ? 1.15
      : subjectHeightMeters;
  const desiredFill = clamp(occupancyRatio * 1.15, 0.22, 0.88);
  const rawDistance = (visibleVerticalMeters * 0.5) / (Math.tan(halfFovRad) * desiredFill);
  const desiredDistance = roundTo(clamp(rawDistance, 1.0, 12.0), 2);

  // 4. 3D 좌표 계산 (Z+ 정면, Y+ 상향)
  const [baseX, baseY, targetZ] = observation.subjectBase?.every(Number.isFinite) ? observation.subjectBase : [0, 0, 0];
  const targetX = baseX + roundTo(-subjectOffsetX * 0.9, 3);
  // 이미지에서 읽은 수평선은 바닥·상한에 닿아도 유지한다. 프리셋은 기존 거리를 쓴다.
  const rise = Math.sin(pitchRad);
  const limit = rise > 0 ? (targetY - 0.22) / rise : rise < 0 ? (6.8 - targetY) / -rise : Infinity;
  const distanceMeters = meta.presetId ? desiredDistance : Math.min(desiredDistance, limit);
  const horizontalDist = distanceMeters * Math.cos(pitchRad);
  const rawCamHeight = clamp(targetY - distanceMeters * rise, 0.22, 6.8);
  const cameraHeightMeters = baseY + (meta.presetId ? roundTo(rawCamHeight, 2) : rawCamHeight);

  // 로우/하이 앵글 시 입체감을 살리기 위해 살짝 3/4 측면 오프셋 부여
  const sideYawOffset = Math.abs(pitchDeg) > 12 ? 0.35 : 0.18;
  const position: readonly [number, number, number] = [
    roundTo(targetX + horizontalDist * Math.sin(sideYawOffset), 3),
    cameraHeightMeters,
    roundTo(targetZ + horizontalDist * Math.cos(sideYawOffset), 3),
  ];
  const target: readonly [number, number, number] = [targetX, baseY + roundTo(targetY, 3), targetZ];
  const up = createStudioBg3dCameraUpForDutchRoll({ position, target }, dutchRollDegrees)
    ?? ([0, 1, 0] as const);

  const framingBadgeKo = pitchDeg >= 6
    ? "앙각 로우앵글"
    : pitchDeg <= -6
      ? "부감 하이앵글"
      : occupancyRatio >= 0.55
        ? "클로즈업 아이레벨"
        : "표준 아이레벨";

  const labelKo = meta.labelKo ?? `${framingBadgeKo} (${equivalentFocalMm}mm)`;
  const summaryKo = `${equivalentFocalMm}mm (${fovDegrees.toFixed(0)}°) · 높이 ${cameraHeightMeters.toFixed(2)}m · 거리 ${distanceMeters.toFixed(2)}m · 피치 ${pitchDeg >= 0 ? "+" : ""}${pitchDeg.toFixed(1)}°`;

  return Object.freeze({
    presetId: meta.presetId ?? null,
    labelKo,
    equivalentFocalMm,
    fovDegrees,
    pitchDeg,
    horizonRatio: roundTo(horizonRatio, 3),
    occupancyRatio: roundTo(occupancyRatio, 3),
    cameraHeightMeters,
    distanceMeters,
    foreshorteningStrength: foreshorteningPlan.depthExaggerationRatio,
    dutchRollDegrees,
    position,
    target,
    up,
    framingBadgeKo,
    summaryKo,
  });
}

export function solveCameraFromShotPreset(presetId: string): ShotReverseSolvedCamera {
  const preset = SHOT_REVERSE_PRESETS.find((item) => item.id === presetId) ?? SHOT_REVERSE_PRESETS[1]!;
  return solveCameraFromShotObservation(preset.observation, {
    presetId: preset.id,
    labelKo: preset.labelKo,
  });
}
