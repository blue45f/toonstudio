/**
 * Studio 합성 모드 실시간 미리보기 — 인스펙터 "혼합 모드" 목록 호버/포커스 미리보기.
 *
 * Clip Studio 5.2의 합성 모드 목록 미리보기와 같은 동작이다: 목록 항목에 마우스를
 * 올리거나 키보드로 포커스하면 해당 모드가 대상 레이어에 실시간으로 적용되고,
 * 벗어나면 이전 모드로 복원된다. 미리보기는 문서 커밋이 아니라 렌더 시점 override다.
 *
 * 렌더 경로는 필터 미리보기(studioFilterPreview)와 같다: 캔버스 문서 레이어가
 * 렌더할 요소 배열을 만들 때 미리보기 대상 요소의 blendMode만 갈아끼우고, 문서와 같은
 * 렌더 트리로 그린다. 캔버스에 없는 합성 모드도 여기서 바탕과 직접 섞는다.
 * 미리보기 중에는 문서·히스토리·자동저장이 일절 바뀌지 않는다.
 */

import type { El } from "./studio-element-model";
import type { StudioBlendModeId } from "@toonstudio/contracts/studio-blend-mode";

export interface StudioFilterRenderPreview {
  readonly elementId: string;
  readonly patch: Record<string, unknown>;
}

export type StudioBlendModeGroupId =
  | "normal"
  | "darken"
  | "lighten"
  | "contrast"
  | "component";

export type StudioLayerBlendModeOption = {
  id: string;
  label: string;
  group?: StudioBlendModeGroupId;
  tip?: string;
};

export const STUDIO_BLEND_MODE_GROUPS: ReadonlyArray<{
  readonly id: StudioBlendModeGroupId;
  readonly label: string;
  readonly labelEn: string;
}> = Object.freeze([
  { id: "normal", label: "기본", labelEn: "Basic" },
  { id: "darken", label: "어둡게·그림자", labelEn: "Darken" },
  { id: "lighten", label: "밝게·빛·발광", labelEn: "Lighten" },
  { id: "contrast", label: "대비·분위기", labelEn: "Contrast" },
  { id: "component", label: "색감만 바꾸기", labelEn: "Color only" },
]);

/**
 * 모드마다 이름, 용도 그룹, 한 줄 설명. 순서는 `STUDIO_BLEND_MODE_IDS`와 같다.
 *
 * 앞의 17개는 캔버스에 있는 모드이고, 그다음 10개는 `canvas/studio-blend-planes.ts`가 직접 섞는 모드다.
 * 확장 블렌드 병합 패널에도 있는 모드는 이름·설명을 맞춘다.
 */
const LAYER_BLEND_MODES: readonly (StudioLayerBlendModeOption & { readonly id: StudioBlendModeId })[] =
  Object.freeze([
    { id: "source-over", label: "보통 (Normal)", group: "normal", tip: "아래 레이어를 그대로 덮어 씌워요." },
    { id: "multiply", label: "곱하기 (Multiply)", group: "darken", tip: "흰색은 투명해지고 어두워져 그림자·선화에 좋아요." },
    { id: "screen", label: "스크린 (Screen)", group: "lighten", tip: "검정은 투명해지고 부드럽게 밝아져요." },
    { id: "overlay", label: "오버레이 (Overlay)", group: "contrast", tip: "밝은 곳은 더 밝게, 어두운 곳은 더 진하게 입체감을 줘요." },
    { id: "darken", label: "어둡게 (Darken)", group: "darken", tip: "위아래 색 중 더 어두운 쪽만 골라 남겨요." },
    { id: "lighten", label: "밝게 (Lighten)", group: "lighten", tip: "위아래 색 중 더 밝은 쪽만 골라 남겨요." },
    { id: "color-dodge", label: "색상 닷지 (Color Dodge)", group: "lighten", tip: "강렬한 역광·하이라이트처럼 환하게 태워요." },
    { id: "lighter", label: "더하기(발광) (Add (Glow))", group: "lighten", tip: "빛·불꽃·마법 효과처럼 눈부시게 더해요." },
    { id: "color-burn", label: "색상 번 (Color Burn)", group: "darken", tip: "깊고 묵직한 색감으로 진하게 눌러줘요." },
    { id: "hard-light", label: "하드 라이트 (Hard Light)", group: "contrast", tip: "강한 스포트라이트를 비춘 듯 대비가 또렷해져요." },
    { id: "soft-light", label: "소프트 라이트 (Soft Light)", group: "contrast", tip: "은은한 간접 조명처럼 자연스럽게 대비를 줘요." },
    { id: "difference", label: "차이 (Difference)", group: "contrast", tip: "서로 다른 색 부분이 반전돼 색다른 효과를 내요." },
    { id: "exclusion", label: "제외 (Exclusion)", group: "contrast", tip: "차이 모드보다 부드러운 톤으로 색이 반전돼요." },
    { id: "hue", label: "색조 (Hue)", group: "component", tip: "아래 명암은 지키고 색 종류(색상환)만 바꿔요." },
    { id: "saturation", label: "채도 (Saturation)", group: "component", tip: "아래 밝기·색조는 두고 색의 맑고 탁한 정도만 바꿔요." },
    { id: "color", label: "색상 (Color)", group: "component", tip: "흑백 명암 위에 색을 입힐 때 가장 많이 써요." },
    { id: "luminosity", label: "광도 (Luminosity)", group: "component", tip: "아래 색상은 유지한 채 밝고 어두움만 덮어요." },
    { id: "linear-dodge", label: "선형 닷지(더하기) (Linear Dodge)", group: "lighten", tip: "위아래 색을 더해 네온처럼 강하게 밝히고 발광 효과를 내요." },
    { id: "linear-burn", label: "선형 번 (Linear Burn)", group: "darken", tip: "곱하기보다 진하고 어둡게 눌러 깊은 그림자를 만들어요." },
    { id: "vivid-light", label: "비비드 라이트 (Vivid Light)", group: "contrast", tip: "어두운 곳은 더 진하게, 밝은 곳은 더 환하게 대비를 강하게 끌어올려요." },
    { id: "linear-light", label: "선형 라이트 (Linear Light)", group: "contrast", tip: "중간 톤을 기준으로 명암 차이를 강하고 선명하게 밀어내요." },
    { id: "pin-light", label: "핀 라이트 (Pin Light)", group: "contrast", tip: "중간 밝기는 그대로 두고, 아주 어둡거나 밝은 색만 콕 집어 덮어요. 노이즈·질감 합성에 좋아요." },
    { id: "hard-mix", label: "하드 믹스 (Hard Mix)", group: "contrast", tip: "중간 톤 없이 원색과 흑백 위주로 강렬한 포스터처럼 단순화해요." },
    { id: "darker-color", label: "어두운 색상 (Darker Color)", group: "darken", tip: "두 레이어 중 더 어두운 색만 그대로 골라 남기고 색은 섞지 않아요." },
    { id: "lighter-color", label: "밝은 색상 (Lighter Color)", group: "lighten", tip: "두 레이어 중 더 밝은 색만 그대로 골라 남기고 색은 섞지 않아요." },
    { id: "subtract", label: "빼기 (Subtract)", group: "darken", tip: "아래 그림에서 위 색만큼 빛을 걷어내 어둡고 대비감 있게 만들어요." },
    { id: "divide", label: "나누기 (Divide)", group: "lighten", tip: "위 색과 비슷한 색조·조명 끼를 중화해 바탕을 환하게 빼내요." },
    { id: "invert", label: "반전 (Invert)", group: "contrast", tip: "아래에 보이는 색을 뒤집어요. 밝은 곳과 어두운 곳을 함께 지나는 효과선에 좋아요. 이 레이어의 색은 쓰지 않아요." },
  ]);

/**
 * 작가에게 보이는 목록. 레이어와 폴더의 "혼합 모드", 브러시, 병합 패널이 모두 여기서 고른다.
 * 반전은 캔버스가 아직 그리지 못해 뺀다.
 */
export const STUDIO_LAYER_BLEND_MODE_OPTIONS: readonly StudioLayerBlendModeOption[] =
  Object.freeze(LAYER_BLEND_MODES.filter(({ id }) => id !== "invert"));

/** 모드 id로 한글 라벨을 찾는다(모르는 id는 그대로 돌려준다). */
export function studioLayerBlendModeLabel(mode: string): string {
  return (
    LAYER_BLEND_MODES.find((option) => option.id === mode)?.label ?? mode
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
