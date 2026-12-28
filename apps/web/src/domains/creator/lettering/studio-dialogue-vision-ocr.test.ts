import { describe, expect, it, vi } from "vitest";

import { UserAiTransportError } from "@/shared/ai/user-ai-transport-error";

import {
  recognizeDialogueImageWithVisionOcr,
  toOcrTextBlocksFromVisionOcr,
  VISION_OCR_MAX_BASE64_BYTES,
} from "./studio-dialogue-vision-ocr";

import type Anthropic from "@anthropic-ai/sdk";

const SAMPLE_DATA_URL = "data:image/png;base64,iVBORw0KGgo=";
const SAMPLE_ROUTE = { apiKey: "", revision: 1, managed: true };

function messageWithText(text: string, stopReason: Anthropic.Message["stop_reason"] = "end_turn"): Anthropic.Message {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "ToonStudio AI (vision)",
    content: [{ type: "text", text, citations: null }],
    stop_reason: stopReason,
    stop_sequence: null,
    container: null,
    diagnostics: null,
    stop_details: null,
    usage: {
      input_tokens: 10,
      output_tokens: 20,
      cache_creation: null,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      inference_geo: null,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: null,
      speed: null,
    },
  };
}

describe("recognizeDialogueImageWithVisionOcr", () => {
  it("명시적 외부 전송 동의가 없으면 이미지 준비나 서버 호출을 하지 않는다", async () => {
    const prepareImage = vi.fn();
    const callAssist = vi.fn();

    const result = await recognizeDialogueImageWithVisionOcr(
      { dataUrl: SAMPLE_DATA_URL, sourceLocale: "ja", verticalWriting: true, consentGranted: false },
      { prepareImage, callAssist, getRoute: () => SAMPLE_ROUTE },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("consent_required");
    expect(prepareImage).not.toHaveBeenCalled();
    expect(callAssist).not.toHaveBeenCalled();
  });

  it("base64 크기가 4MiB를 넘으면 전송 전 차단한다", async () => {
    const callAssist = vi.fn();
    const result = await recognizeDialogueImageWithVisionOcr(
      { dataUrl: SAMPLE_DATA_URL, sourceLocale: "ja", consentGranted: true },
      {
        prepareImage: async () => ({ contentType: "image/jpeg", base64: "A".repeat(VISION_OCR_MAX_BASE64_BYTES + 1) }),
        callAssist,
        getRoute: () => SAMPLE_ROUTE,
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("image_too_large");
      expect(result.retryable).toBe(false);
    }
    expect(callAssist).not.toHaveBeenCalled();
  });

  it("401/429/거절/outcome-unknown 오류를 자동 재시도 없이 1회로 끝낸다", async () => {
    const cases: Array<[Error, string]> = [
      [new UserAiTransportError("authentication", "login", 401), "login_required"],
      [new UserAiTransportError("quota-exhausted", "limit", 429), "rate_limited"],
      [new UserAiTransportError("http-error", "Claude 안전 정책으로 이 요청을 처리하지 않았어요.", 200), "refused"],
      [new UserAiTransportError("outcome-unknown", "unknown", 409), "outcome_unknown"],
    ];

    for (const [err, expectedCode] of cases) {
      const callAssist = vi.fn().mockRejectedValueOnce(err);
      const result = await recognizeDialogueImageWithVisionOcr(
        { dataUrl: SAMPLE_DATA_URL, sourceLocale: "zh-Hans", consentGranted: true },
        {
          prepareImage: async () => ({ contentType: "image/jpeg", base64: "abcd" }),
          callAssist,
          getRoute: () => SAMPLE_ROUTE,
        },
      );
      expect(callAssist).toHaveBeenCalledTimes(1);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe(expectedCode);
        expect(result.retryable).toBe(false);
      }
    }
  });

  it("정상 JSON 응답(코드펜스 포함)을 Zod로 검증해 정규화 좌표를 변환한다", async () => {
    const payload = '```json\n{"blocks":[{"text":"行くよ！","writingMode":"vertical-rl","kind":"bubble-text","confidence":0.94,"box":{"x":0.1,"y":0.2,"width":0.3,"height":0.4}}]}\n```';
    const callAssist = vi.fn().mockResolvedValueOnce(messageWithText(payload));

    const result = await recognizeDialogueImageWithVisionOcr(
      { dataUrl: SAMPLE_DATA_URL, sourceLocale: "ja", verticalWriting: true, consentGranted: true },
      {
        prepareImage: async () => ({ contentType: "image/jpeg", base64: "abcd" }),
        callAssist,
        getRoute: () => SAMPLE_ROUTE,
      },
    );

    expect(callAssist).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.blocks).toHaveLength(1);
    const converted = toOcrTextBlocksFromVisionOcr(result.blocks, { x: 100, y: 200, width: 500, height: 1000 });
    expect(converted[0]).toEqual({
      id: "vision-1",
      text: "行くよ！",
      kind: "bubble-text",
      confidence: 0.94,
      box: { x: 150, y: 400, width: 150, height: 400 },
    });
  });

  it("Zod 스키마에 맞지 않는 응답은 parse_error로 거부한다", async () => {
    const callAssist = vi.fn().mockResolvedValueOnce(messageWithText('{"blocks":[{"text":"","confidence":2}]}'));
    const result = await recognizeDialogueImageWithVisionOcr(
      { dataUrl: SAMPLE_DATA_URL, sourceLocale: "ja", consentGranted: true },
      {
        prepareImage: async () => ({ contentType: "image/jpeg", base64: "abcd" }),
        callAssist,
        getRoute: () => SAMPLE_ROUTE,
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("parse_error");
  });
});
