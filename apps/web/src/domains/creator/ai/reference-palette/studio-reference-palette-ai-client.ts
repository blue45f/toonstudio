import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { assistImageTokenBound, estimateAssistRequestCostCapUsd, utf8Length } from "@/shared/ai/assist/assist-cost-cap";
import { assistParse } from "@/shared/ai/assist/assist-transport";
import type { AssistRoute } from "@/shared/ai/assist/assist-route";
import { z } from "zod";

import type { ReferencePaletteRegion } from "./studio-reference-palette";
import {
  parseReferencePaletteAiResult, ReferencePaletteAiError, ReferencePaletteAiSchema, referencePaletteAiInstruction,
} from "./studio-reference-palette-ai";
import { prepareReferencePaletteAiImage } from "./studio-reference-palette-ai-image";

export interface ReferencePaletteAiInput {
  readonly file: File;
  readonly regions: readonly ReferencePaletteRegion[];
  readonly route: AssistRoute;
  readonly signal: AbortSignal;
}

export interface ReferencePaletteAiResult {
  readonly regions: readonly ReferencePaletteRegion[];
  readonly model: string;
}

/** 명시적으로 선택한 연결의 기존 구조화 출력 경로를 쓴다. 이 기능이 모델·유료/무료 경로를 대체하지 않는다. */
export async function runReferencePaletteAi(input: ReferencePaletteAiInput): Promise<ReferencePaletteAiResult> {
  const { file, regions, route, signal } = input;
  signal.throwIfAborted();
  if (!route.model.trim() || (!route.managed && !route.apiKey) || route.revision !== getUserAiSnapshot().revision) {
    throw new ReferencePaletteAiError("aiConnectionRequired");
  }
  const instruction = referencePaletteAiInstruction(regions);
  const image = await prepareReferencePaletteAiImage(file, signal);
  signal.throwIfAborted();
  if (route.revision !== getUserAiSnapshot().revision) throw new ReferencePaletteAiError("aiConnectionRequired");
  const request = {
    model: route.model,
    max_tokens: 1_200,
    system: instruction,
    messages: [{
      role: "user" as const,
      content: [{ type: "image" as const, source: { type: "base64" as const, media_type: image.mediaType, data: image.data } }],
    }],
  };
  const capUsd = estimateAssistRequestCostCapUsd(route.model, request, {
    extraInputTokens: utf8Length(JSON.stringify(z.toJSONSchema(ReferencePaletteAiSchema))),
    imageTokens: [assistImageTokenBound(image.width, image.height)],
  });
  const { message, parsed } = await assistParse(route, request, ReferencePaletteAiSchema, { signal, capUsd });
  signal.throwIfAborted();
  if (route.revision !== getUserAiSnapshot().revision) throw new ReferencePaletteAiError("aiConnectionRequired");
  if (!message.model.trim()) throw new ReferencePaletteAiError("aiInvalidResult");
  return { regions: parseReferencePaletteAiResult(parsed, regions), model: message.model };
}
