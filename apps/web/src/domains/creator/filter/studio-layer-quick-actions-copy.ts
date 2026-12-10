/**
 * 레이어 퀵 액션 화면 문구 표 — [키, 한국어 기본 문구] 짝.
 *
 * 값의 ko/en 정본은 studio-photo-filter-actions-i18n.ts가 등록한다. 화면은 `t(키, 값, 기본 문구)`로 부르므로
 * 기본 문구는 사전 ko 값과 같아야 한다(studio-photo-filter-actions-i18n.test.ts가 고정). 상태 문구는 화면 언어가
 * 바뀌어도 다시 풀리도록 문구 대신 이 표의 짝을 상태에 담는다.
 */
import type { StudioQuickActionDisabledReason } from "./studio-layer-quick-action-gate";
import type { StudioLayerQuickActionCategoryId, StudioLayerQuickActionId } from "./studio-layer-quick-action-kernels";
import type {
  StudioQuickActionErrorCode,
  StudioQuickActionPhase,
  StudioQuickActionUnchangedReason,
} from "./studio-layer-quick-action-runner";

export type StudioQuickActionCopy = readonly [key: string, fallback: string];

export const QUICK_ACTION_UI_COPY = {
  title: ["studio.photoFilterActions.quick.title", "레이어 퀵 액션"],
  intro: ["studio.photoFilterActions.quick.intro", "선택한 그림 레이어를 이 기기에서 바로 바꿔요. 한 번 누를 때마다 실행 취소 한 번으로 되돌릴 수 있어요."],
  modelNote: ["studio.photoFilterActions.quick.modelNote", "배경 제거·배경 흐림은 처음 한 번 기기 안 실행 엔진과 피사체 모델(U²-Net-p, 합계 약 34 MB)을 이 사이트에서 받아요. 그림은 기기 밖으로 나가지 않아요."],
  cancel: ["studio.photoFilterActions.quick.cancel", "취소"],
} as const satisfies Record<string, StudioQuickActionCopy>;

export const QUICK_ACTION_CATEGORY_COPY: Readonly<Record<StudioLayerQuickActionCategoryId, StudioQuickActionCopy>> = {
  background: ["studio.photoFilterActions.quick.category.background", "배경"],
  auto: ["studio.photoFilterActions.quick.category.auto", "자동 보정"],
  lighting: ["studio.photoFilterActions.quick.category.lighting", "조명"],
  stylize: ["studio.photoFilterActions.quick.category.stylize", "스타일"],
};

export const QUICK_ACTION_LABEL_COPY: Readonly<Record<StudioLayerQuickActionId, StudioQuickActionCopy>> = {
  remove_background: ["studio.photoFilterActions.quick.action.removeBackground", "배경 제거"],
  blur_background: ["studio.photoFilterActions.quick.action.blurBackground", "배경 흐림"],
  auto_color: ["studio.photoFilterActions.quick.action.autoColor", "자동 색상"],
  auto_contrast: ["studio.photoFilterActions.quick.action.autoContrast", "자동 대비"],
  lighten: ["studio.photoFilterActions.quick.action.lighten", "밝게"],
  darken: ["studio.photoFilterActions.quick.action.darken", "어둡게"],
  boost_shadows: ["studio.photoFilterActions.quick.action.boostShadows", "어두운 영역 살리기"],
  vignette: ["studio.photoFilterActions.quick.action.vignette", "비네트"],
  film_grain: ["studio.photoFilterActions.quick.action.filmGrain", "필름 그레인"],
  warm_filter: ["studio.photoFilterActions.quick.action.warmFilter", "따뜻한 필터"],
  cool_filter: ["studio.photoFilterActions.quick.action.coolFilter", "차가운 필터"],
  sepia: ["studio.photoFilterActions.quick.action.sepia", "세피아"],
  vintage: ["studio.photoFilterActions.quick.action.vintage", "빈티지"],
};

export const QUICK_ACTION_HINT_COPY: Readonly<Record<StudioLayerQuickActionId, StudioQuickActionCopy>> = {
  remove_background: ["studio.photoFilterActions.quick.hint.removeBackground", "피사체만 남기고 배경을 레이어 마스크로 가려요. 원본 픽셀은 지우지 않아요."],
  blur_background: ["studio.photoFilterActions.quick.hint.blurBackground", "피사체는 그대로 두고 배경 픽셀만 흐리게 바꿔요."],
  auto_color: ["studio.photoFilterActions.quick.hint.autoColor", "색 치우침을 자동으로 바로잡아요."],
  auto_contrast: ["studio.photoFilterActions.quick.hint.autoContrast", "가장 어두운 곳과 밝은 곳을 넓혀 대비를 또렷하게 해요."],
  lighten: ["studio.photoFilterActions.quick.hint.lighten", "중간 톤을 밝혀요."],
  darken: ["studio.photoFilterActions.quick.hint.darken", "중간 톤을 어둡게 해요."],
  boost_shadows: ["studio.photoFilterActions.quick.hint.boostShadows", "어두운 부분만 밝혀 묻힌 디테일을 살려요."],
  vignette: ["studio.photoFilterActions.quick.hint.vignette", "가장자리를 어둡게 해 시선을 가운데로 모아요."],
  film_grain: ["studio.photoFilterActions.quick.hint.filmGrain", "필름 입자 질감을 더해요."],
  warm_filter: ["studio.photoFilterActions.quick.hint.warmFilter", "따뜻한 색 필터를 씌워요."],
  cool_filter: ["studio.photoFilterActions.quick.hint.coolFilter", "차가운 색 필터를 씌워요."],
  sepia: ["studio.photoFilterActions.quick.hint.sepia", "세피아 톤으로 바꿔요."],
  vintage: ["studio.photoFilterActions.quick.hint.vintage", "어두운 곳을 띄우고 빛바랜 색을 입혀요."],
};

export const QUICK_ACTION_PHASE_COPY: Readonly<Record<StudioQuickActionPhase | "confirming", StudioQuickActionCopy>> = {
  reading: ["studio.photoFilterActions.quick.phase.reading", "{action}: 레이어 픽셀을 읽는 중이에요."],
  model: ["studio.photoFilterActions.quick.phase.model", "{action}: 기기 안 모델로 피사체를 찾는 중이에요. 처음 한 번은 모델을 받느라 오래 걸릴 수 있어요."],
  processing: ["studio.photoFilterActions.quick.phase.processing", "{action}: 픽셀을 바꾸는 중이에요."],
  encoding: ["studio.photoFilterActions.quick.phase.encoding", "{action}: 결과 이미지를 만드는 중이에요."],
  confirming: ["studio.photoFilterActions.quick.phase.confirming", "{action}: 레이어에 쓰고 확인하는 중이에요."],
};

export const QUICK_ACTION_RESULT_COPY = {
  appliedPixels: ["studio.photoFilterActions.quick.status.appliedPixels", "{action} 적용됨: 보이는 픽셀 {percent}%({count}개)를 바꿨어요. 실행 취소 한 번으로 되돌릴 수 있어요."],
  appliedMask: ["studio.photoFilterActions.quick.status.appliedMask", "{action} 적용됨: 레이어 마스크로 보이는 픽셀 {percent}%({count}개)를 가렸어요. 원본 픽셀은 그대로이고, 실행 취소 한 번으로 되돌릴 수 있어요."],
  appliedMaskCombined: ["studio.photoFilterActions.quick.status.appliedMaskCombined", "{action} 적용됨: 기존 마스크와 합쳐 보이는 픽셀 {percent}%({count}개)를 가렸어요. 원본 픽셀은 그대로이고, 실행 취소 한 번으로 되돌릴 수 있어요."],
  rejected: ["studio.photoFilterActions.quick.status.rejected", "{action}: 레이어가 잠겨 있거나 편집할 수 없는 상태라 결과를 쓰지 않았어요. 레이어 잠금을 확인하고 다시 시도해 주세요."],
  unconfirmed: ["studio.photoFilterActions.quick.status.unconfirmed", "{action}: 레이어에 결과가 들어갔는지 확인하지 못했어요. 레이어를 살펴보고, 바뀌지 않았다면 다시 시도해 주세요."],
  stale: ["studio.photoFilterActions.quick.status.stale", "{action}: 처리하는 동안 레이어가 바뀌어서 결과를 쓰지 않았어요. 다시 눌러 주세요."],
  cancelled: ["studio.photoFilterActions.quick.status.cancelled", "{action}: 취소했어요. 레이어는 그대로예요."],
} as const satisfies Record<string, StudioQuickActionCopy>;

export const QUICK_ACTION_UNCHANGED_COPY: Readonly<Record<StudioQuickActionUnchangedReason, StudioQuickActionCopy>> = {
  "no-visible-pixels": ["studio.photoFilterActions.quick.unchanged.noVisiblePixels", "{action}: 레이어에 보이는 픽셀이 없어서 바꾸지 않았어요. 레이어는 그대로예요."],
  "no-pixel-change": ["studio.photoFilterActions.quick.unchanged.noPixelChange", "{action}: 바뀌는 픽셀이 없어서 레이어와 실행 취소 기록을 그대로 두었어요."],
  "no-subject": ["studio.photoFilterActions.quick.unchanged.noSubject", "{action}: 피사체를 찾지 못했어요. 인물이나 물체가 또렷한 레이어를 골라 다시 시도해 주세요. 레이어는 그대로예요."],
  "no-background": ["studio.photoFilterActions.quick.unchanged.noBackground", "{action}: 레이어 전체가 피사체로 보여서 바꿀 배경이 없어요. 레이어는 그대로예요."],
};

export const QUICK_ACTION_ERROR_COPY: Readonly<Record<StudioQuickActionErrorCode | "unknown", StudioQuickActionCopy>> = {
  "too-large": ["studio.photoFilterActions.quick.error.tooLarge", "{action}: 레이어가 이 기기에서 처리하기에 너무 커요. 이미지 크기를 줄인 뒤 다시 시도해 주세요. 레이어는 그대로예요."],
  "decode-failed": ["studio.photoFilterActions.quick.error.decodeFailed", "{action}: 레이어 픽셀을 읽지 못했어요. 잠시 뒤 다시 시도해 주세요. 레이어는 그대로예요."],
  "segment-failed": ["studio.photoFilterActions.quick.error.segmentFailed", "{action}: 피사체 모델을 불러오거나 실행하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요. 레이어는 그대로예요."],
  "encode-failed": ["studio.photoFilterActions.quick.error.encodeFailed", "{action}: 결과 이미지를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요. 레이어는 그대로예요."],
  "mask-size-mismatch": ["studio.photoFilterActions.quick.error.maskSizeMismatch", "{action}: 기존 레이어 마스크 크기가 원본과 달라 합칠 수 없어요. 마스크를 지운 뒤 다시 시도해 주세요. 레이어는 그대로예요."],
  unknown: ["studio.photoFilterActions.quick.error.unknown", "{action}: 처리를 끝내지 못했어요. 다시 시도해 주세요. 레이어는 그대로예요."],
};

export const QUICK_ACTION_DISABLED_COPY: Readonly<Record<StudioQuickActionDisabledReason, StudioQuickActionCopy>> = {
  "no-layer": ["studio.photoFilterActions.quick.disabled.noLayer", "그림 레이어를 하나 고르면 퀵 액션을 쓸 수 있어요."],
  "master-edit": ["studio.photoFilterActions.quick.disabled.masterEdit", "마스터 편집 중에는 실행 취소로 되돌릴 수 없어서 퀵 액션을 꺼 두었어요. 마스터 편집을 마친 뒤 써 주세요."],
  hidden: ["studio.photoFilterActions.quick.disabled.hidden", "숨긴 레이어예요. 레이어를 보이게 한 뒤 써 주세요."],
  locked: ["studio.photoFilterActions.quick.disabled.locked", "잠긴 레이어예요. 잠금을 푼 뒤 써 주세요."],
  "adjustment-layer": ["studio.photoFilterActions.quick.disabled.adjustmentLayer", "조정 레이어에는 바꿀 픽셀이 없어요. 그림 레이어를 골라 주세요."],
  animated: ["studio.photoFilterActions.quick.disabled.animated", "애니메이션 레이어는 프레임마다 픽셀이 달라서 퀵 액션을 꺼 두었어요. 정적 복사본을 만든 뒤 써 주세요."],
  unreadable: ["studio.photoFilterActions.quick.disabled.unreadable", "레이어 원본을 아직 읽을 수 없어요. 잠시 뒤 다시 시도해 주세요."],
  "protected-source": ["studio.photoFilterActions.quick.disabled.protectedSource", "보호된 원본이라 픽셀을 바꾸는 퀵 액션은 꺼 두었어요. 배경 제거는 레이어 마스크만 바꿔서 쓸 수 있어요."],
  "mask-disabled": ["studio.photoFilterActions.quick.disabled.maskDisabled", "꺼 둔 레이어 마스크가 있어서 배경 제거를 꺼 두었어요. 마스크를 켜거나 지운 뒤 써 주세요."],
};
