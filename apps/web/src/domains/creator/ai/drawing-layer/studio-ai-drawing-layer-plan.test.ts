import { describe, expect, it } from "vitest";

import { captureStudioAiGeneratedAssetProvenance } from "../studio-ai-generated-asset-model";
import { planStudioAiDrawingLayer } from "./studio-ai-drawing-layer-plan";

import type { El } from "../../studio-element-model";

const original: El = {
  id: "source", type: "image", src: "source.png", x: 12, y: 20, width: 100, height: 80,
  rotation: 25, opacity: 0.4, maskSrc: "mask.png", maskEnabled: true, groupId: "original-group",
  blendMode: "multiply",
};
const elements = [original];
const provenance = captureStudioAiGeneratedAssetProvenance({ provider: "cloudflare", model: "actual-model", transport: "server" }, "generated");
const input = { elements, expectedElements: elements, id: "derived", src: "data:image/png;base64,AAAA", width: 720, height: 1280, name: "AI 그림자", provenance };

describe("새 AI 선화·그림자 레이어 삽입", () => {
  it("원고를 그대로 보존하고 문서 좌표의 깨끗한 결과 하나만 추가한다", () => {
    const result = planStudioAiDrawingLayer(input);
    expect(result).toHaveLength(2);
    expect(result?.[0]).toBe(original);
    expect(result?.[1]).toEqual({
      id: "derived", type: "image", src: input.src, x: 0, y: 0, width: 720, height: 1280,
      rotation: 0, opacity: 1, blendMode: "source-over", hidden: false, locked: false,
      name: "AI 그림자", aiProvenance: provenance,
    });
    expect(elements).toEqual([original]);
  });
  it("문서 교체·중복 ID·PNG 아닌 결과는 새 레이어 계획도 만들지 않는다", () => {
    expect(planStudioAiDrawingLayer({ ...input, elements: [...elements] })).toBeNull();
    expect(planStudioAiDrawingLayer({ ...input, id: original.id })).toBeNull();
    expect(planStudioAiDrawingLayer({ ...input, src: "data:image/jpeg;base64,AAAA" })).toBeNull();
  });
});
