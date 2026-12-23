// 스포이드(색상 추출) — 합성 캔버스나 단일 레이어의 픽셀에서 색상을 뽑는 순수 함수.
// DOM/Konva와 분리해 전체 표시색·현재 레이어·최상위 레이어 샘플러가 같은 평균색 규칙을 쓴다.

export const STUDIO_EYEDROPPER_REFERENCE_MODES = [
  "merged",
  "active-layer",
  "top-layer",
] as const;

export type StudioEyedropperReferenceMode =
  (typeof STUDIO_EYEDROPPER_REFERENCE_MODES)[number];

export const STUDIO_EYEDROPPER_TARGETS = ["primary", "secondary"] as const;
export type StudioEyedropperTarget = (typeof STUDIO_EYEDROPPER_TARGETS)[number];

export interface StudioEyedropperSettings {
  /** merged=화면 표시색, active-layer=현재 레이어, top-layer=해당 위치의 최상위 레이어. */
  reference: StudioEyedropperReferenceMode;
  /** 중심 픽셀 주변의 원형 평균 반경. 0은 정확한 단일 픽셀이다. */
  averageRadius: number;
  /** 주색/보조색 중 어느 슬롯을 갱신할지. */
  target: StudioEyedropperTarget;
  /** 포인터 옆 확대 샘플 미리보기를 표시할지. */
  showLoupe: boolean;
  /** 전용 스포이드로 한 번 고른 뒤 이전 도구로 돌아갈지. Alt 임시 스포이드는 항상 복귀한다. */
  autoReturn: boolean;
  /** 현재/최상위 레이어 참조 시 잠긴 레이어를 건너뛸지. */
  excludeLocked: boolean;
  /** 현재/최상위 레이어 참조 시 텍스트·말풍선을 건너뛸지. */
  excludeText: boolean;
  /** 현재/최상위 레이어 참조 시 용지·배경 역할의 레이어를 건너뛸지. */
  excludeBackground: boolean;
  /** 현재/최상위 레이어 참조 시 밑그림 역할의 레이어를 건너뛸지. */
  excludeDraft: boolean;
  /** 현재/최상위 레이어 참조 시 참조 전용 레이어를 건너뛸지. */
  excludeReference: boolean;
}

export const DEFAULT_STUDIO_EYEDROPPER_SETTINGS: Readonly<StudioEyedropperSettings> = {
  reference: "merged",
  averageRadius: 0,
  target: "primary",
  showLoupe: true,
  autoReturn: true,
  excludeLocked: false,
  excludeText: false,
  excludeBackground: false,
  excludeDraft: false,
  excludeReference: false,
};

export const STUDIO_EYEDROPPER_MAX_AVERAGE_RADIUS = 32;

export function finiteInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value)
    : fallback;
}

function includesValue<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && values.includes(value as T);
}

/** 저장본·외부 입력을 작고 예측 가능한 스포이드 설정으로 정규화한다. */
export function normalizeStudioEyedropperSettings(
  value?: Partial<StudioEyedropperSettings> | null,
): StudioEyedropperSettings {
  const source = value && typeof value === "object" ? value : {};
  return {
    reference: includesValue(STUDIO_EYEDROPPER_REFERENCE_MODES, source.reference)
      ? source.reference
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.reference,
    averageRadius: Math.min(
      STUDIO_EYEDROPPER_MAX_AVERAGE_RADIUS,
      Math.max(0, finiteInteger(source.averageRadius, DEFAULT_STUDIO_EYEDROPPER_SETTINGS.averageRadius)),
    ),
    target: includesValue(STUDIO_EYEDROPPER_TARGETS, source.target)
      ? source.target
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.target,
    showLoupe: typeof source.showLoupe === "boolean"
      ? source.showLoupe
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.showLoupe,
    autoReturn: typeof source.autoReturn === "boolean"
      ? source.autoReturn
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.autoReturn,
    excludeLocked: typeof source.excludeLocked === "boolean"
      ? source.excludeLocked
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.excludeLocked,
    excludeText: typeof source.excludeText === "boolean"
      ? source.excludeText
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.excludeText,
    excludeBackground: typeof source.excludeBackground === "boolean"
      ? source.excludeBackground
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.excludeBackground,
    excludeDraft: typeof source.excludeDraft === "boolean"
      ? source.excludeDraft
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.excludeDraft,
    excludeReference: typeof source.excludeReference === "boolean"
      ? source.excludeReference
      : DEFAULT_STUDIO_EYEDROPPER_SETTINGS.excludeReference,
  };
}
