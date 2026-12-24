import type { StudioToolHintPreviewVariant } from "./inspector/tool-hint-preview-kind";
import type { StudioToolHintSpec } from "./studio-tool-hints";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type StudioColorPopoverPurpose =
  | "brush-shape"
  | "bubble-fill"
  | "stroke"
  | "fill"
  | "text"
  | "bubble-stroke"
  | "shadow"
  | "generic";

type Copy = readonly [ko: string, en: string];
type PurposeCopy = Readonly<{
  description: Copy;
  previewVariant: StudioToolHintPreviewVariant<"color-palette">;
  tip: Copy;
}>;

/** 도움말은 그릴 때마다 새로 만든다. 파일을 불러올 때 만들어 두면 그때의 화면 언어로 굳는다. */
const say = (ko: string, en: string): string => translateBilingualPair("studio.colorHints", ko, en);

const PURPOSE_COPY: Readonly<Record<StudioColorPopoverPurpose, PurposeCopy>> = {
  "brush-shape": {
    description: [
      "지금 브러시 선과 새 도형에 쓸 주 색을 골라요. 최근 색과 장면별 팔레트도 여기서 바로 고를 수 있어요.",
      "Picks the main color for brush strokes and new shapes. Recent colors and scene palettes are here too.",
    ],
    previewVariant: "brush-shape",
    tip: [
      "캔버스에서 색을 바로 가져오려면 색상 창의 스포이드를 사용하세요.",
      "To take a color from the canvas, use the eyedropper in the color window.",
    ],
  },
  "bubble-fill": {
    description: [
      "선택한 말풍선의 안쪽 색을 바꿔요. 최근 색이나 장면별 팔레트로 여러 말풍선의 색감을 맞출 수 있어요.",
      "Changes the inside color of the selected balloon. Recent colors or scene palettes help you match several balloons.",
    ],
    previewVariant: "bubble-fill",
    tip: [
      "같은 장면의 말풍선은 최근 색에서 다시 고르면 빠르게 통일할 수 있어요.",
      "Balloons in one scene match quickly if you pick the color again from Recent colors.",
    ],
  },
  stroke: {
    description: [
      "선택한 선화와 도형의 선 색을 바꿔요. 최근 선색과 원고에서 쓰고 있는 색을 바로 다시 쓸 수 있어요.",
      "Changes the line color of the selected strokes and shapes. Recent line colors and colors on the page are one press away.",
    ],
    previewVariant: "brush-shape",
    tip: [
      "없음 버튼으로 선을 끄고 같은 자리에서 마지막 선색으로 되돌릴 수 있어요.",
      "Use None to turn the line off, and the same place to bring back its last color.",
    ],
  },
  fill: {
    description: [
      "선택한 도형의 단색 채우기를 바꿔요. 최근 색과 원고 색을 견줘 보며 빠르게 맞출 수 있어요.",
      "Changes the solid fill of the selected shape. Compare recent colors and colors on the page to match it quickly.",
    ],
    previewVariant: "palette-swatch",
    tip: [
      "그라데이션이나 패턴을 켜도 이 색은 대신 쓸 단색으로 남아 있어요.",
      "If you turn on a gradient or pattern, this color stays as the solid fill to go back to.",
    ],
  },
  text: {
    description: [
      "글자와 대사의 기본 색을 바꿔요. 원고에서 이미 쓴 색과 대비를 확인하며 고를 수 있어요.",
      "Changes the basic color of text and dialogue. You can see the colors already on the page and the contrast as you pick.",
    ],
    previewVariant: "palette-swatch",
    tip: [
      "말풍선과 배경 위에서 읽기 좋은 대비인지 현재 톤 배지를 함께 확인하세요.",
      "Check the contrast so the text reads well over balloons and backgrounds.",
    ],
  },
  "bubble-stroke": {
    description: [
      "말풍선 외곽선 색을 바꿔요. 같은 장면의 선색을 다시 써서 말풍선 스타일을 빠르게 맞출 수 있어요.",
      "Changes the balloon's outline color. Reuse a line color from the same scene to match balloon styles quickly.",
    ],
    previewVariant: "bubble-fill",
    tip: [
      "외곽선을 꺼도 마지막 색과 두께를 기억해 두었다가 다시 켤 때 되살려요.",
      "If you turn the outline off, its last color and width come back when you turn it on again.",
    ],
  },
  shadow: {
    description: [
      "그림자 색을 바꿔요. 원고 색과 명도 단계를 함께 보며 자연스러운 깊이를 만들 수 있어요.",
      "Changes the shadow color. Look at page colors and brightness steps together to get natural depth.",
    ],
    previewVariant: "palette-swatch",
    tip: [
      "그림자 불투명도는 색상과 별도로 조절하면 재사용하기 쉬운 팔레트를 유지할 수 있어요.",
      "Set the shadow's opacity separately, so your palette stays easy to reuse.",
    ],
  },
  generic: {
    description: [
      "지금 항목에 적용할 색을 골라요. 직접 입력, 최근 색, 큐레이션 팔레트, 스포이드를 함께 쓸 수 있어요.",
      "Picks the color for this item. You can type a code, or use recent colors, suggested palettes, and the eyedropper.",
    ],
    previewVariant: "palette-swatch",
    tip: [
      "정확한 색상 값이 있다면 헥스 입력 칸에 #rrggbb 형식으로 붙여넣으세요.",
      "If you know the exact color, paste it into the HEX field as #rrggbb.",
    ],
  },
};

export function studioColorPopoverTriggerHint(
  label: string,
  purpose: StudioColorPopoverPurpose,
): StudioToolHintSpec {
  const copy = PURPOSE_COPY[purpose];
  return {
    id: `color-popover:${purpose}`,
    title: label,
    description: say(copy.description[0], copy.description[1]),
    preview: "color-palette",
    previewVariant: copy.previewVariant,
    tip: say(copy.tip[0], copy.tip[1]),
  };
}

const STUDIO_PALETTE_HINT_VARIANT_BY_ID = {
  "skin-natural": "palette-skin-natural",
  "hair-natural": "palette-hair-natural",
  "hair-vivid": "palette-hair-vivid",
  "sky-hours": "palette-sky-hours",
  "nature-green": "palette-nature-green",
  "pastel-mood": "palette-pastel-mood",
  "neon-cyber": "palette-neon-cyber",
  "vintage-sepia": "palette-vintage-sepia",
  "mono-ink": "palette-mono-ink",
  "romance-pink": "palette-romance-pink",
  "autumn-fall": "palette-autumn-fall",
  "dark-fantasy": "palette-dark-fantasy",
} as const satisfies Readonly<
  Record<string, StudioToolHintPreviewVariant<"color-palette">>
>;

export function studioPaletteFamilyHint(
  label: string,
  description: string,
  paletteId?: string,
): StudioToolHintSpec {
  const previewVariant = paletteId
    ? STUDIO_PALETTE_HINT_VARIANT_BY_ID[
        paletteId as keyof typeof STUDIO_PALETTE_HINT_VARIANT_BY_ID
      ]
    : undefined;
  return {
    id: `color-popover:palette:${label}`,
    title: formatI18nTemplate(say("{name} 팔레트", "{name} palette"), { name: label }),
    description,
    preview: "color-palette",
    previewVariant: previewVariant ?? "palette-family",
    tip: say("팔레트를 고른 뒤 아래 색상 칩을 선택하세요.", "Pick a palette, then a color chip below."),
  };
}
