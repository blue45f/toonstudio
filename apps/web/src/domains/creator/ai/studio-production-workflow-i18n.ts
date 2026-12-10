import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

const COPY: ReadonlyArray<readonly [string, string, string]> = [
  ["title", "제작 단계", "Production steps"],
  ["navigation", "작업할 제작 단계 선택", "Choose a production step"],
  ["step.planning", "기획", "Plan"],
  ["step.storyboard", "콘티", "Boards"],
  ["step.lineart", "선화", "Lines"],
  ["step.color", "채색", "Color"],
  ["step.effects", "효과", "Light"],
  ["hint.planning", "이야기와 대사를 정리해요.", "Develop the story and dialogue."],
  ["hint.storyboard", "컷 구성과 인물의 포즈를 잡아요.", "Compose panels and pose characters."],
  ["hint.lineart", "선택한 그림의 선을 정리해요.", "Clean up lines in the selected image."],
  ["hint.color", "직접 색을 찍거나 참조 그림의 색을 사용해요.", "Use color hints or colors from a reference image."],
  ["hint.effects", "명암과 광원을 조절하고 원본을 보존해요.", "Adjust shading and lighting while preserving the original."],
  ["scenario", "스토리·각색 열기", "Open story and adaptation"],
  ["composition", "컷 구성 열기", "Open panel composition"],
  ["pose", "3D 포즈·카메라 열기", "Open 3D pose and camera"],
  ["cleanup", "선화 정리 열기", "Open line cleanup"],
  ["hints", "색상 힌트로 채우기", "Fill with color hints"],
  ["palette", "참조 팔레트로 채색", "Color from a reference palette"],
  ["depth", "입체 명암 만들기", "Create depth shading"],
  ["lighting", "광원·노멀맵 편집", "Edit lights and normal map"],
  ["retouch", "영역 지우기·보완", "Erase and retouch an area"],
  ["lightingOpened", "선택한 그림의 광원·노멀맵 편집을 열었어요.", "Opened light and normal-map editing for the selected image."],
  ["selectImage", "캔버스에서 그림 레이어를 먼저 골라 주세요. 고른 뒤 이 도구를 다시 눌러 주세요.", "Select an image layer on the canvas, then choose this tool again."],
  ["openingInspector", "그림 도구 패널을 여는 중이에요.", "Opening the image tools panel."],
  ["masterEdit", "마스터 편집을 끝내면 사용할 수 있어요.", "Finish editing the master page to use these tools."],
];

for (const [locale, index] of [["ko", 1], ["en", 2]] as const) {
  registerI18nLocaleEntries(locale, Object.fromEntries(COPY.map((row) => ["studio.productionWorkflow." + row[0], row[index]])));
}
