/**
 * 만화 딥펜 철길 갈라짐(Railroading) & 유화 팔레트 나이프 임파스토(Impasto) 순수 물리 엔진.
 *
 * `apps/brush-lab`의 검증된 닙 2차계·철길 갈라짐·잉크 저장소 감쇠 모델과
 * Baxter(2004) 계열 높이장·부피 보존 이류·Kubelka-Munk(Haase & Meyer 1992) 혼색 유화 모델을
 * 공용 패키지 `@toonstudio/studio-brush-platform`으로 정식 승격한 독립 순수 모듈이다.
 * 앱/랩 직접 참조 없이 Float32Array 결정적 연산만 수행한다.
 */

import { getStudioBrushNaturalMediaWasm64 } from "../wasm64-natural-media-accelerator";

const f = Math.fround;
const MAX_SUBSTEP_MS = 2;

/* -------------------------------------------------------------------------- */
/* 1. 만화 딥펜 닙 2차계 · 철길 갈라짐(Railroading) · 잉크 저장소             */
/* -------------------------------------------------------------------------- */

export interface DipPenNibSpec {
  /** 고유 진동수 ωn (rad/s). G펜 ≈ 180(≈ 2π·30). */
  readonly stiffness: number;
  /** 감쇠비 ζ. 0 이하이면 임계 감쇠(1)로 취급한다. */
  readonly damping: number;
  /** 닙 벌어짐이 시작되는 최소 필압 [0, 1]. */
  readonly threshold: number;
  /** 최대 닙 벌어짐(px). */
  readonly gapMax: number;
  /** 선폭 = baseWidth + gap * widthGain. */
  readonly widthGain: number;
  /** 최소 기본 선폭(px). */
  readonly baseWidth: number;
  /** 세로 반경 비율(ry = width * aspect / 2). */
  readonly aspect: number;
}

export interface DipPenNibFlexState {
  /** [0] 현재 벌어짐 gap(px), [1] 벌어짐 속도(px/s). */
  readonly data: Float32Array;
}

export interface DipPenNibOutput {
  readonly nibGap: number;
  readonly width: number;
  readonly rx: number;
  readonly ry: number;
}

export type MangaNibPersonalityId =
  | "g-pen"
  | "maru-pen"
  | "kabura-pen"
  | "school-pen"
  | "fude-brush-pen";

export interface MangaNibPersonalityProfile {
  readonly id: MangaNibPersonalityId;
  readonly labelKo: string;
  readonly spec: DipPenNibSpec;
  /** 두 갈래(Tine) 사이 모세관 잉크 막이 갈라지기 시작하는 벌어짐 비율 [0.2, 0.98]. */
  readonly railroadThresholdRatio: number;
  /** 1회 잉크 딥(Dip) 시 유효 스트로크 길이 용량(px). */
  readonly reservoirCapacityPx: number;
  readonly characterSummaryKo: string;
}

/** 만화·웹툰 대표 딥펜 5종 물리 개성 정본 프로파일. */
export const MANGA_NIB_PERSONALITY_PROFILES: Readonly<
  Record<MangaNibPersonalityId, MangaNibPersonalityProfile>
> = Object.freeze({
  "g-pen": Object.freeze({
    id: "g-pen",
    labelKo: "G펜 (다이나믹 억양)",
    spec: Object.freeze({
      stiffness: 180,
      damping: 0.65,
      threshold: 0.04,
      gapMax: 6.5,
      widthGain: 1.15,
      baseWidth: 0.55,
      aspect: 0.92,
    }),
    railroadThresholdRatio: 0.72,
    reservoirCapacityPx: 1400,
    characterSummaryKo:
      "낮은 강성과 넓은 벌어짐으로 필압 대비가 극적이며 과압 시 펜촉 중앙 잉크 갈라짐(Railroading)이 나타난다.",
  }),
  "maru-pen": Object.freeze({
    id: "maru-pen",
    labelKo: "마루펜 (극세 디테일)",
    spec: Object.freeze({
      stiffness: 340,
      damping: 0.88,
      threshold: 0.02,
      gapMax: 2.1,
      widthGain: 0.9,
      baseWidth: 0.32,
      aspect: 1.0,
    }),
    railroadThresholdRatio: 0.85,
    reservoirCapacityPx: 950,
    characterSummaryKo:
      "높은 고유진동수로 빠른 복원력과 머리카락·눈동자 묘사에 적합한 극세선을 제공한다.",
  }),
  "kabura-pen": Object.freeze({
    id: "kabura-pen",
    labelKo: "카부라/스푼펜 (균일 칸선·외곽선)",
    spec: Object.freeze({
      stiffness: 265,
      damping: 0.94,
      threshold: 0.06,
      gapMax: 3.0,
      widthGain: 0.75,
      baseWidth: 0.85,
      aspect: 0.96,
    }),
    railroadThresholdRatio: 0.92,
    reservoirCapacityPx: 1850,
    characterSummaryKo:
      "높은 감쇠비로 손떨림이나 급격한 필압 변화에도 일정한 선 굵기를 유지한다.",
  }),
  "school-pen": Object.freeze({
    id: "school-pen",
    labelKo: "스쿨펜 (배경·집중선)",
    spec: Object.freeze({
      stiffness: 300,
      damping: 0.82,
      threshold: 0.05,
      gapMax: 2.6,
      widthGain: 0.85,
      baseWidth: 0.5,
      aspect: 0.95,
    }),
    railroadThresholdRatio: 0.88,
    reservoirCapacityPx: 1500,
    characterSummaryKo:
      "단단한 펜촉 응답으로 배경 작화와 속도선에서 균일하고 경쾌한 타격감을 낸다.",
  }),
  "fude-brush-pen": Object.freeze({
    id: "fude-brush-pen",
    labelKo: "붓펜 (연성 엘라스토머)",
    spec: Object.freeze({
      stiffness: 115,
      damping: 0.58,
      threshold: 0.02,
      gapMax: 9.2,
      widthGain: 1.35,
      baseWidth: 0.4,
      aspect: 0.78,
    }),
    railroadThresholdRatio: 0.64,
    reservoirCapacityPx: 2200,
    characterSummaryKo:
      "매우 넓은 최대 벌어짐과 긴 테이퍼 여운으로 캘리그라피·베타 채움·동양적 필치를 구현한다.",
  }),
});

/** 필압에 대응하는 정상 상태 목표 닙 벌어짐(px). */
export function computeDipPenNibTarget(pressure: number, spec: DipPenNibSpec): number {
  const safeP = Number.isFinite(pressure) ? pressure : 0;
  const t = safeP - spec.threshold;
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  return f(clamped * Math.max(0, spec.gapMax));
}

/** 획 시작 필압으로 정상 상태 닙 버퍼를 초기화한다(첫 스탬프 지연 0). */
export function createDipPenNibFlexState(
  spec: DipPenNibSpec,
  initialPressure = 0,
): DipPenNibFlexState {
  const data = new Float32Array(2);
  data[0] = computeDipPenNibTarget(initialPressure, spec);
  data[1] = 0;
  return { data };
}

/** 2차 스프링-댐퍼 계로 닙 벌어짐을 `dtMs`만큼 전진시킨다(substep ≤ 2ms). */
export function stepDipPenNibFlex(
  state: DipPenNibFlexState,
  pressure: number,
  dtMs: number,
  spec: DipPenNibSpec,
): DipPenNibOutput {
  const wasm = getStudioBrushNaturalMediaWasm64();
  if (wasm) {
    const [nibGap, width, rx, ry] = wasm.stepDipPenNibFlex(state.data, pressure, dtMs, [spec.stiffness, spec.damping, spec.threshold, spec.gapMax, spec.widthGain, spec.baseWidth, spec.aspect]);
    return { nibGap, width, rx, ry };
  }
  const safeDt = Number.isFinite(dtMs) ? Math.max(0, Math.min(250, dtMs)) : 0;
  const target = computeDipPenNibTarget(pressure, spec);
  const wn = Math.max(1, spec.stiffness);
  const zeta = spec.damping > 0 ? spec.damping : 1;
  const steps = Math.max(1, Math.ceil(safeDt / MAX_SUBSTEP_MS));
  const h = safeDt / steps / 1000;
  let g = state.data[0] ?? 0;
  let v = state.data[1] ?? 0;
  for (let i = 0; i < steps; i += 1) {
    const acc = wn * wn * (target - g) - 2 * zeta * wn * v;
    v = f(v + acc * h);
    g = f(g + v * h);
  }
  if (g < 0) {
    g = 0;
    v = 0;
  }
  state.data[0] = g;
  state.data[1] = v;
  const width = f(Math.max(0.05, spec.baseWidth + g * spec.widthGain));
  return {
    nibGap: g,
    width,
    rx: f(width / 2),
    ry: f((width * Math.max(0.1, spec.aspect)) / 2),
  };
}

export interface DipPenRailroadingOutput {
  /** 펜촉 두 갈래 분리도 [0, 1]. 0이면 단일 잉크 줄기, 1이면 완전한 이중 레일. */
  readonly splitRatio: number;
  /** 횡단 중심부(crossPos = 0) 잉크 밀도 [0, 1]. */
  readonly centerAlpha: number;
  /** 양쪽 금속 갈래(Tine) 트랙 잉크 밀도 [0, 1]. */
  readonly outerTrackAlpha: number;
  /** 횡단 좌표 crossPos ∈ [-1, 1]에서의 최종 단면 알파 [0, 1]. */
  readonly crossSectionAlpha: number;
}

/** 딥펜 과압 시 두 금속 갈래 사이 잉크 막 갈라짐(Railroading) 단면 프로파일을 계산한다. */
export function evaluateDipPenRailroadingProfile(
  nibGap: number,
  gapMax: number,
  railroadThresholdRatio = 0.72,
  crossPos = 0,
): DipPenRailroadingOutput {
  const wasm = getStudioBrushNaturalMediaWasm64();
  if (wasm) {
    const [splitRatio, centerAlpha, outerTrackAlpha, crossSectionAlpha] = wasm.evaluateDipPenRailroading(nibGap, gapMax, railroadThresholdRatio, crossPos);
    return { splitRatio, centerAlpha, outerTrackAlpha, crossSectionAlpha };
  }
  const safeGapMax = Math.max(1e-4, gapMax);
  const gapRatio = Math.max(0, Math.min(1.5, nibGap / safeGapMax));
  const threshold = Math.max(0.2, Math.min(0.98, railroadThresholdRatio));
  const splitRatio =
    gapRatio <= threshold
      ? 0
      : f(Math.min(1, (gapRatio - threshold) / Math.max(0.05, 1 - threshold)));

  const centerAlpha = f(Math.max(0.08, 1 - splitRatio * 0.82));
  const outerTrackAlpha = f(Math.min(1, 0.88 + splitRatio * 0.12));

  const absX = Math.min(1, Math.abs(crossPos));
  const tinePeakDist = Math.abs(absX - 0.72);
  const tineRidge = Math.exp(-(tinePeakDist * tinePeakDist) / 0.045);
  const intactProfile = Math.cos(absX * Math.PI * 0.45);
  const splitProfile =
    centerAlpha * (1 - absX * 0.5)
    + splitRatio * tineRidge * (outerTrackAlpha - centerAlpha * 0.5);
  const rawCross = intactProfile * (1 - splitRatio) + splitProfile * splitRatio;

  return {
    splitRatio,
    centerAlpha,
    outerTrackAlpha,
    crossSectionAlpha: f(Math.max(0, Math.min(1, rawCross))),
  };
}

export interface DipPenReservoirOutput {
  readonly inkRemainingRatio: number;
  readonly flowScale: number;
  readonly widthScale: number;
}

/** 딥펜 잉크 저장소 소모 모델: 이동 거리·필압에 따라 유량과 선폭이 자연 감쇠한다. */
export function evaluateDipPenReservoirFlow(
  distanceTraveledPx: number,
  reservoirCapacityPx = 1400,
  pressure = 0.6,
): DipPenReservoirOutput {
  const dist = Math.max(0, Number.isFinite(distanceTraveledPx) ? distanceTraveledPx : 0);
  const cap = Math.max(50, Number.isFinite(reservoirCapacityPx) ? reservoirCapacityPx : 1400);
  const p = Math.max(0, Math.min(1, Number.isFinite(pressure) ? pressure : 0.6));
  const effectiveDrain = dist * (0.55 + 0.75 * p);
  const inkRemainingRatio = f(Math.exp(-effectiveDrain / cap));
  const flowScale = f(0.28 + 0.72 * Math.pow(inkRemainingRatio, 0.65));
  const widthScale = f(0.62 + 0.38 * inkRemainingRatio);
  return { inkRemainingRatio, flowScale, widthScale };
}
