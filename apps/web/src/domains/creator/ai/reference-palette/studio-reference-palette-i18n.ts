import { registerI18nLocaleEntries, useT } from "@/shared/lib/i18n";

const ko = {
  title: "참조 이미지 배색",
  description: "이미지에서 주요 색을 추출해요. 머리·피부 같은 부위는 직접 지정해 주세요.",
  privacy: "참조 이미지는 이 기기에서만 읽어요. 적용한 부위 이름과 색상값은 채색 지시에 포함돼요.",
  chooseImage: "참조 이미지 선택",
  imageAlt: "색상 추출용 참조 이미지",
  extract: "색 다시 추출",
  extracting: "색 추출 중…",
  noColors: "추출할 색이 없어요. 불투명한 영역이 있는 이미지를 선택해 주세요.",
  swatches: "추출한 색",
  assignSwatch: "{color}을(를) 선택한 부위에 배정",
  region: "색을 지정할 부위",
  regionColor: "선택한 부위의 색",
  unassigned: "미지정",
  brush: "브러시 색으로",
  clearColor: "색 해제",
  assignedRegions: "부위별 색",
  selectRegion: "{region} 색상 편집",
  removeRegion: "{region} 부위 삭제",
  newRegion: "새 부위 이름",
  addRegion: "부위 추가",
  regionHint: "쉼표 또는 Enter로 추가 · 최대 16개",
  count: "{count}/16개 부위",
  apply: "채색 지시에 적용",
  applied: "{count}개 부위의 색이 채색 지시에 반영됐어요.",
  pending: "수정한 배색을 지시에 적용한 뒤 채색하세요.",
  clear: "배색 초기화",
  invalidRegion: "부위 이름은 문자·숫자·공백·밑줄·하이픈으로 24자까지 입력하세요.",
  tooManyRegions: "부위는 최대 16개까지 지정할 수 있어요.",
  duplicateRegion: "같은 부위 이름은 한 번만 지정할 수 있어요.",
  invalidColor: "색상은 #으로 시작하는 6자리 HEX 값이어야 해요.",
  invalidBlock: "채색 지시의 색상 조건이 손상됐어요. 배색을 초기화하고 다시 적용해 주세요.",
  promptTooLong: "자유 채색 지시를 300자 이내로 줄인 뒤 배색을 적용해 주세요.",
  unsupportedFile: "PNG, JPG, WebP 또는 GIF 이미지를 선택해 주세요.",
  emptyFile: "빈 파일은 읽을 수 없어요. 다른 이미지를 선택해 주세요.",
  largeFile: "참조 이미지는 5MB 이하로 선택해 주세요.",
  extractFailed: "이미지 색을 읽지 못했어요. 다시 추출하거나 다른 이미지를 선택해 주세요.",
  hair: "머리카락", skin: "피부", eyes: "눈", mouth: "입",
  top: "상의", bottom: "하의", accessory: "액세서리", background: "배경",
};
type CopyKey = keyof typeof ko;
const en: Record<CopyKey, string> = {
  title: "Reference image colors",
  description: "Extracts common colors from the image. Assign regions such as hair and skin yourself.",
  privacy: "The reference image stays on this device. Applied region names and color values are included in the colorization prompt.",
  chooseImage: "Choose reference image",
  imageAlt: "Reference image for color extraction",
  extract: "Extract colors again",
  extracting: "Extracting colors…",
  noColors: "No colors to extract. Choose an image with visible, opaque areas.",
  swatches: "Extracted colors",
  assignSwatch: "Assign {color} to the selected region",
  region: "Region to color",
  regionColor: "Selected region color",
  unassigned: "Unassigned",
  brush: "Use as brush color",
  clearColor: "Clear color",
  assignedRegions: "Colors by region",
  selectRegion: "Edit {region} color",
  removeRegion: "Remove {region} region",
  newRegion: "New region name",
  addRegion: "Add region",
  regionHint: "Add with a comma or Enter · up to 16 regions",
  count: "{count}/16 regions",
  apply: "Apply to colorization prompt",
  applied: "Colors for {count} regions are included in the colorization prompt.",
  pending: "Apply your edited colors to the prompt before colorizing.",
  clear: "Reset reference colors",
  invalidRegion: "Use up to 24 letters, numbers, spaces, underscores or hyphens for a region name.",
  tooManyRegions: "You can assign up to 16 regions.",
  duplicateRegion: "Each region name can be assigned only once.",
  invalidColor: "Use a six-digit HEX color starting with #.",
  invalidBlock: "The prompt's color conditions are damaged. Reset the reference colors and apply them again.",
  promptTooLong: "Shorten the free-form direction to 300 characters before applying reference colors.",
  unsupportedFile: "Choose a PNG, JPG, WebP or GIF image.",
  emptyFile: "This file is empty. Choose another image.",
  largeFile: "Choose a reference image of 5MB or less.",
  extractFailed: "Could not read the image colors. Try again or choose another image.",
  hair: "Hair", skin: "Skin", eyes: "Eyes", mouth: "Mouth",
  top: "Top", bottom: "Bottom", accessory: "Accessory", background: "Background",
};
const prefix = "studio.referencePalette.";
registerI18nLocaleEntries("ko", Object.fromEntries(Object.entries(ko).map(([key, value]) => [prefix + key, value])));
registerI18nLocaleEntries("en", Object.fromEntries(Object.entries(en).map(([key, value]) => [prefix + key, value])));

export function useReferencePaletteText() {
  const t = useT();
  return (key: CopyKey, params: Readonly<Record<string, string | number>> = {}): string =>
    t(prefix + key, ko[key]).replace(/\{([A-Za-z0-9_]+)\}/gu, (match, token: string) =>
      Object.hasOwn(params, token) ? String(params[token]) : match);
}

export function isReferencePaletteCopyKey(value: string): value is CopyKey {
  return Object.hasOwn(ko, value);
}
