/**
 * 통합 3D 스테이지 파라메트릭 헤어 커브 다발 생성기 & 눈동자 하이라이트·셀/림라이트 툰 셰이딩 엔진.
 *
 * 3차 베지어 가이드 곡선 기반 앞머리·옆머리·뒷머리·포인트 다발 프로파일 계산과
 * 웹툰 장르별 셀 음영 경계·림라이트·외곽선 두께 동기화 설정을 산출한다.
 */

export type HairBundleRegion = "bangs" | "side-locks" | "back-volume" | "top-accent";

export interface HairCurveBundleParams {
  readonly region: HairBundleRegion;
  /** 다발 길이 비율 (0.15 ~ 1.0) */
  readonly length01: number;
  /** 볼륨 부풀림 (0 ~ 1.0) */
  readonly volume01: number;
  /** 끝단 컬 각도 (-75° 안쪽 말림 ~ +75° 바깥 뻗침) */
  readonly tipCurlDeg: number;
  /** 끝단 뾰족함 테이퍼 비율 (0.2 ~ 1.0) */
  readonly taper01: number;
  /** 분할 가닥 수 (1 ~ 12) */
  readonly strandCount: number;
}

export interface HairStrandSamplePoint {
  readonly t: number;
  /** 머리 중심 기준 로컬 좌표 `[x, y, z]` (m) */
  readonly positionMeters: readonly [number, number, number];
  /** 해당 지점 리본 반폭 (m) */
  readonly halfWidthMeters: number;
}

export interface EvaluatedHairCurveBundle {
  readonly region: HairBundleRegion;
  readonly strandCount: number;
  readonly totalArcLengthMeters: number;
  readonly springBoneStiffness01: number;
  readonly guideSamples: readonly HairStrandSamplePoint[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function cubicBezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

/**
 * 3차 베지어 가이드 커브와 다이아몬드/리본 단면 폭 프로파일로 헤어 다발 형상과 흔들림 강성을 계산한다.
 */
export function evaluateParametricHairCurveBundle(
  params: HairCurveBundleParams,
  sampleCount = 9,
): EvaluatedHairCurveBundle {
  const len = clamp(params.length01, 0.15, 1.0);
  const vol = clamp(params.volume01, 0, 1.0);
  const curlRad = (clamp(params.tipCurlDeg, -75, 75) * Math.PI) / 180;
  const taper = clamp(params.taper01, 0.2, 1.0);
  const strandCount = Math.round(clamp(params.strandCount, 1, 12));

  const maxDropM = params.region === "bangs"
    ? 0.08 + len * 0.14
    : params.region === "side-locks"
      ? 0.14 + len * 0.34
      : params.region === "top-accent"
        ? 0.05 + len * 0.11
        : 0.18 + len * 0.52;

  const zSign = params.region === "back-volume" ? -1 : 1;
  const xOffset = params.region === "side-locks" ? 0.095 : 0;
  const yStart = params.region === "top-accent" ? 0.13 : 0.09;
  const zStart = zSign * (params.region === "top-accent" ? 0.02 : 0.085);

  const p0: readonly [number, number, number] = [xOffset, yStart, zStart];
  const p1: readonly [number, number, number] = [
    xOffset * (1 + vol * 0.25),
    params.region === "top-accent" ? yStart + maxDropM * (0.7 + vol * 0.4) : yStart + vol * 0.035,
    zStart + zSign * (0.025 + vol * 0.055),
  ];
  const p2: readonly [number, number, number] = [
    xOffset * (1 + vol * 0.35),
    params.region === "top-accent" ? yStart + maxDropM * 0.45 : yStart - maxDropM * 0.58,
    zStart + zSign * (0.03 + vol * 0.045),
  ];
  const p3: readonly [number, number, number] = [
    xOffset + Math.sin(curlRad) * 0.025,
    params.region === "top-accent" ? yStart + maxDropM * 0.2 : yStart - maxDropM,
    zStart + zSign * Math.sin(curlRad) * 0.065,
  ];

  const steps = Math.max(4, Math.min(24, Math.round(sampleCount)));
  const samples: HairStrandSamplePoint[] = [];
  let arcLen = 0;

  for (let i = 0; i < steps; i += 1) {
    const t = i / (steps - 1);
    const x = cubicBezier(p0[0], p1[0], p2[0], p3[0], t);
    const y = cubicBezier(p0[1], p1[1], p2[1], p3[1], t);
    const z = cubicBezier(p0[2], p1[2], p2[2], p3[2], t);

    if (i > 0) {
      const prev = samples[i - 1]!.positionMeters;
      arcLen += Math.hypot(x - prev[0], y - prev[1], z - prev[2]);
    }

    // 뿌리에서 약간 넓어졌다가 끝단으로 테이퍼링되는 만화 헤어 실루엣 폭 함수
    const envelope = Math.sin(Math.min(1, t * 0.85 + 0.15) * Math.PI) * (1 - t * taper * 0.88);
    const baseHalfWidth = (0.028 / Math.sqrt(strandCount)) * (1 + vol * 0.4);
    samples.push({
      t: Math.round(t * 1000) / 1000,
      positionMeters: [
        Math.round(x * 10000) / 10000,
        Math.round(y * 10000) / 10000,
        Math.round(z * 10000) / 10000,
      ],
      halfWidthMeters: Math.round(Math.max(0.0015, baseHalfWidth * envelope) * 10000) / 10000,
    });
  }

  const springBoneStiffness01 = Math.round(clamp(0.88 - len * 0.45 + taper * 0.1, 0.22, 0.95) * 100) / 100;

  return {
    region: params.region,
    strandCount,
    totalArcLengthMeters: Math.round(arcLen * 1000) / 1000,
    springBoneStiffness01,
    guideSamples: samples,
  };
}

export type EyeHighlightStyleId = "starlight" | "soft-romance" | "crisp-action" | "hollow-intense";

export interface ToonAvatarLookPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly eyeHighlight: EyeHighlightStyleId;
  /** 눈매 각도 보정 (-1 처진 눈매 ~ +1 올라간 눈매) */
  readonly eyeArchDelta: number;
  /** 셀 음영 경계 선명도 (0 부드러운 수채 톤 ~ 1 칼각 셀) */
  readonly celShadeSharpness01: number;
  /** 역광 림라이트 강도 (0 ~ 1) */
  readonly rimLightIntensity01: number;
  /** 스테이지 동기화 선화 두께 (px) */
  readonly contourWidthPx: number;
  /** 스테이지 동기화 톤 모드 */
  readonly toneMode: "flat" | "cel";
  readonly toneOpacity: number;
}

export const STUDIO_STAGE_TOON_AVATAR_LOOK_PRESETS: readonly ToonAvatarLookPreset[] = Object.freeze([
  {
    id: "look-romance-soft",
    labelKo: "순정·로맨스 소프트 툰",
    labelEn: "Romance Soft Toon",
    badgeKo: "별빛 하이라이트 · 세밀선",
    eyeHighlight: "starlight",
    eyeArchDelta: -0.18,
    celShadeSharpness01: 0.35,
    rimLightIntensity01: 0.68,
    contourWidthPx: 1.1,
    toneMode: "flat",
    toneOpacity: 0.94,
  },
  {
    id: "look-action-ink",
    labelKo: "소년·액션 고대비 먹선",
    labelEn: "Action High-Contrast Ink",
    badgeKo: "선명 셀음영 · 굵은 외곽선",
    eyeHighlight: "crisp-action",
    eyeArchDelta: 0.32,
    celShadeSharpness01: 0.92,
    rimLightIntensity01: 0.45,
    contourWidthPx: 2.2,
    toneMode: "cel",
    toneOpacity: 0.96,
  },
  {
    id: "look-noir-rim",
    labelKo: "스릴러·느와르 역광",
    labelEn: "Noir Backlight Rim",
    badgeKo: "무광 눈동자 · 강한 역광",
    eyeHighlight: "hollow-intense",
    eyeArchDelta: 0.15,
    celShadeSharpness01: 0.88,
    rimLightIntensity01: 0.92,
    contourWidthPx: 1.8,
    toneMode: "cel",
    toneOpacity: 0.88,
  },
  {
    id: "look-slice-cel",
    labelKo: "청춘·일상 클린 셀",
    labelEn: "Clean Slice-of-Life Cel",
    badgeKo: "표준 하이라이트 · 균형선",
    eyeHighlight: "soft-romance",
    eyeArchDelta: 0,
    celShadeSharpness01: 0.65,
    rimLightIntensity01: 0.38,
    contourWidthPx: 1.4,
    toneMode: "flat",
    toneOpacity: 1.0,
  },
]);
