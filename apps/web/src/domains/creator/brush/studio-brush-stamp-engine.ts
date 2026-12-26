/**
 * Stamp-based brush engine (canvas2d).
 *
 * 에어브러시·연필·잉크·수채 마커를 dab(도장) 시퀀스로 그린다. 프로급 드로잉 앱들의 공통
 * 구조로, 증분 렌더링(새 dab 만 추가)과 자연스럽게 맞는다 — 라이브 오버레이와 커밋 렌더가
 * 이 모듈의 같은 함수를 사용해 픽셀 규약이 완전히 일치한다.
 *
 * 결정성 계약: 모든 무작위 요소(연필 그레인 지터 등)는 스탬프 인덱스에서 유도한 해시로만
 * 만든다. 같은 입력(points/pressures/style)이면 증분이든 전체 재생이든 동일한 픽셀이 나온다.
 * 이 계약 덕에 뷰포트 리플레이·커밋 핸드오프에서 획의 모양이 변하지 않는다.
 *
 * Hybrid OSS tips: airbrush/watercolor tip pixels come from studio-oss-brush-kernels
 * (Klecks multi-octave spray/chalk DNA + equal-area scatter), not pure CSS gradients.
 */

import {
  isStudioCc0MypaintPresetBrushId,
  resolveStudioCc0MypaintDabDynamicsStyle,
  resolveStudioCc0MypaintStampBrushKind,
  studioLibmypaintLinearizedDabAlpha,
  resolveStudioCc0MypaintStampTuning,
} from "../assets/cc0-mypaint-stamp-tuning";
import {
  getCachedDabTipEntry,
  quantizeStampTipBakeRadius,
  resetStudioStampDabTipCanvasCacheForTests,
  STUDIO_STAMP_DAB_TIP_CACHE_MAX_SIZE,
  STUDIO_STAMP_TIP_MIPMAP_BUCKETS,
  studioStampDabTipCacheStatsForTests,
  studioStampDabTipCanvasCacheSizeForTests,
  studioStampOssTipCoverage,
} from "./studio-brush-dry-tooth-cache";
import { resolveStudioBrushEngineLaneStampTuning } from "./studio-brush-engine-lane-catalog";
import {
  getStudioPaperPresetV1,
  isStudioPaperPresetIdV1,
  resolveStudioPaperDepositScaleV1,
} from "./studio-paper-media-profile";
import type {
  StudioStampBrushKind,
  StudioStampOssTexturedTipKind,
} from "./studio-brush-dry-tooth-cache";
import type { StudioBrushEngineLaneStampTuning } from "./studio-brush-engine-lane-catalog";
import type { StudioCc0MypaintDabDynamicsStyle } from "../assets/cc0-mypaint-stamp-tuning";
import type {
  StudioPaperMediumV1,
  StudioPaperPresetIdV1,
  StudioPaperPresetV1,
} from "./studio-paper-media-profile";

export type { StudioStampBrushKind, StudioStampOssTexturedTipKind };
export {
  quantizeStampTipBakeRadius,
  resetStudioStampDabTipCanvasCacheForTests,
  STUDIO_STAMP_DAB_TIP_CACHE_MAX_SIZE,
  STUDIO_STAMP_TIP_MIPMAP_BUCKETS,
  studioStampDabTipCacheStatsForTests,
  studioStampDabTipCanvasCacheSizeForTests,
  studioStampOssTipCoverage,
};
/**
 * One logical stamp stroke may be replayed from an imported/collaborative document. A finite cap
 * prevents a single enormous segment from monopolising the main thread while remaining far above
 * the amount of detail visible in a normal Studio viewport.
 */
export const STUDIO_STAMP_BRUSH_MAX_DABS = 100_000;
/** 스탬프 엔진을 쓰는 브러시 프리셋 id → 종류. 그 외 id 는 null(기존 패밀리 파이프라인). */
export function resolveStudioStampBrushKind(brushId: string | undefined): StudioStampBrushKind | null {
  if (!brushId) return null;
  // CC0 MyPaint verbatim import pool (`mypaint-cc0--*`): each registered preset pins one of the
  // EXISTING verified stamp kinds (charcoal/pencil/ink/watercolor/mypaint/airbrush/pastel) as its
  // retained pixel authority. Unregistered suffixes resolve to null — this module never guesses a
  // renderer for them; the selection layer's fail-closed contract (selection-invalidated) applies.
  const cc0Kind = resolveStudioCc0MypaintStampBrushKind(brushId);
  if (cc0Kind) return cc0Kind;
  switch (brushId) {
    case "ink-brush":
      return "ink";
    case "airbrush-fine":
    case "airbrush-soft":
      return "airbrush";
    case "pencil-grain":
      return "pencil";
    case "wash-brush":
      return "watercolor";
    case "mypaint-smudge-oil":
    case "mypaint-watercolor-expressive":
      return "mypaint";
    case "krita-auto-soft":
    case "krita-dual-pattern":
      return "krita-auto";
    case "gouache--flat-stamp":
      return "ink";
    case "watercolor--edge-stamp":
      return "watercolor";
    case "airbrush--stamp-soft":
      return "airbrush";
    case "pencil--stamp-grain":
      return "pencil";
    // 검증된 OSS 드라이 미디어 스탬프 레인(의도적 유사 변종). 코어 id(crayon/chalk/charcoal/
    // pastel)는 dynamic-dabs 엔진 계약을 유지하고, `--*-stamp` 레인만 이 walker를 탄다 —
    // 같은 재료라도 스탬프 beds 의 필기감(겹침 빌드업·왁스 골)이 달라 둘 다 제품 가치가 있다.
    case "crayon--klecks-stamp":
      return "crayon";
    case "chalk--klecks-stamp":
      return "chalk";
    case "charcoal--mypaint-stamp":
      return "charcoal";
    case "pastel--soft-stamp":
      return "pastel";
    default:
      return null;
  }
}
// ---------------------------------------------------------------------------
// Opt-in W7 paper tooth program — dry stamp lanes (2026-08-13 brush quality wave, F1)
// ---------------------------------------------------------------------------
/**
 * 카탈로그 스탬프 튜닝이 레인별로 핀하는 종이 프로그램 id.
 * wetEdgeBloomProgramId 와 같은 규약: 프로그램 id 가 없는 레인의 dab 계획은 종이 배선
 * 이전과 비트 단위로 동일하다(회귀 테스트가 이 계약을 고정한다).
 */
export type StudioStampPaperProgramId = "dry-peak-catch-v1";
export interface StudioStampPaperProgram {
  /**
   * 프로그램이 실제로 렌더하는 매체만 등재한다(레인 정직성 정책). 미등재 kind 로 프로그램을
   * 핀해도 결합이 만들어지지 않아 정확한 항등으로 fail-closed 한다.
   */
  readonly mediumByKind: Readonly<
    Partial<Record<StudioStampBrushKind, StudioPaperMediumV1>>
  >;
  /** 레인이 종이를 고정하지 않았을 때의 기본 낱장 — W7 기본 지도에서 유도한 값. */
  readonly defaultPresetIdByKind: Readonly<
    Partial<Record<StudioStampBrushKind, StudioPaperPresetIdV1>>
  >;
}
/**
 * dry-peak-catch-v1: W7 peak-catch(건식) — 저필압은 종이 봉우리에만 안료가 걸리고
 * (드라이브러시 스파클), 고필압은 골까지 메운다. 기본 낱장은 크레용·초크·목탄이 판화지
 * (깊은 알갱이 이빨), 파스텔이 켄트지(고운 미세 이빨)다.
 */
export const STUDIO_STAMP_PAPER_PROGRAMS: Readonly<
  Record<StudioStampPaperProgramId, StudioStampPaperProgram>
> = Object.freeze({
  "dry-peak-catch-v1": Object.freeze({
    mediumByKind: Object.freeze({
      pencil: "pencil",
      crayon: "crayon",
      chalk: "chalk",
      charcoal: "charcoal",
      pastel: "pastel",
    }),
    defaultPresetIdByKind: Object.freeze({
      pencil: "kent",
      crayon: "printmaking",
      chalk: "printmaking",
      charcoal: "printmaking",
      pastel: "kent",
    }),
  }),
});
export function resolveStudioStampPaperProgram(programId: string | null | undefined,): StudioStampPaperProgram | null {
  if (!programId) return null;
  return (
    STUDIO_STAMP_PAPER_PROGRAMS as Record<string, StudioStampPaperProgram>
  )[programId] ?? null;
}
/** 스타일에 상주하는 해석 완료 종이 결합 — 프로그램을 핀한 레인의 스타일만 이 필드를 가진다. */
export interface StudioStampPaperGrainStyle {
  readonly programId: StudioStampPaperProgramId;
  readonly presetId: StudioPaperPresetIdV1;
  readonly preset: StudioPaperPresetV1;
  readonly medium: StudioPaperMediumV1;
  /** (programId, presetId)에서 유도한 결정적 낱장 시드 — 같은 레인·같은 종이 = 같은 낱장. */
  readonly seed: number;
}

/**
 * 낱장 시드 — FNV-1a(programId:presetId). 종이는 문서에 깔린 한 장이므로 획·시각과 무관하게
 * 고정이어야 라이브 오버레이·커밋 재생·SVG 내보내기가 같은 이빨 패턴을 읽는다.
 */
function studioStampPaperSheetSeed(programId: string, presetId: string): number {
  const key = `${programId}:${presetId}`;
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * 레인 스탬프 튜닝의 종이 핀을 스타일 결합으로 해석한다. 프로그램 미핀, 미등재 kind,
 * 알 수 없는 프리셋 id 는 전부 null(정확한 항등)로 fail-closed 한다.
 */
const STAMP_PAPER_GRAIN_STYLE_CACHE = new Map<string, StudioStampPaperGrainStyle>();

export function resolveStudioStampPaperGrainStyle(kind: StudioStampBrushKind, lane: Pick<StudioBrushEngineLaneStampTuning, "paperProgramId" | "paperPresetId"> | null): StudioStampPaperGrainStyle | null {
  const programId = lane?.paperProgramId, program = resolveStudioStampPaperProgram(programId);
  if (!programId || !program) return null;
  const medium = program.mediumByKind[kind], presetId = lane?.paperPresetId ?? program.defaultPresetIdByKind[kind];
  if (!medium || !isStudioPaperPresetIdV1(presetId)) return null;
  const key = `${kind}|${programId}|${presetId}`, cached = STAMP_PAPER_GRAIN_STYLE_CACHE.get(key);
  if (cached) return cached;
  const style = Object.freeze({ programId, presetId, preset: getStudioPaperPresetV1(presetId), medium, seed: studioStampPaperSheetSeed(programId, presetId) });
  STAMP_PAPER_GRAIN_STYLE_CACHE.set(key, style);
  return style;
}

/**
 * W7 peak-catch 침착 스케일(0..1) — 핀된 레인의 dab 알파에 곱한다. 순수·결정적:
 * 같은 (paper, x, y, pressure)는 항상 같은 값이라 증분/재생/SVG 픽셀 규약이 유지된다.
 *
 * 종이는 문서 좌표에 고정된 낱장이다(웻 레인·다이나믹 레인의 종이 침착과 동일 규약).
 * 대칭 팬도 이 규약을 따른다: Canvas(studio-stamp-symmetry-rendering)와 SVG 내보내기가
 * 똑같이 변환된 변주 좌표로 dab 을 재계획하므로, 비항등 대칭 사본도 두 표면에서 같은
 * 문서 위치의 이빨을 읽는다(다이나믹 레인의 변주별 계획과 동일한 정합 방식).
 */
function stampPaperDepositScale(
  paper: StudioStampPaperGrainStyle,
  x: number,
  y: number,
  pressure: number,
): number {
  // Scalar fast path (2026-08-14): byte-identical to
  // `resolveStudioPaperMediaModulationV1({...}).depositScale` — the two share one
  // deposit-math source — but allocates no per-dab input/result objects. The
  // planner reads only depositScale, thousands of times per long stroke.
  //
  // Floored, because this gate is sampled ONCE at the dab centre and multiplied into the whole
  // dab's alpha, while the height field it samples is locked to document position and has a
  // correlation length larger than the smallest dab. When a trough is several tooth-cells wide,
  // every dab whose centre lands in it is multiplied to exactly zero together — measured on the
  // printmaking sheet, 38 consecutive dabs died at once, leaving 47.5px of literally uncovered
  // canvas on a 16px stroke. That is not texture; it is the mark being deleted, and no amount of
  // extra dabs can fill it because the gate does not move with the dab index.
  //
  // Tooth may thin a dab. It must not extinguish it. At this floor the longest dead run goes to
  // zero and the minimum dab alpha to 0.089, while peak-to-trough contrast stays 8.3:1 so the
  // drybrush sparkle survives. Only the paper modulation is floored — the stamp's own coverage
  // kernel is never touched.
  return STAMP_PAPER_DEPOSIT_FLOOR
    + (1 - STAMP_PAPER_DEPOSIT_FLOOR) * resolveStudioPaperDepositScaleV1(
      paper.medium,
      paper.preset,
      pressure,
      x,
      y,
      paper.seed,
    );
}

/** Smallest share of a dab's alpha the paper gate may leave standing. See above. */
const STAMP_PAPER_DEPOSIT_FLOOR = 0.12;

export interface StudioStampBrushStyle {
  readonly kind: StudioStampBrushKind;
  readonly color: string;
  /** 문서 px 기준 기본 지름(스트로크 굵기 슬라이더와 동일 단위). */
  readonly size: number;
  /** 전체 획 불투명도(0..1) — dab flow 와 곱해진다. */
  readonly opacity: number;
  /** dab 하나의 도포량(0..1). 낮을수록 겹칠수록 진해지는 빌드업 브러시가 된다. */
  readonly flow: number;
  /** 팁 경도(0..1): 1=가장자리 선명, 0=가장 부드러운 페더. */
  readonly hardness: number;
  /** 필압 0에서의 크기 비율(0..1) — Min size. */
  readonly minSizeRatio: number;
  /**
   * dab 지름 대비 스탬프 간격 비율.
   * 생략 시 kind 기본값(STAMP_SPACING_RATIO)을 사용한다.
   */
  readonly spacingRatio?: number;
  /**
   * W7 종이 결합(peak-catch). 카탈로그 튜닝이 paperProgramId 를 핀한 레인에서만 존재하며,
   * 없으면 dab 알파 산식이 종이 배선 이전과 비트 단위로 같다.
   */
  readonly paperGrain?: StudioStampPaperGrainStyle;
  /**
   * CC0 MyPaint 프리셋 dab 물리(옵트인, `mypaint-cc0--*` 전용) — libmypaint opaque_linearize
   * 알파 선형화 + offset/radius_by_random 산란. paperGrain 과 같은 규약: 필드가 없으면 dab
   * 계획이 이 배선 이전과 비트 단위로 동일하다(기존 브러시 byte-identity 계약).
   */
  readonly mypaintCc0Dynamics?: StudioCc0MypaintDabDynamicsStyle;
  /** Brush tip texture rotation mode. */
  readonly tipRotation?: "fixed" | "stroke-direction" | "random-jitter";
  /** Maximum jitter in radians for random-jitter mode. */
  readonly tipRotationJitter?: number;
  readonly inkDepletion?: {
    /** Initial ink charge, 0-1. Default 1 (fully loaded). */
    initialCharge: number;
    /** Rate of ink drain per unit arc-length spacing. 0 = no depletion. */
    drainRate: number;
    /** Minimum opacity multiplier when ink is depleted. 0-1. */
    minimumFlow: number;
  };
}

/** dab 지름 대비 스탬프 간격 비율 — 종류별 질감을 만드는 1차 변수. */
const STAMP_SPACING_RATIO: Record<StudioStampBrushKind, number> = {
  // Klecks/Kleki airbrush: dense soft dabs keep the mist continuous.
  airbrush: 0.12,
  pencil: 0.24,
  ink: 0.32,
  // Wet wash: dense stations so the OSS wet-edge ring forms a continuous front.
  watercolor: 0.09,
  mypaint: 0.2,
  "krita-auto": 0.15,
  // Verified dry-media stamps: denser than pencil so wax/chalk beds stay continuous without
  // polygon union expansion.
  crayon: 0.16,
  chalk: 0.14,
  charcoal: 0.18,
  pastel: 0.13,
};

/** 종류별 기본 파라미터 — UI 슬라이더의 초기값이자 스타일 미지정 필드의 폴백. */
export const STUDIO_STAMP_BRUSH_DEFAULTS: Record<
  StudioStampBrushKind,
  Pick<StudioStampBrushStyle, "flow" | "hardness" | "minSizeRatio">
> = {
  // Klecks spray DNA: low per-dab flow so grit tip builds by overlap.
  airbrush: { flow: 0.16, hardness: 0.06, minSizeRatio: 0.7 },
  pencil: { flow: 0.62, hardness: 0.85, minSizeRatio: 0.35 },
  ink: { flow: 1, hardness: 1, minSizeRatio: 0.08 },
  watercolor: { flow: 0.26, hardness: 0.28, minSizeRatio: 0.55 },
  mypaint: { flow: 0.75, hardness: 0.6, minSizeRatio: 0.25 },
  "krita-auto": { flow: 0.85, hardness: 0.75, minSizeRatio: 0.3 },
  // Wax scrape: moderate flow so tooth builds without flooding.
  crayon: { flow: 0.72, hardness: 0.88, minSizeRatio: 0.4 },
  // Klecks chalk powder: lower flow, soft mineral rim.
  chalk: { flow: 0.38, hardness: 0.22, minSizeRatio: 0.55 },
  // libmypaint charcoal DNA: higher grit, medium hardness.
  charcoal: { flow: 0.55, hardness: 0.48, minSizeRatio: 0.32 },
  // Krita soft pastel cake.
  pastel: { flow: 0.48, hardness: 0.35, minSizeRatio: 0.5 },
};

/** 사용자 조절 가능한 스탬프 파라미터(부분 지정) — DrawEl.stamp 로 획에 영속화된다. */
export interface StudioStampBrushTuning {
  readonly flow?: number;
  readonly hardness?: number;
  readonly minSize?: number;
}

/** 종류별 기본값 위에 획 단위 튜닝을 얹어 최종 스타일을 만든다(값은 0..1 로 클램프). */
export function resolveStudioStampBrushStyle(
  kind: StudioStampBrushKind,
  base: { color: string; size: number; opacity: number },
  tuning?: StudioStampBrushTuning | null,
  brushId?: string | null,
): StudioStampBrushStyle {
  const defaults = STUDIO_STAMP_BRUSH_DEFAULTS[kind];
  const lane = resolveStudioBrushEngineLaneStampTuning(brushId);
  // CC0 MyPaint 프리셋(`mypaint-cc0--*` 등록 id)만 verbatim 튜닝 소스를 쓴다. 그 외 id 는
  // null 이라 아래의 모든 산식이 기존 표현식과 문자 그대로 같은 값을 낸다(byte-identity).
  const cc0 = brushId && isStudioCc0MypaintPresetBrushId(brushId)
    ? resolveStudioCc0MypaintStampTuning(brushId)
    : null;
  const pick = (value: number | undefined, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(1, Math.max(0, value))
      : fallback;
  const sizeScale = cc0?.sizeScale ?? lane?.sizeScale ?? 1;
  // 종이 프로그램 핀은 레인 카탈로그 전용이다 — 핀이 없으면 필드 자체가 없어서 dab 계획이
  // 종이 배선 이전과 비트 단위로 같다(비핀 레인 회귀 계약).
  const paperGrain = resolveStudioStampPaperGrainStyle(kind, lane);
  const flow = Math.max(0.03, pick(tuning?.flow, cc0?.flow ?? lane?.flow ?? defaults.flow));
  // CC0 프리셋의 dab 간격은 sparse 스플래터(간격 > 1 지름)까지 유효하다 — 전용 클램프 [0.03, 4].
  const spacingRatio = cc0
    ? Math.max(0.03, Math.min(4, cc0.spacingRatio))
    : Math.max(0.03, Math.min(1, lane?.spacingRatio ?? STAMP_SPACING_RATIO[kind]));
  // 사용자가 flow 를 튜닝하면 선형화도 그 값 기준으로 다시 푼다(목표 채도 재해석).
  const mypaintCc0Dynamics = cc0
    ? resolveStudioCc0MypaintDabDynamicsStyle(cc0, flow)
    : null;
  return {
    kind,
    color: base.color,
    size: Math.max(1, base.size * sizeScale),
    opacity: Math.min(1, Math.max(0, base.opacity)),
    flow,
    hardness: pick(tuning?.hardness, cc0?.hardness ?? lane?.hardness ?? defaults.hardness),
    minSizeRatio: pick(
      tuning?.minSize,
      cc0?.minSizeRatio ?? lane?.minSizeRatio ?? defaults.minSizeRatio,
    ),
    spacingRatio,
    ...(paperGrain ? { paperGrain } : {}),
    ...(mypaintCc0Dynamics ? { mypaintCc0Dynamics } : {}),
  };
}

/** 스탬프 인덱스 → [0,1) 결정적 지터. 증분/재생 동일성을 위해 Math.random 금지. */
export function stampJitter(seed: number, salt: number): number {
  let h = (Math.imul(seed + 1, 374761393) + Math.imul(salt + 1, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function normalizedPressure(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? clamp01(value) : 0.5;
}

function normalizedDabLimit(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return STUDIO_STAMP_BRUSH_MAX_DABS;
  }
  return Math.min(STUDIO_STAMP_BRUSH_MAX_DABS, Math.max(0, Math.floor(value)));
}

function pressureRadius(style: StudioStampBrushStyle, pressure: number): number {
  const ratio = clamp01(style.minSizeRatio) + (1 - clamp01(style.minSizeRatio)) * clamp01(pressure);
  return Math.max(0.35, (style.size / 2) * ratio);
}

/**
 * 잉크 브러시의 속도 감쇠: 빠르게 그을수록 가늘어진다(리얼 딥펜 규약).
 * speed 는 "샘플 간 이동 거리 / 기본 크기" 무차원 값.
 */
function inkVelocityFactor(normalizedSpeed: number): number {
  return Math.min(1, Math.max(0.35, 1.12 - normalizedSpeed * 0.22));
}

/**
 * 획 머리에서 속도 감쇠가 완전히 붙는 데 걸리는 dab 수.
 *
 * 시작 도트(stampDotPlan)에는 속도가 없다 — 펜이 막 닿은 순간이라 정지 상태이고, 정지한 촉이
 * 제 굵기로 찍히는 건 맞다. 문제는 바로 다음 dab 이 이미 측정된 전체 속도로 감쇠된다는 것이다.
 * inkVelocityFactor 의 하한이 0.35 이므로 도트가 본문보다 최대 2.857배 굵어지고, 빠르게 그은
 * 잉크 획은 예외 없이 머리에 혹이 붙는다 — 한 dab 만에 1.470배가 떨어지는 게 실측값이다.
 *
 * 도트를 얇게 만드는 대신(그리는 시점에 아직 속도를 알 수 없다) 감쇠를 1에서 실측값까지
 * 끌어내린다. 펜이 순간이동하지 않고 가속하는 셈이라 머리가 제 굵기에서 본문 굵기로 자연스럽게
 * 빠지고, 탭 한 번은 지금과 똑같이 제 굵기로 남는다.
 *
 * 보간은 속도가 아니라 감쇠 계수를, 그것도 기하적으로 한다. 속도를 램프시키면 계수가 속도에
 * 선형이고 0.35 에서 잘리는 탓에 빠른 획일수록 전 구간이 한두 dab 에 몰려 램프가 무의미해진다
 * (속도 3.75 에서 dab 당 최대 2.46배). 계수를 f^t 로 걸면 dab 당 비율이 (1/f)^(1/N) 로 항상
 * 같아서, 어떤 속도에서도 균일하게 열린다 — 최악인 f=0.35, N=5 에서 1.23배다.
 *
 * dab 간격은 반지름에 비례하므로 dab 수로 세면 램프 길이가 브러시 크기에 따라 알아서 늘고
 * 준다. 잉크 간격 0.32 기준 5 dab 은 획 폭의 약 1.6배다. state.stampIndex 만 읽으므로 라이브
 * 오버레이·커밋 재생·SVG 내보내기가 같은 값을 본다.
 */
const INK_HEAD_VELOCITY_EASE_DABS = 5;

export function studioStampInkSpeedFactor(
  style: StudioStampBrushStyle,
  normalizedSpeed: number,
  stampIndex: number,
): number {
  if (style.kind !== "ink") return 1;
  const settled = inkVelocityFactor(normalizedSpeed);
  const t = Math.min(1, Math.max(0, stampIndex / INK_HEAD_VELOCITY_EASE_DABS));
  return settled ** t;
}

export interface StudioStampWalkerState {
  lastX: number;
  lastY: number;
  lastPressure: number;
  /** 다음 스탬프까지 남은 거리(이월). */
  residual: number;
  /** 지금까지 찍은 스탬프 수 — 결정적 지터의 시드. */
  stampIndex: number;
}

/**
 * Canvas와 SVG가 공유하는 논리 dab. 연필의 종이 그레인 점이나 수채의 웻엣지 링처럼
 * 종류별 세부 마크는 이 한 dab에서 결정적으로 파생한다.
 */
export interface StudioStampBrushDab {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly alpha: number;
  /** 결정적 그레인 지터 시드. 시작 탭은 항상 0이다. */
  readonly index: number;
  /**
   * 납작 촉(chisel/nib) 기하 — `radius`가 장축, 이 값이 단축이다.
   *
   * 두 필드는 **함께 있거나 함께 없다**. 없으면 dab 은 정원이고 계획은 기존과 비트 동일하다
   * (`elliptical_dab_ratio` 를 선언하지 않은 모든 브러시가 그대로 유지된다). 이 기하가 실행되지
   * 않던 동안 CC0 캘리그래피(ratio 5.46)와 광폭 마커(ratio 10.0)는 상류 .myb 가 명확히 다른데도
   * 렌더 거리 0.186 으로 서로 붙어 있었다 — 두 매체를 실제로 가르는 것이 바로 이 납작함이다.
   */
  readonly radiusY?: number;
  /** 장축 방향(라디안). `radiusY` 와 함께만 존재한다. */
  readonly angleRadians?: number;
  /** Brush tip texture rotation */
  readonly tipRotationRadians?: number;
}

export function beginStampWalker(x: number, y: number, pressure: number): StudioStampWalkerState {
  return { lastX: x, lastY: y, lastPressure: pressure, residual: 0, stampIndex: 0 };
}

/**
 * 최종 dab flow(0..1) — CC0 선형화 핀(`mypaintCc0Dynamics.linearizedFlow`)이 있으면 libmypaint
 * `1 − (1−opaque)^(1/dabs_per_pixel)` 환산 알파, 없으면 기존 표현식(clamp01(style.flow))
 * 그대로다. Canvas·SVG·증분·재생이 이 한 함수를 공유한다.
 */
function stampFlowAlpha(style: StudioStampBrushStyle, pressureScale = 1): number {
  const cc0 = style.mypaintCc0Dynamics;
  if (pressureScale === 1) {
    const linearized = cc0?.linearizedFlow;
    return typeof linearized === "number" ? clamp01(linearized) : clamp01(style.flow);
  }
  // Scaled deposit: `opaque` is a STROKE-level saturation target, so the pressure response
  // multiplies the target and libmypaint's per-dab solve runs afterwards. At scale 1 this returns
  // the pinned `linearizedFlow` above, bit for bit, so a lane with no response is untouched.
  const target = clamp01(clamp01(style.flow) * pressureScale);
  const dabsPerPixel = cc0?.linearizeDabsPerPixel;
  return typeof dabsPerPixel === "number" && dabsPerPixel > 1
    ? clamp01(studioLibmypaintLinearizedDabAlpha(target, dabsPerPixel))
    : target;
}

/**
 * Pressure multiplier on the dab's deposit, from the preset's own `opaque`/`opaque_multiply`
 * curves. 1 for every lane that does not carry a table, which is every non-cc0 brush and every cc0
 * preset whose upstream deposit is pressure-independent — those keep a byte-identical dab plan.
 *
 * Until this existed the dab alpha had NO pressure term at all, while eighteen of the imported
 * presets recorded one. Measured over a 0.12→0.90 ramp, marker-fat and knife produced an identical
 * mark at both ends and dry-brush got lighter when pressed.
 */
function stampFlowPressureScale(
  style: StudioStampBrushStyle,
  pressure: number,
): number {
  const table = style.mypaintCc0Dynamics?.flowPressureResponse;
  if (!table || table.length < 2) return 1;
  // The ink lane is held back deliberately, not overlooked. Its SVG carrier merges every dab into
  // ONE ribbon path with a single length-weighted opacity (studio-stamp-ink-ribbon), so a deposit
  // that varies per dab does not survive serialization: measured on mypaint-cc0--knife the mark
  // stayed exactly as flat (ink ratio 1.000) and lost most of its density, because the average of
  // a libmypaint-linearized deposit is not the deposit of the average. Canvas draws the dabs
  // directly and WOULD show the gradient, so letting this through would buy a canvas improvement
  // by making the exported file disagree with the artboard. Lift this once the ink ribbon carries
  // tonal bands the way the angled-nib coverage plan now does.
  if (style.kind === "ink") return 1;
  const position = clamp01(pressure) * (table.length - 1);
  const low = Math.floor(position);
  const high = Math.min(table.length - 1, low + 1);
  const blend = position - low;
  const value = table[low]! + (table[high]! - table[low]!) * blend;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

interface StampDotPlan {
  x: number; y: number; radius: number; alpha: number; index: number;
  radiusY: number; angleRadians: number; hasChisel: boolean;
  tipRotationRadians: number; hasTipRotation: boolean;
}

/** Synchronous non-reentrant scratch plan reused by stamp walkers to avoid per-dab object allocation. */
const SCRATCH_STAMP_DOT_PLAN: StampDotPlan = {
  x: 0, y: 0, radius: 0, alpha: 0, index: 0, radiusY: 0, angleRadians: 0, hasChisel: false, tipRotationRadians: 0, hasTipRotation: false,
};

function fillStampDotPlan(style: StudioStampBrushStyle, x: number, y: number, pressure: number, index: number, out: StampDotPlan = SCRATCH_STAMP_DOT_PLAN): StampDotPlan {
  const safePressure = normalizedPressure(pressure);
  const spacing = Math.max(0.5, pressureRadius(style, safePressure) * 2 * (style.spacingRatio ?? STAMP_SPACING_RATIO[style.kind]));
  const currentCharge = style.inkDepletion
    ? Math.max(style.inkDepletion.minimumFlow, style.inkDepletion.initialCharge - index * spacing * style.inkDepletion.drainRate)
    : 1;
  const baseAlpha = stampFlowAlpha(style, stampFlowPressureScale(style, safePressure)) * clamp01(style.opacity) * currentCharge;
  let dabX = x, dabY = y, radius = pressureRadius(style, pressure);
  // CC0 MyPaint 산란/반경 지터(옵트인): stampJitter(index) 만 사용 — 필드가 없으면 기존 브러시와 비트 동일.
  const cc0Dynamics = style.mypaintCc0Dynamics ?? null;
  if (cc0Dynamics) {
    const scatterAmount = Math.max(0, cc0Dynamics.scatter + cc0Dynamics.scatterPressureResponse * safePressure);
    if (scatterAmount > 0) {
      dabX += (stampJitter(index, 71) - 0.5) * 2 * scatterAmount * radius;
      dabY += (stampJitter(index, 89) - 0.5) * 2 * scatterAmount * radius;
    }
    if (cc0Dynamics.radiusJitter > 0) radius *= Math.exp((stampJitter(index, 97) - 0.5) * cc0Dynamics.radiusJitter);
  }
  const hasChisel = Boolean(cc0Dynamics?.ellipticalRatio && cc0Dynamics.ellipticalRatio > 1);
  const hasTipRotation = style.tipRotation === "random-jitter";
  out.x = dabX; out.y = dabY; out.radius = radius; out.index = index;
  out.hasChisel = hasChisel;
  out.radiusY = hasChisel ? radius / cc0Dynamics!.ellipticalRatio! : 0;
  out.angleRadians = hasChisel ? ((cc0Dynamics!.ellipticalAngleDegrees ?? 0) * Math.PI) / 180 : 0;
  out.hasTipRotation = hasTipRotation;
  out.tipRotationRadians = hasTipRotation ? (stampJitter(index, 101) - 0.5) * (style.tipRotationJitter ?? 0) : 0;
  out.alpha = style.paperGrain ? clamp01(baseAlpha * stampPaperDepositScale(style.paperGrain, dabX, dabY, safePressure)) : baseAlpha;
  return out;
}

function materializeStampDab(plan: StampDotPlan): StudioStampBrushDab {
  if (plan.hasChisel && plan.hasTipRotation) return { x: plan.x, y: plan.y, radius: plan.radius, radiusY: plan.radiusY, angleRadians: plan.angleRadians, tipRotationRadians: plan.tipRotationRadians, alpha: plan.alpha, index: plan.index };
  if (plan.hasChisel) return { x: plan.x, y: plan.y, radius: plan.radius, radiusY: plan.radiusY, angleRadians: plan.angleRadians, alpha: plan.alpha, index: plan.index };
  if (plan.hasTipRotation) return { x: plan.x, y: plan.y, radius: plan.radius, tipRotationRadians: plan.tipRotationRadians, alpha: plan.alpha, index: plan.index };
  return { x: plan.x, y: plan.y, radius: plan.radius, alpha: plan.alpha, index: plan.index };
}

function stampDotPlan(style: StudioStampBrushStyle, x: number, y: number, pressure: number, index: number): StudioStampBrushDab {
  return materializeStampDab(fillStampDotPlan(style, x, y, pressure, index, SCRATCH_STAMP_DOT_PLAN));
}

function drawDabDirect(context: CanvasRenderingContext2D, style: StudioStampBrushStyle, x: number, y: number, radius: number, alpha: number, index: number, tipRotationRadians?: number): void {
  const chiselRatio = style.mypaintCc0Dynamics?.ellipticalRatio ?? 0;
  if (chiselRatio > 1 && typeof context.translate === "function") {
    const angle = ((style.mypaintCc0Dynamics?.ellipticalAngleDegrees ?? 0) * Math.PI) / 180;
    context.save();
    try {
      context.translate(x, y); context.rotate(angle); context.scale(1, 1 / chiselRatio);
      drawRoundDab(context, style, 0, 0, radius, alpha, index, tipRotationRadians);
    } finally { context.restore(); }
    return;
  }
  drawRoundDab(context, style, x, y, radius, alpha, index, tipRotationRadians);
}

function drawDab(context: CanvasRenderingContext2D, style: StudioStampBrushStyle, x: number, y: number, radius: number, alpha: number, index: number, tipRotationRadians?: number): void {
  const chiselRatio = style.mypaintCc0Dynamics?.ellipticalRatio ?? 0;
  if (chiselRatio > 1 && typeof context.translate === "function") { drawDabDirect(context, style, x, y, radius, alpha, index, tipRotationRadians); return; }
  const prevAlpha = context.globalAlpha, prevFill = context.fillStyle;
  const isWatercolor = style.kind === "watercolor";
  const prevStroke = isWatercolor ? context.strokeStyle : "", prevLineWidth = isWatercolor ? context.lineWidth : 0;
  try { drawRoundDab(context, style, x, y, radius, alpha, index, tipRotationRadians); }
  finally {
    context.globalAlpha = prevAlpha; context.fillStyle = prevFill;
    if (isWatercolor) { context.strokeStyle = prevStroke; context.lineWidth = prevLineWidth; }
  }
}

function blitTipCanvas(context: CanvasRenderingContext2D, canvas: HTMLCanvasElement, x: number, y: number, width: number, height: number, tipRotationRadians?: number): void {
  if (tipRotationRadians && typeof context.translate === "function" && typeof context.save === "function" && typeof context.restore === "function") {
    context.save();
    try { context.translate(x, y); context.rotate(tipRotationRadians); context.drawImage(canvas, -width / 2, -height / 2, width, height); }
    finally { context.restore(); }
    return;
  }
  context.drawImage(canvas, x - width / 2, y - height / 2, width, height);
}

function drawRoundDab(
  context: CanvasRenderingContext2D,
  style: StudioStampBrushStyle,
  x: number,
  y: number,
  radius: number,
  alpha: number,
  index: number,
  tipRotationRadians?: number,
): void {
  const kind = style.kind;
  const hardness = clamp01(style.hardness);
  const isRealCanvas = typeof window !== "undefined" && typeof (context.canvas as unknown) === "object"
    && context.canvas !== null && typeof context.drawImage === "function";

  if (kind === "pencil") {
    const jx = (stampJitter(index, 11) - 0.5) * radius * 0.5;
    const jy = (stampJitter(index, 23) - 0.5) * radius * 0.5;
    const dabRadius = radius * (0.82 + 0.18 * stampJitter(index, 41));
    if (isRealCanvas) {
      const cached = getCachedDabTipEntry("pencil", style.color, dabRadius, hardness, index);
      if (cached) {
        context.globalAlpha = alpha * (0.76 + 0.24 * stampJitter(index, 37));
        const tipScale = Number.isFinite(dabRadius) && dabRadius > 0 ? dabRadius / cached.bakedRadius : 1;
        blitTipCanvas(context, cached.canvas, x + jx, y + jy, cached.canvas.width * tipScale, cached.canvas.height * tipScale, tipRotationRadians);
        return;
      }
    }
    let fillStyle: string | CanvasGradient = style.color;
    if (typeof context.createRadialGradient === "function") {
      const gradient = context.createRadialGradient(x + jx, y + jy, dabRadius * 0.25, x + jx, y + jy, dabRadius);
      if (gradient && typeof gradient.addColorStop === "function") {
        gradient.addColorStop(0, style.color);
        gradient.addColorStop(0.72, style.color);
        gradient.addColorStop(1, "transparent");
        fillStyle = gradient;
      }
    }
    context.globalAlpha = alpha * (0.7 + 0.3 * stampJitter(index, 37));
    context.fillStyle = fillStyle;
    context.beginPath();
    context.arc(x + jx, y + jy, dabRadius, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = alpha * 0.45;
    for (let grain = 0; grain < 2; grain += 1) {
      const gx = x + (stampJitter(index, 53 + grain) - 0.5) * radius * 2.4;
      const gy = y + (stampJitter(index, 67 + grain) - 0.5) * radius * 2.4;
      context.beginPath();
      context.arc(gx, gy, radius * 0.2, 0, Math.PI * 2);
      context.fill();
    }
    return;
  }

  if (isRealCanvas) {
    const cached = getCachedDabTipEntry(kind, style.color, radius, hardness, index);
    if (cached) {
      const dabAlpha = kind === "mypaint" || kind === "charcoal" || kind === "pastel"
        ? alpha * 0.9
        : kind === "krita-auto"
          ? alpha * 0.95
          : kind === "crayon"
            ? alpha * 0.92
            : kind === "chalk"
              ? alpha * 0.88
              : alpha;
      context.globalAlpha = dabAlpha;
      const tipScale = Number.isFinite(radius) && radius > 0 ? radius / cached.bakedRadius : 1;
      blitTipCanvas(context, cached.canvas, x, y, cached.canvas.width * tipScale, cached.canvas.height * tipScale, tipRotationRadians);
      return;
    }
  }

  if (kind === "airbrush" || kind === "watercolor") {
    let fillStyle: string | CanvasGradient = style.color;
    if (typeof context.createRadialGradient === "function") {
      const gradient = context.createRadialGradient(x, y, radius * hardness * 0.85, x, y, radius);
      if (gradient && typeof gradient.addColorStop === "function") {
        gradient.addColorStop(0, style.color);
        gradient.addColorStop(1, "transparent");
        fillStyle = gradient;
      }
    }
    context.fillStyle = fillStyle;
    context.globalAlpha = alpha;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    if (kind === "watercolor") {
      context.globalAlpha = alpha * 0.12;
      context.strokeStyle = style.color;
      context.lineWidth = Math.max(0.25, radius * 0.06);
      context.beginPath();
      context.arc(x, y, radius * 0.94, 0, Math.PI * 2);
      context.stroke();
    }
    return;
  }

  if (kind === "mypaint" || kind === "krita-auto") {
    let fillStyle: string | CanvasGradient = style.color;
    if (typeof context.createRadialGradient === "function") {
      const gradient = context.createRadialGradient(x, y, radius * hardness * (kind === "mypaint" ? 0.5 : 0.7), x, y, radius);
      if (gradient && typeof gradient.addColorStop === "function") {
        gradient.addColorStop(0, style.color);
        gradient.addColorStop(kind === "mypaint" ? 0.8 : 1, style.color);
        gradient.addColorStop(1, "transparent");
        fillStyle = gradient;
      }
    }
    context.fillStyle = fillStyle;
    context.globalAlpha = alpha * (kind === "mypaint" ? 0.9 : 0.95);
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    return;
  }

  context.globalAlpha = alpha;
  context.fillStyle = style.color;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

/**
 * 이전 점 → 새 점 구간을 스탬프 간격으로 걸으며 dab 을 찍는다(증분의 핵심 단위).
 * 호출 측이 context 의 save/restore 와 좌표 변환을 소유한다.
 * 핫패스 GC 부하를 제거하기 위해 dab 객체나 세그먼트 클로저를 할당하지 않고 직접 스트리밍한다.
 */
export function walkStampSegment(
  context: CanvasRenderingContext2D,
  style: StudioStampBrushStyle,
  state: StudioStampWalkerState,
  x: number,
  y: number,
  pressure: number,
  maximumDabs = STUDIO_STAMP_BRUSH_MAX_DABS
): void {
  walkStampSegmentCore(style, state, x, y, pressure, normalizedDabLimit(maximumDabs), context, null);
}

/**
 * 이전 점→새 점을 걷는 단일 계획·스트리밍 코어.
 * - `drawContext !== null`: 객체·클로저 할당 0회로 즉시 `drawDab` 스트리밍(라이브 오버레이·커밋 재생).
 * - `dabsOut !== null`: SVG 내보내기·결정적 플래너용 `StudioStampBrushDab` 객체 배열에 기록.
 * 세 경로가 동일한 수학·잔여 간격·지터 시드를 공유하므로 증분/재생/SVG 픽셀 동일성 계약이 유지된다.
 */
function walkStampSegmentCore(
  style: StudioStampBrushStyle,
  state: StudioStampWalkerState,
  x: number,
  y: number,
  pressure: number,
  maximumDabs: number,
  drawContext: CanvasRenderingContext2D | null,
  dabsOut: StudioStampBrushDab[] | null
): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const safePressure = normalizedPressure(pressure);
  const dx = x - state.lastX;
  const dy = y - state.lastY;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance <= 0) return;
  const normalizedSpeed = style.kind === "ink" ? distance / Math.max(1, style.size) : 0;

  const isStrokeDirection = dabsOut !== null && style.tipRotation === "stroke-direction";
  const isRandomJitter = dabsOut !== null && style.tipRotation === "random-jitter";
  const strokeAngle = isStrokeDirection ? Math.atan2(dy, dx) : 0;
  const tipRotationJitter = style.tipRotationJitter ?? 0;

  const strokeOpacity = clamp01(style.opacity);
  const spacingRatio = style.spacingRatio ?? STAMP_SPACING_RATIO[style.kind];
  const paperGrain = style.paperGrain ?? null;
  const cc0Dynamics = style.mypaintCc0Dynamics ?? null;
  const inkDepletion = style.inkDepletion;
  const ellipticalRatio =
    cc0Dynamics?.ellipticalRatio && cc0Dynamics.ellipticalRatio > 1
      ? cc0Dynamics.ellipticalRatio
      : 0;
  const ellipticalAngleRad =
    ellipticalRatio > 0 ? ((cc0Dynamics?.ellipticalAngleDegrees ?? 0) * Math.PI) / 180 : 0;

  const isInk = style.kind === "ink";
  const settledSpeed = isInk ? inkVelocityFactor(normalizedSpeed) : 1;
  const minSizeRatio = clamp01(style.minSizeRatio);
  const sizeRatioSpan = 1 - minSizeRatio;
  const halfSize = style.size / 2;
  const hasFlowPressureCurve = !isInk && Boolean(cc0Dynamics?.flowPressureResponse && cc0Dynamics.flowPressureResponse.length >= 2);
  const constantDabAlpha = hasFlowPressureCurve ? -1 : stampFlowAlpha(style, 1) * strokeOpacity;
  const scatterBase = cc0Dynamics?.scatter ?? 0;
  const scatterPR = cc0Dynamics?.scatterPressureResponse ?? 0;
  const radiusJitter = cc0Dynamics?.radiusJitter ?? 0;
  let travelled = state.residual;
  if (travelled === 0 && state.stampIndex > 0) {
    const startRatio = minSizeRatio + sizeRatioSpan * clamp01(state.lastPressure);
    travelled = Math.max(0.5, Math.max(0.35, halfSize * startRatio) * 2 * spacingRatio);
  }
  const hasChisel = ellipticalRatio > 0;
  const isWatercolor = style.kind === "watercolor";
  const prevAlpha = drawContext !== null ? drawContext.globalAlpha : 1;
  const prevFill = drawContext !== null ? drawContext.fillStyle : "";
  const prevStroke = drawContext !== null && isWatercolor ? drawContext.strokeStyle : "";
  const prevLineWidth = drawContext !== null && isWatercolor ? drawContext.lineWidth : 0;
  try {
    while (travelled <= distance && state.stampIndex < maximumDabs) {
      const t = distance === 0 ? 0 : travelled / distance;
      let px = state.lastX + dx * t;
      let py = state.lastY + dy * t;
      const p = state.lastPressure + (safePressure - state.lastPressure) * t;
      const baseRadius = Math.max(0.35, halfSize * (minSizeRatio + sizeRatioSpan * clamp01(p)));
      const spacing = Math.max(0.5, baseRadius * 2 * spacingRatio);
      let radius = isInk
        ? baseRadius * (settledSpeed ** Math.min(1, Math.max(0, state.stampIndex / INK_HEAD_VELOCITY_EASE_DABS)))
        : baseRadius;
      if (cc0Dynamics) {
        const scatterAmount = Math.max(0, scatterBase + scatterPR * p);
        if (scatterAmount > 0) {
          px += (stampJitter(state.stampIndex, 71) - 0.5) * 2 * scatterAmount * radius;
          py += (stampJitter(state.stampIndex, 89) - 0.5) * 2 * scatterAmount * radius;
        }
        if (radiusJitter > 0) radius *= Math.exp((stampJitter(state.stampIndex, 97) - 0.5) * radiusJitter);
      }
      let currentCharge = 1;
      if (inkDepletion) {
        currentCharge = Math.max(inkDepletion.minimumFlow, inkDepletion.initialCharge - state.stampIndex * spacing * inkDepletion.drainRate);
      }
      const dabAlpha = (hasFlowPressureCurve ? stampFlowAlpha(style, stampFlowPressureScale(style, p)) * strokeOpacity : constantDabAlpha) * currentCharge;
      const finalAlpha = paperGrain ? clamp01(dabAlpha * stampPaperDepositScale(paperGrain, px, py, p)) : dabAlpha;
      if (drawContext !== null) drawDabDirect(drawContext, style, px, py, radius, finalAlpha, state.stampIndex);
      if (dabsOut !== null) {
        const scratch = SCRATCH_STAMP_DOT_PLAN;
        scratch.x = px; scratch.y = py; scratch.radius = radius; scratch.alpha = finalAlpha; scratch.index = state.stampIndex;
        scratch.hasChisel = hasChisel; scratch.radiusY = hasChisel ? radius / ellipticalRatio : 0; scratch.angleRadians = ellipticalAngleRad;
        scratch.hasTipRotation = isStrokeDirection || isRandomJitter;
        scratch.tipRotationRadians = isStrokeDirection ? strokeAngle : isRandomJitter ? (stampJitter(state.stampIndex, 101) - 0.5) * tipRotationJitter : 0;
        dabsOut.push(materializeStampDab(scratch));
      }
      state.stampIndex += 1;
      travelled += spacing;
    }
  } finally {
    if (drawContext !== null) {
      drawContext.globalAlpha = prevAlpha; drawContext.fillStyle = prevFill;
      if (isWatercolor) { drawContext.strokeStyle = prevStroke; drawContext.lineWidth = prevLineWidth; }
    }
  }
  state.residual = state.stampIndex >= maximumDabs ? 0 : travelled - distance;
  state.lastX = x;
  state.lastY = y;
  state.lastPressure = safePressure;
}

/** 시작점의 단일 dab(탭 도트). */
export function stampStrokeDot(
  context: CanvasRenderingContext2D,
  style: StudioStampBrushStyle,
  x: number,
  y: number,
  pressure: number
): void {
  const dab = fillStampDotPlan(style, x, y, pressure, 0, SCRATCH_STAMP_DOT_PLAN);
  drawDab(context, style, dab.x, dab.y, dab.radius, dab.alpha, dab.index);
}

/**
 * 전체 획을 논리 dab 배열로 계획한다. DOM/Canvas에 의존하지 않는 결정적 함수라 SVG,
 * 서버 썸네일, 향후 WebGPU 파이프라인에서도 같은 footprint를 재사용할 수 있다.
 */
export function planStudioStampBrushDabs(
  style: StudioStampBrushStyle,
  points: readonly number[],
  pressures: readonly number[] | undefined,
  maximumDabs = STUDIO_STAMP_BRUSH_MAX_DABS
): StudioStampBrushDab[] {
  const limit = normalizedDabLimit(maximumDabs);
  if (limit === 0) return [];
  let total = 0;
  for (let index = 0; index + 1 < points.length; index += 2) {
    if (!Number.isFinite(points[index]) || !Number.isFinite(points[index + 1])) break;
    total += 1;
  }
  if (total === 0) return [];
  const pressureAt = (index: number): number => normalizedPressure(pressures?.[index]);
  const dabs: StudioStampBrushDab[] = [
    stampDotPlan(style, points[0]!, points[1]!, pressureAt(0), 0),
  ];
  if (total === 1) return dabs;
  const state = beginStampWalker(points[0]!, points[1]!, normalizedPressure(pressures?.[0]));
  state.stampIndex = 1;
  for (let index = 1; index < total; index += 1) {
    walkStampSegmentCore(style, state, points[index * 2]!, points[index * 2 + 1]!, normalizedPressure(pressures?.[index]), limit, null, dabs);
    if (state.stampIndex >= limit) break;
  }
  return dabs;
}

/** Draws an already bounded deterministic plan without changing its coordinates. */
export function drawStudioStampBrushDabs(
  context: CanvasRenderingContext2D,
  style: StudioStampBrushStyle,
  dabs: readonly StudioStampBrushDab[]
): void {
  const prevSmooth = context.imageSmoothingEnabled;
  const prevQual = "imageSmoothingQuality" in context ? context.imageSmoothingQuality : undefined;
  const prevAlpha = context.globalAlpha, prevFill = context.fillStyle;
  const isWatercolor = style.kind === "watercolor";
  const prevStroke = isWatercolor ? context.strokeStyle : "", prevLineWidth = isWatercolor ? context.lineWidth : 0;
  context.imageSmoothingEnabled = true;
  if (prevQual !== undefined) context.imageSmoothingQuality = "low";
  try {
    for (let index = 0; index < dabs.length; index += 1) {
      const dab = dabs[index]!;
      drawDabDirect(context, style, dab.x, dab.y, dab.radius, dab.alpha, dab.index);
    }
  } finally {
    context.globalAlpha = prevAlpha; context.fillStyle = prevFill;
    if (isWatercolor) { context.strokeStyle = prevStroke; context.lineWidth = prevLineWidth; }
    context.imageSmoothingEnabled = prevSmooth;
    if (prevQual !== undefined) context.imageSmoothingQuality = prevQual;
  }
}

/** 전체 획 렌더(커밋 경로/재생용) — 증분 워커와 같은 수학·시드를 써서 라이브 픽셀과 동일. */
export function drawStampStroke(
  context: CanvasRenderingContext2D,
  style: StudioStampBrushStyle,
  points: readonly number[],
  pressures: readonly number[] | undefined,
  maximumDabs = STUDIO_STAMP_BRUSH_MAX_DABS
): void {
  // Canvas 재생은 긴 획에서도 dab 객체나 클로저를 추가 할당하지 않고 스트리밍한다.
  const limit = normalizedDabLimit(maximumDabs);
  if (limit === 0) return;
  let total = 0;
  for (let index = 0; index + 1 < points.length; index += 2) {
    if (!Number.isFinite(points[index]) || !Number.isFinite(points[index + 1])) break;
    total += 1;
  }
  if (total === 0) return;
  const p0 = normalizedPressure(pressures?.[0]);
  stampStrokeDot(context, style, points[0]!, points[1]!, p0);
  if (total === 1) return;
  const state = beginStampWalker(points[0]!, points[1]!, p0);
  state.stampIndex = 1;
  for (let index = 1; index < total; index += 1) {
    walkStampSegmentCore(style, state, points[index * 2]!, points[index * 2 + 1]!, normalizedPressure(pressures?.[index]), limit, context, null);
    if (state.stampIndex >= limit) break;
  }
}
