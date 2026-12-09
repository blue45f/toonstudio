import type { El } from "../studio-element-model";
import { buildStudioAutoColorLayerPairCommit } from "./studio-auto-color-layer-pair-commit";

export const AUTO_COLOR_TEST_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2u5xkAAAAASUVORK5CYII=";
type AutoColorPairFixtureImage = Extract<El, { type: "image" }>;

export function createAutoColorPairFixture(
  sourcePatch: Partial<AutoColorPairFixtureImage> = {}, separateBackground = false,
): AutoColorPairFixtureImage[] {
  const source: AutoColorPairFixtureImage = {
    id: "color-source", type: "image", src: AUTO_COLOR_TEST_PNG, name: "원고", x: 10, y: 20, width: 100, height: 100, rotation: 12,
    ...sourcePatch,
  };
  let sequence = 0;
  const planned = buildStudioAutoColorLayerPairCommit({
    elements: [source], source, output: { baseDataUrl: AUTO_COLOR_TEST_PNG, lineDataUrl: AUTO_COLOR_TEST_PNG, width: 1, height: 1,
      ...(separateBackground ? { backgroundDataUrl: AUTO_COLOR_TEST_PNG } : {}) },
    makeId: () => "color-result-" + ++sequence,
  });
  if (!planned) throw new Error("채색 fixture 생성 실패");
  return planned.elements.map(element => {
    if (element.type !== "image") throw new Error("이미지 fixture 필요");
    return element;
  });
}
export function autoColorPairProject(elements: readonly unknown[]) {
  return { version: 2 as const, title: "채색 복원", pagesList: [{ id: "page", elements: [...elements], bg: "#fff", bgGrad: null, canvasH: 900 }] };
}

export function createAutoColorBackgroundFixture(): AutoColorPairFixtureImage[] {
  return createAutoColorPairFixture({}, true);
}
