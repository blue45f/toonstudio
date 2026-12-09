import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioAutoColorApplyTargetMode } from "../studio-auto-color-hints-advanced-fill";

type Translator = (ko: string, en: string) => string;
const COPY = {
  target: ["적용 대상", "Apply target"],
  targetGroup: ["자동 채색 적용 대상", "Automatic color apply target"],
  applying: ["적용 중…", "Applying…"],
  geometry: ["레이어의 위치와 크기를 확인해 주세요.", "Check the layer position and size."],
  opacity: ["두 레이어 분리는 원본 불투명도 100%에서 사용할 수 있어요. 합성 불투명도를 바꾸지 않도록 현재는 적용하지 않아요.", "Two-layer separation requires 100% source opacity. Keep the original opacity intact before applying."],
  blend: ["두 레이어 분리는 일반 혼합 모드에서 사용할 수 있어요.", "Two-layer separation requires the normal blend mode."],
  mask: ["마스크와 아래 레이어 클리핑을 해제한 뒤 두 레이어로 분리해 주세요.", "Remove masks and clipping to the layer below before separating the two layers."],
  effects: ["필터·효과가 적용된 레이어는 먼저 결과를 래스터로 확정한 뒤 분리해 주세요.", "Rasterize active filters and effects before separating this layer."],
  animated: ["움직이는 이미지는 정지 이미지로 만든 뒤 분리해 주세요.", "Convert animated images to a still image before separating them."],
  selectSource: ["분리할 이미지 레이어를 선택해 주세요.", "Select an image layer to separate."],
  permission: ["현재 작업면을 편집할 수 없어요.", "This document cannot be edited right now."],
  sourceChanged: ["선택한 원본이 바뀌었어요. 다시 계획해 주세요.", "The selected source has changed. Make a new plan."],
  locked: ["숨김과 잠금을 해제한 원본에서 분리해 주세요.", "Show and unlock the source before separating it."],
  clipped: ["원본에 클리핑된 위 레이어를 먼저 해제해 주세요.", "Remove the upper layer's clipping to the source first."],
  size: ["선화와 채색 계획의 크기가 달라요. 다시 계획해 주세요.", "The line art and color plan have different sizes. Make a new plan."],
  noRegions: ["칠할 영역이 없어 레이어를 만들지 않았어요.", "No layers were created because there are no regions to paint."],
  disconnected: ["두 레이어 적용 경로가 연결되지 않았어요.", "Two-layer application is not connected."],
  changed: ["원본이나 문서 상태가 바뀌어 두 레이어를 적용하지 못했어요. 다시 계획해 주세요.", "The source or document changed, so the two layers could not be applied. Make a new plan."],
  applied: ["투명 선화·밑색 레이어 생성 · 원본은 숨김 보존 · 실행 취소 한 번으로 복원", "Created transparent line art and base color · original hidden and preserved · restore with one undo"],
  backgroundName: ["배경 밑색", "Background color"],
  hintSkew: ["힌트 이미지 입력은 기울이기를 적용하지 않은 레이어에서 사용할 수 있어요.", "Image hints require layers without skew."],
  transparentHint: ["힌트 이미지는 투명 바탕에 불투명한 색 표시를 넣어 주세요.", "Use opaque color marks on a transparent hint image."],
  characterConflict: ["같은 캐릭터 영역에 서로 다른 힌트 색이 있어요. 하나의 색으로 정리해 주세요.", "The same character region has different hint colors. Keep one color per region."],
  backgroundConflict: ["같은 배경 영역에 서로 다른 힌트 색이 있어요. 하나의 색으로 정리해 주세요.", "The same background region has different hint colors. Keep one color per region."],
  roleConflict: ["같은 영역을 캐릭터와 배경으로 함께 표시했어요. 힌트 역할을 나눠 주세요.", "The same region is marked as both character and background. Separate the hint roles."],
  invalidHint: ["힌트 좌표나 색 값이 올바르지 않아요.", "A hint position or color is invalid."],
  hintBudget: ["힌트 영역 수가 안전 한도를 넘었어요. 힌트를 줄여 주세요.", "There are too many hint regions. Reduce the hints."],
  blockedPlan: ["충돌하거나 거절된 힌트를 정리한 뒤 다시 계획해 주세요.", "Resolve conflicting or rejected hints before planning again."],
  ownedChanged: ["이전에 만든 결과나 입력 배치가 바뀌어 자동 적용을 멈췄어요. 결과를 덮어쓰지 않았어요.", "Automatic application stopped because a previous result or input placement changed. Results were preserved."],
  distinctInputs: ["선화·캐릭터 힌트·배경 힌트는 서로 다른 이미지 레이어를 선택해 주세요.", "Choose different image layers for line art, character hints and background hints."],
  hintLocked: ["힌트 이미지의 잠금을 해제해 주세요. 숨긴 힌트 이미지는 그대로 사용할 수 있어요.", "Unlock the hint image. Hidden hint images can still be used."],
  sourceName: ["채색 원본", "Color source"],
  baseName: ["밑색", "Base color"],
  lineName: ["투명 선화", "Transparent line art"],
  exportMismatch: ["채색 결과의 원본·밑색·선화·배경 연결이 일치하지 않아요. 레이어 연결을 확인해 주세요.", "The color result's source, base color, line art and background links do not match. Check the layer links."],
  exportSelection: ["자동채색으로 만든 밑색·투명 선화·배경 레이어를 선택해 주세요.", "Select a base-color, transparent line-art or background layer created by automatic coloring."],
  exportInvalidPng: ["채색 결과 PNG의 형식이나 파일 크기가 올바르지 않아요.", "The color-result PNG format or file size is invalid."],
  exportEmpty: ["출력할 수 있는 채색 파일이 없어요.", "No color-result files can be exported."],
  exportTitle: ["툰스튜디오", "ToonStudio"],
  exportSuffix: ["채색-결과", "color-results"],
  exportPartialSuffix: ["채색-결과-부분출력", "color-results-partial"],
} as const;
type CopyKey = keyof typeof COPY;
const defaultTranslator: Translator = (ko, en) => translateBilingualPair("studio.autoColorLayerPair", ko, en);

export function studioAutoColorPairCopy(key: CopyKey, translate: Translator = defaultTranslator): string {
  const [ko, en] = COPY[key];
  return translate(ko, en);
}

/** 기능 ID가 번역을 선택한다. 화면 문구나 레이어 이름은 관계 판정에 사용하지 않는다. */
const MODES = {
  selected: {
    label: ["선택 레이어", "Selected layer"],
    description: ["선화 레이어에 바로 칠해요.", "Paint directly on the line-art layer."],
    apply: ["선택 레이어에 적용", "Apply to selected layer"],
  },
  "new-paint-layer": {
    label: ["새 채색 레이어", "New color layer"],
    description: ["투명 채색 레이어를 만들어 그 위에만 칠해요. 선화는 그대로 남아요.", "Paint on a new transparent color layer while preserving the line art."],
    apply: ["새 채색 레이어에 적용", "Apply to new color layer"],
  },
  "line-base-layers": {
    label: ["투명 선화·밑색 레이어", "Transparent line art and base color"],
    description: ["흰 바탕을 지운 선화와 밑색을 따로 만들어요. 원본은 숨겨 보관해요.", "Create separate base color and line art with its white background removed. Hide and preserve the original."],
    apply: ["투명 선화·밑색 레이어로 적용", "Apply as transparent line art and base color"],
  },
} as const satisfies Record<StudioAutoColorApplyTargetMode, { label: readonly [string, string]; description: readonly [string, string]; apply: readonly [string, string] }>;
export function studioAutoColorApplyModeCopy(mode: StudioAutoColorApplyTargetMode, translate: Translator) {
  const copy = MODES[mode];
  const pair = ([ko, en]: readonly [string, string]) => translate(ko, en);
  return { label: pair(copy.label), description: pair(copy.description), apply: pair(copy.apply) };
}
