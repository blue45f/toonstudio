import { describe, expect, it, vi } from "vitest";
import { insertStudioMannequinResult } from "./studio-mannequin-result-insertion";
import { runStudioCompositionReferenceGeneration } from "../ai/studio-composition-reference-generation";
import type { CompositionGenerationRequest } from "../ai/studio-composition-generation-brief";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const provenance = { action: "generated" as const, provider: "fixture-provider", model: "fixture-model", transport: "server" as const, promptVersion: 1 as const, createdAt: "2026-12-08T18:00:00.000Z" };
const request: CompositionGenerationRequest = { version: 1, prompt: "composition", briefKo: "구도", consistencyKeys: [], requiresCompositionReference: true, negativePrompt: "", aspectHint: "square", fallback: "insert-capture-as-is" };

describe("구도 결과의 실제 이미지 삽입 경계", () => {
  it("생성 실행에서 전달한 출처와 크기가 실제 addRenderedImage까지 보존된다", async () => {
    const addRenderedImage = vi.fn(() => true);
    const outcome = await runStudioCompositionReferenceGeneration({
      request, signal: new AbortController().signal, isCurrent: () => true,
      capture: async () => ({ pngDataUrl: PNG, width: 1, height: 1 }),
      generate: async () => ({ ok: true, data: { dataUrl: PNG, aiProvenance: provenance } }),
      measure: async () => ({ width: 8, height: 12 }),
      onInsert: result => insertStudioMannequinResult({ result, ticket: "document-a", canApply: () => true, addRenderedImage }),
    });
    expect(outcome).toEqual({ ok: true });
    expect(addRenderedImage).toHaveBeenCalledExactlyOnceWith(PNG, 8, 12, provenance, false, { name: "AI 구도 참조 이미지" });
  });

  it("원본 3D 캡처는 AI 출처를 붙이지 않고 기존 논리 크기와 이름을 유지한다", () => {
    const addRenderedImage = vi.fn(() => true);
    expect(insertStudioMannequinResult({
      result: { pngDataUrl: PNG, width: 1600, height: 1200, displayWidth: 800, displayHeight: 600 },
      ticket: "document-a", canApply: () => true, addRenderedImage,
    })).toBe(true);
    expect(addRenderedImage).toHaveBeenCalledExactlyOnceWith(PNG, 800, 600, undefined, false, { name: "3D 데생 인형(마네킹)" });
  });

  it("권한을 잃거나 문서 ticket이 없으면 픽셀과 출처를 모두 넣지 않는다", () => {
    const addRenderedImage = vi.fn(() => true);
    for (const ticket of [null, "expired-document"]) {
      expect(insertStudioMannequinResult({
        result: { pngDataUrl: PNG, width: 1, height: 1, aiProvenance: provenance },
        ticket, canApply: () => false, addRenderedImage,
      })).toBe(false);
    }
    expect(addRenderedImage).not.toHaveBeenCalled();
  });
});
