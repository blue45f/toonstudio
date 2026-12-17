/**
 * "현재 브러시 편집" 대화상자 본문의 배치 계획이다.
 *
 * 머리줄 아래에는 스크롤 본문 하나가 있고, 그 안에 기본값 복원 줄·목표 고르기·세 칸 묶음
 * (탭 줄·설정 탭 패널·미리보기)이 차례로 들어간다. 이 함수는 잰 높이 네 개로 다음을 정한다.
 * - 폭 640px 미만(CSS `max-sm:`): 미리보기와 탭 줄을 스크롤 본문 위쪽에 붙일지(sticky `top`),
 *   붙인 높이(설정 탭 패널과 그 자손의 `scroll-margin-top`), 설정 탭 패널의 최소 높이.
 * - 폭 640px 이상(CSS `sm:`): 세 칸 묶음의 최소 높이. 낮은 화면에서는 세 칸을 스크롤 본문 높이만큼(상한
 *   `CRAMPED_COLUMNS_TARGET_HEIGHT`) 키워, 본문을 내리면 세 칸 전체가 머리줄 바로 아래에 보이게 한다.
 * 함수는 어느 폭의 배치가 쓰이는지 모른다. 결과를 모두 계산하고, 어느 값을 쓸지는 CSS가 고른다.
 */

/** 설정이 이보다 적게 보이게 되면 위에 붙이는 덩어리를 줄인다. ToonStudio가 정한 값이다. */
export const MINIMUM_SETTINGS_HEIGHT = 200;
/** 세 칸 묶음에 남는 높이가 이 값 이상이면 넉넉한 화면으로 보고 최소 높이를 두지 않는다. ToonStudio가 정한 값이다. */
export const ROOMY_COLUMNS_HEIGHT = 240;
/** 낮은 화면에서 세 칸 묶음을 키우는 목표 높이의 상한이다. ToonStudio가 정한 값이다. */
export const CRAMPED_COLUMNS_TARGET_HEIGHT = 352;

/** CSS px 단위로 잰 값. 없거나 0 이하이거나 유한하지 않으면 아직 재지 못한 것으로 본다. */
export interface StudioBrushStudioBodyMeasurements {
  /** 스크롤 본문이 보여 주는 높이(`clientHeight`). */
  readonly bodyHeight?: number;
  /** 스크롤 내용 안에서 세 칸 묶음 위에 놓인 덩어리(기본값 복원 줄·목표 고르기)의 높이. */
  readonly leadHeight?: number;
  /** 미리보기 `<aside>`의 테두리 상자 높이(소수점 포함). */
  readonly previewHeight?: number;
  /** 탭 줄의 테두리 상자 높이(소수점 포함). */
  readonly tabRowHeight?: number;
}

/** `null`은 해당 CSS 사용자 속성을 두지 않는다는 뜻이다(CSS 기본값이 쓰인다). */
export interface StudioBrushStudioBodyLayout {
  /** 미리보기를 붙일 위치. `null`이면 붙이지 않는다. */
  readonly previewTop: number | null;
  /** 탭 줄을 붙일 위치. `null`이면 붙이지 않는다. */
  readonly tabRowTop: number | null;
  /** 위에 붙인 덩어리의 높이 합. 초점을 받은 설정이 그 아래에 오도록 설정 탭 패널과 그 자손의 `scroll-margin-top`으로 쓴다. */
  readonly pinnedHeight: number;
  /** 짧은 탭으로 바꿔도 붙인 덩어리가 튀지 않도록 설정 탭 패널에 주는 최소 높이. */
  readonly settingsMinHeight: number;
  /** 폭 640px 이상에서 세 칸 묶음의 최소 높이. */
  readonly columnsMinHeight: number | null;
}

const UNMEASURED_BODY_LAYOUT: StudioBrushStudioBodyLayout = Object.freeze({
  previewTop: null,
  tabRowTop: null,
  pinnedHeight: 0,
  settingsMinHeight: 0,
  columnsMinHeight: null,
});

function isMeasuredHeight(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * 잰 높이로 스크롤 본문 배치를 정한다. 값 하나라도 재지 못했으면(jsdom, 첫 그리기 전,
 * `ResizeObserver` 없음) 아무것도 붙이지 않고 최소 높이도 두지 않는다. 결과에 `NaN`은 없다.
 */
export function planStudioBrushStudioBodyLayout(
  measurements: StudioBrushStudioBodyMeasurements,
): StudioBrushStudioBodyLayout {
  const { bodyHeight, leadHeight, previewHeight, tabRowHeight } = measurements;
  if (
    !isMeasuredHeight(bodyHeight)
    || !isMeasuredHeight(leadHeight)
    || !isMeasuredHeight(previewHeight)
    || !isMeasuredHeight(tabRowHeight)
  ) {
    return UNMEASURED_BODY_LAYOUT;
  }
  let previewTop: number | null = null;
  let tabRowTop: number | null = null;
  let pinnedHeight = 0;
  if (bodyHeight - previewHeight - tabRowHeight >= MINIMUM_SETTINGS_HEIGHT) {
    previewTop = 0;
    tabRowTop = previewHeight;
    pinnedHeight = previewHeight + tabRowHeight;
  } else if (bodyHeight - tabRowHeight >= MINIMUM_SETTINGS_HEIGHT) {
    tabRowTop = 0;
    pinnedHeight = tabRowHeight;
  }
  return {
    previewTop,
    tabRowTop,
    pinnedHeight,
    settingsMinHeight: Math.max(0, bodyHeight - pinnedHeight),
    columnsMinHeight: bodyHeight - leadHeight >= ROOMY_COLUMNS_HEIGHT
      ? 0
      : Math.min(bodyHeight, CRAMPED_COLUMNS_TARGET_HEIGHT),
  };
}
