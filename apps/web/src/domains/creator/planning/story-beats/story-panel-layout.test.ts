import { describe, expect, it } from "vitest";
import { containingPanel } from "../../workspace/element-geometry";
import { validateStoryDocument } from "./story-document-validation";
import { applyStoryPanelLayout, parseStoryPanelLayout } from "./story-panel-layout";
import { resolveStoryImagePlacement, storyPanelViewportHeight } from "./story-image-crop";
import { storyNativeImagePlacement } from "./story-native-image-placement";
import { requireStoryProductionCut, storyProductionDocument } from "./story-production-test-utils";

describe("패널 높이와 이미지 크롭의 실제 출력 기하", () => {
  it("가중치는 저장 검증을 통과하고 원본·대사를 보존하며 출력 높이를 바꾼다", () => {
    const before = storyProductionDocument();
    const candidate = parseStoryPanelLayout({ panels: before.cuts.map((cut, index) => ({ cutId: cut.id, heightWeight: index + 1, reason: "호흡" })) }, before);
    const after = validateStoryDocument(applyStoryPanelLayout(before, candidate));
    expect(after.cuts.map((cut) => cut.panelHeightWeight)).toEqual([1, 2]);
    expect(after.cuts.map((cut) => cut.generatedImage)).toEqual(before.cuts.map((cut) => cut.generatedImage));
    expect(after.cuts.map((cut) => cut.dialogues)).toEqual(before.cuts.map((cut) => cut.dialogues));
    expect(storyPanelViewportHeight(128, 1, 1, after.cuts[1]?.panelHeightWeight)).toBe(256);
  });
  it("잘린·중복·순서 변경·범위 밖 응답을 원고에 적용하지 않는다", () => {
    const document = storyProductionDocument();
    for (const panels of [[], [{ cutId: "panel-1", heightWeight: 1, reason: "호흡" }],
      [{ cutId: "panel-2", heightWeight: 1, reason: "호흡" }, { cutId: "panel-1", heightWeight: 1, reason: "호흡" }],
      [{ cutId: "panel-1", heightWeight: 5, reason: "호흡" }, { cutId: "panel-2", heightWeight: 1, reason: "호흡" }]]) {
      expect(() => parseStoryPanelLayout({ panels }, document)).toThrow();
    }
    const candidate = parseStoryPanelLayout({ panels: document.cuts.map((cut) => ({ cutId: cut.id, heightWeight: 1, reason: "호흡" })) }, document);
    expect(() => applyStoryPanelLayout({ ...document, cuts: [...document.cuts].reverse() }, candidate)).toThrow();
  });
  it("contain은 전체 원본, cover는 선택 초점을 같은 패널 상자에 배치한다", () => {
    expect(resolveStoryImagePlacement(400, 200, 200, 200, { fit: "contain", focusX: 0.5, focusY: 1 })).toEqual({ viewportWidth: 200, viewportHeight: 200, x: 0, y: 100, width: 200, height: 100 });
    expect(resolveStoryImagePlacement(400, 200, 200, 200, { fit: "cover", focusX: 1, focusY: 0.5 })).toEqual({ viewportWidth: 200, viewportHeight: 200, x: -200, y: 0, width: 400, height: 200 });
    expect(resolveStoryImagePlacement(400, 200, 200, 200, { fit: "cover", focusX: 0, focusY: 0.5 }).x).toBe(0);
  });
  it("네이티브는 원본 src와 비율을 유지하고 실제 명시 프레임으로 큰 cover 이미지를 자른다", () => {
    const document = storyProductionDocument(); const cut = requireStoryProductionCut(document);
    if (!cut.generatedImage) throw new Error("fixture image");
    const result = storyNativeImagePlacement({ ...cut, generatedImage: { ...cut.generatedImage, width: 400, height: 200 }, panelHeightWeight: 2, imageCrop: { fit: "cover", focusX: 1, focusY: 0.5 } }, "page", 200);
    const frame = result.elements.find((element) => element.type === "frame"); const image = result.elements.find((element) => element.type === "image");
    if (!frame || !image) throw new Error("native placement");
    expect(result.imageHeight).toBe(200); expect(image).toMatchObject({ src: cut.generatedImage.dataUrl, x: -200, y: 0, width: 400, height: 200, frameClipId: frame.id, noClip: false });
    expect(containingPanel(image, result.elements)).toBe(frame);
  });
  it("저장된 NaN·무한대·잘못된 초점은 거절한다", () => {
    for (const weight of [0, 0.24, 4.01, NaN, Infinity]) expect(() => storyPanelViewportHeight(128, 1, 1, weight)).toThrow();
    const document = storyProductionDocument(); const cut = requireStoryProductionCut(document);
    expect(() => validateStoryDocument({ ...document, cuts: [{ ...cut, imageCrop: { fit: "cover", focusX: 2, focusY: 0.5 } }] })).toThrow();
  });
});
