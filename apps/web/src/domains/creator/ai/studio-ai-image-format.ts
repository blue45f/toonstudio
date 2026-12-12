import { isOpenAiGptImageModel } from "@/shared/ai/openai-model-compat";

import type { StudioAiSettings } from "./studio-ai-settings";

/** 공급자의 b64_json에는 MIME이 없다. 첫 12바이트만 읽고 원본 바이트와 후속 검증은 그대로 둔다. */
export function studioImageResponseDataUrl(base64: string): string {
  const prefix = base64.slice(0, 16);
  const header = /^[A-Za-z0-9+/]{16}$/u.test(prefix) ? atob(prefix) : "";
  const mime = header.startsWith("\xff\xd8\xff") ? "image/jpeg"
    : header.startsWith("RIFF") && header.slice(8) === "WEBP" ? "image/webp"
    : "image/png";
  return `data:${mime};base64,${base64}`;
}

/** GPT Image 호환 경로는 제공자의 기본 출력을 사용하고, OpenAI 직접 연결에서만 PNG를 지정한다. */
export function studioImageFormatField(
  { baseUrl, imageModel }: Pick<StudioAiSettings, "baseUrl" | "imageModel">,
): [field: "output_format", value: "png"] | [field: "response_format", value: "b64_json"] | null {
  if (!isOpenAiGptImageModel(imageModel)) return ["response_format", "b64_json"];
  return /^https:\/\/api\.openai\.com(?::443)?(?:\/|$)/iu.test(baseUrl.trim())
    ? ["output_format", "png"]
    : null;
}
