/**
 * Studio 합성 모드 실시간 미리보기 — 인스펙터 "혼합 모드" 목록 호버/포커스 미리보기.
 *
 * Clip Studio 5.2의 합성 모드 목록 미리보기와 같은 동작이다: 목록 항목에 마우스를
 * 올리거나 키보드로 포커스하면 해당 모드가 대상 레이어에 실시간으로 적용되고,
 * 벗어나면 이전 모드로 복원된다. 미리보기는 문서 커밋이 아니라 렌더 시점 override다.
 *
 * 렌더 경로는 필터 미리보기(studioFilterPreview)와 같다: 캔버스 문서 레이어가
 * 렌더할 요소 배열을 만들 때 미리보기 대상 요소의 blendMode만 갈아끼우고, Konva
 * globalCompositeOperation(BlendIsolationGroup 평탄화 포함)으로 그대로 그린다.
 * 미리보기 중에는 문서·히스토리·자동저장이 일절 바뀌지 않는다.
 */

import type { El } from "./studio-element-model";

export interface StudioFilterRenderPreview {
  readonly elementId: string;
  readonly patch: Record<string, unknown>;
}

export type StudioLayerBlendModeOption = {
  id: string;
  label: string;
};

/**
 * 인스펙터 "혼합 모드" 목록 — 기존 네이티브 select와 동일한 순서·라벨이다.
 * "lighter"는 CSP·ibisPaint의 Add (Glow)에 해당한다.
 */
export const STUDIO_LAYER_BLEND_MODE_OPTIONS: readonly StudioLayerBlendModeOption[] =
  Object.freeze([
    { id: "source-over", label: "보통 (Normal)" },
    { id: "multiply", label: "곱하기 (Multiply)" },
    { id: "screen", label: "스크린 (Screen)" },
    { id: "overlay", label: "오버레이 (Overlay)" },
    { id: "darken", label: "어둡게 (Darken)" },
    { id: "lighten", label: "밝게 (Lighten)" },
    { id: "color-dodge", label: "색상 닷지 (Color Dodge)" },
    { id: "lighter", label: "더하기(발광) (Add (Glow))" },
    { id: "color-burn", label: "색상 번 (Color Burn)" },
    { id: "hard-light", label: "하드 라이트 (Hard Light)" },
    { id: "soft-light", label: "소프트 라이트 (Soft Light)" },
    { id: "difference", label: "차이 (Difference)" },
    { id: "exclusion", label: "제외 (Exclusion)" },
    { id: "hue", label: "색조 (Hue)" },
    { id: "saturation", label: "채도 (Saturation)" },
    { id: "color", label: "색상 (Color)" },
    { id: "luminosity", label: "광도 (Luminosity)" },
  ]);

/** 모드 id로 한글 라벨을 찾는다(모르는 id는 그대로 돌려준다). */
export function studioLayerBlendModeLabel(mode: string): string {
  return (
    STUDIO_LAYER_BLEND_MODE_OPTIONS.find((option) => option.id === mode)?.label ?? mode
  );
}

/** 렌더 시점에만 적용되는 일시 합성 모드 미리보기 — 문서에는 닿지 않는다. */
export type StudioBlendPreview = {
  elementId: string;
  mode: string;
};

/**
 * 미리보기 대상 요소의 blendMode만 갈아끼운 렌더용 배열을 만든다.
 * 입력 배열은 변형하지 않고, 미리보기가 없거나 대상이 없거나 이미 같은 모드면
 * 같은 배열을 그대로 돌려준다(메모이제이션 친화).
 */
export function applyStudioBlendPreview(
  elements: El[],
  preview: StudioBlendPreview | null,
): El[] {
  if (preview === null) return elements;
  const index = elements.findIndex((element) => element.id === preview.elementId);
  if (index < 0) return elements;
  const target = elements[index]!;
  if (target.blendMode === preview.mode) return elements;
  const next = [...elements];
  next[index] = { ...target, blendMode: preview.mode };
  return next;
}

/** 필터·합성 모드 미리보기를 문서에 닿지 않게 렌더 배열로 합성한다. */
export function resolveStudioCanvasRenderElements(
  elements: readonly El[],
  filterPreview: StudioFilterRenderPreview | null,
  blendPreview: StudioBlendPreview | null,
): El[] {
  const filtered = filterPreview
    ? elements.map((element) =>
        element.id === filterPreview.elementId && element.type === "image"
          ? ({ ...element, ...filterPreview.patch } as El)
          : element,
      )
    : [...elements];
  return applyStudioBlendPreview(filtered, blendPreview);
}

/** 캔버스 위에 일시적인 합성·필터·채우기 미리보기가 없는지 검사한다. */
export function hasNoStudioCanvasOverlayPreview(
  blendPreview: unknown,
  filterPreview: unknown,
  filterPageComposite: unknown,
  advancedFillPreview: unknown,
): boolean {
  return blendPreview === null && filterPreview === null && filterPageComposite === null && advancedFillPreview === null;
}

/** 아래 이미지 레이어와 확장 합성 병합이 가능한지 검사한다. */
export function resolveExtendedBlendUnavailableReason(
  selected: El | null | undefined,
  elements: readonly El[],
): string | null {
  if (selected?.type !== "image") return "이미지 요소를 선택하세요.";
  const index = elements.findIndex((element) => element.id === selected.id);
  const below = index > 0 ? elements[index - 1] : undefined;
  return below?.type === "image" ? null : "바로 아래에 이미지 레이어가 있어야 해요.";
}
