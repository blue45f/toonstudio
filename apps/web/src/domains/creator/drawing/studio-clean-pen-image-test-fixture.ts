import type { El } from "../studio-element-model";
import { DEFAULT_NORMAL_LIGHTING } from "../shading/studio-normal-lighting";
import type { StudioCleanPenImageContext, StudioCleanPenImageTarget } from "./studio-clean-pen-image-plan";
import type { StudioCleanPenImageStroke } from "./studio-clean-pen-image-strokes";

export const CLEAN_PEN_TEST_PNG = "data:image/png;base64,c291cmNl";
export const CLEAN_PEN_TEST_RESULT = "data:image/png;base64,cmVzdWx0";
export const CLEAN_PEN_TEST_STROKE: StudioCleanPenImageStroke = {
  points: [10, 12, 25, 12], penWidth: 3, eraseWidth: 14, color: "#224466",
};

export function cleanPenImageContext(): { context: StudioCleanPenImageContext; source: StudioCleanPenImageTarget } {
  const source: StudioCleanPenImageTarget = {
    id: "source", type: "image", src: CLEAN_PEN_TEST_PNG,
    name: "Original", x: 80, y: 120, width: 140, height: 190, rotation: 24, opacity: 0.45,
    layerRole: "lineart",
    normalLighting: {
      kind: "studio-normal-lighting", version: 1, settings: DEFAULT_NORMAL_LIGHTING,
      sourceLayerId: "original", normalLayerId: "normal", outputLayerIds: [], output: "bake",
    },
    normalLightingAttachment: { ownerId: "other", role: "normal" },
  };
  const other: El = { id: "other", type: "image", src: CLEAN_PEN_TEST_PNG, x: 0, y: 0, width: 32, height: 32, rotation: 0 };
  return { source, context: {
    key: "work/page/image", elements: [source, other], groups: [], selectedId: source.id,
    sourceWorkId: "work-a", blocked: false,
  } };
}
