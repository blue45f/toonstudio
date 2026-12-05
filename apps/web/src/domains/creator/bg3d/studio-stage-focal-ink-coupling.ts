/**
 * 통합 3D 스테이지 35mm 환산 광학 초점거리 × 피사체 거리 연동 외곽선 펜 두께 계산 모듈.
 *
 * 클린룸: 외부 상용 바이너리·역공학 산출물을 참조하지 않고 공개 35mm 풀프레임 센서 세로 규격(24mm)과
 * 유클리드 피사체 투영 배율 수식만으로 작성했다.
 */

const FULL_FRAME_VERTICAL_MM = 24;
const REFERENCE_FOCAL_MM = 50;
const REFERENCE_DISTANCE_METERS = 2.6;
const REFERENCE_CONTOUR_PX = 1.8;

export type FocalCoupledContourRegime = "anti-mud-thin" | "balanced-mid" | "closeup-bold";

export interface FocalCoupledOutlineInput {
  readonly verticalFovDeg?: number;
  readonly cameraPosition?: readonly [number, number, number];
  readonly cameraTarget?: readonly [number, number, number];
}

export interface FocalCoupledOutlinePlan {
  readonly equivalentFocalMm: number;
  readonly subjectDistanceMeters: number;
  readonly apparentScaleRatio: number;
  readonly recommendedWidthPx: number;
  readonly regime: FocalCoupledContourRegime;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
}

function clampFinite(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** 수직 시야각(deg)을 35mm 풀프레임 환산 초점거리(mm)로 변환한다. */
export function verticalFovDegToFocalLengthMm(verticalFovDeg: number): number {
  const safeDeg = clampFinite(verticalFovDeg, 42, 8, 120);
  const halfRad = (safeDeg * Math.PI) / 360;
  const tanVal = Math.tan(halfRad);
  if (tanVal <= 1e-6) return 200;
  const focalMm = FULL_FRAME_VERTICAL_MM / (2 * tanVal);
  return Math.round(Math.min(200, Math.max(14, focalMm)));
}

/** 카메라 월드 좌표와 타깃 좌표 사이의 피사체 거리를 미터(m) 단위로 산출한다. */
export function computeStageCameraSubjectDistanceMeters(
  cameraPosition?: readonly [number, number, number],
  cameraTarget?: readonly [number, number, number],
): number {
  if (!cameraPosition || !cameraTarget) return REFERENCE_DISTANCE_METERS;
  const dx = (cameraPosition[0] ?? 0) - (cameraTarget[0] ?? 0);
  const dy = (cameraPosition[1] ?? 1.55) - (cameraTarget[1] ?? 1.25);
  const dz = (cameraPosition[2] ?? 2.8) - (cameraTarget[2] ?? 0);
  const rawDist = Math.hypot(dx, dy, dz);
  return Number(clampFinite(rawDist, REFERENCE_DISTANCE_METERS, 0.4, 30).toFixed(2));
}

/**
 * 35mm 환산 초점거리(mm)와 피사체 거리(m)로부터 먹뭉침 없는 권장 웹툰 G펜 외곽선 두께(0.6~4.0px)를 계산한다.
 *
 * 원거리 광각 전신 컷에서는 세선으로 낮춰 이목구비 먹뭉침을 방지하고,
 * 근거리 망원 클로즈업에서는 태선으로 높여 표정 윤곽 대비를 살린다.
 */
export function computeFocalCoupledOutlineWidthPx(
  input: FocalCoupledOutlineInput = {},
): FocalCoupledOutlinePlan {
  const equivalentFocalMm = verticalFovDegToFocalLengthMm(input.verticalFovDeg ?? 42);
  const subjectDistanceMeters = computeStageCameraSubjectDistanceMeters(
    input.cameraPosition,
    input.cameraTarget,
  );

  const focalFactor = equivalentFocalMm / REFERENCE_FOCAL_MM;
  const distanceFactor = REFERENCE_DISTANCE_METERS / subjectDistanceMeters;
  const apparentScaleRatio = Number(Math.sqrt(focalFactor * distanceFactor).toFixed(2));

  const rawWidth = REFERENCE_CONTOUR_PX * Math.pow(apparentScaleRatio, 0.55);
  const recommendedWidthPx = Number(clampFinite(rawWidth, REFERENCE_CONTOUR_PX, 0.6, 4.0).toFixed(1));

  const regime: FocalCoupledContourRegime =
    recommendedWidthPx <= 1.4
      ? "anti-mud-thin"
      : recommendedWidthPx >= 2.2
        ? "closeup-bold"
        : "balanced-mid";

  const badgeKo =
    regime === "anti-mud-thin"
      ? "먹뭉침 방지 세선"
      : regime === "closeup-bold"
        ? "클로즈업 강조 태선"
        : "표준 균형 펜선";
  const badgeEn =
    regime === "anti-mud-thin"
      ? "Anti-mud fine"
      : regime === "closeup-bold"
        ? "Close-up bold"
        : "Balanced mid";

  return Object.freeze({
    equivalentFocalMm,
    subjectDistanceMeters,
    apparentScaleRatio,
    recommendedWidthPx,
    regime,
    badgeKo,
    badgeEn,
    summaryKo: `${equivalentFocalMm}mm · ${subjectDistanceMeters.toFixed(1)}m 기준 권장 ${recommendedWidthPx.toFixed(1)}px (${badgeKo})`,
    summaryEn: `${equivalentFocalMm}mm · ${subjectDistanceMeters.toFixed(1)}m -> ${recommendedWidthPx.toFixed(1)}px (${badgeEn})`,
  });
}
