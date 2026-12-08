/**
 * 프로 웹툰 연출 킷 — 원클릭 시네마틱 3컷(및 2~3컷) 세로스크롤 몽타주 생성기.
 *
 * - 5대 웹툰 세로스크롤 연출 시퀀스 모델
 * - 모바일 390px 기준 세로 여백(80px~420px 호흡 간격) + Z자 시선 유도선 SVG 프리뷰
 * - 애니매틱 타임라인 세그먼트(`StudioAnimaticSegment[]`) 및 페이지 메타(`PageMetaPatch[]`) 변환 어댑터
 * - 순수 OKLCH 색상 · 결정적 계산 · Web Storage 0건
 */

import type { ActionFxPresetId } from "../action-fx-procedural-lab/action-fx-vector-engine";
import type {
  StudioAnimaticCameraEasing,
  StudioAnimaticTransitionKind,
} from "../studio-animatic-timeline";

export const MOBILE_VIEWPORT_WIDTH_PX = 390;
export const MOBILE_VIEWPORT_HEIGHT_PX = 844;
export const MIN_MOBILE_GUTTER_PX = 80;
export const MAX_MOBILE_GUTTER_PX = 420;
export const STUDIO_CANVAS_WIDTH_PX = 720;

export const CINEMATIC_MONTAGE_PRESET_IDS = [
  "action-charge-trio",
  "romance-twoshot-cross",
  "confrontation-backlight-duo",
  "shock-flashback-trio",
  "cliffhanger-ending-cut",
] as const;

export type CinematicMontagePresetId = (typeof CINEMATIC_MONTAGE_PRESET_IDS)[number];

export type MontageShotSize =
  | "extreme-wide"
  | "wide"
  | "bust"
  | "medium"
  | "close-up"
  | "extreme-close-up";

export interface MontageFocalAnchor {
  readonly xRatio: number;
  readonly yRatio: number;
}

export interface CinematicMontageCutSpec {
  readonly id: string;
  readonly cutOrder: number;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly cameraNoteKo: string;
  readonly cameraNoteEn: string;
  readonly shotSize: MontageShotSize;
  readonly focalLengthMm: number;
  readonly cameraTiltDeg: number;
  readonly startZoom: number;
  readonly endZoom: number;
  readonly panXPercent: number;
  readonly panYPercent: number;
  readonly easing: StudioAnimaticCameraEasing;
  readonly holdMs: number;
  readonly transitionKind: StudioAnimaticTransitionKind;
  readonly transitionDurationMs: number;
  readonly frameWidthPx: number;
  readonly frameHeightPx: number;
  readonly alignment: "left" | "center" | "right" | "full-bleed";
  readonly gutterAfterPx: number;
  readonly focalAnchor: MontageFocalAnchor;
  readonly recommendedFxPreset: ActionFxPresetId;
}

export interface CinematicMontagePreset {
  readonly id: CinematicMontagePresetId;
  readonly category: "action" | "romance" | "drama" | "suspense";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly rhythmSummaryKo: string;
  readonly rhythmSummaryEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly defaultBreathNoteKo: string;
  readonly defaultBreathNoteEn: string;
  readonly cuts: readonly CinematicMontageCutSpec[];
}

export interface ResolvedMontageCut {
  readonly id: string;
  readonly cutOrder: number;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly cameraNoteKo: string;
  readonly cameraNoteEn: string;
  readonly shotSize: MontageShotSize;
  readonly focalLengthMm: number;
  readonly cameraTiltDeg: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly gutterAfterPx: number;
  readonly focalPointPx: { readonly x: number; readonly y: number };
  readonly viewportScreenIndex: number;
  readonly holdMs: number;
  readonly transitionKind: StudioAnimaticTransitionKind;
  readonly transitionDurationMs: number;
  readonly startZoom: number;
  readonly endZoom: number;
  readonly panXPercent: number;
  readonly panYPercent: number;
  readonly easing: StudioAnimaticCameraEasing;
  readonly recommendedFxPreset: ActionFxPresetId;
}

export interface CinematicMontagePlan {
  readonly preset: CinematicMontagePreset;
  readonly mobileViewportWidth: number;
  readonly mobileViewportHeight: number;
  readonly topPaddingPx: number;
  readonly bottomPaddingPx: number;
  readonly totalHeightPx: number;
  readonly screenCount: number;
  readonly estimatedScrollSeconds: number;
  readonly averageGutterPx: number;
  readonly cuts: readonly ResolvedMontageCut[];
  readonly sightlinePoints: readonly { readonly x: number; readonly y: number }[];
  readonly sightlinePolylinePoints: string;
  readonly sightlineCubicPathD: string;
  readonly viewBox: string;
}

export interface BuildCinematicMontageOptions {
  readonly presetId: CinematicMontagePresetId;
  readonly mobileViewportWidth?: number;
  readonly gutterScale?: number;
  readonly customGuttersPx?: readonly number[];
  readonly reverseZFlow?: boolean;
}

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const round1 = (value: number): number => Math.round(value * 10) / 10;

function assertFiniteInput(value: number | undefined, label: string): void {
  if (value !== undefined && !Number.isFinite(value)) {
    throw new RangeError(`${label} 값은 유한한 숫자여야 해요.`);
  }
}

export const CINEMATIC_MONTAGE_PRESETS: readonly CinematicMontagePreset[] = Object.freeze([
  Object.freeze({
    id: "action-charge-trio",
    category: "action",
    titleKo: "액션 돌진 3컷",
    titleEn: "Action Charge Trio",
    rhythmSummaryKo: "광각 풀 → 바스트 회전 → 극클로즈업 눈",
    rhythmSummaryEn: "Wide Full → Bust Orbit → Extreme Close-Up Eyes",
    descriptionKo: "공간감 있는 광각 도약에서 출발해 바스트 회전 타격을 거쳐 눈동자 극클로즈업으로 속도를 폭발시켜요.",
    descriptionEn: "Accelerates from a wide launch through a rotating bust lunge into an extreme close-up eye strike.",
    defaultBreathNoteKo: "짧은 간격(120px)으로 가속하고 마지막 눈 컷 전 200px 호흡으로 임팩트를 띄워요.",
    defaultBreathNoteEn: "Tight 120px cadence accelerates into a 200px beat before the final eye impact.",
    cuts: Object.freeze([
      Object.freeze({
        id: "charge-wide",
        cutOrder: 1,
        titleKo: "광각 풀 · 도약 준비",
        titleEn: "Wide Full · Launch Stance",
        cameraNoteKo: "24mm 광각 로우 앵글 · 지면 반동",
        cameraNoteEn: "24mm wide low-angle ground push",
        shotSize: "wide",
        focalLengthMm: 24,
        cameraTiltDeg: -8,
        startZoom: 1.0,
        endZoom: 1.16,
        panXPercent: -6,
        panYPercent: 4,
        easing: "ease-in",
        holdMs: 950,
        transitionKind: "pan",
        transitionDurationMs: 260,
        frameWidthPx: 358,
        frameHeightPx: 236,
        alignment: "left",
        gutterAfterPx: 120,
        focalAnchor: { xRatio: 0.28, yRatio: 0.42 },
        recommendedFxPreset: "parallel-speed-lines",
      }),
      Object.freeze({
        id: "charge-bust-orbit",
        cutOrder: 2,
        titleKo: "바스트 회전 · 궤적 돌진",
        titleEn: "Bust Orbit · Kinetic Rush",
        cameraNoteKo: "50mm 15° 더치 틸트 · 상체 회전",
        cameraNoteEn: "50mm 15° Dutch tilt torso orbit",
        shotSize: "bust",
        focalLengthMm: 50,
        cameraTiltDeg: 15,
        startZoom: 1.14,
        endZoom: 1.44,
        panXPercent: 10,
        panYPercent: -4,
        easing: "ease-out",
        holdMs: 1100,
        transitionKind: "pan",
        transitionDurationMs: 220,
        frameWidthPx: 356,
        frameHeightPx: 274,
        alignment: "right",
        gutterAfterPx: 200,
        focalAnchor: { xRatio: 0.72, yRatio: 0.48 },
        recommendedFxPreset: "motion-afterimage-ghost",
      }),
      Object.freeze({
        id: "charge-eye-ecu",
        cutOrder: 3,
        titleKo: "극클로즈업 눈 · 각성 섬광",
        titleEn: "ECU Eyes · Ignition Flash",
        cameraNoteKo: "105mm 정면 극클로즈업 · 시선 고정",
        cameraNoteEn: "105mm tight eye lock",
        shotSize: "extreme-close-up",
        focalLengthMm: 105,
        cameraTiltDeg: 0,
        startZoom: 1.38,
        endZoom: 1.85,
        panXPercent: 0,
        panYPercent: 0,
        easing: "ease-out-back",
        holdMs: 1600,
        transitionKind: "cut",
        transitionDurationMs: 0,
        frameWidthPx: 390,
        frameHeightPx: 174,
        alignment: "full-bleed",
        gutterAfterPx: 260,
        focalAnchor: { xRatio: 0.5, yRatio: 0.5 },
        recommendedFxPreset: "radial-focus-lines",
      }),
    ]),
  }),
  Object.freeze({
    id: "romance-twoshot-cross",
    category: "romance",
    titleKo: "로맨스 투샷 교차",
    titleEn: "Romance Two-Shot Cross",
    rhythmSummaryKo: "투샷 거리 설정 → 상대 시선 컷 → 감성 클로즈업",
    rhythmSummaryEn: "Two-Shot Distance → Partner Gaze → Intimate Close-Up",
    descriptionKo: "두 인물의 거리감을 먼저 잡고 좌우 시선을 교차시킨 뒤 좁혀진 클로즈업으로 설렘 여운을 남겨요.",
    descriptionEn: "Establishes spacing first, crosses partner eyelines, and resolves on a tender close-up.",
    defaultBreathNoteKo: "140px→180px→240px의 부드러운 호흡 확장으로 감정의 잔향을 길게 이어가요.",
    defaultBreathNoteEn: "Gradually widens gutters (140→180→240px) to sustain romantic resonance.",
    cuts: Object.freeze([
      Object.freeze({
        id: "romance-two-shot",
        cutOrder: 1,
        titleKo: "투샷 · 어긋난 어깨 거리",
        titleEn: "Two-Shot · Shoulder Spacing",
        cameraNoteKo: "50mm 얕은 심도 · 부드러운 역광",
        cameraNoteEn: "50mm shallow depth soft rim",
        shotSize: "wide",
        focalLengthMm: 50,
        cameraTiltDeg: 0,
        startZoom: 1.0,
        endZoom: 1.06,
        panXPercent: -4,
        panYPercent: 0,
        easing: "ease-in-out",
        holdMs: 1850,
        transitionKind: "fade",
        transitionDurationMs: 450,
        frameWidthPx: 344,
        frameHeightPx: 238,
        alignment: "left",
        gutterAfterPx: 140,
        focalAnchor: { xRatio: 0.3, yRatio: 0.44 },
        recommendedFxPreset: "romance-petal-frame",
      }),
      Object.freeze({
        id: "romance-counter-gaze",
        cutOrder: 2,
        titleKo: "리버스 바스트 · 시선 응답",
        titleEn: "Reverse Bust · Answering Gaze",
        cameraNoteKo: "85mm 어깨 너머 리버스 샷",
        cameraNoteEn: "85mm over-the-shoulder reverse",
        shotSize: "bust",
        focalLengthMm: 85,
        cameraTiltDeg: -3,
        startZoom: 1.08,
        endZoom: 1.2,
        panXPercent: 5,
        panYPercent: -2,
        easing: "ease-in-out",
        holdMs: 1700,
        transitionKind: "fade",
        transitionDurationMs: 420,
        frameWidthPx: 330,
        frameHeightPx: 256,
        alignment: "right",
        gutterAfterPx: 180,
        focalAnchor: { xRatio: 0.72, yRatio: 0.46 },
        recommendedFxPreset: "romance-petal-frame",
      }),
      Object.freeze({
        id: "romance-soft-closeup",
        cutOrder: 3,
        titleKo: "감정 클로즈업 · 흔들린 숨결",
        titleEn: "Intimate Close-Up · Breath",
        cameraNoteKo: "105mm 눈맞춤 클로즈업 · 보케 프레임",
        cameraNoteEn: "105mm portrait close-up with bokeh",
        shotSize: "close-up",
        focalLengthMm: 105,
        cameraTiltDeg: 0,
        startZoom: 1.22,
        endZoom: 1.38,
        panXPercent: 0,
        panYPercent: 2,
        easing: "ease-out",
        holdMs: 2200,
        transitionKind: "fade",
        transitionDurationMs: 500,
        frameWidthPx: 356,
        frameHeightPx: 206,
        alignment: "left",
        gutterAfterPx: 240,
        focalAnchor: { xRatio: 0.36, yRatio: 0.52 },
        recommendedFxPreset: "romance-petal-frame",
      }),
    ]),
  }),
  Object.freeze({
    id: "confrontation-backlight-duo",
    category: "drama",
    titleKo: "대치 역광 투컷",
    titleEn: "Confrontation Backlit Duo",
    rhythmSummaryKo: "역광 전신 대치 → 320px 정적 호흡 → 고대비 시선 대립",
    rhythmSummaryEn: "Backlit Standoff → 320px Tension Gap → Tight Clash",
    descriptionKo: "강렬한 역광 실루엣으로 힘의 균형을 먼저 세우고, 넓은 여백 너머 날 선 시선 대결로 꽂아요.",
    descriptionEn: "Frames a backlit silhouette standoff separated by a wide dramatic scroll before locking eyes.",
    defaultBreathNoteKo: "두 컷 사이 320px의 묵직한 세로 여백이 대사 전 침묵의 긴장감을 만들어요.",
    defaultBreathNoteEn: "A weighty 320px vertical silence between the two cuts amplifies standoff tension.",
    cuts: Object.freeze([
      Object.freeze({
        id: "confrontation-silhouette",
        cutOrder: 1,
        titleKo: "역광 로우앵글 · 대치 전경",
        titleEn: "Backlit Low-Angle · Standoff",
        cameraNoteKo: "28mm 로우 앵글 · 역광 실루엣",
        cameraNoteEn: "28mm low-angle rim silhouette",
        shotSize: "extreme-wide",
        focalLengthMm: 28,
        cameraTiltDeg: -4,
        startZoom: 0.94,
        endZoom: 1.05,
        panXPercent: -4,
        panYPercent: 0,
        easing: "ease-in-out",
        holdMs: 2000,
        transitionKind: "pan",
        transitionDurationMs: 360,
        frameWidthPx: 390,
        frameHeightPx: 296,
        alignment: "full-bleed",
        gutterAfterPx: 320,
        focalAnchor: { xRatio: 0.28, yRatio: 0.56 },
        recommendedFxPreset: "impact-shockwave",
      }),
      Object.freeze({
        id: "confrontation-tight-crop",
        cutOrder: 2,
        titleKo: "고대비 시선 대립 · 정면 크롭",
        titleEn: "High-Contrast Eyeline Clash",
        cameraNoteKo: "85mm 수평 분할 크롭 · 날카로운 림라이트",
        cameraNoteEn: "85mm split-horizon eye tension",
        shotSize: "close-up",
        focalLengthMm: 85,
        cameraTiltDeg: 6,
        startZoom: 1.32,
        endZoom: 1.56,
        panXPercent: 6,
        panYPercent: -2,
        easing: "ease-out",
        holdMs: 1950,
        transitionKind: "cut",
        transitionDurationMs: 0,
        frameWidthPx: 368,
        frameHeightPx: 224,
        alignment: "right",
        gutterAfterPx: 280,
        focalAnchor: { xRatio: 0.72, yRatio: 0.46 },
        recommendedFxPreset: "radial-focus-lines",
      }),
    ]),
  }),
  Object.freeze({
    id: "shock-flashback-trio",
    category: "suspense",
    titleKo: "충격 회상 3컷",
    titleEn: "Shock Flashback Trio",
    rhythmSummaryKo: "단서 포착 → 과거 기억 플래시 → 충격 반동 정지",
    rhythmSummaryEn: "Clue Lock → Distorted Memory Flash → Recoil Freeze",
    descriptionKo: "현재의 단서에서 어두운 회상 컷으로 교차한 뒤, 진실을 깨달은 인물의 충격 반동으로 되돌아와요.",
    descriptionEn: "Cuts from a present trigger into a desaturated memory flash and snaps back on realization.",
    defaultBreathNoteKo: "과거 진입(220px)과 현재 복귀 반동(340px)에 비대칭 호흡을 배정해 충격을 극대화해요.",
    defaultBreathNoteEn: "Asymmetric 220px entry and 340px recoil pauses sharpen the psychological shock.",
    cuts: Object.freeze([
      Object.freeze({
        id: "flashback-trigger",
        cutOrder: 1,
        titleKo: "현재 단서 · 동공 수축",
        titleEn: "Present Clue · Pupil Snap",
        cameraNoteKo: "85mm 정지 단서 인서트",
        cameraNoteEn: "85mm trigger insert shot",
        shotSize: "close-up",
        focalLengthMm: 85,
        cameraTiltDeg: -6,
        startZoom: 1.15,
        endZoom: 1.32,
        panXPercent: 6,
        panYPercent: 0,
        easing: "ease-in",
        holdMs: 1450,
        transitionKind: "fade",
        transitionDurationMs: 320,
        frameWidthPx: 338,
        frameHeightPx: 216,
        alignment: "right",
        gutterAfterPx: 220,
        focalAnchor: { xRatio: 0.68, yRatio: 0.44 },
        recommendedFxPreset: "radial-focus-lines",
      }),
      Object.freeze({
        id: "flashback-memory",
        cutOrder: 2,
        titleKo: "회상 플래시 · 왜곡된 기억",
        titleEn: "Flashback · Warped Memory",
        cameraNoteKo: "35mm 부감 왜곡 · 흑백 망점 회상 톤",
        cameraNoteEn: "35mm skewed high-angle halftone flash",
        shotSize: "medium",
        focalLengthMm: 35,
        cameraTiltDeg: 14,
        startZoom: 1.06,
        endZoom: 0.92,
        panXPercent: -8,
        panYPercent: 4,
        easing: "ease-in-out",
        holdMs: 2050,
        transitionKind: "fade",
        transitionDurationMs: 380,
        frameWidthPx: 360,
        frameHeightPx: 258,
        alignment: "left",
        gutterAfterPx: 260,
        focalAnchor: { xRatio: 0.3, yRatio: 0.5 },
        recommendedFxPreset: "arcane-magic-circle",
      }),
      Object.freeze({
        id: "flashback-recoil",
        cutOrder: 3,
        titleKo: "충격 반동 · 숨 멈춤 컷",
        titleEn: "Shock Recoil · Breathless Stop",
        cameraNoteKo: "50mm 줌백 반동 · 여백 낙하",
        cameraNoteEn: "50mm quick dolly-out recoil",
        shotSize: "bust",
        focalLengthMm: 50,
        cameraTiltDeg: -10,
        startZoom: 1.28,
        endZoom: 1.08,
        panXPercent: 4,
        panYPercent: -3,
        easing: "ease-out-back",
        holdMs: 1850,
        transitionKind: "cut",
        transitionDurationMs: 0,
        frameWidthPx: 368,
        frameHeightPx: 276,
        alignment: "right",
        gutterAfterPx: 340,
        focalAnchor: { xRatio: 0.66, yRatio: 0.48 },
        recommendedFxPreset: "impact-shockwave",
      }),
    ]),
  }),
  Object.freeze({
    id: "cliffhanger-ending-cut",
    category: "suspense",
    titleKo: "클리프행어 엔딩컷",
    titleEn: "Cliffhanger Ending Cut",
    rhythmSummaryKo: "안도 미디엄 → 420px 스크롤 공백 → 충격 엔딩컷",
    rhythmSummaryEn: "False Calm → 420px Scroll Void → Shock Ending Cut",
    descriptionKo: "평온한 장면 뒤 최대 420px 스크롤 여백으로 독자의 손가락을 늦춘 순간, 풀블리드 엔딩컷을 터뜨려요.",
    descriptionEn: "Lulls readers with calm framing and a full 420px scroll void before dropping a full-bleed twist cut.",
    defaultBreathNoteKo: "최대 여백 420px이 스마트폰 1스크린을 비워 다음 회차 클릭 욕구를 최고조로 올려요.",
    defaultBreathNoteEn: "The maximum 420px gutter clears a full mobile breath before the episode-end reveal.",
    cuts: Object.freeze([
      Object.freeze({
        id: "cliff-false-calm",
        cutOrder: 1,
        titleKo: "일상 안도 · 거짓 평온",
        titleEn: "False Calm · Quiet Beat",
        cameraNoteKo: "50mm 정적인 아이레벨",
        cameraNoteEn: "50mm steady eye-level hold",
        shotSize: "medium",
        focalLengthMm: 50,
        cameraTiltDeg: 0,
        startZoom: 1.0,
        endZoom: 0.96,
        panXPercent: 0,
        panYPercent: 0,
        easing: "linear",
        holdMs: 1950,
        transitionKind: "fade",
        transitionDurationMs: 420,
        frameWidthPx: 334,
        frameHeightPx: 226,
        alignment: "left",
        gutterAfterPx: 420,
        focalAnchor: { xRatio: 0.34, yRatio: 0.46 },
        recommendedFxPreset: "romance-petal-frame",
      }),
      Object.freeze({
        id: "cliff-ominous-cue",
        cutOrder: 2,
        titleKo: "불길한 징조 · 시선 이탈",
        titleEn: "Ominous Detail · Off-Axis",
        cameraNoteKo: "85mm 좁은 크롭 · 그림자 침입",
        cameraNoteEn: "85mm narrow shadow intrusion",
        shotSize: "close-up",
        focalLengthMm: 85,
        cameraTiltDeg: 8,
        startZoom: 1.1,
        endZoom: 1.32,
        panXPercent: 8,
        panYPercent: 3,
        easing: "ease-in",
        holdMs: 1300,
        transitionKind: "pan",
        transitionDurationMs: 280,
        frameWidthPx: 316,
        frameHeightPx: 184,
        alignment: "right",
        gutterAfterPx: 360,
        focalAnchor: { xRatio: 0.72, yRatio: 0.52 },
        recommendedFxPreset: "motion-afterimage-ghost",
      }),
      Object.freeze({
        id: "cliff-final-hook",
        cutOrder: 3,
        titleKo: "엔딩 훅 · 전면 충격 컷",
        titleEn: "Ending Hook · Full-Bleed Twist",
        cameraNoteKo: "105mm 풀블리드 정면 · 다음 화로 절단",
        cameraNoteEn: "105mm full-bleed smash cut",
        shotSize: "extreme-close-up",
        focalLengthMm: 105,
        cameraTiltDeg: -5,
        startZoom: 1.48,
        endZoom: 1.92,
        panXPercent: 0,
        panYPercent: -4,
        easing: "ease-out-back",
        holdMs: 2500,
        transitionKind: "cut",
        transitionDurationMs: 0,
        frameWidthPx: 390,
        frameHeightPx: 310,
        alignment: "full-bleed",
        gutterAfterPx: 280,
        focalAnchor: { xRatio: 0.5, yRatio: 0.44 },
        recommendedFxPreset: "impact-shockwave",
      }),
    ]),
  }),
]);

export function getCinematicMontagePreset(id: CinematicMontagePresetId): CinematicMontagePreset {
  const found = CINEMATIC_MONTAGE_PRESETS.find((preset) => preset.id === id);
  if (!found) {
    throw new RangeError(`등록되지 않은 시네마틱 몽타주 프리셋이에요: ${id}`);
  }
  return found;
}

function resolveCutX(
  alignment: CinematicMontageCutSpec["alignment"],
  cutWidth: number,
  viewportWidth: number,
  reverseZFlow: boolean,
): number {
  if (alignment === "full-bleed" || cutWidth >= viewportWidth) return 0;
  const sideMargin = 16;
  const effectiveAlignment =
    reverseZFlow && alignment === "left"
      ? "right"
      : reverseZFlow && alignment === "right"
        ? "left"
        : alignment;
  if (effectiveAlignment === "left") return sideMargin;
  if (effectiveAlignment === "right") return Math.max(sideMargin, viewportWidth - cutWidth - sideMargin);
  return Math.round((viewportWidth - cutWidth) / 2);
}

function buildCubicSightlinePath(points: readonly { readonly x: number; readonly y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;
  const commands: string[] = [`M ${points[0]!.x} ${points[0]!.y}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const cur = points[i]!;
    const next = points[i + 1]!;
    const midY = round1((cur.y + next.y) / 2);
    commands.push(`C ${cur.x} ${midY}, ${next.x} ${midY}, ${next.x} ${next.y}`);
  }
  return commands.join(" ");
}

/**
 * 선택한 시네마틱 몽타주 프리셋으로 모바일 390px 세로스크롤 레이아웃(80px~420px 여백) 및
 * Z자 시선 유도선 SVG 경로를 계산한다.
 */
export function buildCinematicMontagePlan(options: BuildCinematicMontageOptions): CinematicMontagePlan {
  assertFiniteInput(options.mobileViewportWidth, "모바일 뷰포트 폭");
  assertFiniteInput(options.gutterScale, "세로 여백 배율");
  if (options.customGuttersPx) {
    for (const gutter of options.customGuttersPx) {
      assertFiniteInput(gutter, "사용자 지정 세로 여백");
    }
  }

  const preset = getCinematicMontagePreset(options.presetId);
  const mobileViewportWidth = Math.round(clamp(options.mobileViewportWidth ?? MOBILE_VIEWPORT_WIDTH_PX, 320, 720));
  const gutterScale = clamp(options.gutterScale ?? 1.0, 0.3, 2.5);
  const reverseZFlow = Boolean(options.reverseZFlow);
  const scaleFactor = mobileViewportWidth / MOBILE_VIEWPORT_WIDTH_PX;

  const topPaddingPx = 32;
  const bottomPaddingPx = 48;
  let cursorY = topPaddingPx;
  const resolvedCuts: ResolvedMontageCut[] = [];

  for (let index = 0; index < preset.cuts.length; index += 1) {
    const spec = preset.cuts[index]!;
    const width = Math.min(mobileViewportWidth, Math.round(spec.frameWidthPx * scaleFactor));
    const height = Math.round(spec.frameHeightPx * scaleFactor);
    const x = resolveCutX(spec.alignment, width, mobileViewportWidth, reverseZFlow);
    const rawGutter =
      options.customGuttersPx?.[index] !== undefined
        ? options.customGuttersPx[index]!
        : spec.gutterAfterPx * gutterScale;
    const gutterAfterPx = Math.round(clamp(rawGutter, MIN_MOBILE_GUTTER_PX, MAX_MOBILE_GUTTER_PX));
    const anchorXRatio = reverseZFlow ? 1 - spec.focalAnchor.xRatio : spec.focalAnchor.xRatio;
    const focalPointPx = {
      x: round1(x + width * anchorXRatio),
      y: round1(cursorY + height * spec.focalAnchor.yRatio),
    };
    const viewportScreenIndex = Math.floor(cursorY / MOBILE_VIEWPORT_HEIGHT_PX) + 1;

    resolvedCuts.push({
      id: spec.id,
      cutOrder: spec.cutOrder,
      titleKo: spec.titleKo,
      titleEn: spec.titleEn,
      cameraNoteKo: spec.cameraNoteKo,
      cameraNoteEn: spec.cameraNoteEn,
      shotSize: spec.shotSize,
      focalLengthMm: spec.focalLengthMm,
      cameraTiltDeg: spec.cameraTiltDeg,
      x,
      y: cursorY,
      width,
      height,
      gutterAfterPx,
      focalPointPx,
      viewportScreenIndex,
      holdMs: spec.holdMs,
      transitionKind: spec.transitionKind,
      transitionDurationMs: spec.transitionDurationMs,
      startZoom: spec.startZoom,
      endZoom: spec.endZoom,
      panXPercent: reverseZFlow ? -spec.panXPercent : spec.panXPercent,
      panYPercent: spec.panYPercent,
      easing: spec.easing,
      recommendedFxPreset: spec.recommendedFxPreset,
    });

    cursorY += height + gutterAfterPx;
  }

  const totalHeightPx = cursorY + bottomPaddingPx;
  const sightlinePoints = resolvedCuts.map((cut) => cut.focalPointPx);
  const sightlinePolylinePoints = sightlinePoints.map((pt) => `${pt.x},${pt.y}`).join(" ");
  const sightlineCubicPathD = buildCubicSightlinePath(sightlinePoints);
  const averageGutterPx = Math.round(
    resolvedCuts.reduce((sum, cut) => sum + cut.gutterAfterPx, 0) / Math.max(1, resolvedCuts.length),
  );
  const estimatedScrollSeconds = round1(totalHeightPx / 450);

  return {
    preset,
    mobileViewportWidth,
    mobileViewportHeight: MOBILE_VIEWPORT_HEIGHT_PX,
    topPaddingPx,
    bottomPaddingPx,
    totalHeightPx,
    screenCount: round1(totalHeightPx / MOBILE_VIEWPORT_HEIGHT_PX),
    estimatedScrollSeconds,
    averageGutterPx,
    cuts: resolvedCuts,
    sightlinePoints,
    sightlinePolylinePoints,
    sightlineCubicPathD,
    viewBox: `0 0 ${mobileViewportWidth} ${totalHeightPx}`,
  };
}

export {
  renderCinematicMontageSvg,
  buildAnimaticSegmentsFromMontage,
  buildMontagePageMetaPatches,
  applyCinematicMontagePageMeta,
} from "./cinematic-montage-adapters";
