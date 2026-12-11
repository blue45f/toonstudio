import type { CreativeOperation, CreativeReference, CreativeRequest } from "./creative-provider-schema";
import { creativeToolPrompt, type CreativeTool } from "./creative-tool-catalog";
import { creativeOptionsForOperation, creativeReferenceRole, type CreativeFormOptions } from "./creative-tool-options";

export function prepareCreativeToolRequest(input: {
  readonly tool: CreativeTool;
  readonly operation: CreativeOperation;
  readonly prompt: string;
  readonly references: readonly CreativeReference[];
  readonly mask: CreativeReference | null;
  readonly options: CreativeFormOptions;
  readonly costConfirmed: boolean;
}): CreativeRequest {
  const { tool, operation, references } = input;
  if (tool.action.kind !== "provider" || (tool.action.operation !== operation && !(tool.id === "video-create" && operation === "video-frames"))) {
    throw new Error("이 도구에서 지원하지 않는 실행 방식이에요.");
  }
  if (tool.id === "video-recreate" && !references.some((r) => r.kind === "video")) throw new Error("참고할 원본 영상을 추가해 주세요.");
  if (tool.id === "product-swap" && references.filter((r) => r.kind === "image").length < 2) throw new Error("원본 장면과 새 제품 이미지를 차례로 추가해 주세요.");
  if (tool.id === "product-ad" && !references.some((r) => r.kind === "image")) throw new Error("광고할 제품 이미지를 추가해 주세요.");
  const ordered = references.map((reference, index) => ({ ...reference, role: creativeReferenceRole(operation, reference.kind, index) }));
  if (operation === "image-inpaint") {
    if (!input.mask) throw new Error("바꿀 부분을 마스크에 그려 주세요.");
    ordered.push({ ...input.mask, role: "mask" });
  }
  if (operation === "video-inpaint") {
    if (input.mask) {
      if (input.mask.kind !== "video" || ordered.length !== 1 || ordered[0]?.kind !== "video") throw new Error("원본 영상 하나와 직접 만든 영상 마스크를 선택해 주세요. 업로드한 마스크와 함께 사용할 수 없어요.");
      ordered.push({ ...input.mask, role: "mask" });
    }
    if (ordered.length !== 2 || ordered.some((reference) => reference.kind !== "video")) throw new Error("원본 영상과 같은 크기·길이의 영상 마스크를 만들거나 추가해 주세요.");
  }
  return {
    operation,
    prompt: operation === "image-remove-background" || operation === "video-lipsync" || operation === "visual-prompt" ? "" : creativeToolPrompt(tool, input.prompt.trim()),
    references: ordered,
    options: creativeOptionsForOperation(operation, input.options),
    costConfirmed: input.costConfirmed,
  };
}
