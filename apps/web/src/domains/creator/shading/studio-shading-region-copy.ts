import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const COPY = {
  title: ["영역·배경 제외", "Region and background exclusion"],
  lasso: ["그림에서 적용할 부분을 둘러싸세요. 손을 떼면 영역이 확정되고, 취소하면 이전 영역을 유지해요.", "Draw around the area to shade. Release to confirm it, or cancel to keep the previous region."],
  canvas: ["명암 적용 영역 선택", "Select the shading region"],
  all: ["전체 영역", "Whole image"],
  selected: ["라소 영역을 선택했어요.", "A lasso region is selected."],
  empty: ["선택 영역에 명암을 넣을 픽셀이 없어요. 영역을 다시 그리거나 전체 영역을 선택해 주세요.", "The selection has no pixels to shade. Draw another region or choose the whole image."],
  invalid: ["적용 영역을 읽지 못했어요. 원본을 확인하고 영역을 다시 선택해 주세요.", "The shading region could not be read. Check the source and select a region again."],
  cancelled: ["영역 선택을 취소했어요. 이전 영역을 유지해요.", "Region selection cancelled. The previous region is unchanged."],
  cancel: ["영역 선택 취소", "Cancel region selection"],
  drawing: ["영역을 그리는 중이에요. 손을 떼거나 취소한 뒤 명암을 만들어 주세요.", "Drawing a region. Finish or cancel it before creating shading."],
  tooComplex: ["영역 경로가 너무 길어요. 더 간단한 경로로 다시 그려 주세요.", "The region path is too long. Draw a simpler outline."],
  background: ["가장자리와 이어진 단색 배경 제외", "Exclude a solid background connected to the image edge"],
  color: ["제외할 배경색", "Background color to exclude"],
  tolerance: ["배경색 허용 범위", "Background color tolerance"],
  backgroundHelp: ["고른 색과 가까운 픽셀 중 그림 가장자리와 이어진 곳만 제외해요. 내부의 같은 색 영역은 남겨요.", "Exclude matching pixels connected to the image edge. Enclosed areas of the same color are preserved."],
  previewHelp: ["선택은 아래 명암 미리보기와 실제 그림자·빛 출력에 함께 적용돼요. 영역을 고르는 동안에는 원본 그림을 바꾸지 않아요.", "The region applies to the shading preview and to both shadow and light outputs. Choosing a region does not change the source image."],
  surfaceUnavailable: ["영역 미리보기를 그리지 못했어요. 다른 그림을 선택하거나 도구를 다시 열어 주세요.", "The region preview could not be drawn. Select another image or reopen the tool."],
  unavailable: ["그림을 읽으면 적용 영역을 선택할 수 있어요.", "The region editor becomes available after the image is loaded."],
} as const;

export type StudioShadingRegionCopyKey = keyof typeof COPY;
export function studioShadingRegionCopy(
  key: StudioShadingRegionCopyKey,
  translate: (ko: string, en: string) => string = (ko, en) => translateBilingualPair("studio.shadingRegion", ko, en),
): string {
  const [ko, en] = COPY[key];
  return translate(ko, en);
}
