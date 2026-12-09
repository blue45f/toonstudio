import type { El } from "../../studio-element-model";
import type { StudioAiGeneratedAssetProvenance } from "../studio-ai-generated-asset-model";

/** 변형·마스크·원본 알파를 다시 물려받지 않는 페이지 좌표 결과다. */
export function planStudioAiDrawingLayer(input: {
  readonly elements: readonly El[];
  readonly expectedElements: readonly El[];
  readonly id: string;
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly name: string;
  readonly provenance: StudioAiGeneratedAssetProvenance;
}): El[] | null {
  if (input.elements !== input.expectedElements || input.elements.some((element) => element.id === input.id)
    || !input.id || !input.src.startsWith("data:image/png;base64,")
    || !Number.isSafeInteger(input.width) || !Number.isSafeInteger(input.height)
    || input.width < 1 || input.height < 1) return null;
  const layer: El = {
    id: input.id, type: "image", src: input.src, x: 0, y: 0,
    width: input.width, height: input.height, rotation: 0,
    opacity: 1, blendMode: "source-over", hidden: false, locked: false,
    name: input.name, aiProvenance: input.provenance,
  };
  return [...input.elements, layer];
}
