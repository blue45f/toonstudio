import type { TextEl } from "../studio-element-model";
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";

/** 원고 적용 트랜잭션에 제목을 보통 텍스트 객체로 추가한다. 이미지에 합성하지 않는다. */
export function buildStudioComicCoverTextElements(scene: ScenarioPreviewItem, uid: () => string): TextEl[] {
  if (!scene.coverText) return [];
  const { title, subtitle } = scene.coverText;
  const { x, y, width, height } = scene.frame;
  const titleSize = Math.max(16, Math.min(Math.round(width * 0.065), Math.floor(Math.sqrt(width * 0.84 * height * 0.22 / Math.max(1, title.length * 1.3)))));
  const subtitleSize = Math.max(12, Math.min(Math.round(width * 0.03), Math.floor(Math.sqrt(width * 0.84 * height * 0.13 / Math.max(1, subtitle.length * 1.3)))));
  const titleLines = Math.max(1, Math.ceil(title.length * titleSize / (width * 0.84)) + title.split("\n").length - 1);
  return [
    ...(title ? [{ id: uid(), type: "text" as const, text: title, x: x + width * 0.08, y: y + 36,
      width: width * 0.84, fontSize: titleSize, fill: "#ffffff", rotation: 0,
      align: "center" as const, fontStyle: "bold" as const, stroke: "#15131d", strokeWidth: 2, wrapInBox: true }] : []),
    ...(subtitle ? [{ id: uid(), type: "text" as const, text: subtitle, x: x + width * 0.08, y: y + 48 + titleLines * titleSize * 1.25,
      width: width * 0.84, fontSize: subtitleSize, fill: "#ffffff", rotation: 0,
      align: "center" as const, stroke: "#15131d", strokeWidth: 1, wrapInBox: true }] : []),
  ];
}
