import type { StudioQuickAccessCommandMeta } from "../studio-quick-access";
import type { StudioQuickAccessCommandId } from "../studio-quick-access-integration";

const categories = {
  편집: "Edit", 파일: "File", 도구: "Tools", 보기: "View", 팔레트: "Palettes",
  레이어: "Layers", 삽입: "Insert", 선택: "Selection", 보정: "Adjustments",
};

type CommandCopy = readonly [
  category: keyof typeof categories,
  labelKo: string,
  labelEn: string,
  descriptionKo: string,
  descriptionEn: string,
];

// 같은 ID로 이름과 안내를 바꿔 쓰는 팔레트가 있어 기본 문구가 일치할 때만 번역한다.
const copyById = new Map<string, CommandCopy>(Object.entries({
  undo: ["편집", "되돌리기", "Undo", "마지막 편집을 되돌려요.", "Undo the last edit."],
  redo: ["편집", "다시 실행", "Redo", "되돌린 편집을 다시 적용해요.", "Restore the edit you just undid."],
  save: ["파일", "초안 저장", "Save draft", "지금 원고를 서버에 초안으로 저장해요.", "Save this draft to the server."],
  pen: ["도구", "펜", "Pen", "마지막으로 쓴 펜과 굵기로 바꿔요.", "Reuse your last pen and line width."],
  eraser: ["도구", "지우개", "Eraser", "지우개로 바꿔요.", "Switch to the eraser."],
  fill: ["도구", "채우기", "Fill", "현재 레이어의 닫힌 영역을 채워요.", "Fill an enclosed area on the current layer."],
  eyedropper: ["도구", "스포이드", "Eyedropper", "캔버스에서 색을 집어 와요.", "Pick a color from the canvas."],
  select: ["도구", "오브젝트 선택", "Select objects", "요소를 고르고 옮기는 도구로 바꿔요.", "Select and move objects."],
  transform: ["편집", "픽셀 선택 변형", "Transform pixels", "현재 이미지에서 선택한 픽셀 영역을 변형해요.",
    "Transform the selected pixels in the current image."],
  "fit-canvas": ["보기", "화면에 맞게", "Fit width", "원고 폭이 작업 영역에 맞도록 보기를 조정해요.",
    "Zoom to fit the page width in the workspace."],
  properties: ["팔레트", "도구 속성", "Tool properties", "현재 도구와 선택 항목의 속성 팔레트를 열어요.",
    "Open properties for the current tool and selection."],
  duplicate: ["편집", "선택 복제", "Duplicate", "선택한 요소를 복제해요.", "Duplicate the selected objects."],
  delete: ["편집", "선택 삭제", "Delete", "선택한 요소를 삭제해요.", "Delete the selected objects."],
  "bring-front": ["레이어", "맨 앞으로", "Bring to front", "선택한 요소를 맨 앞으로 보내요.", "Bring the selected objects to the front."],
  "add-bubble": ["삽입", "말풍선 추가", "Add bubble", "기본 대사 말풍선을 현재 페이지에 추가해요.",
    "Add a speech bubble to this page."],
  "quick-mask": ["선택", "퀵 마스크", "Quick mask", "현재 이미지의 퀵 마스크 편집을 켜거나 적용해요.",
    "Start or apply a quick mask on the current image."],
  "wet-mix": ["보정", "물감 혼합", "Wet mix", "선택한 이미지에서 물감 혼합 도구를 켜요.", "Mix wet paint on the selected image."],
  "dodge-burn": ["보정", "닷지 · 번", "Dodge & burn", "선택한 이미지에서 밝기 보정 브러시를 켜요.",
    "Use a brush to lighten or darken the selected image."],
  "correct-current-stroke": ["도구", "현재 스트로크 교정", "Correct stroke", "최근 펜 획을 편집할 수 있는 도형으로 다듬어요.",
    "Turn the last pen stroke into an editable shape."],
} satisfies Record<StudioQuickAccessCommandId, CommandCopy>));

export function localizeQuickAccessCatalog(
  catalog: readonly StudioQuickAccessCommandMeta[],
  bt: (ko: string, en: string) => string,
): readonly StudioQuickAccessCommandMeta[] {
  return catalog.map((command) => {
    const copy = copyById.get(command.id);
    if (!copy) return command;
    const [category, labelKo, labelEn, descriptionKo, descriptionEn] = copy;
    if (command.label !== labelKo) return command;

    const defaultDescription = command.description === descriptionKo;
    const defaultCategory = command.category === category;
    const categoryEn = categories[category];
    const keywords = new Set([
      ...(command.keywords ?? []), labelKo, labelEn,
      ...(defaultDescription ? [descriptionKo, descriptionEn] : []),
      ...(defaultCategory ? [category, categoryEn] : []),
    ]);

    return {
      ...command,
      label: bt(labelKo, labelEn),
      ...(defaultDescription ? { description: bt(descriptionKo, descriptionEn) } : {}),
      ...(defaultCategory ? { category: bt(category, categoryEn) } : {}),
      keywords: [...keywords],
    };
  });
}
